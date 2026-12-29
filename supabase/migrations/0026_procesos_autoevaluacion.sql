-- Pedido 2026-12-29: una autoevaluación cubre una Empresa, una Sede y varios
-- Servicios. Hasta ahora cada fila de `autoevaluaciones` era un servicio
-- suelto; `autoevaluaciones_procesos` las agrupa con un código visible
-- (AE-2026-0001) para consultas, reportes y auditoría.
--
-- Los criterios de "Todos los servicios" (11.1 en Res. 3100, Cap. 5 en Res.
-- 1732) son una sola respuesta para todo el proceso: se siguen guardando por
-- servicio (los porcentajes de cada uno los necesitan), pero la base de datos
-- replica cualquier cambio a los demás servicios.

create sequence autoevaluaciones_procesos_seq;

create function siguiente_codigo_proceso() returns text
language plpgsql set search_path = public as $$
declare n text := nextval('autoevaluaciones_procesos_seq')::text;
begin
  return 'AE-' || to_char(now() at time zone 'America/Bogota', 'YYYY') || '-' || lpad(n, greatest(4, length(n)), '0');
end;
$$;

create table autoevaluaciones_procesos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default siguiente_codigo_proceso(),
  empresa_id bigint not null references empresas(id),
  sede_id bigint not null references sedes(id),
  resolucion text not null check (resolucion in ('res1732', 'res3100', 'iso9001')),
  creado_por uuid references profiles(id),
  creado_en timestamptz not null default now()
);
create index on autoevaluaciones_procesos (empresa_id, sede_id, resolucion, creado_en desc);

alter table autoevaluaciones_procesos enable row level security;
-- Sin políticas de escritura: los procesos solo los crean las funciones.
create policy "procesos lectura autenticados" on autoevaluaciones_procesos
  for select using (auth.role() = 'authenticated');

-- Datos existentes: un proceso por Empresa + Sede + Resolución.
alter table autoevaluaciones add column proceso_id uuid references autoevaluaciones_procesos(id);

insert into autoevaluaciones_procesos (empresa_id, sede_id, resolucion, creado_por, creado_en)
select empresa_id, sede_id, resolucion, (array_agg(usuario_id order by creado_en))[1], min(creado_en)
from autoevaluaciones group by empresa_id, sede_id, resolucion order by min(creado_en);

alter table autoevaluaciones disable trigger trg_autoevaluaciones_actualizado_en;
update autoevaluaciones a set proceso_id = p.id
from autoevaluaciones_procesos p
where (p.empresa_id, p.sede_id, p.resolucion) = (a.empresa_id, a.sede_id, a.resolucion);
alter table autoevaluaciones enable trigger trg_autoevaluaciones_actualizado_en;

alter table autoevaluaciones alter column proceso_id set not null;
-- Un servicio aparece una sola vez en cada proceso.
create unique index autoevaluaciones_proceso_res3100_unq on autoevaluaciones (proceso_id, servicio_res3100_id);
create unique index autoevaluaciones_proceso_res1732_unq on autoevaluaciones (proceso_id, servicio_res1732_id);
create unique index autoevaluaciones_proceso_iso9001_unq on autoevaluaciones (proceso_id, servicio_iso9001_id);

-- Criterios de las tres normas con las mismas columnas.
create view criterios_todos with (security_invoker = on) as
select 'res3100'::text as resolucion, c.id, c.numero, c.estandar, c.criterio, c.servicio_res3100_id as servicio_id,
  s.numeral = '11.1' as universal,
  case when c.item like c.numeral_servicio || '.%' then c.item
       else c.numeral_servicio || '.' || coalesce(c.item, c.numero::text) end as numeral
from criterios_res3100 c join servicios_res3100 s on s.id = c.servicio_res3100_id
union all
select 'res1732', c.id, c.numero, c.estandar, c.criterio, c.servicio_res1732_id, s.numeral = '5',
  case when c.item like c.numeral_servicio || '.%' then c.item
       else c.numeral_servicio || '.' || coalesce(c.item, c.numero::text) end
from criterios_res1732 c join servicios_res1732 s on s.id = c.servicio_res1732_id
union all
select 'iso9001', c.id, c.numero, c.estandar, c.criterio, c.servicio_iso9001_id, false,
  case when c.item like c.numeral_servicio || '.%' then c.item
       else c.numeral_servicio || '.' || coalesce(c.item, c.numero::text) end
from criterios_iso9001 c;

-- Respuestas sin repetir las de "Todos los servicios": una por proceso.
create view respuestas_consolidadas with (security_invoker = on) as
select distinct on (a.proceso_id, r.criterio_res3100_id, r.criterio_id, r.criterio_iso9001_id)
  r.id, a.proceso_id, a.empresa_id, a.sede_id, a.resolucion, r.respuesta
from autoevaluaciones_respuestas r join autoevaluaciones a on a.id = r.autoevaluacion_id
order by a.proceso_id, r.criterio_res3100_id, r.criterio_id, r.criterio_iso9001_id, r.id;

-- Asigna el proceso: el que envíe la app o, si no envía, el más reciente de
-- esa Empresa + Sede + Resolución (se crea si no existe).
create function asigna_proceso_autoevaluacion() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if (new.empresa_id, new.sede_id, new.resolucion) is distinct from (old.empresa_id, old.sede_id, old.resolucion)
       and new.proceso_id is not distinct from old.proceso_id then
      new.proceso_id := null;
    end if;
  end if;

  if new.proceso_id is null then
    perform pg_advisory_xact_lock(hashtext(format('proceso|%s|%s|%s', new.empresa_id, new.sede_id, new.resolucion)));
    select id into new.proceso_id from autoevaluaciones_procesos
    where empresa_id = new.empresa_id and sede_id = new.sede_id and resolucion = new.resolucion
    order by creado_en desc, codigo desc limit 1;
    if new.proceso_id is null then
      insert into autoevaluaciones_procesos (empresa_id, sede_id, resolucion, creado_por)
      values (new.empresa_id, new.sede_id, new.resolucion, new.usuario_id) returning id into new.proceso_id;
    end if;
  elsif not exists (
    select 1 from autoevaluaciones_procesos p where p.id = new.proceso_id
      and (p.empresa_id, p.sede_id, p.resolucion) = (new.empresa_id, new.sede_id, new.resolucion)
  ) then
    raise exception 'La autoevaluación elegida es de otra empresa, sede o resolución.';
  end if;
  return new;
end;
$$;
create trigger trg_autoevaluaciones_proceso
  before insert or update on autoevaluaciones
  for each row execute function asigna_proceso_autoevaluacion();

-- Inicia un proceso nuevo (ej. la autoevaluación del siguiente período).
create function crear_proceso_autoevaluacion(p_empresa bigint, p_sede bigint, p_resolucion text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.' using errcode = '42501'; end if;
  insert into autoevaluaciones_procesos (empresa_id, sede_id, resolucion, creado_por)
  values (p_empresa, p_sede, p_resolucion, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function crear_proceso_autoevaluacion(bigint, bigint, text) from public, anon;
grant execute on function crear_proceso_autoevaluacion(bigint, bigint, text) to authenticated;

-- El proceso tampoco lo cambia un usuario que no sea administrador (0025).
create or replace function protege_caracteristicas_autoevaluacion() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.empresa_id, new.sede_id, new.periodicidad_id, new.lugar, new.fecha, new.resolucion,
      new.servicio_res1732_id, new.servicio_res3100_id, new.servicio_iso9001_id,
      new.modalidad_filtro, new.complejidad_filtro, new.proceso_id)
     is distinct from
     (old.empresa_id, old.sede_id, old.periodicidad_id, old.lugar, old.fecha, old.resolucion,
      old.servicio_res1732_id, old.servicio_res3100_id, old.servicio_iso9001_id,
      old.modalidad_filtro, old.complejidad_filtro, old.proceso_id)
     -- auth.uid() nulo = mantenimiento desde el servidor (SQL/service role).
     and auth.uid() is not null
     and not is_admin()
  then
    raise exception 'Solo el administrador puede modificar las características de la auto-evaluación.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Auditoría: valor anterior y nuevo de cada respuesta modificada. Sin FK a
-- la auto-evaluación para que el rastro sobreviva si se elimina.
create table autoevaluaciones_respuestas_historial (
  id bigint generated always as identity primary key,
  proceso_id uuid not null,
  autoevaluacion_id uuid not null,
  resolucion text not null,
  criterio_id bigint not null,
  respuesta_anterior text,
  respuesta_nueva text,
  observacion_anterior text,
  observacion_nueva text,
  origen text not null check (origen in ('edicion', 'replica', 'unificacion', 'seguimiento')),
  usuario_id uuid references profiles(id),
  creado_en timestamptz not null default now()
);
create index on autoevaluaciones_respuestas_historial (proceso_id, id);
alter table autoevaluaciones_respuestas_historial enable row level security;
create policy "historial respuestas lectura autenticados" on autoevaluaciones_respuestas_historial
  for select using (auth.role() = 'authenticated');

create function audita_respuesta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into autoevaluaciones_respuestas_historial (proceso_id, autoevaluacion_id, resolucion, criterio_id,
    respuesta_anterior, respuesta_nueva, observacion_anterior, observacion_nueva, origen, usuario_id)
  select a.proceso_id, a.id, a.resolucion, coalesce(new.criterio_res3100_id, new.criterio_id, new.criterio_iso9001_id),
    old.respuesta, new.respuesta, old.observacion, new.observacion,
    coalesce(nullif(current_setting('app.origen_cambio', true), ''),
             case when pg_trigger_depth() > 1 then 'replica' else 'edicion' end),
    auth.uid()
  from autoevaluaciones a where a.id = new.autoevaluacion_id;
  return null;
end;
$$;
create trigger trg_respuestas_auditoria
  after update on autoevaluaciones_respuestas
  for each row when ((old.respuesta, coalesce(old.observacion, '')) is distinct from (new.respuesta, coalesce(new.observacion, '')))
  execute function audita_respuesta();

-- Replica las respuestas de "Todos los servicios" a los demás servicios del
-- proceso, también a los finalizados (decisión del cliente). Solo escribe
-- donde hay diferencia, y por eso la cadena de triggers se detiene sola. No
-- replica borrados: eliminar un servicio no debe vaciar a los demás.
create function replica_respuesta_universal() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_proceso uuid;
begin
  if new.criterio_res3100_id is not null then
    if not exists (select 1 from criterios_res3100 c join servicios_res3100 s on s.id = c.servicio_res3100_id
                   where c.id = new.criterio_res3100_id and s.numeral = '11.1') then return null; end if;
    select proceso_id into v_proceso from autoevaluaciones where id = new.autoevaluacion_id;
    insert into autoevaluaciones_respuestas as r (autoevaluacion_id, criterio_res3100_id, respuesta, observacion)
    select a.id, new.criterio_res3100_id, new.respuesta, new.observacion
    from autoevaluaciones a where a.proceso_id = v_proceso and a.id <> new.autoevaluacion_id order by a.id
    on conflict (autoevaluacion_id, criterio_res3100_id) do update
      set respuesta = excluded.respuesta, observacion = excluded.observacion
      where (r.respuesta, coalesce(r.observacion, '')) is distinct from (excluded.respuesta, coalesce(excluded.observacion, ''));
  elsif new.criterio_id is not null then
    if not exists (select 1 from criterios_res1732 c join servicios_res1732 s on s.id = c.servicio_res1732_id
                   where c.id = new.criterio_id and s.numeral = '5') then return null; end if;
    select proceso_id into v_proceso from autoevaluaciones where id = new.autoevaluacion_id;
    insert into autoevaluaciones_respuestas as r (autoevaluacion_id, criterio_id, respuesta, observacion)
    select a.id, new.criterio_id, new.respuesta, new.observacion
    from autoevaluaciones a where a.proceso_id = v_proceso and a.id <> new.autoevaluacion_id order by a.id
    on conflict (autoevaluacion_id, criterio_id) do update
      set respuesta = excluded.respuesta, observacion = excluded.observacion
      where (r.respuesta, coalesce(r.observacion, '')) is distinct from (excluded.respuesta, coalesce(excluded.observacion, ''));
  end if;
  return null;
end;
$$;
create trigger trg_respuestas_replica_universal
  after insert or update of respuesta, observacion on autoevaluaciones_respuestas
  for each row execute function replica_respuesta_universal();

-- Un servicio que entra al proceso recibe las respuestas de "Todos los
-- servicios" que ya existan.
create function hereda_respuestas_universales() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.proceso_id is not distinct from old.proceso_id then return null; end if;
  end if;
  if new.resolucion = 'res3100' then
    insert into autoevaluaciones_respuestas as r (autoevaluacion_id, criterio_res3100_id, respuesta, observacion)
    select distinct on (o.criterio_res3100_id) new.id, o.criterio_res3100_id, o.respuesta, o.observacion
    from autoevaluaciones a
    join autoevaluaciones_respuestas o on o.autoevaluacion_id = a.id
    join criterios_res3100 c on c.id = o.criterio_res3100_id
    join servicios_res3100 s on s.id = c.servicio_res3100_id and s.numeral = '11.1'
    where a.proceso_id = new.proceso_id and a.id <> new.id
    order by o.criterio_res3100_id, o.id
    on conflict (autoevaluacion_id, criterio_res3100_id) do update
      set respuesta = excluded.respuesta, observacion = excluded.observacion;
  elsif new.resolucion = 'res1732' then
    insert into autoevaluaciones_respuestas as r (autoevaluacion_id, criterio_id, respuesta, observacion)
    select distinct on (o.criterio_id) new.id, o.criterio_id, o.respuesta, o.observacion
    from autoevaluaciones a
    join autoevaluaciones_respuestas o on o.autoevaluacion_id = a.id
    join criterios_res1732 c on c.id = o.criterio_id
    join servicios_res1732 s on s.id = c.servicio_res1732_id and s.numeral = '5'
    where a.proceso_id = new.proceso_id and a.id <> new.id
    order by o.criterio_id, o.id
    on conflict (autoevaluacion_id, criterio_id) do update
      set respuesta = excluded.respuesta, observacion = excluded.observacion;
  end if;
  return null;
end;
$$;
create trigger trg_autoevaluaciones_hereda_universales
  after insert or update on autoevaluaciones
  for each row execute function hereda_respuestas_universales();

revoke execute on function asigna_proceso_autoevaluacion(), audita_respuesta(), replica_respuesta_universal(),
  hereda_respuestas_universales() from public, anon, authenticated;

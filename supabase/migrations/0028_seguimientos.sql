-- Seguimiento de hallazgos "No cumple" (pedido 2026-12-29). Un caso por
-- criterio y proceso; cada registro anota fecha, hora, descripción y avance
-- (0 a 100, de 10 en 10). Al 100% el caso se cierra y la respuesta pasa a
-- "Cumple" (decisión del cliente). Los de "Todos los servicios" son un solo
-- caso para todo el proceso.
create table seguimientos (
  id uuid primary key default gen_random_uuid(),
  proceso_id uuid not null references autoevaluaciones_procesos(id) on delete cascade,
  -- null = criterio de "Todos los servicios".
  autoevaluacion_id uuid references autoevaluaciones(id) on delete cascade,
  criterio_id bigint not null,
  -- Copia del hallazgo al abrir el caso: el catálogo y la observación pueden
  -- cambiar después.
  orden integer not null,
  numeral text not null,
  estandar text not null,
  pregunta text not null,
  hallazgo text,
  avance smallint not null default 0 check (avance between 0 and 100 and avance % 10 = 0),
  creado_por uuid references profiles(id),
  creado_en timestamptz not null default now(),
  cerrado_en timestamptz
);
create unique index seguimientos_abierto_unq on seguimientos (proceso_id, criterio_id) where avance < 100;
create index on seguimientos (autoevaluacion_id);

create table seguimientos_registros (
  id bigint generated always as identity primary key,
  seguimiento_id uuid not null references seguimientos(id) on delete cascade,
  fecha date not null,
  hora time not null,
  descripcion text not null check (btrim(descripcion) <> ''),
  avance smallint not null check (avance between 0 and 100 and avance % 10 = 0),
  usuario_id uuid references profiles(id),
  creado_en timestamptz not null default now()
);
create index on seguimientos_registros (seguimiento_id);

create table seguimientos_evidencias (
  id bigint generated always as identity primary key,
  registro_id bigint not null references seguimientos_registros(id) on delete cascade,
  nombre_archivo text not null,
  ruta text not null,
  tamano_bytes bigint,
  subido_por uuid default auth.uid() references profiles(id),
  subido_en timestamptz not null default now()
);
create index on seguimientos_evidencias (registro_id);

alter table seguimientos enable row level security;
alter table seguimientos_registros enable row level security;
alter table seguimientos_evidencias enable row level security;
-- Casos y registros solo se escriben con registrar_seguimiento(): no se
-- editan ni se borran, para conservar la trazabilidad.
create policy "seguimientos lectura autenticados" on seguimientos
  for select using (auth.role() = 'authenticated');
create policy "seguimientos_registros lectura autenticados" on seguimientos_registros
  for select using (auth.role() = 'authenticated');
create policy "seguimientos_evidencias lectura autenticados" on seguimientos_evidencias
  for select using (auth.role() = 'authenticated');
create policy "seguimientos_evidencias carga autenticados" on seguimientos_evidencias
  for insert with check (auth.role() = 'authenticated' and subido_por = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit)
values ('seguimientos-evidencias', 'seguimientos-evidencias', false, 20971520)
on conflict (id) do nothing;
create policy "seguimientos_evidencias lectura archivos" on storage.objects
  for select using (bucket_id = 'seguimientos-evidencias' and auth.role() = 'authenticated');
create policy "seguimientos_evidencias carga archivos" on storage.objects
  for insert with check (bucket_id = 'seguimientos-evidencias' and auth.role() = 'authenticated');

create function registrar_seguimiento(
  p_autoevaluacion uuid, p_criterio bigint, p_fecha date, p_hora time, p_descripcion text, p_avance integer
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_ae autoevaluaciones;
  v_c criterios_todos;
  v_s seguimientos;
  v_resp autoevaluaciones_respuestas;
  v_registro bigint;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.' using errcode = '42501'; end if;
  if p_fecha is null or p_hora is null then raise exception 'La fecha y la hora son obligatorias.'; end if;
  if btrim(coalesce(p_descripcion, '')) = '' then raise exception 'La descripción del seguimiento es obligatoria.'; end if;
  if p_avance is null or p_avance not between 0 and 100 or p_avance % 10 <> 0 then
    raise exception 'El avance debe ir de 0 a 100, de 10 en 10.';
  end if;

  select * into v_ae from autoevaluaciones where id = p_autoevaluacion;
  if not found then raise exception 'La auto-evaluación no existe.'; end if;
  select * into v_c from criterios_todos where resolucion = v_ae.resolucion and id = p_criterio;
  if not found then raise exception 'La pregunta no existe.'; end if;

  perform pg_advisory_xact_lock(hashtext(format('seguimiento|%s|%s', v_ae.proceso_id, p_criterio)));
  select * into v_s from seguimientos where proceso_id = v_ae.proceso_id and criterio_id = p_criterio and avance < 100;
  if not found then
    select * into v_resp from autoevaluaciones_respuestas
    where autoevaluacion_id = v_ae.id and coalesce(criterio_res3100_id, criterio_id, criterio_iso9001_id) = p_criterio;
    if v_resp.respuesta is distinct from 'no_cumple' then
      raise exception 'Esta pregunta ya no está en "No cumple". Actualiza la página.';
    end if;
    insert into seguimientos (proceso_id, autoevaluacion_id, criterio_id, orden, numeral, estandar, pregunta, hallazgo, creado_por)
    values (v_ae.proceso_id, case when v_c.universal then null else v_ae.id end, p_criterio, v_c.numero, v_c.numeral,
      v_c.estandar, v_c.criterio, nullif(btrim(v_resp.observacion), ''), auth.uid())
    returning * into v_s;
  end if;
  if p_avance < v_s.avance then
    raise exception 'El avance no puede bajar: el caso ya va en % %%.', v_s.avance;
  end if;

  insert into seguimientos_registros (seguimiento_id, fecha, hora, descripcion, avance, usuario_id)
  values (v_s.id, p_fecha, p_hora, btrim(p_descripcion), p_avance, auth.uid())
  returning id into v_registro;
  update seguimientos set avance = p_avance, cerrado_en = case when p_avance = 100 then now() end where id = v_s.id;

  if p_avance = 100 then
    perform set_config('app.origen_cambio', 'seguimiento', true);
    update autoevaluaciones_respuestas set respuesta = 'cumple'
    where autoevaluacion_id = v_ae.id and respuesta = 'no_cumple'
      and coalesce(criterio_res3100_id, criterio_id, criterio_iso9001_id) = p_criterio;
    perform set_config('app.origen_cambio', '', true);
  end if;
  return v_registro;
end;
$$;
revoke execute on function registrar_seguimiento(uuid, bigint, date, time, text, integer) from public, anon;
grant execute on function registrar_seguimiento(uuid, bigint, date, time, text, integer) to authenticated;

-- Lo que muestra la pantalla: los "No cumple" actuales sin caso abierto y
-- todos los casos (abiertos y cerrados).
create view hallazgos_seguimiento with (security_invoker = on) as
with no_cumple as (
  select distinct on (a.proceso_id, c.id)
    a.proceso_id, case when c.universal then null else a.id end as autoevaluacion_id, c.id as criterio_id,
    c.numero as orden, c.numeral, c.estandar, c.criterio as pregunta, nullif(btrim(r.observacion), '') as hallazgo
  from autoevaluaciones_respuestas r
  join autoevaluaciones a on a.id = r.autoevaluacion_id
  join criterios_todos c on c.resolucion = a.resolucion
    and c.id = coalesce(r.criterio_res3100_id, r.criterio_id, r.criterio_iso9001_id)
  where r.respuesta = 'no_cumple'
  order by a.proceso_id, c.id, r.id
)
select n.proceso_id, n.autoevaluacion_id, n.criterio_id, n.orden, n.numeral, n.estandar, n.pregunta, n.hallazgo,
  null::uuid as seguimiento_id, 0::smallint as avance, null::timestamptz as creado_en, null::timestamptz as cerrado_en
from no_cumple n
where not exists (select 1 from seguimientos s
  where s.proceso_id = n.proceso_id and s.criterio_id = n.criterio_id and s.avance < 100)
union all
select s.proceso_id, s.autoevaluacion_id, s.criterio_id, s.orden, s.numeral, s.estandar, s.pregunta, s.hallazgo,
  s.id, s.avance, s.creado_en, s.cerrado_en
from seguimientos s;

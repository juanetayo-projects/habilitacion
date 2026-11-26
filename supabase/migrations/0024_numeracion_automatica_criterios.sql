-- Numeración automática del catálogo de criterios (Res. 1732, Res. 3100, ISO 9001)
--
-- Al crear un criterio desde Catálogos el No. (numero) ya no se digita: se
-- calcula a partir del Servicio y del Ítem, y los criterios siguientes se
-- corren un lugar. Al cambiar el Ítem o el Servicio de un criterio, este se
-- reubica; al eliminarlo, los siguientes bajan un lugar. La numeración queda
-- siempre continua (1, 2, 3…).
--
-- Regla de posición:
--   * Se ubica dentro de su numeral de servicio (p. ej. 11.4.8), después del
--     último criterio cuyo ítem sea menor o igual (21.2 va después de 21.1).
--   * Si es el ítem más bajo, va antes del primero de ese numeral.
--   * Si el ítem no es numérico, va al final de su numeral.
--   * En el grupo universal (Res. 3100 "Todo los servicios", 11.1.x) el
--     numeral se toma del Estándar elegido (11.1.1 Talento humano, etc.).
--   * Si el servicio aún no tiene criterios, va al final del catálogo.
--
-- Las funciones son SECURITY INVOKER: la RLS de cada tabla sigue aplicando
-- (sólo administradores escriben en los catálogos).

create or replace function _catalogo_col_servicio(p_tabla text) returns text
language sql immutable as $$
  select case p_tabla
    when 'criterios_res1732' then 'servicio_res1732_id'
    when 'criterios_res3100' then 'servicio_res3100_id'
    when 'criterios_iso9001' then 'servicio_iso9001_id'
  end
$$;

create or replace function _catalogo_item_clave(p_item text) returns int[]
language sql immutable as $$
  select case when btrim(coalesce(p_item, '')) ~ '^\d+(\.\d+)*\.?$'
    then string_to_array(rtrim(btrim(p_item), '.'), '.')::int[] end
$$;

-- Calcula la posición. p_old = No. actual del criterio que se reubica (se
-- trata como si ya no estuviera); null al crear uno nuevo.
create or replace function _catalogo_posicion(
  p_tabla text, p_servicio_id bigint, p_numeral text, p_estandar text, p_item text,
  p_excluir_id bigint default null, p_old int default null,
  out numero int, out numeral_servicio text, out anterior_id bigint)
language plpgsql as $$
declare
  v_col text := _catalogo_col_servicio(p_tabla);
  v_clave int[] := _catalogo_item_clave(p_item);
  v_vn text := format('(t.numero - case when %s is not null and t.numero > %s then 1 else 0 end)',
                      coalesce(p_old::text, 'null'), coalesce(p_old::text, 'null'));
  v_ex text := format('t.id is distinct from %s', coalesce(p_excluir_id::text, 'null'));
  v_n int; v_cnt int;
begin
  if v_col is null then raise exception 'Tabla de criterios no permitida: %', p_tabla; end if;

  -- 1. Numeral de servicio destino
  execute format('select count(*) from %I t where %I = $1 and t.numeral_servicio = $2 and %s', p_tabla, v_col, v_ex)
    into v_cnt using p_servicio_id, p_numeral;
  if p_numeral is not null and v_cnt > 0 then
    numeral_servicio := p_numeral;
  else
    execute format('select min(t.numeral_servicio), count(distinct t.numeral_servicio) from %I t where %I = $1 and t.estandar = $2 and %s',
                   p_tabla, v_col, v_ex)
      into numeral_servicio, v_cnt using p_servicio_id, p_estandar;
    if v_cnt <> 1 then numeral_servicio := p_numeral; end if;
  end if;

  -- 2. Posición dentro del numeral
  if v_clave is not null then
    execute format('select %s, t.id from %I t where t.numeral_servicio = $1 and %s
                      and _catalogo_item_clave(t.item) <= $2 order by t.numero desc limit 1', v_vn, p_tabla, v_ex)
      into v_n, anterior_id using numeral_servicio, v_clave;
    if v_n is not null then numero := v_n + 1; return; end if;
    execute format('select min(%s) from %I t where t.numeral_servicio = $1 and %s', v_vn, p_tabla, v_ex)
      into v_n using numeral_servicio;
    if v_n is not null then
      numero := v_n;
      execute format('select t.id from %I t where %s = $1 - 1 and %s', p_tabla, v_vn, v_ex) into anterior_id using v_n;
      return;
    end if;
  else
    execute format('select %s, t.id from %I t where t.numeral_servicio = $1 and %s order by t.numero desc limit 1', v_vn, p_tabla, v_ex)
      into v_n, anterior_id using numeral_servicio;
    if v_n is not null then numero := v_n + 1; return; end if;
  end if;

  -- 3. Servicio sin criterios: al final del catálogo
  execute format('select %s, t.id from %I t where %s order by t.numero desc limit 1', v_vn, p_tabla, v_ex) into v_n, anterior_id;
  numero := coalesce(v_n, 0) + 1;
end $$;

-- Vista previa para el formulario: "Se insertará como No. X, después de …"
create or replace function catalogo_posicion_criterio(
  p_tabla text, p_servicio_id bigint, p_numeral text, p_estandar text, p_item text, p_id bigint default null)
returns jsonb language plpgsql stable as $$
declare v_old int; r record; a jsonb;
begin
  if p_id is not null then
    execute format('select numero from %I where id = $1', p_tabla) into v_old using p_id;
  end if;
  select * into r from _catalogo_posicion(p_tabla, p_servicio_id, p_numeral, p_estandar, p_item, p_id, v_old);
  if r.anterior_id is not null then
    execute format('select jsonb_build_object(''item'', item, ''criterio'', criterio, ''numeral_servicio'', numeral_servicio) from %I where id = $1', p_tabla)
      into a using r.anterior_id;
  end if;
  return jsonb_build_object('numero', r.numero, 'numeral_servicio', r.numeral_servicio, 'anterior', a);
end $$;

-- Crea un criterio en su posición y corre los siguientes. p_datos trae las
-- columnas de la tabla (sin id ni numero). Devuelve {id, numero}.
create or replace function catalogo_insertar_criterio(p_tabla text, p_datos jsonb)
returns jsonb language plpgsql as $$
declare
  v_col text := _catalogo_col_servicio(p_tabla);
  r record; v_datos jsonb; v_cols text; v_id bigint;
begin
  if v_col is null then raise exception 'Tabla de criterios no permitida: %', p_tabla; end if;
  execute format('lock table %I in share row exclusive mode', p_tabla);
  select * into r from _catalogo_posicion(p_tabla, (p_datos->>v_col)::bigint, p_datos->>'numeral_servicio',
                                          p_datos->>'estandar', p_datos->>'item');
  v_datos := (p_datos - 'id') || jsonb_build_object('numero', r.numero)
             || case when r.numeral_servicio is not null then jsonb_build_object('numeral_servicio', r.numeral_servicio) else '{}' end;
  execute format('update %I set numero = numero + 1 where numero >= $1', p_tabla) using r.numero;
  select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(v_datos) k;
  execute format('insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1) returning id',
                 p_tabla, v_cols, v_cols, p_tabla) into v_id using v_datos;
  return jsonb_build_object('id', v_id, 'numero', r.numero);
end $$;

-- Reubica un criterio ya guardado (tras cambiarle Ítem, Servicio o Estándar).
create or replace function catalogo_reubicar_criterio(p_tabla text, p_id bigint)
returns int language plpgsql as $$
declare
  v_col text := _catalogo_col_servicio(p_tabla);
  c record; r record;
begin
  if v_col is null then raise exception 'Tabla de criterios no permitida: %', p_tabla; end if;
  execute format('lock table %I in share row exclusive mode', p_tabla);
  execute format('select numero, %I as servicio_id, numeral_servicio, estandar, item from %I where id = $1', v_col, p_tabla)
    into c using p_id;
  if c is null then raise exception 'Criterio % no existe', p_id; end if;
  select * into r from _catalogo_posicion(p_tabla, c.servicio_id, c.numeral_servicio, c.estandar, c.item, p_id, c.numero);
  if r.numeral_servicio is distinct from c.numeral_servicio and r.numeral_servicio is not null then
    execute format('update %I set numeral_servicio = $2 where id = $1', p_tabla) using p_id, r.numeral_servicio;
  end if;
  if r.numero = c.numero then return c.numero; end if;
  -- Sacarlo de la secuencia, cerrar el hueco, abrir espacio y ubicarlo.
  execute format('update %I set numero = -1 where id = $1', p_tabla) using p_id;
  execute format('update %I set numero = numero - 1 where numero > $1', p_tabla) using c.numero;
  execute format('update %I set numero = numero + 1 where numero >= $1', p_tabla) using r.numero;
  execute format('update %I set numero = $2 where id = $1', p_tabla) using p_id, r.numero;
  return r.numero;
end $$;

-- Elimina un criterio y corre hacia abajo los siguientes.
create or replace function catalogo_eliminar_criterio(p_tabla text, p_id bigint)
returns void language plpgsql as $$
declare v_old int; v_n int;
begin
  if _catalogo_col_servicio(p_tabla) is null then raise exception 'Tabla de criterios no permitida: %', p_tabla; end if;
  execute format('lock table %I in share row exclusive mode', p_tabla);
  execute format('delete from %I where id = $1 returning numero', p_tabla) into v_old using p_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'No se eliminó el criterio % (no existe o no tienes permiso)', p_id; end if;
  execute format('update %I set numero = numero - 1 where numero > $1', p_tabla) using v_old;
end $$;

revoke all on function _catalogo_posicion(text, bigint, text, text, text, bigint, int) from public, anon;
revoke all on function catalogo_posicion_criterio(text, bigint, text, text, text, bigint) from public, anon;
revoke all on function catalogo_insertar_criterio(text, jsonb) from public, anon;
revoke all on function catalogo_reubicar_criterio(text, bigint) from public, anon;
revoke all on function catalogo_eliminar_criterio(text, bigint) from public, anon;
grant execute on function _catalogo_posicion(text, bigint, text, text, text, bigint, int) to authenticated;
grant execute on function catalogo_posicion_criterio(text, bigint, text, text, text, bigint) to authenticated;
grant execute on function catalogo_insertar_criterio(text, jsonb) to authenticated;
grant execute on function catalogo_reubicar_criterio(text, bigint) to authenticated;
grant execute on function catalogo_eliminar_criterio(text, bigint) to authenticated;

-- Pedido 2026-12-15: solo el administrador puede modificar las
-- características de una auto-evaluación ya creada (los campos que se
-- diligencian al crear el registro). Los demás roles siguen pudiendo crear,
-- responder, finalizar y habilitar, por eso se valida por columna con un
-- trigger y no con la política RLS de update, que aplica a la fila entera.
create or replace function protege_caracteristicas_autoevaluacion() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.empresa_id, new.sede_id, new.periodicidad_id, new.lugar, new.fecha, new.resolucion,
      new.servicio_res1732_id, new.servicio_res3100_id, new.servicio_iso9001_id,
      new.modalidad_filtro, new.complejidad_filtro)
     is distinct from
     (old.empresa_id, old.sede_id, old.periodicidad_id, old.lugar, old.fecha, old.resolucion,
      old.servicio_res1732_id, old.servicio_res3100_id, old.servicio_iso9001_id,
      old.modalidad_filtro, old.complejidad_filtro)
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

drop trigger if exists trg_autoevaluaciones_caracteristicas_admin on autoevaluaciones;
create trigger trg_autoevaluaciones_caracteristicas_admin
  before update on autoevaluaciones
  for each row execute function protege_caracteristicas_autoevaluacion();

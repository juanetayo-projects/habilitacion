-- Unificación inicial del 11.1 en la sede Urgencias (decisión del cliente
-- 2026-12-29): prevalecen las respuestas del servicio Urgencias, la única
-- auto-evaluación completa. Lo reemplazado queda en
-- autoevaluaciones_respuestas_historial con origen 'unificacion'.
do $$
begin
perform set_config('app.origen_cambio', 'unificacion', true);

insert into autoevaluaciones_respuestas as r (autoevaluacion_id, criterio_res3100_id, respuesta, observacion)
select destino.id, o.criterio_res3100_id, o.respuesta, o.observacion
from autoevaluaciones origen
join autoevaluaciones destino on destino.proceso_id = origen.proceso_id and destino.id <> origen.id
join autoevaluaciones_respuestas o on o.autoevaluacion_id = origen.id
join criterios_res3100 c on c.id = o.criterio_res3100_id
join servicios_res3100 s on s.id = c.servicio_res3100_id and s.numeral = '11.1'
where origen.id = '2fcdd0e2-59b4-4d81-9487-c36f3f9d8876'
on conflict (autoevaluacion_id, criterio_res3100_id) do update
  set respuesta = excluded.respuesta, observacion = excluded.observacion
  where (r.respuesta, coalesce(r.observacion, '')) is distinct from (excluded.respuesta, coalesce(excluded.observacion, ''));

perform set_config('app.origen_cambio', '', true);
end;
$$;

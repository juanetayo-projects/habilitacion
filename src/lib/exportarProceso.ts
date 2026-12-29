import { supabase } from './supabase'
import { obtenerCriterios } from './criterios'
import { agruparEnBloques } from './bloques'
import type { Respuesta } from './calculos'
import {
  aBloquesExport,
  exportarAutoevaluacionExcel,
  type BloqueExport,
  type CambioExport,
  type RespuestaExport,
} from './exportarAutoevaluacion'
import { nombreSeguro } from './excel'
import { RESOLUCIONES, type ResolucionKey } from '../domain/resoluciones'

const ORIGEN_CAMBIO: Record<string, string> = {
  edicion: 'Edición',
  replica: 'Réplica de Todos los servicios',
  unificacion: 'Unificación inicial',
  seguimiento: 'Cierre de seguimiento',
}
const PAGINA = 1000

// Excel de toda la autoevaluación (pedido 2026-12-29): los criterios de
// "Todos los servicios" una sola vez y después los propios de cada servicio.
export async function exportarProcesoExcel(procesoId: string) {
  const { data: p, error } = await supabase
    .from('autoevaluaciones_procesos')
    .select('codigo, resolucion, empresa:empresas(nombre), sede:sedes(nombre)')
    .eq('id', procesoId)
    .single()
  if (error || !p) throw new Error('No se encontró la autoevaluación.')
  const proceso = p as unknown as {
    codigo: string
    resolucion: ResolucionKey
    empresa: { nombre: string } | null
    sede: { nombre: string } | null
  }
  const cfg = RESOLUCIONES[proceso.resolucion]

  const columnas: string = `id, fecha, estado, modalidad_filtro, complejidad_filtro, servicio_id:${cfg.columnaServicioId}, servicio:${cfg.tablaServicios}(nombre)`
  const { data: filas, error: errorServicios } = await supabase
    .from('autoevaluaciones')
    .select(columnas)
    .eq('proceso_id', procesoId)
    .order('creado_en')
  const servicios = (filas ?? []) as unknown as {
    id: string
    fecha: string
    estado: 'borrador' | 'finalizada'
    modalidad_filtro: string[] | null
    complejidad_filtro: string[] | null
    servicio_id: number
    servicio: { nombre: string } | null
  }[]
  if (errorServicios || servicios.length === 0) throw new Error('No se pudieron consultar los servicios.')

  const columnasResp: string = `criterio_id:${cfg.columnaCriterioRespuesta}, respuesta, observacion`
  const porServicio = await Promise.all(
    servicios.map(async (s) => {
      const [crit, resp] = await Promise.all([
        obtenerCriterios(proceso.resolucion, s.servicio_id, s.modalidad_filtro ?? [], s.complejidad_filtro ?? []),
        supabase.from('autoevaluaciones_respuestas').select(columnasResp).eq('autoevaluacion_id', s.id),
      ])
      if (crit.error || resp.error) throw new Error('No se pudieron consultar las preguntas y respuestas.')
      const respuestas: Record<number, RespuestaExport> = {}
      for (const r of resp.data as unknown as { criterio_id: number; respuesta: Respuesta; observacion: string | null }[])
        respuestas[r.criterio_id] = { respuesta: r.respuesta, observacion: r.observacion ?? '' }
      const bloques = agruparEnBloques(crit.criterios, proceso.resolucion, s.servicio?.nombre ?? '—')
      return {
        universales: aBloquesExport(bloques.filter((b) => b.clave === 'universal'), respuestas),
        // En ISO 9001 los bloques no llevan título; aquí se necesita para
        // distinguir los capítulos.
        propios: aBloquesExport(bloques.filter((b) => b.clave === 'propio'), respuestas).map((b) => ({
          ...b,
          titulo: b.titulo ?? s.servicio?.nombre ?? '—',
        })),
      }
    }),
  )
  const bloques: BloqueExport[] = [...porServicio[0].universales, ...porServicio.flatMap((s) => s.propios)]

  const nombreDe = new Map(servicios.map((s) => [s.id, s.servicio?.nombre ?? '—']))
  const fechas = servicios.map((s) => s.fecha).sort()
  const finalizados = servicios.filter((s) => s.estado === 'finalizada').length
  await exportarAutoevaluacionExcel({
    titulos: ['Auto-evaluación de habilitación', cfg.label, `${proceso.codigo} · Consolidado de ${servicios.length} servicios`],
    datos: [
      ['Autoevaluación', proceso.codigo],
      ['Empresa', proceso.empresa?.nombre ?? '—'],
      ['Sede', proceso.sede?.nombre ?? '—'],
      ['Fechas', fechas[0] === fechas[fechas.length - 1] ? fechas[0] : `${fechas[0]} a ${fechas[fechas.length - 1]}`],
      ['Servicios', servicios.map((s) => s.servicio?.nombre ?? '—').join('; ')],
      ['Estado', `${finalizados} de ${servicios.length} servicios finalizados`],
    ],
    bloques,
    cambios: await cargarCambios(procesoId, proceso.resolucion, nombreDe),
    nombreArchivo: `Autoevaluacion_${nombreSeguro(proceso.codigo)}_consolidado.xlsx`,
  })
}

// Historial de auditoría. Las réplicas se omiten: repiten, por cada servicio,
// el cambio que ya aparece como edición.
async function cargarCambios(procesoId: string, resolucion: ResolucionKey, nombreDe: Map<string, string>) {
  type Fila = {
    autoevaluacion_id: string
    criterio_id: number
    respuesta_anterior: Respuesta | null
    respuesta_nueva: Respuesta | null
    observacion_anterior: string | null
    observacion_nueva: string | null
    origen: string
    creado_en: string
    usuario: { nombre: string } | null
  }
  const filas: Fila[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabase
      .from('autoevaluaciones_respuestas_historial')
      .select(
        'autoevaluacion_id, criterio_id, respuesta_anterior, respuesta_nueva, observacion_anterior, observacion_nueva, origen, creado_en, usuario:profiles(nombre)',
      )
      .eq('proceso_id', procesoId)
      .neq('origen', 'replica')
      .order('id', { ascending: false })
      .range(desde, desde + PAGINA - 1)
    if (error) throw new Error('No se pudo consultar el historial de cambios.')
    filas.push(...(data as unknown as Fila[]))
    if (data.length < PAGINA) break
  }
  const numerales = new Map<number, string>()
  const ids = Array.from(new Set(filas.map((f) => f.criterio_id)))
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from('criterios_todos')
      .select('id, numeral')
      .eq('resolucion', resolucion)
      .in('id', ids.slice(i, i + 200))
    if (error) throw new Error('No se pudo consultar el historial de cambios.')
    for (const c of data as { id: number; numeral: string }[]) numerales.set(c.id, c.numeral)
  }
  return filas.map(
    (f): CambioExport => ({
      fecha: new Date(f.creado_en).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }),
      usuario: f.usuario?.nombre ?? 'Sistema',
      servicio: nombreDe.get(f.autoevaluacion_id) ?? 'Servicio eliminado',
      numeral: numerales.get(f.criterio_id) ?? '—',
      origen: ORIGEN_CAMBIO[f.origen] ?? f.origen,
      respuestaAnterior: f.respuesta_anterior,
      respuestaNueva: f.respuesta_nueva,
      observacionAnterior: f.observacion_anterior ?? '',
      observacionNueva: f.observacion_nueva ?? '',
    }),
  )
}

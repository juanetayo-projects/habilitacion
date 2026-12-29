import { supabase } from './supabase'
import { RESOLUCIONES, obtenerServicioUniversalId, type ResolucionKey } from '../domain/resoluciones'

export type Criterio = {
  id: number
  numero: number
  item: string | null
  criterio: string
  estandar: string
  complejidad: string
  modalidad: string | null
  // Numeral oficial del Servicio/Grupo en la Res.1732 (columna I del Excel,
  // ej. "5" para criterios universales, "6.2.17" para el propio de un
  // servicio) — es el número que se antepone al Item al mostrar el criterio.
  numeral_servicio: string
  // true = criterio del capítulo 5 "Todo los servicios" (se responde
  // siempre, sin importar el Servicio elegido); false = propio del
  // Servicio elegido en la pantalla inicial. Viene de qué consulta lo trajo
  // (buscarCriterios), no se infiere del numeral por robustez.
  esUniversal: boolean
}

// Construye un filtro `columna.in.(...)` para PostgREST citando cada valor
// entre comillas dobles — necesario porque valores reales de Complejidad
// traen comas (ej. "Baja, Mediana y Alta"), que .in.() interpreta como
// separador si no van citados.
function filtroIn(columna: string, valores: string[]) {
  const citados = valores.map((v) => `"${v.replace(/"/g, '\\"')}"`).join(',')
  return `${columna}.in.(${citados})`
}

// Criterios que aplican a una auto-evaluación. Lo comparten la pantalla de
// diligenciamiento y la opción Clonar para que ambas cuenten lo mismo.
export async function obtenerCriterios(res: ResolucionKey, servicioId: number, modalidad: string[], complejidad: string[]) {
  const cfg = RESOLUCIONES[res]
  const universalId = await obtenerServicioUniversalId(res)
  const columnas = 'id, numero, item, criterio, estandar, complejidad, modalidad, numeral_servicio'

  // Propios del servicio: el filtro de Modalidad/Complejidad aplica (ahora
  // multi-selección, punto 8), con "Todas"/"No aplica"/vacío como comodín
  // (confirmado con el cliente). Los valores se citan entre comillas
  // porque varios de Complejidad traen comas propias (ej. "Baja, Mediana
  // y Alta"), que romperían el separador de in.(...) sin comillas.
  let propios = supabase.from(cfg.tablaCriterios).select(columnas).eq(cfg.columnaServicioId, servicioId)
  if (modalidad.length > 0) {
    // "Todas" y "No aplica" son comodín: el criterio aplica a cualquier modalidad.
    propios = propios.or(`${filtroIn('modalidad', [...modalidad, 'Todas', 'No aplica'])},modalidad.is.null`)
  }
  if (complejidad.length > 0) {
    propios = propios.or(`${filtroIn('complejidad', complejidad)},complejidad.eq.Todas,complejidad.eq.No aplica`)
  }

  // Universales ("Todo los servicios"): se incluyen SIEMPRE completos,
  // sin filtrar por Modalidad/Complejidad (confirmado con el cliente).
  const universales = universalId
    ? supabase.from(cfg.tablaCriterios).select(columnas).eq(cfg.columnaServicioId, universalId)
    : null

  const [{ data: dataPropios, error: errorPropios }, universalesResp] = await Promise.all([
    propios,
    universales ?? Promise.resolve({ data: [] as Criterio[] }),
  ])
  const { data: dataUniv, error: errorUniv } = universalesResp as { data: Criterio[] | null; error?: unknown }
  const dataUniversales = dataUniv ?? []
  const faltaUniversal = RESOLUCIONES[res].tieneUniversal !== false && !universalId

  const todos = [
    ...(dataPropios ?? []).map((c) => ({ ...c, esUniversal: false })),
    ...dataUniversales.map((c) => ({ ...c, esUniversal: true })),
  ].sort((a, b) => a.numero - b.numero)
  return { criterios: todos as Criterio[], error: !!errorPropios || !!errorUniv || faltaUniversal }
}

// Si el Item ya trae el Numeral Servicio como prefijo (caso ISO 9001, ej.
// "8.2.1 a)"), no se repite (evitar "8.8.2.1 a)").
export function numeroMostrado(c: Criterio) {
  return c.item && c.item.startsWith(`${c.numeral_servicio}.`) ? c.item : `${c.numeral_servicio}.${c.item ?? c.numero}`
}

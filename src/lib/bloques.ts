import { RESOLUCIONES, type ResolucionKey } from '../domain/resoluciones'
import type { Criterio } from './criterios'

export type GrupoEstandar = { clave: string; numero: string; estandar: string; items: Criterio[] }
export type Bloque = {
  clave: 'universal' | 'propio'
  numeral: string
  // null = sin encabezado de bloque (ISO 9001 no tiene criterios universales).
  titulo: string | null
  total: number
  grupos: GrupoEstandar[]
}

// Organiza los criterios como la tabla de contenido de la norma (pedido
// 2026-12-29): primero los aplicables a todos los servicios (11.1 en Res.
// 3100, Cap. 5 en Res. 1732) y después los propios del servicio, cada bloque
// con sus Estándares. La clave del grupo incluye el bloque porque el mismo
// Estándar aparece en ambos.
export function agruparEnBloques(criterios: Criterio[], resolucion: ResolucionKey, servicio: string): Bloque[] {
  const cfg = RESOLUCIONES[resolucion]
  const bloques: Bloque[] = []
  for (const clave of ['universal', 'propio'] as const) {
    const items = criterios.filter((c) => c.esUniversal === (clave === 'universal'))
    if (items.length === 0) continue
    const numeral = clave === 'universal' ? cfg.numeralUniversal : items[0].numeral_servicio
    const porEstandar = new Map<string, Criterio[]>()
    for (const c of items) {
      const grupo = porEstandar.get(c.estandar)
      if (grupo) grupo.push(c)
      else porEstandar.set(c.estandar, [c])
    }
    bloques.push({
      clave,
      numeral,
      titulo: cfg.tieneUniversal === false ? null : clave === 'universal' ? 'Aplicables a todos los servicios' : servicio,
      total: items.length,
      grupos: Array.from(porEstandar, ([estandar, delEstandar], i) => {
        // Res. 3100 numera los Estándares del 11.1 (11.1.1 … 11.1.7); donde
        // la norma no da un numeral propio se usa el consecutivo.
        const sub = delEstandar[0].numeral_servicio
        const numero = clave === 'universal' && sub.startsWith(`${numeral}.`) ? sub : String(i + 1)
        return { clave: `${clave}|${estandar}`, numero, estandar, items: delEstandar }
      }),
    })
  }
  return bloques
}

export type Respuesta = 'cumple' | 'no_cumple' | 'no_aplica'

export type Avance = {
  total: number
  diligenciados: number
  pendientes: number
  cumple: number
  noCumple: number
  noAplica: number
  pctCumple: number
  pctNoCumple: number
}

// % Cumple = Cumple / (Total de preguntas - No Aplica). Los "No Aplica" no
// cuentan en el porcentaje (pedido 2026-12-29); las pendientes sí, así que el
// resultado solo es definitivo con todo diligenciado.
export function calcularAvance(totalCriterios: number, respuestas: Record<number, Respuesta>): Avance {
  const valores = Object.values(respuestas)
  const cumple = valores.filter((r) => r === 'cumple').length
  const noCumple = valores.filter((r) => r === 'no_cumple').length
  const noAplica = valores.filter((r) => r === 'no_aplica').length
  const diligenciados = cumple + noCumple + noAplica
  const total = totalCriterios
  const aplicables = total - noAplica
  const pct = (n: number) => (aplicables > 0 ? Math.round((n / aplicables) * 100) : 0)
  return {
    total,
    diligenciados,
    pendientes: total - diligenciados,
    cumple,
    noCumple,
    noAplica,
    pctCumple: pct(cumple),
    pctNoCumple: pct(noCumple),
  }
}

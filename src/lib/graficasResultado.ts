// Gráficos del Excel de la auto-evaluación, dibujados en un canvas y
// embebidos como imagen (ExcelJS no genera gráficos nativos de Excel).
export const COLOR_CUMPLE = '#059669'
export const COLOR_NO_CUMPLE = '#dc2626'
export const COLOR_PENDIENTE = '#cbd5e1'
const FUENTE = '"Segoe UI", Arial, sans-serif'
const ESCALA = 3

export type Imagen = { base64: string; width: number; height: number }
export type FilaGrafica =
  | { tipo: 'bloque'; texto: string }
  | { tipo: 'estandar'; texto: string; color: string; cumple: number; noCumple: number; aplicables: number }

function lienzo(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width * ESCALA
  canvas.height = height * ESCALA
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('El navegador no permite dibujar los gráficos.')
  ctx.scale(ESCALA, ESCALA)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.textBaseline = 'middle'
  return { ctx, imagen: (): Imagen => ({ base64: canvas.toDataURL('image/png'), width, height }) }
}

// Mismo anillo de la pantalla: Cumple y No Cumple sobre lo que aplica.
export function anilloResultado(cumple: number, noCumple: number, aplicables: number): Imagen {
  const lado = 190
  const { ctx, imagen } = lienzo(lado, lado)
  const centro = lado / 2
  const arco = (desde: number, hasta: number, color: string) => {
    ctx.beginPath()
    ctx.arc(centro, centro, 74, -Math.PI / 2 + desde * 2 * Math.PI, -Math.PI / 2 + hasta * 2 * Math.PI)
    ctx.strokeStyle = color
    ctx.lineWidth = 26
    ctx.stroke()
  }
  arco(0, 1, COLOR_PENDIENTE)
  if (aplicables > 0) {
    const c = cumple / aplicables
    if (cumple > 0) arco(0, c, COLOR_CUMPLE)
    if (noCumple > 0) arco(c, c + noCumple / aplicables, COLOR_NO_CUMPLE)
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = '#0D2D6B'
  ctx.font = `700 32px ${FUENTE}`
  ctx.fillText(aplicables > 0 ? `${Math.round((cumple / aplicables) * 100)}%` : 'N/A', centro, centro - 6)
  ctx.fillStyle = '#64748b'
  ctx.font = `400 12px ${FUENTE}`
  ctx.fillText('Cumple', centro, centro + 19)
  return imagen()
}

function recortar(ctx: CanvasRenderingContext2D, texto: string, ancho: number) {
  if (ctx.measureText(texto).width <= ancho) return texto
  let t = texto
  while (t.length > 1 && ctx.measureText(`${t}…`).width > ancho) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

export function barrasPorEstandar(filas: FilaGrafica[]): Imagen {
  const ancho = 1030
  const altoFila = 27
  const inicio = 330
  const largo = ancho - inicio - 20
  const { ctx, imagen } = lienzo(ancho, 40 + filas.length * altoFila)

  let x = inicio
  ctx.font = `400 12px ${FUENTE}`
  for (const [texto, color] of [
    ['Cumple', COLOR_CUMPLE],
    ['No Cumple', COLOR_NO_CUMPLE],
    ['Pendiente', COLOR_PENDIENTE],
  ]) {
    ctx.fillStyle = color
    ctx.fillRect(x, 11, 12, 12)
    ctx.fillStyle = '#334155'
    ctx.fillText(texto, x + 18, 18)
    x += ctx.measureText(texto).width + 42
  }

  filas.forEach((f, i) => {
    const y = 34 + i * altoFila
    const medio = y + altoFila / 2
    ctx.textAlign = 'left'
    if (f.tipo === 'bloque') {
      ctx.fillStyle = '#0D2D6B'
      ctx.font = `700 13px ${FUENTE}`
      ctx.fillText(recortar(ctx, f.texto, ancho - 20), 6, medio)
      return
    }
    ctx.fillStyle = f.color
    ctx.fillRect(6, y + 5, 4, altoFila - 10)
    ctx.fillStyle = '#334155'
    ctx.font = `400 12px ${FUENTE}`
    ctx.fillText(recortar(ctx, f.texto, inicio - 30), 17, medio)
    if (f.aplicables === 0) {
      ctx.fillStyle = '#94a3b8'
      ctx.fillText('No aplica', inicio, medio)
      return
    }
    ctx.fillStyle = COLOR_PENDIENTE
    ctx.fillRect(inicio, y + 4, largo, altoFila - 8)
    let desde = inicio
    ctx.textAlign = 'center'
    ctx.font = `700 11px ${FUENTE}`
    for (const [n, color] of [
      [f.cumple, COLOR_CUMPLE],
      [f.noCumple, COLOR_NO_CUMPLE],
    ] as const) {
      const w = (n / f.aplicables) * largo
      ctx.fillStyle = color
      ctx.fillRect(desde, y + 4, w, altoFila - 8)
      if (w > 34) {
        ctx.fillStyle = '#ffffff'
        ctx.fillText(`${Math.round((n / f.aplicables) * 100)}%`, desde + w / 2, medio)
      }
      desde += w
    }
  })
  return imagen()
}

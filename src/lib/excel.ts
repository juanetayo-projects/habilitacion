import type { Workbook, Worksheet } from 'exceljs'

// Piezas compartidas por los Excel de auto-evaluación y de seguimiento.
export const AZUL = '0D2D6B'
export const BORDE = { style: 'thin' as const, color: { argb: 'FFE2E8F0' } }
export const MARGENES = { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
export const relleno = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })

// Líneas que ocupa un texto en una columna de `ancho` caracteres.
export const lineas = (texto: string, ancho: number) =>
  texto.split('\n').reduce((n, parrafo) => n + Math.max(1, Math.ceil(parrafo.length / ancho)), 0)

export async function cargarLogo(wb: Workbook) {
  try {
    const resp = await fetch(`${import.meta.env.BASE_URL}images/logo_cacsb2.png`)
    if (resp.ok) return wb.addImage({ buffer: await resp.arrayBuffer(), extension: 'png' })
  } catch {
    // Sin conexión al logo se exporta igual: los datos importan más.
  }
  return null
}

// Logo + tres líneas de título en las filas 1 a 3.
export function encabezado(ws: Worksheet, logo: number | null, titulos: string[], columna: string, ultima: string) {
  if (logo != null) ws.addImage(logo, { tl: { col: 0.15, row: 0.2 }, ext: { width: 184, height: 52 } })
  titulos.forEach((texto, i) => {
    ws.mergeCells(`${columna}${i + 1}:${ultima}${i + 1}`)
    const celda = ws.getCell(`${columna}${i + 1}`)
    celda.value = texto
    celda.font = { bold: true, size: i === 0 ? 16 : 12, color: { argb: i === 0 ? `FF${AZUL}` : 'FF334155' } }
    celda.alignment = { vertical: 'middle' }
    ws.getRow(i + 1).height = 22
  })
}

export function filaTitulos(ws: Worksheet, fila: number, titulos: string[]) {
  const row = ws.getRow(fila)
  row.values = titulos
  row.height = 20
  row.eachCell((celda) => {
    celda.fill = relleno('FF334155')
    celda.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    celda.alignment = { vertical: 'middle' }
  })
}

export function nombreSeguro(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '_')
    .slice(0, 80)
}

export async function descargar(wb: Workbook, nombreArchivo: string) {
  const buf = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo
  a.click()
  // Liberar la URL de inmediato puede cancelar la descarga en algunos navegadores.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

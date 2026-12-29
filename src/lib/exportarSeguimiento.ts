import type { Row } from 'exceljs'
import { BORDE, MARGENES, cargarLogo, descargar, encabezado, filaTitulos, lineas, nombreSeguro, relleno } from './excel'
import { colorEstandar } from './exportarAutoevaluacion'
import { ETIQUETA_ESTADO, colorAvance, estadoDe, type Hallazgo } from './seguimientos'

const argbAvance = (avance: number) => `FF${colorAvance(avance).slice(1)}`

// Excel de seguimientos: una hoja con los casos y otra con cada registro.
export async function exportarSeguimientoExcel(params: {
  codigo: string
  resolucion: string
  // "CACSB · Urgencias · Filtros: …"
  detalle: string
  hallazgos: Hallazgo[]
  servicioDe: (h: Hallazgo) => string
}) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const logo = await cargarLogo(wb)

  function hoja(nombre: string, titulo: string, columnas: [string, number][]) {
    const ws = wb.addWorksheet(nombre, {
      views: [{ state: 'frozen', ySplit: 5, showGridLines: false }],
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: MARGENES },
    })
    ws.pageSetup.printTitlesRow = '5:5'
    ws.columns = columnas.map(([, width]) => ({ width }))
    const ultima = ws.getColumn(columnas.length).letter
    encabezado(ws, logo, [`${titulo} · ${params.codigo}`, params.resolucion, params.detalle], 'C', ultima)
    filaTitulos(ws, 5, columnas.map(([t]) => t))
    return ws
  }

  // Alto explícito: el automático corta la última línea al imprimir.
  function formato(row: Row, columnas: [string, number][], columnaAvance: number, avance: number, estandar: string) {
    let alto = 1
    columnas.forEach(([, ancho], i) => {
      const celda = row.getCell(i + 1)
      celda.alignment = { vertical: 'top', wrapText: true }
      celda.border = { bottom: BORDE }
      celda.font = { size: 10, color: { argb: 'FF334155' } }
      if (typeof celda.value === 'string') alto = Math.max(alto, lineas(celda.value, ancho + 1))
    })
    row.height = Math.min(409, 4 + 13.5 * alto)
    row.getCell(1).font = { size: 10, bold: true, color: { argb: `FF${colorEstandar(estandar)}` } }
    const a = row.getCell(columnaAvance)
    a.numFmt = '0%'
    a.fill = relleno(argbAvance(avance))
    a.font = { size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    a.alignment = { vertical: 'top', horizontal: 'center' }
  }

  const COLUMNAS_CASOS: [string, number][] = [
    ['No.', 14],
    ['Servicio', 28],
    ['Estándar', 24],
    ['Pregunta', 60],
    ['Hallazgo', 40],
    ['Avance', 10],
    ['Estado', 12],
    ['Seguimientos', 13],
    ['Último seguimiento', 18],
    ['Fecha de cierre', 15],
  ]
  const casos = hoja('Casos', 'Seguimiento de hallazgos', COLUMNAS_CASOS)
  params.hallazgos.forEach((h, i) => {
    const ultimo = h.registros[h.registros.length - 1]
    const row = casos.getRow(6 + i)
    row.values = [
      h.numeral,
      params.servicioDe(h),
      h.estandar.replace('Estándar de ', ''),
      h.pregunta,
      h.hallazgo ?? 'Sin observación',
      h.avance / 100,
      ETIQUETA_ESTADO[estadoDe(h)],
      h.registros.length,
      ultimo ? `${ultimo.fecha} ${ultimo.hora.slice(0, 5)}` : '',
      h.cerrado_en ? new Date(h.cerrado_en).toLocaleDateString('en-CA') : '',
    ]
    formato(row, COLUMNAS_CASOS, 6, h.avance, h.estandar)
    row.getCell(8).alignment = { vertical: 'top', horizontal: 'center' }
  })
  if (params.hallazgos.length > 0)
    casos.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + params.hallazgos.length, column: COLUMNAS_CASOS.length } }

  const COLUMNAS_REGISTROS: [string, number][] = [
    ['No.', 14],
    ['Servicio', 28],
    ['Estándar', 24],
    ['Pregunta', 50],
    ['Hallazgo', 34],
    ['Fecha', 12],
    ['Hora', 8],
    ['Descripción del seguimiento', 55],
    ['Avance', 10],
    ['Usuario', 24],
    ['Evidencias', 34],
  ]
  const detalle = hoja('Seguimientos', 'Registros de seguimiento', COLUMNAS_REGISTROS)
  let fila = 6
  for (const h of params.hallazgos) {
    for (const r of h.registros) {
      const row = detalle.getRow(fila++)
      row.values = [
        h.numeral,
        params.servicioDe(h),
        h.estandar.replace('Estándar de ', ''),
        h.pregunta,
        h.hallazgo ?? 'Sin observación',
        r.fecha,
        r.hora.slice(0, 5),
        r.descripcion,
        r.avance / 100,
        r.usuario?.nombre ?? '—',
        r.evidencias.map((e) => e.nombre_archivo).join('\n'),
      ]
      formato(row, COLUMNAS_REGISTROS, 9, r.avance, h.estandar)
    }
  }
  if (fila === 6) detalle.getCell('A6').value = 'Todavía no hay seguimientos registrados.'
  else detalle.autoFilter = { from: { row: 5, column: 1 }, to: { row: fila - 1, column: COLUMNAS_REGISTROS.length } }

  await descargar(wb, `Seguimiento_${nombreSeguro(params.codigo)}_${new Date().toLocaleDateString('en-CA')}.xlsx`)
}

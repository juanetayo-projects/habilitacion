import type { Worksheet } from 'exceljs'
import type { Respuesta } from './calculos'
import { anilloResultado, barrasPorEstandar, type FilaGrafica } from './graficasResultado'

// Mismos colores (versión hex, 600) que COLORES_ESTANDAR en NuevaAutoevaluacion.tsx —
// mantener sincronizados si se agrega/cambia un Estándar.
const COLORES_ESTANDAR_HEX: Record<string, string> = {
  'Estándar de Talento Humano': '2563EB',
  'Estándar de Infraestructura': 'D97706',
  'Estándar de Dotación': '059669',
  'Estándar de Medicamentos, Dispositivos Médicos, Insumos y Otras Tecnologías en Salud': '9333EA',
  'Estándar de Procesos Prioritarios': 'E11D48',
  'Estándar de Historia Clínica y Registros': '0891B2',
  'Estándar de Interdependencia': 'EA580C',
}
const COLOR_ESTANDAR_DEFECTO = '475569'
const AZUL = '0D2D6B'

const ETIQUETA_RESPUESTA: Record<Respuesta, string> = {
  cumple: 'Cumple',
  no_cumple: 'No Cumple',
  no_aplica: 'No Aplica',
}
const FILL_RESPUESTA: Record<Respuesta, string> = {
  cumple: 'FFD1FAE5',
  no_cumple: 'FFFEE2E2',
  no_aplica: 'FFE2E8F0',
}
const FONT_RESPUESTA: Record<Respuesta, string> = {
  cumple: 'FF047857',
  no_cumple: 'FFB91C1C',
  no_aplica: 'FF475569',
}

export type CriterioExport = {
  numeroMostrado: string
  criterio: string
  respuesta: Respuesta | null
  observacion: string
}
export type GrupoExport = { numero: string; estandar: string; items: CriterioExport[] }
// titulo null = sin encabezado de bloque (ISO 9001).
export type BloqueExport = { numeral: string; titulo: string | null; grupos: GrupoExport[] }

type Conteo = { total: number; cumple: number; noCumple: number; noAplica: number; pendientes: number; aplicables: number }
function contar(items: CriterioExport[]): Conteo {
  const n = (r: Respuesta | null) => items.filter((i) => i.respuesta === r).length
  const noAplica = n('no_aplica')
  return {
    total: items.length,
    cumple: n('cumple'),
    noCumple: n('no_cumple'),
    noAplica,
    pendientes: n(null),
    aplicables: items.length - noAplica,
  }
}

const relleno = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })
const BORDE = { style: 'thin' as const, color: { argb: 'FFE2E8F0' } }
const MARGENES = { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
// Líneas que ocupa un texto en una columna de `ancho` caracteres.
const lineas = (texto: string, ancho: number) =>
  texto.split('\n').reduce((n, parrafo) => n + Math.max(1, Math.ceil(parrafo.length / ancho)), 0)
const colorEstandar = (estandar: string) => COLORES_ESTANDAR_HEX[estandar] ?? COLOR_ESTANDAR_DEFECTO

export async function exportarAutoevaluacionExcel(params: {
  empresa: string
  sede: string
  periodicidad: string
  lugar: string
  fecha: string
  servicio: string
  modalidad: string
  complejidad: string
  estado: 'borrador' | 'finalizada'
  resolucion: string
  bloques: BloqueExport[]
  logoUrl: string
}) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const agregarImagen = (base64: string) => wb.addImage({ base64, extension: 'png' })

  let logo: number | null = null
  try {
    const resp = await fetch(params.logoUrl)
    if (resp.ok) logo = wb.addImage({ buffer: await resp.arrayBuffer(), extension: 'png' })
  } catch {
    // Sin conexión al logo se exporta igual: los datos importan más.
  }

  // Logo + títulos, iguales en las dos hojas.
  function encabezado(ws: Worksheet, columnaTitulo: string, ultima: string) {
    if (logo != null) ws.addImage(logo, { tl: { col: 0.15, row: 0.2 }, ext: { width: 184, height: 52 } })
    const textos: [string, number, string][] = [
      ['Auto-evaluación de habilitación', 16, `FF${AZUL}`],
      [params.resolucion, 12, 'FF334155'],
      [`Servicio: ${params.servicio}`, 12, 'FF334155'],
    ]
    textos.forEach(([texto, size, argb], i) => {
      const celda = ws.getCell(`${columnaTitulo}${i + 1}`)
      ws.mergeCells(`${columnaTitulo}${i + 1}:${ultima}${i + 1}`)
      celda.value = texto
      celda.font = { bold: true, size, color: { argb } }
      celda.alignment = { vertical: 'middle' }
      ws.getRow(i + 1).height = 22
    })
  }

  hojaResultado()
  hojaRespuestas()

  function hojaResultado() {
    const ws = wb.addWorksheet('Resultado', {
      views: [{ showGridLines: false }],
      pageSetup: { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: MARGENES },
    })
    ws.columns = [{ width: 11 }, { width: 50 }, ...Array.from({ length: 7 }, () => ({ width: 11.5 }))]
    encabezado(ws, 'C', 'I')

    let fila = 5
    const banda = (texto: string) => {
      ws.mergeCells(`A${fila}:I${fila}`)
      const celda = ws.getCell(`A${fila}`)
      celda.value = texto
      celda.fill = relleno(`FF${AZUL}`)
      celda.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } }
      celda.alignment = { vertical: 'middle', indent: 1 }
      ws.getRow(fila).height = 22
      fila++
    }

    banda('Datos y filtros de la auto-evaluación')
    const datos: [string, string][] = [
      ['Empresa', params.empresa],
      ['Sede', params.sede],
      ['Lugar', params.lugar || 'Sin lugar'],
      ['Fecha inicio', params.fecha],
      ['Periodicidad', params.periodicidad],
      ['Modalidad', params.modalidad],
      ['Complejidad', params.complejidad],
      ['Estado', params.estado === 'finalizada' ? 'Finalizada' : 'Borrador'],
    ]
    for (const [etiqueta, valor] of datos) {
      ws.mergeCells(`B${fila}:I${fila}`)
      const e = ws.getCell(`A${fila}`)
      const v = ws.getCell(`B${fila}`)
      e.value = etiqueta
      e.font = { size: 10, color: { argb: 'FF64748B' } }
      v.value = valor
      v.font = { size: 10, bold: true, color: { argb: 'FF334155' } }
      v.alignment = { wrapText: true, vertical: 'middle' }
      e.alignment = { vertical: 'middle' }
      // Excel no ajusta el alto de celdas combinadas: se estima por longitud.
      ws.getRow(fila).height = 16 * Math.max(1, Math.ceil(valor.length / 115))
      for (let col = 1; col <= 9; col++) {
        const celda = ws.getCell(fila, col)
        celda.fill = relleno('FFF0F9FF')
        celda.border = { bottom: BORDE }
      }
      fila++
    }
    fila++

    const general = contar(params.bloques.flatMap((b) => b.grupos.flatMap((g) => g.items)))
    const pct = (n: number, c: Conteo) => (c.aplicables > 0 ? n / c.aplicables : '—')

    banda('Resultado general')
    const anillo = anilloResultado(general.cumple, general.noCumple, general.aplicables)
    ws.addImage(agregarImagen(anillo.base64), {
      tl: { col: 1.2, row: fila - 1 + 0.15 },
      ext: { width: anillo.width, height: anillo.height },
    })
    const tarjetas: [string, number, number | string, string, string][] = [
      ['Cumple', general.cumple, pct(general.cumple, general), FILL_RESPUESTA.cumple, FONT_RESPUESTA.cumple],
      ['No Cumple', general.noCumple, pct(general.noCumple, general), FILL_RESPUESTA.no_cumple, FONT_RESPUESTA.no_cumple],
      ['No Aplica', general.noAplica, 'No cuenta en el %', FILL_RESPUESTA.no_aplica, FONT_RESPUESTA.no_aplica],
      ['Pendientes', general.pendientes, pct(general.pendientes, general), 'FFFEF3C7', 'FFB45309'],
      ['Total de preguntas', general.total, `${general.total - general.pendientes} diligenciadas`, 'FFE0F2FE', `FF${AZUL}`],
    ]
    for (const [etiqueta, cantidad, porcentaje, fondo, texto] of tarjetas) {
      ws.mergeCells(`C${fila}:E${fila}`)
      ws.mergeCells(`G${fila}:I${fila}`)
      ws.getCell(`C${fila}`).value = etiqueta
      ws.getCell(`F${fila}`).value = cantidad
      ws.getCell(`G${fila}`).value = porcentaje
      ws.getCell(`G${fila}`).numFmt = '0%'
      for (let col = 3; col <= 9; col++) {
        const celda = ws.getCell(fila, col)
        celda.fill = relleno(fondo)
        celda.font = { bold: true, size: 12, color: { argb: texto } }
        celda.alignment = { vertical: 'middle', horizontal: col < 6 ? 'left' : 'center', indent: col < 6 ? 1 : 0 }
        celda.border = { bottom: { style: 'medium', color: { argb: 'FFFFFFFF' } } }
      }
      ws.getRow(fila).height = 30
      fila++
    }
    fila++

    banda('Resultado por Estándar')
    const titulos = ['No.', 'Estándar', 'Preguntas', 'Cumple', 'No Cumple', 'No Aplica', 'Pendientes', '% Cumple', '% No Cumple']
    const filaTabla = (valores: (string | number)[], estilo: { fondo?: string; texto?: string; negrita?: boolean }) => {
      const row = ws.getRow(fila)
      row.values = valores
      row.height = 18
      for (let col = 1; col <= 9; col++) {
        const celda = row.getCell(col)
        celda.font = { size: 10, bold: !!estilo.negrita, color: { argb: estilo.texto ?? 'FF334155' } }
        celda.alignment = { vertical: 'middle', horizontal: col === 2 ? 'left' : 'center', wrapText: col === 2 }
        celda.border = { bottom: BORDE }
        if (estilo.fondo) celda.fill = relleno(estilo.fondo)
        if (col >= 8) celda.numFmt = '0%'
      }
      fila++
      return row
    }
    const valoresDe = (c: Conteo) => [
      c.total,
      c.cumple,
      c.noCumple,
      c.noAplica,
      c.pendientes,
      pct(c.cumple, c),
      pct(c.noCumple, c),
    ]
    filaTabla(titulos, { fondo: 'FF334155', texto: 'FFFFFFFF', negrita: true })
    const grafica: FilaGrafica[] = []
    for (const b of params.bloques) {
      if (b.titulo) {
        const c = contar(b.grupos.flatMap((g) => g.items))
        filaTabla([b.numeral, b.titulo, ...valoresDe(c)], { fondo: 'FFDBEAFE', texto: `FF${AZUL}`, negrita: true })
        grafica.push({ tipo: 'bloque', texto: `${b.numeral}  ${b.titulo}` })
      }
      for (const g of b.grupos) {
        const c = contar(g.items)
        const nombre = g.estandar.replace('Estándar de ', '')
        const row = filaTabla([g.numero, nombre, ...valoresDe(c)], {})
        if (nombre.length > 55) row.height = 30
        row.getCell(1).fill = relleno(`FF${colorEstandar(g.estandar)}`)
        row.getCell(1).font = { size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
        for (const col of [4, 8]) row.getCell(col).font = { size: 10, bold: true, color: { argb: FONT_RESPUESTA.cumple } }
        for (const col of [5, 9]) row.getCell(col).font = { size: 10, bold: true, color: { argb: FONT_RESPUESTA.no_cumple } }
        grafica.push({
          tipo: 'estandar',
          texto: `${g.numero}  ${nombre}`,
          color: `#${colorEstandar(g.estandar)}`,
          ...c,
        })
      }
    }
    filaTabla(['', 'Total', ...valoresDe(general)], { fondo: 'FFE2E8F0', texto: `FF${AZUL}`, negrita: true })
    ws.mergeCells(`A${fila}:I${fila}`)
    ws.getCell(`A${fila}`).value = 'Los porcentajes se calculan sobre las preguntas que aplican (sin contar "No Aplica").'
    ws.getCell(`A${fila}`).font = { italic: true, size: 9, color: { argb: 'FF64748B' } }
    fila += 2

    banda('Gráfico por Estándar')
    const barras = barrasPorEstandar(grafica)
    ws.addImage(agregarImagen(barras.base64), {
      tl: { col: 0.1, row: fila - 1 + 0.2 },
      ext: { width: barras.width, height: barras.height },
    })
  }

  // Detalle con filtros de Excel. Sin celdas combinadas en la tabla (impiden
  // ordenar y filtrar): las bandas de Estándar llevan su valor en la columna
  // filtrable para que se conserven al filtrar por Estándar.
  function hojaRespuestas() {
    const FILA_TITULOS = 5
    const ws = wb.addWorksheet('Respuestas', {
      views: [{ state: 'frozen', ySplit: FILA_TITULOS, showGridLines: false }],
      // Sin fitToPage: junto con outlineProperties hace que ExcelJS genere un
      // <sheetPr> que Excel rechaza (ver nota en exportarCatalogo.ts).
      pageSetup: {
        orientation: 'landscape',
        paperSize: 9,
        scale: 66,
        printTitlesRow: `${FILA_TITULOS}:${FILA_TITULOS}`,
        margins: MARGENES,
      },
    })
    // Agrupación nativa de filas (los +/- del margen izquierdo), con la
    // cabecera ARRIBA de cada grupo.
    ws.properties.outlineProperties = { summaryBelow: false, summaryRight: false }
    ws.columns = [{ width: 13 }, { width: 34 }, { width: 90 }, { width: 14 }, { width: 45 }]
    encabezado(ws, 'C', 'E')

    const titulos = ws.getRow(FILA_TITULOS)
    titulos.values = ['No.', 'Estándar', 'Criterio', 'Respuesta', 'Observación']
    titulos.height = 20
    titulos.eachCell((celda) => {
      celda.fill = relleno('FF334155')
      celda.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      celda.alignment = { vertical: 'middle' }
    })

    let fila = FILA_TITULOS + 1
    const banda = (valores: string[], argb: string, size: number, nivel: number) => {
      const row = ws.getRow(fila)
      row.values = valores
      row.height = size + 11
      row.outlineLevel = nivel
      for (let col = 1; col <= 5; col++) {
        row.getCell(col).fill = relleno(argb)
        row.getCell(col).font = { bold: true, size, color: { argb: 'FFFFFFFF' } }
        row.getCell(col).alignment = { vertical: 'middle' }
      }
      fila++
    }
    for (const b of params.bloques) {
      const nivel = b.titulo ? 1 : 0
      if (b.titulo) {
        const total = b.grupos.reduce((n, g) => n + g.items.length, 0)
        banda([b.numeral, '', `${b.titulo} (${total} preguntas)`], `FF${AZUL}`, 13, 0)
      }
      for (const g of b.grupos) {
        const etiqueta = `${g.numero} ${g.estandar.replace('Estándar de ', '')}`
        const c = contar(g.items)
        banda(
          [
            g.numero,
            etiqueta,
            `${g.estandar} — ${c.total} preguntas: ${c.cumple} cumple, ${c.noCumple} no cumple, ${c.noAplica} no aplica, ${c.pendientes} pendientes`,
          ],
          `FF${colorEstandar(g.estandar)}`,
          11,
          nivel,
        )
        for (const item of g.items) {
          const row = ws.getRow(fila)
          row.values = [
            item.numeroMostrado,
            etiqueta,
            item.criterio,
            item.respuesta ? ETIQUETA_RESPUESTA[item.respuesta] : 'Pendiente',
            item.observacion || '',
          ]
          row.outlineLevel = nivel + 1
          // Alto explícito (máx. de Excel: 409): el automático corta la última
          // línea al imprimir.
          row.height = Math.min(409, 4 + 13.5 * Math.max(lineas(item.criterio, 95), lineas(item.observacion, 46), lineas(etiqueta, 36)))
          for (let col = 1; col <= 5; col++) {
            row.getCell(col).alignment = { vertical: 'top', wrapText: true }
            row.getCell(col).border = { bottom: BORDE }
            row.getCell(col).font = { size: 10, color: { argb: 'FF334155' } }
          }
          row.getCell(1).font = { size: 10, bold: true, color: { argb: `FF${colorEstandar(g.estandar)}` } }
          row.getCell(2).font = { size: 9, color: { argb: 'FF94A3B8' } }
          const r = row.getCell(4)
          r.alignment = { vertical: 'top', horizontal: 'center' }
          r.fill = relleno(item.respuesta ? FILL_RESPUESTA[item.respuesta] : 'FFFEF3C7')
          r.font = { size: 10, bold: true, color: { argb: item.respuesta ? FONT_RESPUESTA[item.respuesta] : 'FFB45309' } }
          fila++
        }
      }
    }
    ws.autoFilter = { from: { row: FILA_TITULOS, column: 1 }, to: { row: fila - 1, column: 5 } }
  }

  const buf = await wb.xlsx.writeBuffer()
  const nombreArchivo = `Autoevaluacion_${params.servicio
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '_')
    .slice(0, 80)}_${params.fecha}.xlsx`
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

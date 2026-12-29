import type { Respuesta } from './calculos'
import type { Bloque } from './bloques'
import { numeroMostrado } from './criterios'
import { AZUL, BORDE, MARGENES, cargarLogo, descargar, encabezado, filaTitulos, lineas, relleno } from './excel'
import { anilloResultado, barrasPorEstandar, type FilaGrafica } from './graficasResultado'

// Mismos colores (versión hex, 600) que COLORES_ESTANDAR en NuevaAutoevaluacion.tsx —
// mantener sincronizados si se agrega/cambia un Estándar.
export const COLORES_ESTANDAR_HEX: Record<string, string> = {
  'Estándar de Talento Humano': '2563EB',
  'Estándar de Infraestructura': 'D97706',
  'Estándar de Dotación': '059669',
  'Estándar de Medicamentos, Dispositivos Médicos, Insumos y Otras Tecnologías en Salud': '9333EA',
  'Estándar de Procesos Prioritarios': 'E11D48',
  'Estándar de Historia Clínica y Registros': '0891B2',
  'Estándar de Interdependencia': 'EA580C',
}
const COLOR_ESTANDAR_DEFECTO = '475569'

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

export type RespuestaExport = { respuesta?: Respuesta | null; observacion?: string }
export type CambioExport = {
  fecha: string
  usuario: string
  servicio: string
  numeral: string
  origen: string
  respuestaAnterior: Respuesta | null
  respuestaNueva: Respuesta | null
  observacionAnterior: string
  observacionNueva: string
}

export function aBloquesExport(bloques: Bloque[], respuestas: Record<number, RespuestaExport>): BloqueExport[] {
  return bloques.map((b) => ({
    numeral: b.numeral,
    titulo: b.titulo,
    grupos: b.grupos.map((g) => ({
      estandar: g.estandar,
      numero: g.numero,
      items: g.items.map((c) => ({
        numeroMostrado: numeroMostrado(c),
        criterio: c.criterio,
        respuesta: respuestas[c.id]?.respuesta ?? null,
        observacion: respuestas[c.id]?.observacion ?? '',
      })),
    })),
  }))
}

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

export const colorEstandar = (estandar: string) => COLORES_ESTANDAR_HEX[estandar] ?? COLOR_ESTANDAR_DEFECTO

export async function exportarAutoevaluacionExcel(params: {
  // Tres líneas del encabezado.
  titulos: string[]
  // Sección "Datos y filtros": etiqueta y valor.
  datos: [string, string][]
  bloques: BloqueExport[]
  // Historial de auditoría; sin él no se crea la hoja.
  cambios?: CambioExport[]
  nombreArchivo: string
}) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const agregarImagen = (base64: string) => wb.addImage({ base64, extension: 'png' })
  const logo = await cargarLogo(wb)

  hojaResultado()
  hojaRespuestas()
  if (params.cambios) hojaCambios(params.cambios)

  function hojaResultado() {
    const ws = wb.addWorksheet('Resultado', {
      views: [{ showGridLines: false }],
      pageSetup: { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: params.bloques.length > 3 ? 0 : 1, margins: MARGENES },
    })
    ws.columns = [{ width: 13 }, { width: 50 }, ...Array.from({ length: 7 }, () => ({ width: 11.5 }))]
    encabezado(ws, logo, params.titulos, 'C', 'I')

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
    for (const [etiqueta, valor] of params.datos) {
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
    // En tramos: un consolidado con muchos servicios excede el alto máximo de
    // un canvas.
    for (let i = 0; i < grafica.length; i += 60) {
      const barras = barrasPorEstandar(grafica.slice(i, i + 60))
      ws.addImage(agregarImagen(barras.base64), {
        tl: { col: 0.1, row: fila - 1 + 0.2 },
        ext: { width: barras.width, height: barras.height },
      })
      // Alto de fila por defecto: 15 pt = 20 px.
      fila += Math.ceil(barras.height / 20) + 1
    }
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
        scale: 60,
        printTitlesRow: `${FILA_TITULOS}:${FILA_TITULOS}`,
        margins: MARGENES,
      },
    })
    // Agrupación nativa de filas (los +/- del margen izquierdo), con la
    // cabecera ARRIBA de cada grupo.
    ws.properties.outlineProperties = { summaryBelow: false, summaryRight: false }
    ws.columns = [{ width: 13 }, { width: 28 }, { width: 28 }, { width: 86 }, { width: 14 }, { width: 45 }]
    encabezado(ws, logo, params.titulos, 'C', 'F')

    filaTitulos(ws, FILA_TITULOS, ['No.', 'Servicio', 'Estándar', 'Criterio', 'Respuesta', 'Observación'])

    let fila = FILA_TITULOS + 1
    const banda = (valores: string[], argb: string, size: number, nivel: number) => {
      const row = ws.getRow(fila)
      row.values = valores
      row.height = size + 11
      row.outlineLevel = nivel
      for (let col = 1; col <= 6; col++) {
        row.getCell(col).fill = relleno(argb)
        // Servicio más pequeño: el título completo ya va en Criterio.
        row.getCell(col).font = { bold: true, size: col === 2 ? 9 : size, color: { argb: 'FFFFFFFF' } }
        row.getCell(col).alignment = { vertical: 'middle' }
      }
      fila++
    }
    for (const b of params.bloques) {
      const nivel = b.titulo ? 1 : 0
      const servicio = b.titulo ?? params.titulos[2]
      if (b.titulo) {
        const total = b.grupos.reduce((n, g) => n + g.items.length, 0)
        banda([b.numeral, servicio, '', `${b.titulo} (${total} preguntas)`], `FF${AZUL}`, 13, 0)
      }
      for (const g of b.grupos) {
        const etiqueta = `${g.numero} ${g.estandar.replace('Estándar de ', '')}`
        const c = contar(g.items)
        banda(
          [
            g.numero,
            servicio,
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
            servicio,
            etiqueta,
            item.criterio,
            item.respuesta ? ETIQUETA_RESPUESTA[item.respuesta] : 'Pendiente',
            item.observacion || '',
          ]
          row.outlineLevel = nivel + 1
          // Alto explícito (máx. de Excel: 409): el automático corta la última
          // línea al imprimir.
          row.height = Math.min(409, 4 + 13.5 * Math.max(lineas(item.criterio, 90), lineas(item.observacion, 46), lineas(etiqueta, 30), lineas(servicio, 38)))
          for (let col = 1; col <= 6; col++) {
            row.getCell(col).alignment = { vertical: 'top', wrapText: true }
            row.getCell(col).border = { bottom: BORDE }
            row.getCell(col).font = { size: 10, color: { argb: 'FF334155' } }
          }
          row.getCell(1).font = { size: 10, bold: true, color: { argb: `FF${colorEstandar(g.estandar)}` } }
          for (const col of [2, 3]) row.getCell(col).font = { size: 9, color: { argb: 'FF94A3B8' } }
          const r = row.getCell(5)
          r.alignment = { vertical: 'top', horizontal: 'center' }
          r.fill = relleno(item.respuesta ? FILL_RESPUESTA[item.respuesta] : 'FFFEF3C7')
          r.font = { size: 10, bold: true, color: { argb: item.respuesta ? FONT_RESPUESTA[item.respuesta] : 'FFB45309' } }
          fila++
        }
      }
    }
    ws.autoFilter = { from: { row: FILA_TITULOS, column: 1 }, to: { row: fila - 1, column: 6 } }
  }

  function hojaCambios(cambios: CambioExport[]) {
    const ws = wb.addWorksheet('Auditoría', {
      views: [{ state: 'frozen', ySplit: 5, showGridLines: false }],
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: MARGENES },
    })
    ws.columns = [17, 26, 30, 14, 26, 14, 14, 45, 45].map((width) => ({ width }))
    encabezado(ws, logo, ['Historial de cambios de respuestas', ...params.titulos.slice(1)], 'C', 'I')
    filaTitulos(ws, 5, [
      'Fecha',
      'Usuario',
      'Servicio',
      'No.',
      'Origen',
      'Antes',
      'Después',
      'Observación anterior',
      'Observación nueva',
    ])
    cambios.forEach((c, i) => {
      const row = ws.getRow(6 + i)
      row.values = [
        c.fecha,
        c.usuario,
        c.servicio,
        c.numeral,
        c.origen,
        c.respuestaAnterior ? ETIQUETA_RESPUESTA[c.respuestaAnterior] : '',
        c.respuestaNueva ? ETIQUETA_RESPUESTA[c.respuestaNueva] : '',
        c.observacionAnterior,
        c.observacionNueva,
      ]
      row.height = Math.min(
        409,
        4 + 13.5 * Math.max(lineas(c.observacionAnterior, 46), lineas(c.observacionNueva, 46), lineas(c.servicio, 30)),
      )
      for (let col = 1; col <= 9; col++) {
        row.getCell(col).alignment = { vertical: 'top', wrapText: true }
        row.getCell(col).border = { bottom: BORDE }
        row.getCell(col).font = { size: 10, color: { argb: 'FF334155' } }
      }
      for (const [col, r] of [
        [6, c.respuestaAnterior],
        [7, c.respuestaNueva],
      ] as const) {
        if (!r) continue
        row.getCell(col).fill = relleno(FILL_RESPUESTA[r])
        row.getCell(col).font = { size: 10, bold: true, color: { argb: FONT_RESPUESTA[r] } }
      }
    })
    if (cambios.length === 0) ws.getCell('A6').value = 'Sin cambios registrados.'
    else ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + cambios.length, column: 9 } }
  }

  await descargar(wb, params.nombreArchivo)
}

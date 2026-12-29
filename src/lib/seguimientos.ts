import { supabase } from './supabase'

export type Evidencia = { id: number; nombre_archivo: string; ruta: string }
export type Registro = {
  id: number
  seguimiento_id: string
  fecha: string
  hora: string
  descripcion: string
  avance: number
  usuario: { nombre: string } | null
  evidencias: Evidencia[]
}
// Un "No cumple" con su caso, o sin caso todavía (seguimiento_id null).
export type Hallazgo = {
  clave: string
  autoevaluacion_id: string | null
  criterio_id: number
  numeral: string
  estandar: string
  pregunta: string
  hallazgo: string | null
  seguimiento_id: string | null
  avance: number
  cerrado_en: string | null
  registros: Registro[]
}
export type EstadoCaso = 'sin_iniciar' | 'en_curso' | 'cerrado'

export const ETIQUETA_ESTADO: Record<EstadoCaso, string> = {
  sin_iniciar: 'Sin iniciar',
  en_curso: 'En curso',
  cerrado: 'Cerrado',
}
export function estadoDe(h: Hallazgo): EstadoCaso {
  return !h.seguimiento_id ? 'sin_iniciar' : h.cerrado_en ? 'cerrado' : 'en_curso'
}

// Color según el nivel de avance; todos con contraste para texto blanco.
export function colorAvance(avance: number) {
  if (avance >= 100) return '#047857'
  if (avance >= 70) return '#4D7C0F'
  if (avance >= 40) return '#B45309'
  if (avance >= 10) return '#C2410C'
  return '#B91C1C'
}

const BUCKET = 'seguimientos-evidencias'
export const TAMANO_MAXIMO = 20 * 1024 * 1024
const PAGINA = 1000

export async function cargarHallazgos(procesoId: string): Promise<Hallazgo[]> {
  const traer = async <T,>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>) => {
    const filas: T[] = []
    for (let desde = 0; ; desde += PAGINA) {
      const { data, error } = await consulta(desde, desde + PAGINA - 1)
      if (error) throw new Error('No se pudieron consultar los seguimientos. Revisa tu conexión y vuelve a intentarlo.')
      const pagina = (data as T[]) ?? []
      filas.push(...pagina)
      if (pagina.length < PAGINA) return filas
    }
  }
  const [hallazgos, registros] = await Promise.all([
    traer<Omit<Hallazgo, 'clave' | 'registros'>>((a, b) =>
      supabase
        .from('hallazgos_seguimiento')
        .select('autoevaluacion_id, criterio_id, numeral, estandar, pregunta, hallazgo, seguimiento_id, avance, cerrado_en')
        .eq('proceso_id', procesoId)
        .order('orden')
        .order('criterio_id')
        .order('creado_en')
        .range(a, b),
    ),
    traer<Registro>((a, b) =>
      supabase
        .from('seguimientos_registros')
        .select(
          'id, seguimiento_id, fecha, hora, descripcion, avance, usuario:profiles!seguimientos_registros_usuario_id_fkey(nombre), evidencias:seguimientos_evidencias(id, nombre_archivo, ruta), seguimiento:seguimientos!inner(proceso_id)',
        )
        .eq('seguimiento.proceso_id', procesoId)
        .order('id')
        .range(a, b),
    ),
  ])
  const porCaso = new Map<string, Registro[]>()
  for (const r of registros) porCaso.set(r.seguimiento_id, [...(porCaso.get(r.seguimiento_id) ?? []), r])
  return hallazgos.map((h) => ({
    ...h,
    clave: h.seguimiento_id ?? `${h.autoevaluacion_id ?? 'comun'}|${h.criterio_id}`,
    registros: h.seguimiento_id ? (porCaso.get(h.seguimiento_id) ?? []) : [],
  }))
}

// Sube los archivos de un registro y devuelve los que no se pudieron cargar.
export async function subirEvidencias(registroId: number, archivos: File[]) {
  const fallidos: string[] = []
  for (const archivo of archivos) {
    // Storage no acepta tildes ni símbolos en la ruta; el nombre original se
    // conserva en la tabla.
    const seguro = archivo.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w.-]+/g, '_')
      .slice(-80)
    const ruta = `${registroId}/${crypto.randomUUID()}-${seguro}`
    const { error } = await supabase.storage.from(BUCKET).upload(ruta, archivo)
    const { error: errorFila } = error
      ? { error }
      : await supabase
          .from('seguimientos_evidencias')
          .insert({ registro_id: registroId, nombre_archivo: archivo.name, ruta, tamano_bytes: archivo.size })
    if (errorFila) fallidos.push(archivo.name)
  }
  return fallidos
}

export async function firmarEvidencias(rutas: string[]): Promise<Record<string, string>> {
  if (rutas.length === 0) return {}
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(rutas, 3600)
  return Object.fromEntries((data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])))
}

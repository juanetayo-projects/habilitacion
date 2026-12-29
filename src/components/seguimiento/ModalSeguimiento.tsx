import { useEffect, useState } from 'react'
import { FileText, Lock, Paperclip, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { TAMANO_MAXIMO, colorAvance, firmarEvidencias, subirEvidencias, type Hallazgo } from '../../lib/seguimientos'
import { Boton, Modal, VisorArchivo, type ArchivoVisor } from '../ui/ui'
import BarraAvance from './Avance'

const NIVELES = Array.from({ length: 11 }, (_, i) => i * 10)
const ES_IMAGEN = /\.(png|jpe?g|gif|webp)$/i

// Miniatura: la imagen misma o, en los demás formatos, un ícono con el tipo.
function Miniatura({ nombre, url, onAbrir }: { nombre: string; url?: string; onAbrir: () => void }) {
  return (
    <button
      type="button"
      onClick={onAbrir}
      title={nombre}
      className="flex w-20 flex-col gap-1 rounded-lg border border-slate-200 bg-white p-1 text-left hover:border-azul2"
    >
      {ES_IMAGEN.test(nombre) && url ? (
        <img src={url} alt="" className="h-14 w-full rounded object-cover" />
      ) : (
        <span className="flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded bg-slate-100 text-slate-500">
          <FileText size={20} />
          <span className="text-[10px] font-bold uppercase">{nombre.split('.').pop()?.slice(0, 5)}</span>
        </span>
      )}
      <span className="w-full truncate text-[10px] text-slate-600">{nombre}</span>
    </button>
  )
}

function SelectorArchivos({ onElegir, texto }: { onElegir: (archivos: File[]) => void; texto: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-azul2 focus-within:underline hover:underline">
      <Paperclip size={13} /> {texto}
      <input
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => {
          onElegir(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
    </label>
  )
}

export default function ModalSeguimiento({
  hallazgo,
  autoevaluacionId,
  servicio,
  onClose,
  onGuardado,
}: {
  hallazgo: Hallazgo
  // Servicio desde el que se registra; en los comunes, cualquiera del proceso.
  autoevaluacionId: string
  servicio: string
  onClose: () => void
  onGuardado: () => Promise<void>
}) {
  const cerrado = !!hallazgo.cerrado_en
  const ahora = new Date()
  const [fecha, setFecha] = useState(ahora.toLocaleDateString('en-CA'))
  const [hora, setHora] = useState(ahora.toTimeString().slice(0, 5))
  const [descripcion, setDescripcion] = useState('')
  const [avance, setAvance] = useState(hallazgo.avance)
  const [archivos, setArchivos] = useState<{ archivo: File; url: string }[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [visor, setVisor] = useState<ArchivoVisor | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  const rutas = hallazgo.registros.flatMap((r) => r.evidencias.map((e) => e.ruta)).join('\n')
  useEffect(() => {
    let vigente = true
    firmarEvidencias(rutas ? rutas.split('\n') : []).then((u) => vigente && setUrls(u))
    return () => {
      vigente = false
    }
  }, [rutas])

  function validos(nuevos: File[]) {
    const grandes = nuevos.filter((a) => a.size > TAMANO_MAXIMO).map((a) => a.name)
    setError(grandes.length ? `Cada archivo puede pesar hasta 20 MB. No se agregó: ${grandes.join(', ')}.` : '')
    return nuevos.filter((a) => a.size <= TAMANO_MAXIMO)
  }

  function quitar(i: number) {
    URL.revokeObjectURL(archivos[i].url)
    setArchivos((prev) => prev.filter((_, j) => j !== i))
  }

  const avisoFallidos = (fallidos: string[]) =>
    `No se pudieron cargar: ${fallidos.join(', ')}. Usa «Adjuntar» en el registro para intentarlo de nuevo.`

  async function guardar() {
    setError('')
    setGuardando(true)
    const { data, error: errorRpc } = await supabase.rpc('registrar_seguimiento', {
      p_autoevaluacion: autoevaluacionId,
      p_criterio: hallazgo.criterio_id,
      p_fecha: fecha,
      p_hora: hora,
      p_descripcion: descripcion,
      p_avance: avance,
    })
    if (errorRpc) {
      setGuardando(false)
      setError(`No se guardó el seguimiento. ${errorRpc.message}`)
      return
    }
    const fallidos = await subirEvidencias(data as number, archivos.map((a) => a.archivo))
    archivos.forEach((a) => URL.revokeObjectURL(a.url))
    setArchivos([])
    setDescripcion('')
    await onGuardado()
    setGuardando(false)
    if (fallidos.length) setError(`El seguimiento quedó guardado. ${avisoFallidos(fallidos)}`)
  }

  async function adjuntar(registroId: number, nuevos: File[]) {
    const lista = validos(nuevos)
    if (lista.length === 0) return
    setGuardando(true)
    const fallidos = await subirEvidencias(registroId, lista)
    await onGuardado()
    setGuardando(false)
    if (fallidos.length) setError(avisoFallidos(fallidos))
  }

  return (
    <>
      <Modal open onClose={() => !guardando && onClose()} titulo={`Seguimiento ${hallazgo.numeral}`} ancho="max-w-3xl">
        <div className="flex flex-col gap-4 text-xs">
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-slate-500">
              {servicio} · {hallazgo.estandar}
            </div>
            <div className="rounded-lg border-l-4 border-azul2 bg-blue-100 px-3 py-2">
              <span className="font-bold text-azul">Pregunta</span>
              <p className="mt-0.5 whitespace-pre-line text-azul">{hallazgo.pregunta}</p>
            </div>
            <div className="rounded-lg border-l-4 border-red-600 bg-red-50 px-3 py-2">
              <span className="font-bold text-red-800">Hallazgo: No cumple</span>
              <p className="mt-0.5 whitespace-pre-line text-red-900">
                {hallazgo.hallazgo ?? 'La auto-evaluación no tiene observación en esta pregunta.'}
              </p>
            </div>
            <BarraAvance avance={hallazgo.avance} />
          </div>

          {cerrado ? (
            <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
              <Lock size={14} className="shrink-0" />
              Caso cerrado el {new Date(hallazgo.cerrado_en!).toLocaleDateString('es-CO')}. La respuesta pasó a «Cumple».
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                guardar()
              }}
            >
              <fieldset disabled={guardando} className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="mb-1 block font-medium text-slate-600">Fecha</span>
                    <input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} className="campo" />
                  </label>
                  <label>
                    <span className="mb-1 block font-medium text-slate-600">Hora</span>
                    <input type="time" required value={hora} onChange={(e) => setHora(e.target.value)} className="campo" />
                  </label>
                </div>
                <label>
                  <span className="mb-1 block font-medium text-slate-600">Descripción del seguimiento</span>
                  <textarea
                    required
                    rows={3}
                    value={descripcion}
                    onChange={(e) => setDescripcion(e.target.value)}
                    className="campo"
                  />
                </label>
                <div role="group" aria-label="Avance">
                  <span className="mb-1 block font-medium text-slate-600">Avance</span>
                  <div className="flex flex-wrap gap-1.5">
                    {NIVELES.map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={n < hallazgo.avance}
                        aria-pressed={avance === n}
                        onClick={() => setAvance(n)}
                        className="min-w-12 rounded-lg border-2 px-2 py-1 font-bold tabular-nums disabled:cursor-not-allowed disabled:opacity-30"
                        style={
                          avance === n
                            ? { backgroundColor: colorAvance(n), borderColor: colorAvance(n), color: '#fff' }
                            : { borderColor: '#e2e8f0', color: colorAvance(n) }
                        }
                      >
                        {n}%
                      </button>
                    ))}
                  </div>
                  {avance === 100 && (
                    <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                      Al guardar, el caso se cierra y la respuesta de la auto-evaluación pasa de «No cumple» a «Cumple»
                      {hallazgo.autoevaluacion_id ? '' : ' en todos los servicios'}.
                    </p>
                  )}
                </div>
                <div>
                  <SelectorArchivos
                    texto="Agregar evidencias (hasta 20 MB cada una)"
                    onElegir={(nuevos) => {
                      const lista = validos(nuevos).map((archivo) => ({ archivo, url: URL.createObjectURL(archivo) }))
                      setArchivos((prev) => [...prev, ...lista])
                    }}
                  />
                  {archivos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {archivos.map((a, i) => (
                        <div key={a.url} className="relative">
                          <Miniatura
                            nombre={a.archivo.name}
                            url={a.url}
                            onAbrir={() => setVisor({ nombre: a.archivo.name, url: a.url })}
                          />
                          <button
                            type="button"
                            onClick={() => quitar(i)}
                            aria-label={`Quitar ${a.archivo.name}`}
                            className="absolute -right-1.5 -top-1.5 rounded-full bg-slate-700 p-0.5 text-white hover:bg-red-600"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <Boton type="submit" disabled={guardando || !descripcion.trim()}>
                  {guardando ? 'Guardando…' : avance === 100 ? 'Guardar y cerrar el caso' : 'Guardar seguimiento'}
                </Boton>
              </fieldset>
            </form>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
              {error}
            </p>
          )}

          {hallazgo.registros.length > 0 && (
            <div>
              <h3 className="mb-2 font-semibold text-slate-700">Historial ({hallazgo.registros.length})</h3>
              <ol className="flex flex-col gap-2">
                {[...hallazgo.registros].reverse().map((r) => (
                  <li key={r.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2 text-slate-500">
                      <span
                        className="rounded px-1.5 py-0.5 font-bold tabular-nums text-white"
                        style={{ backgroundColor: colorAvance(r.avance) }}
                      >
                        {r.avance}%
                      </span>
                      {r.fecha} {r.hora.slice(0, 5)} · {r.usuario?.nombre ?? '—'}
                      <span className="ml-auto">
                        {!guardando && <SelectorArchivos texto="Adjuntar" onElegir={(a) => adjuntar(r.id, a)} />}
                      </span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-slate-800">{r.descripcion}</p>
                    {r.evidencias.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {r.evidencias.map((e) => (
                          <Miniatura
                            key={e.id}
                            nombre={e.nombre_archivo}
                            url={urls[e.ruta]}
                            onAbrir={() => setVisor({ nombre: e.nombre_archivo, url: urls[e.ruta] })}
                          />
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <Boton variante="secundario" onClick={onClose} disabled={guardando}>
            Cerrar ventana
          </Boton>
        </div>
      </Modal>
      <VisorArchivo archivo={visor} onClose={() => setVisor(null)} />
    </>
  )
}

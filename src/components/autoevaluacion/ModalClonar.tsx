import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { obtenerCriterios } from '../../lib/criterios'
import type { Respuesta } from '../../lib/calculos'
import { RESOLUCIONES, type ResolucionKey } from '../../domain/resoluciones'
import { Boton, Modal, SelectorMultiple, Spinner } from '../ui/ui'

type Arrastre = { criterioId: number; respuesta: Respuesta; observacion: string | null }
type Origen = {
  resolucion: ResolucionKey
  procesoId: string
  codigo: string
  empresaId: number
  sedeId: number
  empresa: string
  sede: string
  servicio: string
  fecha: string
  totalPreguntas: number
  pendientes: number
  arrastre: Arrastre[]
}
type Opcion = { id: number; nombre: string }

// Clonar una auto-evaluación (pedido 2026-12-29): misma Empresa y Sede, solo
// si el origen no tiene preguntas pendientes. Se copian únicamente las
// respuestas del bloque "Todos los servicios" (11.1 en Res. 3100, Cap. 5 en
// Res. 1732); las propias del servicio quedan en blanco.
export default function ModalClonar({
  origenId,
  onClose,
  onClonada,
}: {
  origenId: string
  onClose: () => void
  onClonada: (id: string) => void
}) {
  const navigate = useNavigate()
  const { perfil } = useAuth()
  const [origen, setOrigen] = useState<Origen | null>(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [servicios, setServicios] = useState<Opcion[]>([])
  const [periodicidades, setPeriodicidades] = useState<Opcion[]>([])
  const [modalidades, setModalidades] = useState<string[]>([])
  const [complejidades, setComplejidades] = useState<string[]>([])

  const [servicioId, setServicioId] = useState<number | null>(null)
  const [periodicidadId, setPeriodicidadId] = useState<number | null>(null)
  const [lugar, setLugar] = useState('')
  const [fecha, setFecha] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [modalidad, setModalidad] = useState<string[]>([])
  const [complejidad, setComplejidad] = useState<string[]>([])
  const [yaExiste, setYaExiste] = useState(false)
  // true = la copia inicia otra autoevaluación, con su propio código.
  const [procesoNuevo, setProcesoNuevo] = useState(false)

  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  // Cabecera ya creada cuyas respuestas no se alcanzaron a copiar: el
  // reintento completa ese mismo borrador en vez de crear otro.
  const [creadaId, setCreadaId] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    async function cargar() {
      const { data: cab, error: errorCab } = await supabase
        .from('autoevaluaciones')
        .select('*, empresa:empresas(nombre), sede:sedes(nombre), proceso:autoevaluaciones_procesos(codigo)')
        .eq('id', origenId)
        .single()
      if (errorCab || !cab) throw new Error('cabecera')
      const resolucion = (cab.resolucion ?? 'res1732') as ResolucionKey
      const cfg = RESOLUCIONES[resolucion]
      const columnasResp: string = `${cfg.columnaCriterioRespuesta}, respuesta, observacion`

      const [crit, resp, serv, per] = await Promise.all([
        obtenerCriterios(
          resolucion,
          cab[cfg.columnaServicioId],
          cab.modalidad_filtro ?? [],
          cab.complejidad_filtro ?? [],
        ),
        supabase.from('autoevaluaciones_respuestas').select(columnasResp).eq('autoevaluacion_id', origenId),
        supabase
          .from(cfg.tablaServicios)
          .select('id, nombre, activo')
          .neq('numeral', cfg.numeralUniversal)
          .order('nombre'),
        supabase.from('periodicidades').select('id, nombre').order('nombre'),
      ])
      if (crit.error || resp.error || serv.error || per.error) throw new Error('datos')
      if (!vigente) return

      const respuestas = new Map<number, Arrastre>()
      for (const r of (resp.data ?? []) as unknown as Record<string, unknown>[]) {
        const criterioId = r[cfg.columnaCriterioRespuesta] as number | null
        if (criterioId == null) continue
        respuestas.set(criterioId, {
          criterioId,
          respuesta: r.respuesta as Respuesta,
          observacion: r.observacion as string | null,
        })
      }
      const listaServicios = (serv.data ?? []) as (Opcion & { activo: boolean })[]
      setServicios(listaServicios.filter((s) => s.activo))
      setPeriodicidades((per.data ?? []) as Opcion[])
      setPeriodicidadId(cab.periodicidad_id)
      setLugar(cab.lugar ?? '')
      setOrigen({
        resolucion,
        procesoId: cab.proceso_id,
        codigo: cab.proceso?.codigo ?? '—',
        empresaId: cab.empresa_id,
        sedeId: cab.sede_id,
        empresa: cab.empresa?.nombre ?? '—',
        sede: cab.sede?.nombre ?? '—',
        servicio: listaServicios.find((s) => s.id === cab[cfg.columnaServicioId])?.nombre ?? '—',
        fecha: cab.fecha,
        totalPreguntas: crit.criterios.length,
        pendientes: crit.criterios.filter((c) => !respuestas.has(c.id)).length,
        arrastre: crit.criterios.flatMap((c) => {
          const r = c.esUniversal ? respuestas.get(c.id) : undefined
          return r ? [r] : []
        }),
      })
    }
    cargar().catch(() => {
      if (vigente) setErrorCarga('No se pudo consultar la auto-evaluación de origen. Cierra e intenta de nuevo.')
    })
    return () => {
      vigente = false
    }
  }, [origenId])

  // Al elegir Servicio: opciones de Modalidad/Complejidad y aviso si el
  // servicio ya está en la autoevaluación de origen.
  useEffect(() => {
    setModalidad([])
    setComplejidad([])
    setModalidades([])
    setComplejidades([])
    setYaExiste(false)
    if (!origen || !servicioId) return
    let vigente = true
    const cfg = RESOLUCIONES[origen.resolucion]
    Promise.all([
      supabase.from(cfg.tablaCriterios).select('modalidad, complejidad').eq(cfg.columnaServicioId, servicioId),
      supabase
        .from('autoevaluaciones')
        .select('id')
        .eq('proceso_id', origen.procesoId)
        .eq(cfg.columnaServicioId, servicioId)
        .limit(1),
    ]).then(([opciones, otras]) => {
      if (!vigente) return
      const unicos = (valores: (string | null)[]) =>
        Array.from(new Set(valores.filter((v): v is string => !!v))).sort()
      const filas = (opciones.data ?? []) as { modalidad: string | null; complejidad: string | null }[]
      setModalidades(unicos(filas.map((f) => f.modalidad)))
      setComplejidades(unicos(filas.map((f) => f.complejidad)))
      setYaExiste((otras.data ?? []).length > 0)
    })
    return () => {
      vigente = false
    }
  }, [origen, servicioId])

  async function clonar() {
    if (!origen || origen.pendientes > 0 || !servicioId || !periodicidadId || !fecha || !perfil) return
    const cfg = RESOLUCIONES[origen.resolucion]
    setError('')
    setGuardando(true)

    let id = creadaId
    if (!id) {
      let procesoId = origen.procesoId
      if (procesoNuevo) {
        const { data: nuevo, error: errorProceso } = await supabase.rpc('crear_proceso_autoevaluacion', {
          p_empresa: origen.empresaId,
          p_sede: origen.sedeId,
          p_resolucion: origen.resolucion,
        })
        if (errorProceso || !nuevo) {
          setGuardando(false)
          setError(`No se pudo clonar. ${errorProceso?.message ?? ''}`)
          return
        }
        procesoId = nuevo as string
      }
      const { data, error: errorCab } = await supabase
        .from('autoevaluaciones')
        .insert({
          empresa_id: origen.empresaId,
          sede_id: origen.sedeId,
          periodicidad_id: periodicidadId,
          lugar,
          fecha,
          usuario_id: perfil.id,
          resolucion: origen.resolucion,
          [cfg.columnaServicioId]: servicioId,
          modalidad_filtro: modalidad.length ? modalidad : null,
          complejidad_filtro: complejidad.length ? complejidad : null,
          estado: 'borrador',
          proceso_id: procesoId,
        })
        .select('id')
        .single()
      if (errorCab || !data) {
        setGuardando(false)
        setError(`No se pudo clonar. ${errorCab?.message ?? ''}`)
        return
      }
      id = data.id as string
      setCreadaId(id)
    }

    // En la misma autoevaluación las hereda la base de datos; reenviarlas
    // pisaría un cambio hecho por otro usuario mientras el modal está abierto.
    if (!procesoNuevo) {
      onClonada(id)
      return
    }

    const { error: errorResp } = await supabase.from('autoevaluaciones_respuestas').upsert(
      origen.arrastre.map((r) => ({
        autoevaluacion_id: id,
        [cfg.columnaCriterioRespuesta]: r.criterioId,
        respuesta: r.respuesta,
        observacion: r.observacion,
      })),
      { onConflict: `autoevaluacion_id,${cfg.columnaCriterioRespuesta}` },
    )
    setGuardando(false)
    if (errorResp) {
      setError(
        'La auto-evaluación se creó como borrador, pero no se copiaron las respuestas. Pulsa Reintentar para completarla.',
      )
      return
    }
    onClonada(id)
  }

  const cerrar = () => {
    if (!guardando) onClose()
  }
  const etiquetaUniversal = origen ? RESOLUCIONES[origen.resolucion].labelUniversal : ''

  return (
    <Modal open onClose={cerrar} titulo="Clonar auto-evaluación" ancho="max-w-2xl">
      {errorCarga ? (
        <>
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorCarga}
          </p>
          <Boton variante="secundario" onClick={cerrar} className="w-full">
            Cerrar
          </Boton>
        </>
      ) : !origen ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : origen.pendientes > 0 ? (
        <>
          <p className="mb-4 text-xs text-slate-600">
            La auto-evaluación de <strong>{origen.servicio}</strong> no se puede clonar todavía: tiene{' '}
            <strong>
              {origen.pendientes} de {origen.totalPreguntas} preguntas pendientes
            </strong>
            . Complétalas y vuelve a intentarlo.
          </p>
          <div className="flex gap-2">
            <Boton variante="secundario" onClick={cerrar} className="flex-1">
              Cerrar
            </Boton>
            <Boton onClick={() => navigate(`/nueva/${origenId}`)} className="flex-1">
              Ir a completarla
            </Boton>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-600">
            Origen: <strong>{origen.servicio}</strong> del {origen.fecha}. Se copiarán las{' '}
            <strong>{origen.arrastre.length} respuestas</strong> de {etiquetaUniversal} (Todos los servicios) con sus
            observaciones. Las preguntas propias del servicio quedarán en blanco.
          </p>
          <fieldset disabled={guardando || !!creadaId} className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
            <div>
              <span className="mb-1 block font-medium text-slate-600">Empresa</span>
              <div className="campo bg-slate-50 py-1.5 text-slate-500">{origen.empresa}</div>
            </div>
            <div>
              <span className="mb-1 block font-medium text-slate-600">Sede</span>
              <div className="campo bg-slate-50 py-1.5 text-slate-500">{origen.sede}</div>
            </div>
            <label className="sm:col-span-2">
              <span className="mb-1 block font-medium text-slate-600">Autoevaluación</span>
              <select
                value={procesoNuevo ? 'nueva' : 'misma'}
                onChange={(e) => setProcesoNuevo(e.target.value === 'nueva')}
                className="campo py-1.5"
              >
                <option value="misma">{origen.codigo} (la misma del origen)</option>
                <option value="nueva">Iniciar una autoevaluación nueva</option>
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block font-medium text-slate-600">Servicio a evaluar</span>
              <select
                value={servicioId ?? ''}
                onChange={(e) => setServicioId(e.target.value ? Number(e.target.value) : null)}
                className="campo py-1.5"
              >
                <option value="">Selecciona…</option>
                {servicios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="mb-1 block font-medium text-slate-600">Periodicidad</span>
              <select
                value={periodicidadId ?? ''}
                onChange={(e) => setPeriodicidadId(e.target.value ? Number(e.target.value) : null)}
                className="campo py-1.5"
              >
                <option value="">Selecciona…</option>
                {periodicidades.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="mb-1 block font-medium text-slate-600">Fecha inicio</span>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="campo py-1.5" />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block font-medium text-slate-600">Lugar</span>
              <input value={lugar} onChange={(e) => setLugar(e.target.value)} className="campo py-1.5" />
            </label>
            {servicioId && (
              <>
                <div className="sm:col-span-2">
                  <span className="mb-1 block font-medium text-slate-600">Modalidad</span>
                  <SelectorMultiple opciones={modalidades} seleccionados={modalidad} onCambiar={setModalidad} />
                </div>
                <div className="sm:col-span-2">
                  <span className="mb-1 block font-medium text-slate-600">Complejidad</span>
                  <SelectorMultiple opciones={complejidades} seleccionados={complejidad} onCambiar={setComplejidad} />
                </div>
              </>
            )}
          </fieldset>
          {yaExiste && !procesoNuevo && !creadaId && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Este servicio ya está en {origen.codigo}. Elige otro servicio o inicia una autoevaluación nueva.
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <Boton variante="secundario" onClick={cerrar} disabled={guardando} className="flex-1">
              Cancelar
            </Boton>
            <Boton
              onClick={clonar}
              disabled={guardando || !servicioId || !periodicidadId || !fecha || (yaExiste && !procesoNuevo && !creadaId)}
              className="flex-1"
            >
              {guardando ? 'Clonando…' : creadaId ? 'Reintentar' : 'Clonar'}
            </Boton>
          </div>
        </>
      )}
    </Modal>
  )
}

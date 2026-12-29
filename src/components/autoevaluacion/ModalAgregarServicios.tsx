import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { RESOLUCIONES, type ResolucionKey } from '../../domain/resoluciones'
import { Boton, Modal, SelectorMultiple, Spinner } from '../ui/ui'

type Servicio = { id: number; nombre: string; activo: boolean }
type Seleccion = {
  id: number
  nombre: string
  // null = todavía consultando las opciones del servicio.
  opciones: { modalidad: string[]; complejidad: string[] } | null
  modalidad: string[]
  complejidad: string[]
}
type Datos = {
  resolucion: ResolucionKey
  codigo: string
  empresaId: number
  sedeId: number
  empresa: string
  sede: string
  disponibles: Servicio[]
  incluidos: string[]
}

const unicos = (valores: (string | null)[]) =>
  Array.from(new Set(valores.filter((v): v is string => !!v))).sort()

// Agregar servicios a una autoevaluación existente (pedido 2026-12-29). La
// Empresa, la Sede y la Resolución son las del código AE-…; la base de datos
// copia las respuestas de "Todos los servicios" y rechaza los repetidos.
export default function ModalAgregarServicios({
  procesoId,
  onClose,
  onAgregados,
}: {
  procesoId: string
  onClose: () => void
  onAgregados: () => void
}) {
  const navigate = useNavigate()
  const { perfil } = useAuth()
  const [datos, setDatos] = useState<Datos | null>(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [periodicidades, setPeriodicidades] = useState<{ id: number; nombre: string }[]>([])
  const [periodicidadId, setPeriodicidadId] = useState<number | null>(null)
  const [lugar, setLugar] = useState('')
  const [fecha, setFecha] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [busqueda, setBusqueda] = useState('')
  const [seleccion, setSeleccion] = useState<Seleccion[]>([])
  const [agregados, setAgregados] = useState<{ id: string; servicioId: number; nombre: string }[]>([])
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    async function cargar() {
      const { data: filas, error: errorFilas } = await supabase
        .from('autoevaluaciones')
        .select('*, empresa:empresas(nombre), sede:sedes(nombre), proceso:autoevaluaciones_procesos(codigo)')
        .eq('proceso_id', procesoId)
        .order('creado_en', { ascending: false })
      const cab = filas?.[0]
      if (errorFilas || !cab) throw new Error('cabecera')
      const resolucion = (cab.resolucion ?? 'res1732') as ResolucionKey
      const cfg = RESOLUCIONES[resolucion]
      const [serv, per] = await Promise.all([
        supabase
          .from(cfg.tablaServicios)
          .select('id, nombre, activo')
          .neq('numeral', cfg.numeralUniversal)
          .order('nombre'),
        supabase.from('periodicidades').select('id, nombre').order('nombre'),
      ])
      if (serv.error || per.error) throw new Error('catálogos')
      if (!vigente) return
      const servicios = (serv.data ?? []) as Servicio[]
      const incluidos = new Set((filas ?? []).map((f) => f[cfg.columnaServicioId] as number))
      setPeriodicidades(per.data ?? [])
      setPeriodicidadId(cab.periodicidad_id)
      setLugar(cab.lugar ?? '')
      setDatos({
        resolucion,
        codigo: cab.proceso?.codigo ?? '—',
        empresaId: cab.empresa_id,
        sedeId: cab.sede_id,
        empresa: cab.empresa?.nombre ?? '—',
        sede: cab.sede?.nombre ?? '—',
        disponibles: servicios.filter((s) => s.activo && !incluidos.has(s.id)),
        incluidos: servicios.filter((s) => incluidos.has(s.id)).map((s) => s.nombre),
      })
    }
    cargar().catch(() => {
      if (vigente) setErrorCarga('No se pudo consultar la autoevaluación. Cierra e intenta de nuevo.')
    })
    return () => {
      vigente = false
    }
  }, [procesoId])

  const actualizar = (id: number, cambio: Partial<Seleccion>) =>
    setSeleccion((prev) => prev.map((s) => (s.id === id ? { ...s, ...cambio } : s)))

  async function alternar(servicio: Servicio) {
    if (!datos) return
    if (seleccion.some((s) => s.id === servicio.id)) {
      setSeleccion((prev) => prev.filter((s) => s.id !== servicio.id))
      return
    }
    setSeleccion((prev) => [
      ...prev,
      { id: servicio.id, nombre: servicio.nombre, opciones: null, modalidad: [], complejidad: [] },
    ])
    const cfg = RESOLUCIONES[datos.resolucion]
    const { data, error: errorOpciones } = await supabase
      .from(cfg.tablaCriterios)
      .select('modalidad, complejidad')
      .eq(cfg.columnaServicioId, servicio.id)
    if (errorOpciones) {
      setSeleccion((prev) => prev.filter((s) => s.id !== servicio.id))
      setError(`No se pudieron consultar las opciones de ${servicio.nombre}. Vuelve a marcarlo.`)
      return
    }
    const filas = (data ?? []) as { modalidad: string | null; complejidad: string | null }[]
    actualizar(servicio.id, {
      opciones: {
        modalidad: unicos(filas.map((f) => f.modalidad)),
        complejidad: unicos(filas.map((f) => f.complejidad)),
      },
    })
  }

  const pendientes = seleccion.filter((s) => !agregados.some((a) => a.servicioId === s.id))

  async function agregar() {
    if (!datos || !periodicidadId || !fecha || !perfil || pendientes.length === 0) return
    const cfg = RESOLUCIONES[datos.resolucion]
    setError('')
    setGuardando(true)
    // Uno por uno: cada servicio hereda cientos de respuestas en la base de
    // datos y juntos podrían superar el tiempo máximo de una consulta.
    let huboCambios = false
    for (const s of pendientes) {
      const { data, error: errorInsert } = await supabase
        .from('autoevaluaciones')
        .insert({
          empresa_id: datos.empresaId,
          sede_id: datos.sedeId,
          periodicidad_id: periodicidadId,
          lugar,
          fecha,
          usuario_id: perfil.id,
          resolucion: datos.resolucion,
          [cfg.columnaServicioId]: s.id,
          modalidad_filtro: s.modalidad.length ? s.modalidad : null,
          complejidad_filtro: s.complejidad.length ? s.complejidad : null,
          estado: 'borrador',
          proceso_id: procesoId,
        })
        .select('id')
        .single()
      if (errorInsert || !data) {
        setError(
          errorInsert?.code === '23505'
            ? `${s.nombre} ya fue agregado a ${datos.codigo} por otro usuario. Quítalo de la selección para continuar.`
            : `No se pudo agregar ${s.nombre}. ${errorInsert?.message ?? ''}`,
        )
        break
      }
      huboCambios = true
      setAgregados((prev) => [...prev, { id: data.id as string, servicioId: s.id, nombre: s.nombre }])
    }
    setGuardando(false)
    if (huboCambios) onAgregados()
  }

  const cerrar = () => {
    if (!guardando) onClose()
  }
  const terminado = agregados.length > 0 && pendientes.length === 0 && !guardando
  const visibles = (datos?.disponibles ?? []).filter((s) =>
    s.nombre.toLocaleLowerCase('es').includes(busqueda.trim().toLocaleLowerCase('es')),
  )

  return (
    <Modal
      open
      onClose={cerrar}
      titulo={`Agregar servicios${datos ? ` a ${datos.codigo}` : ''}`}
      ancho="max-w-2xl"
    >
      {errorCarga ? (
        <>
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorCarga}
          </p>
          <Boton variante="secundario" onClick={cerrar} className="w-full">
            Cerrar
          </Boton>
        </>
      ) : !datos ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : terminado ? (
        <>
          <p className="mb-3 text-xs text-slate-600">
            {agregados.length === 1 ? 'Se agregó 1 servicio' : `Se agregaron ${agregados.length} servicios`} a{' '}
            <strong>{datos.codigo}</strong> como borrador.
          </p>
          <ul className="mb-4 divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
            {agregados.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-slate-700">{a.nombre}</span>
                <button
                  onClick={() => navigate(`/nueva/${a.id}`)}
                  className="shrink-0 font-medium text-azul2 hover:underline"
                >
                  Diligenciar
                </button>
              </li>
            ))}
          </ul>
          <Boton onClick={cerrar} className="w-full">
            Cerrar
          </Boton>
        </>
      ) : datos.disponibles.length === 0 ? (
        <>
          <p className="mb-4 text-xs text-slate-600">
            <strong>{datos.codigo}</strong> ya incluye todos los servicios activos de{' '}
            {RESOLUCIONES[datos.resolucion].labelCorto}.
          </p>
          <Boton variante="secundario" onClick={cerrar} className="w-full">
            Cerrar
          </Boton>
        </>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-600">
            {RESOLUCIONES[datos.resolucion].labelCorto} · {datos.empresa} · Sede {datos.sede}.
            {RESOLUCIONES[datos.resolucion].tieneUniversal !== false &&
              ` Los servicios nuevos toman las respuestas de ${RESOLUCIONES[datos.resolucion].labelUniversal} (Todos los servicios) que ya tenga la autoevaluación; sus preguntas propias quedan en blanco.`}
          </p>
          <fieldset disabled={guardando} className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label>
                <span className="mb-1 block font-medium text-slate-600">
                  Servicios por agregar ({seleccion.length} de {datos.disponibles.length})
                </span>
                <input
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar servicio"
                  className="campo py-1.5"
                />
              </label>
              <div className="mt-1.5 max-h-44 overflow-y-auto rounded-lg border border-slate-200 py-1">
                {visibles.length === 0 ? (
                  <p className="px-3 py-1.5 text-slate-400">Ningún servicio coincide con la búsqueda.</p>
                ) : (
                  visibles.map((s) => (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={seleccion.some((x) => x.id === s.id)}
                        disabled={agregados.some((a) => a.servicioId === s.id)}
                        onChange={() => alternar(s)}
                      />
                      <span className="text-slate-700">{s.nombre}</span>
                      {agregados.some((a) => a.servicioId === s.id) && (
                        <span className="ml-auto text-emerald-700">Agregado</span>
                      )}
                    </label>
                  ))
                )}
              </div>
              {datos.incluidos.length > 0 && (
                <p className="mt-1 text-[11px] text-slate-500">Ya incluidos: {datos.incluidos.join('; ')}.</p>
              )}
            </div>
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
            {pendientes.map((s) => (
              <div key={s.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:col-span-2">
                <p className="mb-2 font-semibold text-azul">{s.nombre}</p>
                {!s.opciones ? (
                  <Spinner />
                ) : (
                  <div className="flex flex-col gap-2">
                    <div>
                      <span className="mb-1 block font-medium text-slate-600">Modalidad</span>
                      <SelectorMultiple
                        opciones={s.opciones.modalidad}
                        seleccionados={s.modalidad}
                        onCambiar={(modalidad) => actualizar(s.id, { modalidad })}
                      />
                    </div>
                    <div>
                      <span className="mb-1 block font-medium text-slate-600">Complejidad</span>
                      <SelectorMultiple
                        opciones={s.opciones.complejidad}
                        seleccionados={s.complejidad}
                        onCambiar={(complejidad) => actualizar(s.id, { complejidad })}
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </fieldset>
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <Boton variante="secundario" onClick={cerrar} disabled={guardando} className="flex-1">
              {agregados.length ? 'Cerrar' : 'Cancelar'}
            </Boton>
            <Boton
              onClick={agregar}
              disabled={
                guardando || !periodicidadId || !fecha || pendientes.length === 0 || pendientes.some((s) => !s.opciones)
              }
              className="flex-1"
            >
              {guardando
                ? `Agregando… (${agregados.length} de ${seleccion.length})`
                : pendientes.length > 1
                  ? `Agregar ${pendientes.length} servicios`
                  : 'Agregar servicio'}
            </Boton>
          </div>
        </>
      )}
    </Modal>
  )
}

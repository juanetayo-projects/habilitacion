import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Clock, FileDown, Gauge } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { ETIQUETA_ESTADO, cargarHallazgos, estadoDe, type EstadoCaso, type Hallazgo } from '../lib/seguimientos'
import { Badge, Boton, Card, FilterBar, MetricCard, Modal, PageHeader, Spinner } from '../components/ui/ui'
import BarraAvance from '../components/seguimiento/Avance'
import ModalSeguimiento from '../components/seguimiento/ModalSeguimiento'
import { RESOLUCIONES, type ResolucionKey } from '../domain/resoluciones'

type Proceso = {
  id: string
  codigo: string
  resolucion: ResolucionKey
  empresa: { nombre: string } | null
  sede: { nombre: string } | null
  autoevaluaciones: {
    id: string
    servicio_res1732: { nombre: string } | null
    servicio_res3100: { nombre: string } | null
    servicio_iso9001: { nombre: string } | null
  }[]
}
const COMUNES = 'comunes'
const TONO: Record<EstadoCaso, 'peligro' | 'advertencia' | 'exito'> = {
  sin_iniciar: 'peligro',
  en_curso: 'advertencia',
  cerrado: 'exito',
}

// Seguimiento de los "No cumple" de una autoevaluación (pedido 2026-12-29).
export default function Seguimiento() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [parametros, setParametros] = useSearchParams()
  const servicio = parametros.get('servicio') ?? ''
  const [procesos, setProcesos] = useState<Proceso[] | null>(null)
  const [hallazgos, setHallazgos] = useState<Hallazgo[] | null>(null)
  const [error, setError] = useState('')
  const [estandar, setEstandar] = useState('')
  const [estado, setEstado] = useState<'' | EstadoCaso>('')
  const [busqueda, setBusqueda] = useState('')
  const [abierto, setAbierto] = useState<Hallazgo | null>(null)
  const [exportando, setExportando] = useState(false)
  const [errorExportar, setErrorExportar] = useState('')

  useEffect(() => {
    supabase
      .from('autoevaluaciones_procesos')
      .select(
        'id, codigo, resolucion, empresa:empresas(nombre), sede:sedes(nombre), autoevaluaciones(id, servicio_res1732:servicios_res1732(nombre), servicio_res3100:servicios_res3100(nombre), servicio_iso9001:servicios_iso9001(nombre))',
      )
      .order('creado_en', { ascending: false })
      .then(({ data, error: e }) => {
        if (e) setError('No se pudieron consultar las autoevaluaciones. Actualiza la página.')
        setProcesos(((data as unknown as Proceso[]) ?? []).filter((p) => p.autoevaluaciones.length > 0))
      })
  }, [])

  const proceso = procesos?.find((p) => p.id === id)
  useEffect(() => {
    if (!id && procesos?.length) navigate(`/seguimiento/${procesos[0].id}`, { replace: true })
  }, [id, procesos, navigate])

  const recargar = useCallback(async () => {
    if (!id) return
    try {
      const lista = await cargarHallazgos(id)
      setHallazgos(lista)
      setError('')
      // El caso recién creado cambia de clave: se ubica por su pregunta.
      setAbierto((prev) =>
        prev
          ? (lista.find((h) => h.seguimiento_id && h.seguimiento_id === prev.seguimiento_id) ??
            lista.findLast(
              (h) => h.criterio_id === prev.criterio_id && h.autoevaluacion_id === prev.autoevaluacion_id,
            ) ??
            null)
          : null,
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [id])
  useEffect(() => {
    setHallazgos(null)
    setAbierto(null)
    setEstandar('')
    recargar()
  }, [recargar])

  const cfg = proceso ? RESOLUCIONES[proceso.resolucion] : null
  const nombreComunes = cfg ? `${cfg.numeralUniversal} · Todos los servicios` : ''
  const nombres = useMemo(
    () =>
      new Map(
        proceso?.autoevaluaciones.map((a) => [
          a.id,
          (a.servicio_res1732 ?? a.servicio_res3100 ?? a.servicio_iso9001)?.nombre ?? '—',
        ]),
      ),
    [proceso],
  )
  const servicioDe = (h: Hallazgo) => (h.autoevaluacion_id ? (nombres.get(h.autoevaluacion_id) ?? '—') : nombreComunes)

  // Los comunes también son hallazgos de cada servicio.
  const delServicio = (hallazgos ?? []).filter((h) =>
    !servicio ? true : servicio === COMUNES ? !h.autoevaluacion_id : !h.autoevaluacion_id || h.autoevaluacion_id === servicio,
  )
  const estandares = Array.from(new Set(delServicio.map((h) => h.estandar)))
  const texto = busqueda.trim().toLowerCase()
  const visibles = delServicio.filter(
    (h) =>
      (!estandar || h.estandar === estandar) &&
      (!estado || estadoDe(h) === estado) &&
      (!texto || `${h.numeral} ${h.pregunta} ${h.hallazgo ?? ''}`.toLowerCase().includes(texto)),
  )
  const grupos = Array.from(new Set(visibles.map((h) => `${servicioDe(h)}|${h.estandar}`)))
    .map((clave) => {
      const items = visibles.filter((h) => `${servicioDe(h)}|${h.estandar}` === clave)
      return { clave, servicio: servicioDe(items[0]), estandar: items[0].estandar, comun: !items[0].autoevaluacion_id, items }
    })
    .sort((a, b) => Number(b.comun) - Number(a.comun) || a.servicio.localeCompare(b.servicio))
  const contar = (e: EstadoCaso) => delServicio.filter((h) => estadoDe(h) === e).length
  const promedio = delServicio.length
    ? Math.round(delServicio.reduce((n, h) => n + h.avance, 0) / delServicio.length)
    : 0

  async function exportar() {
    if (!proceso || !cfg) return
    setExportando(true)
    try {
      const { exportarSeguimientoExcel } = await import('../lib/exportarSeguimiento')
      const filtros = [
        servicio && (servicio === COMUNES ? nombreComunes : nombres.get(servicio)),
        estandar,
        estado && ETIQUETA_ESTADO[estado],
        texto && `«${busqueda.trim()}»`,
      ].filter(Boolean)
      await exportarSeguimientoExcel({
        codigo: proceso.codigo,
        resolucion: cfg.label,
        detalle: `${proceso.empresa?.nombre ?? '—'} · ${proceso.sede?.nombre ?? '—'} · Filtros: ${filtros.join(', ') || 'ninguno'}`,
        hallazgos: grupos.flatMap((g) => g.items),
        servicioDe,
      })
    } catch (e) {
      // Si falló la carga del módulo, AvisoVersion ya muestra el mensaje.
      const mensaje = e instanceof Error ? e.message : String(e)
      if (!/dynamically imported module|module script/i.test(mensaje)) setErrorExportar(mensaje)
    } finally {
      setExportando(false)
    }
  }

  if (!procesos)
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    )

  return (
    <div>
      <PageHeader
        titulo="Seguimiento de hallazgos"
        acciones={
          <Boton
            variante="secundario"
            onClick={exportar}
            disabled={exportando || visibles.length === 0}
            className="flex items-center gap-1.5"
          >
            <FileDown size={15} /> {exportando ? 'Exportando…' : 'Exportar Excel'}
          </Boton>
        }
      />
      <FilterBar>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Grupo de Autoevaluación</span>
          <select value={id ?? ''} onChange={(e) => navigate(`/seguimiento/${e.target.value}`)} className="campo">
            {procesos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.codigo} · {p.sede?.nombre} · {RESOLUCIONES[p.resolucion].labelCorto}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Servicio</span>
          <select
            value={servicio}
            onChange={(e) => {
              setParametros(e.target.value ? { servicio: e.target.value } : {}, { replace: true })
              setEstandar('')
            }}
            className="campo max-w-64"
          >
            <option value="">Todos</option>
            {cfg?.tieneUniversal !== false && <option value={COMUNES}>{nombreComunes}</option>}
            {Array.from(nombres, ([valor, nombre]) => (
              <option key={valor} value={valor}>
                {nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Estándar</span>
          <select value={estandar} onChange={(e) => setEstandar(e.target.value)} className="campo max-w-64">
            <option value="">Todos</option>
            {estandares.map((e) => (
              <option key={e} value={e}>
                {e.replace('Estándar de ', '')}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Estado</span>
          <select value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)} className="campo">
            <option value="">Todos</option>
            {(Object.keys(ETIQUETA_ESTADO) as EstadoCaso[]).map((e) => (
              <option key={e} value={e}>
                {ETIQUETA_ESTADO[e]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-40 flex-1 text-xs">
          <span className="mb-1 block font-medium text-slate-600">Buscar pregunta o hallazgo</span>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className="campo" />
        </label>
      </FilterBar>

      {error ? (
        <Card>
          <p role="alert" className="mb-3 text-xs text-red-700">
            {error}
          </p>
          <Boton onClick={recargar}>Reintentar</Boton>
        </Card>
      ) : procesos.length === 0 ? (
        <Card>
          <p className="py-6 text-center text-xs text-slate-500">Todavía no hay auto-evaluaciones.</p>
        </Card>
      ) : !hallazgos ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard titulo="Sin iniciar" valor={contar('sin_iniciar')} icono={<AlertTriangle size={16} />} tono="peligro" />
            <MetricCard titulo="En curso" valor={contar('en_curso')} icono={<Clock size={16} />} tono="advertencia" />
            <MetricCard titulo="Cerrados" valor={contar('cerrado')} icono={<CheckCircle2 size={16} />} tono="exito" />
            <MetricCard
              titulo="Avance promedio"
              valor={`${promedio}%`}
              icono={<Gauge size={16} />}
              sub={`${delServicio.length} hallazgos`}
            />
          </div>
          {grupos.length === 0 && (
            <Card>
              <p className="py-6 text-center text-xs text-slate-500">
                {delServicio.length === 0
                  ? 'No hay respuestas en «No cumple».'
                  : 'Ningún hallazgo coincide con los filtros.'}
              </p>
            </Card>
          )}
          <div className="flex flex-col gap-3">
            {grupos.map((g) => (
              <Card key={g.clave} className="!p-0">
                <div className="flex flex-wrap items-baseline gap-x-2 rounded-t-xl bg-azul px-3 py-2 text-xs text-white">
                  <h2 className="font-semibold">{g.estandar}</h2>
                  <span className="text-white/80">
                    {g.servicio} · {g.items.length} {g.items.length === 1 ? 'hallazgo' : 'hallazgos'}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] table-fixed text-left text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600">
                        <th className="w-28 px-3 py-1.5 font-medium">No.</th>
                        <th className="px-3 py-1.5 font-medium">Pregunta</th>
                        <th className="w-1/4 px-3 py-1.5 font-medium">Hallazgo</th>
                        <th className="w-36 px-3 py-1.5 font-medium">Avance</th>
                        <th className="w-24 px-3 py-1.5 font-medium">Estado</th>
                        <th className="w-28 px-3 py-1.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {g.items.map((h) => {
                        const e = estadoDe(h)
                        return (
                          <tr key={h.clave} className="align-top hover:bg-slate-50">
                            <td className="px-3 py-2 font-bold tabular-nums text-azul">{h.numeral}</td>
                            <td className="px-3 py-2 text-slate-700">
                              <p className="line-clamp-3" title={h.pregunta}>
                                {h.pregunta}
                              </p>
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              <p className="line-clamp-3" title={h.hallazgo ?? ''}>
                                {h.hallazgo ?? 'Sin observación'}
                              </p>
                            </td>
                            <td className="px-3 py-2">
                              <BarraAvance avance={h.avance} />
                            </td>
                            <td className="px-3 py-2">
                              <Badge tono={TONO[e]}>{ETIQUETA_ESTADO[e]}</Badge>
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                onClick={() => setAbierto(h)}
                                aria-label={`${e === 'cerrado' ? 'Ver' : 'Registrar'} seguimiento ${h.numeral}`}
                                className="font-medium text-azul2 hover:underline"
                              >
                                {e === 'cerrado' ? 'Ver' : 'Registrar'}
                                {h.registros.length > 0 && ` (${h.registros.length})`}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      {abierto && proceso && (
        <ModalSeguimiento
          key={abierto.criterio_id}
          hallazgo={abierto}
          autoevaluacionId={abierto.autoevaluacion_id ?? proceso.autoevaluaciones[0].id}
          servicio={servicioDe(abierto)}
          onClose={() => setAbierto(null)}
          onGuardado={recargar}
        />
      )}
      <Modal open={!!errorExportar} onClose={() => setErrorExportar('')} titulo="No se pudo generar el Excel">
        <p className="mb-4 text-xs text-slate-600">Vuelve a intentarlo. Detalle: {errorExportar}</p>
        <Boton onClick={() => setErrorExportar('')} className="w-full">
          Entendido
        </Boton>
      </Modal>
    </div>
  )
}

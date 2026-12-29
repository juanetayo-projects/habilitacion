import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, X, MinusCircle, Loader2, ArrowLeft, FileDown, ListChecks, Pencil, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { calcularAvance, type Avance, type Respuesta } from '../lib/calculos'
import { numeroMostrado, obtenerCriterios, type Criterio } from '../lib/criterios'
import { agruparEnBloques } from '../lib/bloques'
import { Boton, Card, Modal, PageHeader, SelectorMultiple, Spinner } from '../components/ui/ui'
import { RESOLUCIONES, RESOLUCION_KEYS, type ResolucionKey } from '../domain/resoluciones'

type Empresa = { id: number; nombre: string }
type Sede = { id: number; nombre: string; empresa_id: number }
type Periodicidad = { id: number; nombre: string }
// Catálogo de Servicios, normalizado entre resoluciones: cada resolución
// vive en sus propias tablas (servicios_res1732/servicios_res3100, con sus
// columnas grupo_res1732_id/grupo_res3100_id) — se seleccionan con alias
// (`grupo_id:...`, `grupo:...(nombre)`) para que el resto del componente no
// necesite saber en cuál resolución está trabajando.
type ServicioCatalogo = {
  id: number
  nombre: string
  descripcion: string | null
  estructura: string | null
  grupo_id: number
  activo: boolean
  grupo: { nombre: string } | null
}

// La numeración de "Item" se reinicia dentro de cada Estándar (ej. hay un
// "1." en Talento Humano y OTRO "1." distinto en Infraestructura) — agrupar
// solo por el número de item colisiona entre estándares. Se agrupa por
// Estándar (7 categorías reales, sin colisión); el número de item se sigue
// mostrando por fila (FilaCriterio).
const COLORES_ESTANDAR: Record<string, { borde: string; fondo: string; texto: string; badge: string }> = {
  'Estándar de Talento Humano': { borde: 'border-blue-500', fondo: 'bg-blue-50', texto: 'text-blue-700', badge: 'bg-blue-600' },
  'Estándar de Infraestructura': { borde: 'border-amber-500', fondo: 'bg-amber-50', texto: 'text-amber-700', badge: 'bg-amber-600' },
  'Estándar de Dotación': { borde: 'border-emerald-500', fondo: 'bg-emerald-50', texto: 'text-emerald-700', badge: 'bg-emerald-600' },
  'Estándar de Medicamentos, Dispositivos Médicos, Insumos y Otras Tecnologías en Salud': { borde: 'border-purple-500', fondo: 'bg-purple-50', texto: 'text-purple-700', badge: 'bg-purple-600' },
  'Estándar de Procesos Prioritarios': { borde: 'border-rose-500', fondo: 'bg-rose-50', texto: 'text-rose-700', badge: 'bg-rose-600' },
  'Estándar de Historia Clínica y Registros': { borde: 'border-cyan-500', fondo: 'bg-cyan-50', texto: 'text-cyan-700', badge: 'bg-cyan-600' },
  'Estándar de Interdependencia': { borde: 'border-orange-500', fondo: 'bg-orange-50', texto: 'text-orange-700', badge: 'bg-orange-600' },
}
const COLOR_ESTANDAR_DEFECTO = { borde: 'border-slate-400', fondo: 'bg-slate-50', texto: 'text-slate-700', badge: 'bg-slate-600' }
function colorDeEstandar(estandar: string) {
  return COLORES_ESTANDAR[estandar] ?? COLOR_ESTANDAR_DEFECTO
}

// Fondo del bloque "Todos los servicios" vs. el propio del servicio —
// independiente del color de cada Estándar, que se repite en ambos.
const COLOR_UNIVERSAL = { fondo: 'bg-slate-100', fondoItem: 'bg-slate-50' }
const COLOR_PROPIO = { fondo: 'bg-teal-50', fondoItem: 'bg-teal-50/50' }
type FiltroRespuestaValor = Respuesta | 'todos' | 'pendiente'
type Proceso = { id: string; codigo: string; creado_en: string }
const PROCESO_NUEVO = 'nuevo'
type RespuestaLocal = { respuesta: Respuesta; observacion: string; respuestaId?: number }
// Características de la auto-evaluación: lo que se diligencia al crearla.
type Caracteristicas = {
  empresaId: number | null
  sedeId: number | null
  periodicidadId: number | null
  lugar: string
  fecha: string
  servicioResId: number | null
  modalidadFiltro: string[]
  complejidadFiltro: string[]
}
type Compromiso = {
  respuestaId: number
  descripcion_actividad: string
  responsable: string
  fecha_compromiso: string
  archivo?: File
  guardado: boolean
}

export default function NuevaAutoevaluacion() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { perfil } = useAuth()
  const esAdmin = perfil?.role === 'admin'

  const [cargandoInicial, setCargandoInicial] = useState(true)
  const [paso, setPaso] = useState<'resolucion' | 'cabecera' | 'responder' | 'cierre'>('resolucion')
  const [resolucion, setResolucion] = useState<ResolucionKey | null>(null)

  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [sedes, setSedes] = useState<Sede[]>([])
  const [periodicidades, setPeriodicidades] = useState<Periodicidad[]>([])
  // Servicio = columna G/columna "Servicios" del Excel de cada resolución.
  const [serviciosRes, setServiciosRes] = useState<ServicioCatalogo[]>([])

  const [empresaId, setEmpresaId] = useState<number | null>(null)
  const [sedeId, setSedeId] = useState<number | null>(null)
  const [periodicidadId, setPeriodicidadId] = useState<number | null>(null)
  const [lugar, setLugar] = useState('')
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10))
  const [servicioResId, setServicioResId] = useState<number | null>(null)

  const [modalidades, setModalidades] = useState<string[]>([])
  const [complejidades, setComplejidades] = useState<string[]>([])
  // Multi-selección (pedido 2026-08-28, punto 8): arrays vacíos = "Todas".
  const [modalidadFiltro, setModalidadFiltro] = useState<string[]>([])
  const [complejidadFiltro, setComplejidadFiltro] = useState<string[]>([])

  const [autoevaluacionId, setAutoevaluacionId] = useState<string | null>(id ?? null)
  const [estado, setEstado] = useState<'borrador' | 'finalizada'>('borrador')
  const [criterios, setCriterios] = useState<Criterio[]>([])
  const [respuestas, setRespuestas] = useState<Record<number, RespuestaLocal>>({})
  const [guardando, setGuardando] = useState<number | null>(null)
  const [cargandoCriterios, setCargandoCriterios] = useState(false)

  const [compromisos, setCompromisos] = useState<Record<number, Compromiso>>({})
  const [enviandoCierre, setEnviandoCierre] = useState(false)
  const [exportando, setExportando] = useState(false)
  const [errorExportar, setErrorExportar] = useState('')
  const [confirmarSalir, setConfirmarSalir] = useState(false)
  const [duplicado, setDuplicado] = useState<{ id: string; estado: 'borrador' | 'finalizada'; fecha: string } | null>(
    null,
  )
  // Proceso = autoevaluación que agrupa los servicios de una Empresa y Sede
  // (pedido 2026-12-29). Por defecto, el servicio nuevo entra al más reciente.
  const [procesos, setProcesos] = useState<Proceso[]>([])
  const [procesoElegido, setProcesoElegido] = useState('')
  const [proceso, setProceso] = useState<{ id: string; codigo: string; servicios: number } | null>(null)
  const [verificandoDuplicado, setVerificandoDuplicado] = useState(false)
  // Edición de las características de una auto-evaluación ya creada (pedido
  // 2026-12-15): solo administrador. Guarda los valores originales para
  // poder cancelar; null = no se está editando. La base de datos aplica la
  // misma regla (migración 0025).
  const [originales, setOriginales] = useState<Caracteristicas | null>(null)
  const [guardandoCabecera, setGuardandoCabecera] = useState(false)
  const [errorCabecera, setErrorCabecera] = useState('')
  const [cambioPendiente, setCambioPendiente] = useState<{
    criterios: Criterio[]
    descartadas: { criterioId: number; respuestaId: number }[]
    // Autoevaluación a la que pasa si cambian Empresa o Sede.
    destino: string | null
  } | null>(null)

  const servicioSeleccionado = serviciosRes.find((s) => s.id === servicioResId)

  useEffect(() => {
    cargarCatalogosBase()
  }, [])

  useEffect(() => {
    if (resolucion) cargarServicios(resolucion)
  }, [resolucion])

  useEffect(() => {
    if (id) cargarDraftExistente(id)
    else setCargandoInicial(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    setProcesos([])
    setProcesoElegido('')
    if (!resolucion || !empresaId || !sedeId || paso !== 'cabecera') return
    let vigente = true
    consultarProcesos(empresaId, sedeId, resolucion).then((lista) => {
      if (!vigente) return
      setProcesos(lista)
      setProcesoElegido(lista[0]?.id ?? PROCESO_NUEVO)
    })
    return () => {
      vigente = false
    }
  }, [resolucion, empresaId, sedeId, paso])

  async function consultarProcesos(empresa: number, sede: number, res: ResolucionKey) {
    const { data } = await supabase
      .from('autoevaluaciones_procesos')
      .select('id, codigo, creado_en')
      .eq('empresa_id', empresa)
      .eq('sede_id', sede)
      .eq('resolucion', res)
      .order('creado_en', { ascending: false })
      .order('codigo', { ascending: false })
    return (data as Proceso[]) ?? []
  }

  async function cargarCatalogosBase() {
    const [{ data: emp }, { data: sed }, { data: per }] = await Promise.all([
      supabase.from('empresas').select('*').order('nombre'),
      supabase.from('sedes').select('*').order('nombre'),
      supabase.from('periodicidades').select('id, nombre').order('nombre'),
    ])
    setEmpresas((emp as Empresa[]) ?? [])
    setSedes((sed as Sede[]) ?? [])
    setPeriodicidades((per as Periodicidad[]) ?? [])
    if (emp && emp.length > 0) setEmpresaId(emp[0].id)
  }

  async function cargarServicios(res: ResolucionKey) {
    const cfg = RESOLUCIONES[res]
    const { data: sr } = await supabase
      .from(cfg.tablaServicios)
      .select(`id, nombre, descripcion, estructura, grupo_id:${cfg.columnaGrupoId}, activo, grupo:${cfg.tablaGrupos}(nombre)`)
      .neq('numeral', cfg.numeralUniversal)
      .order('nombre')
    setServiciosRes((sr as unknown as ServicioCatalogo[]) ?? [])
  }

  function seleccionarResolucion(res: ResolucionKey) {
    setResolucion(res)
    setServicioResId(null)
    setModalidadFiltro([])
    setComplejidadFiltro([])
    setPaso('cabecera')
  }

  async function cargarDraftExistente(autoevalId: string) {
    const { data: cab } = await supabase
      .from('autoevaluaciones')
      .select('*, proceso:autoevaluaciones_procesos(codigo)')
      .eq('id', autoevalId)
      .single()
    if (!cab) {
      setCargandoInicial(false)
      return
    }
    const res = (cab.resolucion ?? 'res1732') as ResolucionKey
    const cfg = RESOLUCIONES[res]
    setResolucion(res)
    setAutoevaluacionId(cab.id)
    setEmpresaId(cab.empresa_id)
    setSedeId(cab.sede_id)
    setPeriodicidadId(cab.periodicidad_id)
    setLugar(cab.lugar ?? '')
    setFecha(cab.fecha)
    setServicioResId(cab[cfg.columnaServicioId])
    setModalidadFiltro(cab.modalidad_filtro ?? [])
    setComplejidadFiltro(cab.complejidad_filtro ?? [])
    setEstado(cab.estado)

    const [{ count }] = await Promise.all([
      supabase
        .from('autoevaluaciones')
        .select('id', { count: 'exact', head: true })
        .eq('proceso_id', cab.proceso_id),
      cargarServicios(res),
    ])
    setProceso({ id: cab.proceso_id, codigo: cab.proceso?.codigo ?? '—', servicios: count ?? 1 })

    const columnasResp: string = `id, ${cfg.columnaCriterioRespuesta}, respuesta, observacion`
    const respQuery = await supabase
      .from('autoevaluaciones_respuestas')
      .select(columnasResp)
      .eq('autoevaluacion_id', autoevalId)
    const resp = (
      respQuery as unknown as {
        data: ({ id: number; respuesta: Respuesta; observacion: string | null } & Record<string, unknown>)[] | null
      }
    ).data
    const mapa: Record<number, RespuestaLocal> = {}
    for (const r of resp ?? []) {
      const critId = (r as Record<string, unknown>)[cfg.columnaCriterioRespuesta] as number | null
      if (critId == null) continue
      mapa[critId] = { respuesta: r.respuesta, observacion: r.observacion ?? '', respuestaId: r.id }
    }
    setRespuestas(mapa)

    await buscarCriterios(res, cab[cfg.columnaServicioId], cab.modalidad_filtro ?? [], cab.complejidad_filtro ?? [])
    setPaso('responder')
    setCargandoInicial(false)
  }

  async function alSeleccionarServicio(servicioId: number) {
    if (!resolucion) return
    setServicioResId(servicioId)
    setModalidadFiltro([])
    setComplejidadFiltro([])
    await cargarOpcionesFiltros(resolucion, servicioId)
  }

  async function cargarOpcionesFiltros(res: ResolucionKey, servicioId: number) {
    // Las opciones del filtro salen SOLO de los criterios propios del
    // servicio elegido (no de los universales "Todo los servicios") — los
    // universales igual se incluyen siempre al listar criterios (ver
    // buscarCriterios), pero no deben inflar las opciones del desplegable.
    const cfg = RESOLUCIONES[res]
    const { data } = await supabase
      .from(cfg.tablaCriterios)
      .select('modalidad, complejidad')
      .eq(cfg.columnaServicioId, servicioId)
    const mods = Array.from(new Set((data ?? []).map((r) => r.modalidad).filter(Boolean))) as string[]
    const comps = Array.from(new Set((data ?? []).map((r) => r.complejidad).filter(Boolean))) as string[]
    setModalidades(mods.sort())
    setComplejidades(comps.sort())
  }

  async function buscarCriterios(res: ResolucionKey, servicioId: number, modalidad: string[], complejidad: string[]) {
    setCargandoCriterios(true)
    const { criterios: lista } = await obtenerCriterios(res, servicioId, modalidad, complejidad)
    setCriterios(lista)
    setCargandoCriterios(false)
  }

  async function editarCaracteristicas() {
    if (!esAdmin || !resolucion || !servicioResId) return
    setErrorCabecera('')
    setOriginales({
      empresaId,
      sedeId,
      periodicidadId,
      lugar,
      fecha,
      servicioResId,
      modalidadFiltro,
      complejidadFiltro,
    })
    setPaso('cabecera')
    await cargarOpcionesFiltros(resolucion, servicioResId)
  }

  function cancelarEdicion() {
    if (!originales) return
    setEmpresaId(originales.empresaId)
    setSedeId(originales.sedeId)
    setPeriodicidadId(originales.periodicidadId)
    setLugar(originales.lugar)
    setFecha(originales.fecha)
    setServicioResId(originales.servicioResId)
    setModalidadFiltro(originales.modalidadFiltro)
    setComplejidadFiltro(originales.complejidadFiltro)
    setOriginales(null)
    setPaso('responder')
  }

  // Cambiar Servicio/Modalidad/Complejidad cambia qué criterios aplican. Las
  // respuestas a criterios que dejan de aplicar se descartan (si quedaran,
  // inflarían el % de avance), siempre con confirmación previa.
  async function revisarCambios() {
    if (!esAdmin || !originales || !autoevaluacionId || !resolucion || !servicioResId) return
    setErrorCabecera('')
    setGuardandoCabecera(true)
    const cfg = RESOLUCIONES[resolucion]
    const igual = (a: string[], b: string[]) => [...a].sort().join('|') === [...b].sort().join('|')
    const cambianCriterios =
      servicioResId !== originales.servicioResId ||
      !igual(modalidadFiltro, originales.modalidadFiltro) ||
      !igual(complejidadFiltro, originales.complejidadFiltro)

    let nuevos = criterios
    let descartadas: { criterioId: number; respuestaId: number }[] = []
    if (cambianCriterios) {
      const res = await obtenerCriterios(resolucion, servicioResId, modalidadFiltro, complejidadFiltro)
      // Con una lista incompleta se descartarían respuestas válidas.
      if (res.error) {
        setGuardandoCabecera(false)
        setErrorCabecera('No se pudieron consultar los criterios. No se guardó ningún cambio; intenta de nuevo.')
        return
      }
      nuevos = res.criterios
      const vigentes = new Set(nuevos.map((c) => c.id))
      descartadas = Object.entries(respuestas)
        .filter(([critId, r]) => r.respuestaId && !vigentes.has(Number(critId)))
        .map(([critId, r]) => ({ criterioId: Number(critId), respuestaId: r.respuestaId! }))
    }

    // Si cambian Empresa o Sede, el servicio pasa a la autoevaluación más
    // reciente de allá (misma regla del trigger de la migración 0026).
    const cambiaSede = empresaId !== originales.empresaId || sedeId !== originales.sedeId
    const destino = cambiaSede ? (await consultarProcesos(empresaId!, sedeId!, resolucion))[0] : null
    const procesoFinal = cambiaSede ? destino?.id : proceso?.id
    if (procesoFinal) {
      const { data: otras } = await supabase
        .from('autoevaluaciones')
        .select('id')
        .eq('proceso_id', procesoFinal)
        .eq(cfg.columnaServicioId, servicioResId)
        .neq('id', autoevaluacionId)
        .limit(1)
      if ((otras ?? []).length > 0) {
        setGuardandoCabecera(false)
        setErrorCabecera(
          `Ese servicio ya está en la autoevaluación ${destino?.codigo ?? proceso?.codigo}. No se guardó ningún cambio.`,
        )
        return
      }
    }

    setGuardandoCabecera(false)
    const cambio = { criterios: nuevos, descartadas, destino: destino?.codigo ?? null }
    if (descartadas.length > 0 || cambio.destino) setCambioPendiente(cambio)
    else await guardarCaracteristicas(cambio)
  }

  async function guardarCaracteristicas(cambio: NonNullable<typeof cambioPendiente>) {
    if (!esAdmin || !autoevaluacionId || !resolucion) return
    const cfg = RESOLUCIONES[resolucion]
    setCambioPendiente(null)
    setGuardandoCabecera(true)
    const { data, error } = await supabase
      .from('autoevaluaciones')
      .update({
        empresa_id: empresaId,
        sede_id: sedeId,
        periodicidad_id: periodicidadId,
        lugar,
        fecha,
        [cfg.columnaServicioId]: servicioResId,
        modalidad_filtro: modalidadFiltro.length ? modalidadFiltro : null,
        complejidad_filtro: complejidadFiltro.length ? complejidadFiltro : null,
      })
      .eq('id', autoevaluacionId)
      .select('id')
    // Un update bloqueado por RLS no devuelve error: afecta 0 filas.
    if (error || !data?.length) {
      setGuardandoCabecera(false)
      setErrorCabecera(`No se guardaron los cambios. ${error?.message ?? 'No tienes permiso para modificar este registro.'}`)
      return
    }
    if (cambio.descartadas.length > 0) {
      const { error: errorResp } = await supabase
        .from('autoevaluaciones_respuestas')
        .delete()
        .eq('autoevaluacion_id', autoevaluacionId)
        .in(
          'id',
          cambio.descartadas.map((d) => d.respuestaId),
        )
      if (errorResp) {
        setGuardandoCabecera(false)
        setErrorCabecera(
          'Las características se guardaron, pero no se pudieron retirar las respuestas que ya no aplican. Pulsa Guardar cambios de nuevo.',
        )
        return
      }
    }
    // Se recarga: al cambiar de autoevaluación, "Todos los servicios" toma las
    // respuestas de la nueva.
    await cargarDraftExistente(autoevaluacionId)
    setGuardandoCabecera(false)
    setOriginales(null)
  }

  async function iniciar() {
    if (!resolucion || !empresaId || !sedeId || !periodicidadId || !servicioResId || !perfil) return
    if (autoevaluacionId) return

    // Cada servicio va una sola vez en la autoevaluación elegida.
    const cfg = RESOLUCIONES[resolucion]
    setErrorCabecera('')
    if (procesoElegido && procesoElegido !== PROCESO_NUEVO) {
      setVerificandoDuplicado(true)
      const { data: existente } = await supabase
        .from('autoevaluaciones')
        .select('id, estado, fecha')
        .eq('proceso_id', procesoElegido)
        .eq(cfg.columnaServicioId, servicioResId)
        .limit(1)
        .maybeSingle()
      setVerificandoDuplicado(false)
      if (existente) {
        setDuplicado(existente as { id: string; estado: 'borrador' | 'finalizada'; fecha: string })
        return
      }
    }
    await crearAutoevaluacion(procesoElegido)
  }

  async function crearAutoevaluacion(destino: string) {
    if (!resolucion || !empresaId || !sedeId || !periodicidadId || !servicioResId || !perfil) return
    const cfg = RESOLUCIONES[resolucion]
    setDuplicado(null)
    setErrorCabecera('')
    setVerificandoDuplicado(true)
    let procesoId: string | null = destino || null
    if (destino === PROCESO_NUEVO) {
      const { data: nuevo, error: errorProceso } = await supabase.rpc('crear_proceso_autoevaluacion', {
        p_empresa: empresaId,
        p_sede: sedeId,
        p_resolucion: resolucion,
      })
      if (errorProceso || !nuevo) {
        setVerificandoDuplicado(false)
        setErrorCabecera(`No se pudo crear la autoevaluación. ${errorProceso?.message ?? ''}`)
        return
      }
      procesoId = nuevo as string
    }
    const { data, error } = await supabase
      .from('autoevaluaciones')
      .insert({
        empresa_id: empresaId,
        sede_id: sedeId,
        periodicidad_id: periodicidadId,
        lugar,
        fecha,
        usuario_id: perfil.id,
        resolucion,
        [cfg.columnaServicioId]: servicioResId,
        modalidad_filtro: modalidadFiltro.length ? modalidadFiltro : null,
        complejidad_filtro: complejidadFiltro.length ? complejidadFiltro : null,
        estado: 'borrador',
        proceso_id: procesoId,
      })
      .select('id')
      .single()
    if (error || !data) {
      setVerificandoDuplicado(false)
      setErrorCabecera(`No se pudo crear la auto-evaluación. ${error?.message ?? ''}`)
      return
    }
    // Trae también las respuestas de "Todos los servicios" que ya tenga la
    // autoevaluación (las hereda la base de datos).
    await cargarDraftExistente(data.id)
    setVerificandoDuplicado(false)
  }

  async function eliminarDuplicadoYCrearNueva() {
    if (!duplicado) return
    const { error } = await supabase.from('autoevaluaciones').delete().eq('id', duplicado.id)
    if (error) {
      setDuplicado(null)
      setErrorCabecera(`No se pudo eliminar la auto-evaluación existente. ${error.message}`)
      return
    }
    await crearAutoevaluacion(procesoElegido)
  }

  async function responder(criterioId: number, respuesta: Respuesta) {
    if (!autoevaluacionId || !resolucion) return
    const cfg = RESOLUCIONES[resolucion]
    setGuardando(criterioId)
    const observacion = respuestas[criterioId]?.observacion ?? ''
    // Si ya hay respuesta, la observación no se reenvía: otro servicio pudo
    // haberla cambiado y se pisaría con la que quedó en esta pantalla.
    const esNueva = !respuestas[criterioId]?.respuestaId
    const { data, error } = await supabase
      .from('autoevaluaciones_respuestas')
      .upsert(
        { autoevaluacion_id: autoevaluacionId, [cfg.columnaCriterioRespuesta]: criterioId, respuesta, ...(esNueva && { observacion }) },
        { onConflict: `autoevaluacion_id,${cfg.columnaCriterioRespuesta}` },
      )
      .select()
      .single()
    setGuardando(null)
    if (error || !data) return
    setRespuestas((prev) => ({
      ...prev,
      [criterioId]: { respuesta, observacion, respuestaId: data.id },
    }))
  }

  async function guardarObservacion(criterioId: number, observacion: string) {
    if (observacion === (respuestas[criterioId]?.observacion ?? '')) return
    setRespuestas((prev) => ({
      ...prev,
      [criterioId]: { ...prev[criterioId], observacion, respuesta: prev[criterioId]?.respuesta },
    }))
    if (!autoevaluacionId || !resolucion || !respuestas[criterioId]?.respuesta) return
    const cfg = RESOLUCIONES[resolucion]
    await supabase
      .from('autoevaluaciones_respuestas')
      .update({ observacion })
      .eq('autoevaluacion_id', autoevaluacionId)
      .eq(cfg.columnaCriterioRespuesta, criterioId)
  }

  const avance = useMemo(() => {
    const respMap: Record<number, Respuesta> = {}
    for (const [k, v] of Object.entries(respuestas)) respMap[Number(k)] = v.respuesta
    return calcularAvance(criterios.length, respMap)
  }, [criterios, respuestas])

  const nombreServicio = servicioSeleccionado?.nombre ?? 'Propios del servicio'
  const bloques = useMemo(
    () => (resolucion ? agruparEnBloques(criterios, resolucion, nombreServicio) : []),
    [criterios, resolucion, nombreServicio],
  )

  // Descripción del servicio: colapsada por defecto con "Ver más/Ver menos"
  // (pedido 2026-09-03) en vez del scroll interno que tenía antes — el
  // scroll dentro de una barra lateral ya de por sí compacta era poco
  // sutil/incómodo de operar.
  const [descripcionExpandida, setDescripcionExpandida] = useState(false)
  const [gruposColapsados, setGruposColapsados] = useState<Record<string, boolean>>({})
  const [filtroGrupo, setFiltroGrupo] = useState<Record<string, FiltroRespuestaValor>>({})
  const [bloquesColapsados, setBloquesColapsados] = useState<Record<string, boolean>>({})

  // Al entrar (o cambiar de servicio) los grupos arrancan contraídos — el
  // usuario los expande a demanda con los chips o "Expandir todo".
  useEffect(() => {
    setBloquesColapsados({})
    contraerTodo()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [criterios])

  function alternarGrupo(clave: string) {
    setGruposColapsados((prev) => ({ ...prev, [clave]: !prev[clave] }))
  }

  function expandirTodo() {
    setBloquesColapsados({})
    setGruposColapsados({})
  }

  function contraerTodo() {
    const todos: Record<string, boolean> = {}
    for (const b of bloques) for (const g of b.grupos) todos[g.clave] = true
    setGruposColapsados(todos)
  }

  function irAGrupo(bloque: string, clave: string) {
    setBloquesColapsados((prev) => ({ ...prev, [bloque]: false }))
    setGruposColapsados((prev) => ({ ...prev, [clave]: false }))
    // Espera al render: si el bloque estaba contraído, el grupo aún no existe.
    setTimeout(() => document.getElementById(`grupo-${clave}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  function filtrarItems(items: Criterio[], filtroRespuesta: FiltroRespuestaValor) {
    if (filtroRespuesta === 'todos') return items
    if (filtroRespuesta === 'pendiente') return items.filter((c) => !respuestas[c.id]?.respuesta)
    return items.filter((c) => respuestas[c.id]?.respuesta === filtroRespuesta)
  }

  const noCumpleSinCompromiso = useMemo(() => {
    return Object.entries(respuestas)
      .filter(([, r]) => r.respuesta === 'no_cumple' && r.respuestaId)
      .map(([criterioId, r]) => ({
        criterioId: Number(criterioId),
        respuestaId: r.respuestaId!,
        criterio: criterios.find((c) => c.id === Number(criterioId)),
      }))
  }, [respuestas, criterios])

  function alIntentarFinalizar() {
    if (avance.pendientes > 0) {
      alert(`Faltan ${avance.pendientes} criterios por responder.`)
      return
    }
    if (noCumpleSinCompromiso.length > 0) {
      const inicial: Record<number, Compromiso> = {}
      for (const nc of noCumpleSinCompromiso) {
        inicial[nc.respuestaId] = {
          respuestaId: nc.respuestaId,
          descripcion_actividad: '',
          responsable: '',
          fecha_compromiso: new Date().toISOString().slice(0, 10),
          guardado: false,
        }
      }
      setCompromisos(inicial)
      setPaso('cierre')
      return
    }
    finalizar()
  }

  async function finalizar() {
    if (!autoevaluacionId) return
    await supabase.from('autoevaluaciones').update({ estado: 'finalizada' }).eq('id', autoevaluacionId)
    navigate('/historial')
  }

  async function guardarCompromisosYFinalizar() {
    if (!autoevaluacionId) return
    setEnviandoCierre(true)
    for (const c of Object.values(compromisos)) {
      if (!c.descripcion_actividad || !c.responsable || !c.fecha_compromiso) {
        setEnviandoCierre(false)
        alert('Completa descripción, responsable y fecha de cada actividad.')
        return
      }
      let evidenciaUrl: string | null = null
      if (c.archivo) {
        const ruta = `${autoevaluacionId}/${c.respuestaId}-${c.archivo.name}`
        const { error: errorUpload } = await supabase.storage
          .from('compromisos-evidencias')
          .upload(ruta, c.archivo, { upsert: true })
        if (!errorUpload) evidenciaUrl = ruta
      }
      await supabase.from('autoevaluaciones_compromisos').upsert(
        {
          autoevaluacion_id: autoevaluacionId,
          respuesta_id: c.respuestaId,
          descripcion_actividad: c.descripcion_actividad,
          responsable: c.responsable,
          fecha_compromiso: c.fecha_compromiso,
          evidencia_pdf_url: evidenciaUrl,
        },
        { onConflict: 'respuesta_id' },
      )
    }
    await finalizar()
    setEnviandoCierre(false)
  }

  async function exportarExcel(alcance: 'servicio' | 'consolidado') {
    if (!resolucion || !proceso) return
    setErrorExportar('')
    setExportando(true)
    try {
      if (alcance === 'consolidado') {
        const { exportarProcesoExcel } = await import('../lib/exportarProceso')
        await exportarProcesoExcel(proceso.id)
        return
      }
      const [{ aBloquesExport, exportarAutoevaluacionExcel }, { nombreSeguro }] = await Promise.all([
        import('../lib/exportarAutoevaluacion'),
        import('../lib/excel'),
      ])
      const cfg = RESOLUCIONES[resolucion]
      const datos: [string, string][] = [
        ['Autoevaluación', proceso.codigo],
        ['Empresa', empresas.find((e) => e.id === empresaId)?.nombre ?? '—'],
        ['Sede', sedes.find((s) => s.id === sedeId)?.nombre ?? '—'],
        ['Lugar', lugar || 'Sin lugar'],
        ['Fecha inicio', fecha],
        ['Periodicidad', periodicidades.find((p) => p.id === periodicidadId)?.nombre ?? '—'],
        ['Modalidad', modalidadFiltro.length ? modalidadFiltro.join(', ') : 'Todas'],
        ['Complejidad', complejidadFiltro.length ? complejidadFiltro.join(', ') : 'Todas'],
        ['Estado', estado === 'finalizada' ? 'Finalizada' : 'Borrador'],
      ]
      if (cfg.tieneUniversal !== false)
        datos.push(['Alcance', `Solo criterios propios del servicio. ${cfg.numeralUniversal} (Todos los servicios) está en el Excel consolidado.`])
      await exportarAutoevaluacionExcel({
        titulos: ['Auto-evaluación de habilitación', cfg.label, `Servicio: ${servicioSeleccionado?.nombre ?? '—'}`],
        datos,
        bloques: aBloquesExport(
          bloques.filter((b) => b.clave === 'propio'),
          respuestas,
        ),
        nombreArchivo: `Autoevaluacion_${proceso.codigo}_${nombreSeguro(servicioSeleccionado?.nombre ?? '')}_${fecha}.xlsx`,
      })
    } catch (e) {
      // Si falló la carga del módulo, AvisoVersion ya muestra el mensaje.
      const mensaje = e instanceof Error ? e.message : String(e)
      if (!/dynamically imported module|module script/i.test(mensaje)) setErrorExportar(mensaje)
    } finally {
      setExportando(false)
    }
  }

  if (cargandoInicial) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    )
  }

  if (paso === 'resolucion') {
    return (
      <div>
        <PageHeader titulo="Nueva auto-evaluación" />
        <Card className="mx-auto max-w-3xl p-4">
          <p className="mb-3 text-xs text-slate-600">¿Con cuál resolución deseas trabajar esta auto-evaluación?</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {RESOLUCION_KEYS.map((key) => {
              const cfg = RESOLUCIONES[key]
              return (
                <button
                  key={key}
                  onClick={() => seleccionarResolucion(key)}
                  className="group relative flex h-48 flex-col justify-end overflow-hidden rounded-xl border-2 border-slate-200 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-azul hover:shadow-lg"
                >
                  {cfg.banner && (
                    <img
                      src={`${import.meta.env.BASE_URL}${cfg.banner}`}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover object-left transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-azul via-azul/25 to-transparent" />
                  <div className="relative p-4">
                    <span className="block text-lg font-bold text-white drop-shadow-sm">{cfg.labelCorto}</span>
                    <span className="block text-xs text-white/85 drop-shadow-sm">{cfg.label}</span>
                  </div>
                </button>
              )
            })}
          </div>
          <div className="mt-4 flex justify-end">
            <Boton variante="secundario" onClick={() => navigate('/')}>
              Cancelar
            </Boton>
          </div>
        </Card>
      </div>
    )
  }

  if (paso === 'cabecera') {
    const cfgSeleccionada = resolucion ? RESOLUCIONES[resolucion] : null
    const editando = !!originales
    // En una finalizada no se toca lo que define los criterios: quedaría
    // cerrada con preguntas sin responder.
    const criteriosBloqueados = editando && estado === 'finalizada'
    return (
      <div>
        <PageHeader titulo={`${editando ? 'Editar características' : 'Nueva auto-evaluación'} — ${cfgSeleccionada?.labelCorto ?? ''}`} />
        <Card className="mx-auto max-w-2xl p-4">
          {/* En la pantalla de selección de resolución las imágenes ya
              cumplieron su función (identificar visualmente cada
              resolución) — acá, antes del formulario, se reemplazan por un
              encabezado compacto con el nombre de la resolución en texto
              (pedido 2026-09-02), para no ocupar tanto espacio vertical
              antes de los campos. */}
          <div className="mb-3 rounded-xl bg-gradient-to-r from-azul to-azul2 px-5 py-4 shadow-md">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-white/60">
              CAC Santa Bárbara · Auto-evaluación
            </div>
            <div className="text-xl font-extrabold uppercase tracking-tight text-white">
              {cfgSeleccionada?.label}
            </div>
          </div>
          {!editando && (
            <button
              onClick={() => setPaso('resolucion')}
              className="mb-2 text-xs font-medium text-azul2 hover:underline"
            >
              ‹ Cambiar resolución
            </button>
          )}
          {criteriosBloqueados && (
            <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              La auto-evaluación está finalizada: Servicio, Modalidad y Complejidad no se pueden cambiar porque definen
              las preguntas ya respondidas.
            </p>
          )}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Campo label="Empresa">
              <select
                value={empresaId ?? ''}
                onChange={(e) => setEmpresaId(Number(e.target.value))}
                className="campo py-1.5"
              >
                {empresas.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo label="Sede">
              <select value={sedeId ?? ''} onChange={(e) => setSedeId(Number(e.target.value))} className="campo py-1.5">
                <option value="">Selecciona…</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            {!editando && !!sedeId && (
              <Campo label="Autoevaluación" className="sm:col-span-2">
                <select
                  value={procesoElegido}
                  onChange={(e) => setProcesoElegido(e.target.value)}
                  className="campo py-1.5"
                >
                  {procesos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo} · iniciada el {new Date(p.creado_en).toLocaleDateString('es-CO')}
                    </option>
                  ))}
                  <option value={PROCESO_NUEVO}>Iniciar una autoevaluación nueva</option>
                </select>
              </Campo>
            )}
            <Campo label="Periodicidad">
              <select
                value={periodicidadId ?? ''}
                onChange={(e) => setPeriodicidadId(Number(e.target.value))}
                className="campo py-1.5"
              >
                <option value="">Selecciona…</option>
                {periodicidades.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo label="Lugar">
              <input value={lugar} onChange={(e) => setLugar(e.target.value)} className="campo py-1.5" />
            </Campo>
            <Campo label="Fecha inicio">
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="campo py-1.5" />
            </Campo>
            {/* Servicio al lado de Fecha inicio (pedido 2026-09-02, punto 1) en
                vez de fila propia a ancho completo — evita scroll vertical
                extra en el formulario de cabecera. */}
            <Campo label="Servicio">
              <select
                value={servicioResId ?? ''}
                onChange={(e) => alSeleccionarServicio(Number(e.target.value))}
                disabled={criteriosBloqueados}
                className="campo py-1.5"
              >
                <option value="">Selecciona…</option>
                {/* Servicios inactivados no aparecen para elegir uno nuevo
                    (pedido 2026-09-03, punto 1) — salvo que ya sea el
                    elegido de un borrador existente, para no perder el dato
                    ya guardado. */}
                {serviciosRes
                  .filter((s) => s.activo || s.id === servicioResId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre}
                    </option>
                  ))}
              </select>
            </Campo>
            {servicioSeleccionado && (
              <Campo label="Grupo" className="sm:col-span-2">
                <div className="campo bg-slate-50 py-1.5 text-slate-500">
                  {servicioSeleccionado.grupo?.nombre ?? '—'}
                </div>
              </Campo>
            )}
            <Campo label="Modalidad" className="sm:col-span-2">
              {criteriosBloqueados ? (
                <div className="campo bg-slate-50 py-1.5 text-slate-500">{modalidadFiltro.join(', ') || 'Todas'}</div>
              ) : (
                <SelectorMultiple opciones={modalidades} seleccionados={modalidadFiltro} onCambiar={setModalidadFiltro} />
              )}
            </Campo>
            <Campo label="Complejidad" className="sm:col-span-2">
              {criteriosBloqueados ? (
                <div className="campo bg-slate-50 py-1.5 text-slate-500">{complejidadFiltro.join(', ') || 'Todas'}</div>
              ) : (
                <SelectorMultiple opciones={complejidades} seleccionados={complejidadFiltro} onCambiar={setComplejidadFiltro} />
              )}
            </Campo>
          </div>
          {errorCabecera && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorCabecera}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <Boton
              variante="secundario"
              onClick={editando ? cancelarEdicion : () => navigate('/')}
              disabled={guardandoCabecera}
              className="flex-1"
            >
              Cancelar
            </Boton>
            <Boton
              onClick={editando ? revisarCambios : iniciar}
              disabled={
                !empresaId ||
                !sedeId ||
                !periodicidadId ||
                !servicioResId ||
                !fecha ||
                (!editando && !procesoElegido) ||
                verificandoDuplicado ||
                guardandoCabecera
              }
              className="flex-1"
            >
              {editando
                ? guardandoCabecera
                  ? 'Guardando…'
                  : 'Guardar cambios'
                : verificandoDuplicado
                  ? 'Verificando…'
                  : 'Continuar'}
            </Boton>
          </div>
        </Card>

        <Modal open={!!cambioPendiente} onClose={() => setCambioPendiente(null)} titulo="Confirmar cambios">
          {cambioPendiente?.destino && (
            <p className="mb-3 text-xs text-slate-600">
              El servicio pasará a la autoevaluación <strong>{cambioPendiente.destino}</strong> y tomará las respuestas
              de «Todos los servicios» que ya tenga.
            </p>
          )}
          {!!cambioPendiente?.descartadas.length && (
            <p className="mb-3 text-xs text-slate-600">
              Con las nuevas características dejan de aplicar{' '}
              <strong>{cambioPendiente.descartadas.length} preguntas ya respondidas</strong>. Sus respuestas y
              observaciones se eliminarán y no se pueden recuperar.
            </p>
          )}
          <div className="flex gap-2">
            <Boton variante="secundario" onClick={() => setCambioPendiente(null)} className="flex-1">
              Volver
            </Boton>
            <Boton
              variante={cambioPendiente?.descartadas.length ? 'peligro' : 'primario'}
              onClick={() => cambioPendiente && guardarCaracteristicas(cambioPendiente)}
              className="flex-1"
            >
              {cambioPendiente?.descartadas.length ? 'Guardar y eliminar respuestas' : 'Guardar cambios'}
            </Boton>
          </div>
        </Modal>

        <Modal open={!!duplicado} onClose={() => setDuplicado(null)} titulo="El servicio ya está en esta autoevaluación">
          <p className="mb-4 text-xs text-slate-600">
            <strong>{servicioSeleccionado?.nombre}</strong> ya hace parte de{' '}
            <strong>{procesos.find((p) => p.id === procesoElegido)?.codigo}</strong> (
            {duplicado?.estado === 'borrador' ? 'borrador' : 'finalizada'} del {duplicado?.fecha}). Ábrela o inicia una
            autoevaluación nueva, con otro código y todas las preguntas en blanco.
          </p>
          <div className="flex flex-col gap-2">
            <Boton onClick={() => navigate(`/nueva/${duplicado?.id}`)} className="w-full">
              {duplicado?.estado === 'borrador' ? 'Continuar el borrador' : 'Ver la existente'}
            </Boton>
            <Boton variante="secundario" onClick={() => crearAutoevaluacion(PROCESO_NUEVO)} className="w-full">
              Iniciar una autoevaluación nueva
            </Boton>
            {esAdmin && (
              <Boton variante="peligro" onClick={eliminarDuplicadoYCrearNueva} className="w-full">
                Eliminar la existente y volver a crearla
              </Boton>
            )}
            <Boton variante="secundario" onClick={() => setDuplicado(null)} className="w-full">
              Cancelar
            </Boton>
          </div>
        </Modal>
      </div>
    )
  }

  if (paso === 'cierre') {
    return (
      <div>
        <PageHeader titulo={`Plan de acción — ${servicioSeleccionado?.nombre ?? ''}`} />
        <Card className="mx-auto max-w-2xl">
          <p className="mb-4 text-xs text-slate-600">
            Se encontraron {noCumpleSinCompromiso.length} criterios "No Cumple". Registra una actividad por cada uno
            para poder finalizar.
          </p>
          <div className="flex flex-col gap-5">
            {noCumpleSinCompromiso.map((nc) => {
              const c = compromisos[nc.respuestaId]
              return (
                <div key={nc.respuestaId} className="rounded-lg border border-red-200 bg-red-50/50 p-4">
                  <div className="mb-2 text-xs font-medium text-slate-700">
                    {nc.criterio?.numero}. {nc.criterio?.criterio.slice(0, 160)}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Campo label="Actividad" className="sm:col-span-2">
                      <textarea
                        value={c?.descripcion_actividad ?? ''}
                        onChange={(e) =>
                          setCompromisos((prev) => ({
                            ...prev,
                            [nc.respuestaId]: { ...prev[nc.respuestaId], descripcion_actividad: e.target.value },
                          }))
                        }
                        className="campo"
                        rows={2}
                      />
                    </Campo>
                    <Campo label="Responsable">
                      <input
                        value={c?.responsable ?? ''}
                        onChange={(e) =>
                          setCompromisos((prev) => ({
                            ...prev,
                            [nc.respuestaId]: { ...prev[nc.respuestaId], responsable: e.target.value },
                          }))
                        }
                        className="campo"
                      />
                    </Campo>
                    <Campo label="Fecha compromiso">
                      <input
                        type="date"
                        value={c?.fecha_compromiso ?? ''}
                        onChange={(e) =>
                          setCompromisos((prev) => ({
                            ...prev,
                            [nc.respuestaId]: { ...prev[nc.respuestaId], fecha_compromiso: e.target.value },
                          }))
                        }
                        className="campo"
                      />
                    </Campo>
                    <Campo label="Soporte PDF (opcional)" className="sm:col-span-2">
                      <input
                        type="file"
                        accept="application/pdf"
                        onChange={(e) =>
                          setCompromisos((prev) => ({
                            ...prev,
                            [nc.respuestaId]: { ...prev[nc.respuestaId], archivo: e.target.files?.[0] },
                          }))
                        }
                        className="campo"
                      />
                    </Campo>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mt-6 flex gap-2">
            <Boton variante="secundario" onClick={() => setPaso('responder')}>
              Volver
            </Boton>
            <Boton onClick={guardarCompromisosYFinalizar} disabled={enviandoCierre} className="flex-1">
              {enviandoCierre ? 'Guardando…' : 'Finalizar auto-evaluación'}
            </Boton>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div>
      {/* Título de la resolución que se está gestionando (pedido
          2026-09-02, punto 1) — antes, al entrar a diligenciar, no había
          ninguna indicación de con cuál de las 3 resoluciones se estaba
          trabajando. */}
      <PageHeader titulo={resolucion ? RESOLUCIONES[resolucion].label : 'Auto-evaluación'} />
      <div className="mb-3 flex items-center justify-between gap-3">
        <button
          onClick={() => (estado === 'borrador' ? setConfirmarSalir(true) : navigate('/'))}
          className="flex items-center gap-1 text-xs text-slate-500 hover:text-azul"
        >
          <ArrowLeft size={16} /> {estado === 'borrador' ? 'Salir' : 'Volver al dashboard'}
        </button>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            onClick={() => navigate(`/seguimiento/${proceso?.id}?servicio=${autoevaluacionId}`)}
            disabled={!proceso}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ListChecks size={15} /> Seguimiento
          </button>
          <button
            onClick={() => exportarExcel('servicio')}
            disabled={exportando || criterios.length === 0}
            title="Solo los estándares propios de este servicio"
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileDown size={15} /> Excel del servicio
          </button>
          <button
            onClick={() => exportarExcel('consolidado')}
            disabled={exportando || criterios.length === 0}
            title="Todos los servicios de la autoevaluación, con el bloque común una sola vez"
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileDown size={15} /> {exportando ? 'Exportando…' : 'Excel consolidado'}
          </button>
        </div>
      </div>

      <Modal open={!!errorExportar} onClose={() => setErrorExportar('')} titulo="No se pudo generar el Excel">
        <p className="mb-4 text-xs text-slate-600">Vuelve a intentarlo. Detalle: {errorExportar}</p>
        <Boton onClick={() => setErrorExportar('')} className="w-full">
          Entendido
        </Boton>
      </Modal>

      <Modal open={confirmarSalir} onClose={() => setConfirmarSalir(false)} titulo="Salir de la auto-evaluación">
        <p className="mb-4 text-xs text-slate-600">
          Tu progreso ({avance.diligenciados}/{avance.total} criterios) ya está guardado como{' '}
          <strong>borrador</strong>. Puedes continuarlo más tarde desde el Dashboard o Auto-Evaluaciones.
        </p>
        <div className="flex gap-2">
          <Boton variante="secundario" onClick={() => setConfirmarSalir(false)} className="flex-1">
            Seguir diligenciando
          </Boton>
          <Boton onClick={() => navigate('/')} className="flex-1">
            Salir y guardar borrador
          </Boton>
        </div>
      </Modal>

      {/* Layout de 2 columnas (pedido 2026-09-02, punto 1): antes este panel
          era una barra horizontal sticky que tapaba las preguntas al hacer
          scroll. Ahora es una barra lateral DERECHA (sticky por posición, no
          por superposición) — el listado de preguntas nunca queda debajo. */}
      <div className="flex flex-col items-start gap-3 lg:flex-row">
        <div className="min-w-0 flex-1">
          {cargandoCriterios ? (
            <div className="flex justify-center py-16">
              <Spinner />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {bloques.map((b) => {
                const bloqueColapsado = !!bloquesColapsados[b.clave]
                const respondidas = b.grupos.reduce(
                  (n, g) => n + g.items.filter((c) => !!respuestas[c.id]?.respuesta).length,
                  0,
                )
                return (
                  <section key={b.clave} className="flex flex-col gap-2 [&:not(:first-child)]:mt-3">
                    {b.titulo && (
                      <button
                        onClick={() => setBloquesColapsados((prev) => ({ ...prev, [b.clave]: !bloqueColapsado }))}
                        aria-expanded={!bloqueColapsado}
                        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-azul px-3 py-2 text-left text-xs text-white hover:bg-azul2"
                      >
                        <span className="rounded bg-white/20 px-2 py-0.5 font-bold tabular-nums">{b.numeral}</span>
                        <span className="text-sm font-semibold">{b.titulo}</span>
                        <span className="text-white/80">
                          {b.total} preguntas · {respondidas} diligenciadas · {b.total - respondidas} pendientes
                        </span>
                        <span className="ml-auto text-white/70">{bloqueColapsado ? 'Expandir' : 'Contraer'}</span>
                      </button>
                    )}
                    {!bloqueColapsado && b.clave === 'universal' && !!proceso && proceso.servicios > 1 && (
                      <p className="flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-xs text-sky-800">
                        <RefreshCw size={13} className="shrink-0" />
                        Estas respuestas son comunes a los {proceso.servicios} servicios de {proceso.codigo}: al cambiar una
                        se actualiza en todos.
                      </p>
                    )}
                    {!bloqueColapsado && b.grupos.map((g) => {
            const colapsado = !!gruposColapsados[g.clave]
            const color = colorDeEstandar(g.estandar)
            const diligenciados = g.items.filter((c) => !!respuestas[c.id]?.respuesta).length
            const pendientes = g.items.length - diligenciados
            const filtro = filtroGrupo[g.clave] ?? 'todos'
            const visibles = colapsado ? [] : filtrarItems(g.items, filtro)
            const colorOrigen = b.clave === 'universal' ? COLOR_UNIVERSAL : COLOR_PROPIO
            return (
              <div key={g.clave} id={`grupo-${g.clave}`} className="scroll-mt-24">
                <div
                  className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border-l-4 ${color.borde} ${color.fondo} px-2.5 py-1.5`}
                >
                  <button onClick={() => alternarGrupo(g.clave)} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-left">
                    <span className={`rounded ${color.badge} px-2 py-0.5 text-xs font-bold text-white`}>
                      {g.numero}
                    </span>
                    <span className={`truncate text-xs font-semibold ${color.texto}`}>{g.estandar}</span>
                    <span className="hidden shrink-0 items-center gap-2 text-xs text-slate-500 sm:flex">
                      <span title="Total de preguntas">{g.items.length} preguntas</span>
                      <span className="text-emerald-600" title="Diligenciadas">
                        {diligenciados} diligenciadas
                      </span>
                      <span className="text-amber-600" title="Pendientes">
                        {pendientes} pendientes
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-slate-400">{colapsado ? 'Expandir' : 'Contraer'}</span>
                  </button>
                  {!colapsado && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <FiltroRespuestas
                        valor={filtro}
                        onCambiar={(f) => setFiltroGrupo((prev) => ({ ...prev, [g.clave]: f }))}
                      />
                    </div>
                  )}
                </div>
                {!colapsado && (
                  <div className="mx-auto mt-1.5 flex max-w-4xl flex-col gap-2 pl-2">
                    <div className={`flex flex-col gap-2 rounded-lg p-2 ${colorOrigen.fondo}`}>
                      {filtro !== 'todos' && (
                        <span className="pl-1 text-[11px] font-medium text-slate-500">
                          {visibles.length} de {g.items.length}
                        </span>
                      )}
                      {visibles.map((c) => (
                        <FilaCriterio
                          key={c.id}
                          criterio={c}
                          color={color}
                          fondoItem={colorOrigen.fondoItem}
                          respuesta={respuestas[c.id]}
                          soloLectura={estado === 'finalizada'}
                          guardando={guardando === c.id}
                          onResponder={(r) => responder(c.id, r)}
                          onObservacion={(obs) => guardarObservacion(c.id, obs)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
                )
              })}
                  </section>
                )
              })}
            </div>
          )}

          {estado !== 'finalizada' && (
            <div className="mt-6 flex justify-end">
              <Boton onClick={alIntentarFinalizar}>Finalizar auto-evaluación</Boton>
            </div>
          )}
        </div>

        {/* Barra lateral: Servicio/filtros, Descripción, Avance y
            Agrupadores apilados — sticky por posición (no se superpone al
            listado, solo se queda fija dentro de su propia columna). */}
        <aside className="w-full shrink-0 lg:sticky lg:top-3 lg:w-72">
          <div className="rounded-xl border-2 border-azul/15 bg-gradient-to-br from-sky-50 to-blue-50 p-3 shadow-lg shadow-azul/10">
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-azul">{servicioSeleccionado?.nombre}</div>
              {estado === 'finalizada' && (
                <span className="mt-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                  Finalizada
                </span>
              )}
            </div>

            <div className="mt-3 flex items-center justify-center gap-3 border-t border-azul/10 pt-3">
              <AnilloAvance avance={avance} />
              <div className="text-xs leading-tight">
                <div className="font-medium text-slate-600">
                  {avance.diligenciados}/{avance.total}
                </div>
                <div className="text-emerald-600">✔ {avance.pctCumple}%</div>
                <div className="text-red-600">✘ {avance.pctNoCumple}%</div>
                <div className="text-slate-500" title="No aplica: no cuenta en el porcentaje">
                  ⊘ {avance.noAplica} no aplica
                </div>
              </div>
            </div>

            {/* Filtros seleccionados: dónde se hizo (Empresa/Sede/Lugar) y
                cuándo/criterios (Fecha inicio/Periodicidad/Modalidad/
                Complejidad) — siempre las mismas 7 filas cortas, sin scroll. */}
            <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 text-[11px]">
              <FilaEtiqueta etiqueta="Autoevaluación" valor={proceso?.codigo ?? '—'} tono="bg-blue-100" />
              <FilaEtiqueta etiqueta="Empresa" valor={empresas.find((e) => e.id === empresaId)?.nombre ?? '—'} tono="bg-sky-50" />
              <FilaEtiqueta etiqueta="Sede" valor={sedes.find((s) => s.id === sedeId)?.nombre ?? '—'} tono="bg-sky-50/60" />
              <FilaEtiqueta etiqueta="Lugar" valor={lugar || 'Sin lugar'} tono="bg-sky-50" />
              <FilaEtiqueta etiqueta="Fecha inicio" valor={fecha} tono="bg-amber-50" />
              <FilaEtiqueta
                etiqueta="Periodicidad"
                valor={periodicidades.find((p) => p.id === periodicidadId)?.nombre ?? '—'}
                tono="bg-amber-50/60"
              />
              <FilaEtiqueta etiqueta="Modalidad" valor={modalidadFiltro.length ? modalidadFiltro.join(', ') : 'Todas'} tono="bg-amber-50" />
              <FilaEtiqueta etiqueta="Complejidad" valor={complejidadFiltro.length ? complejidadFiltro.join(', ') : 'Todas'} tono="bg-amber-50/60" />
            </div>
            {esAdmin && (
              <button
                type="button"
                onClick={editarCaracteristicas}
                disabled={cargandoCriterios}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-azul/20 bg-white px-3 py-1.5 text-xs font-medium text-azul transition-colors hover:bg-sky-50 disabled:opacity-50"
              >
                <Pencil size={13} /> Editar características
              </button>
            )}

            <div className="mt-3 border-t border-azul/10 pt-3">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Descripción del servicio
              </span>
              {servicioSeleccionado?.descripcion || servicioSeleccionado?.estructura ? (
                <div>
                  <div
                    className={`rounded-lg bg-white/60 p-1.5 text-xs leading-relaxed text-slate-600 ${
                      descripcionExpandida ? '' : 'max-h-24 overflow-hidden'
                    }`}
                  >
                    {servicioSeleccionado?.descripcion && <p>{servicioSeleccionado.descripcion}</p>}
                    {servicioSeleccionado?.estructura && <p className="mt-1 text-slate-500">{servicioSeleccionado.estructura}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDescripcionExpandida((v) => !v)}
                    className="mt-1 text-[11px] font-medium text-azul2 hover:underline"
                  >
                    {descripcionExpandida ? 'Ver menos' : 'Ver más'}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Sin descripción.</p>
              )}
            </div>

            <div className="mt-3 border-t border-azul/10 pt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Agrupadores</span>
                <div className="flex gap-2">
                  <button onClick={expandirTodo} title="Expandir todo" className="text-[11px] font-medium text-azul2 hover:underline">
                    Expandir
                  </button>
                  <button onClick={contraerTodo} title="Contraer todo" className="text-[11px] font-medium text-azul2 hover:underline">
                    Contraer
                  </button>
                </div>
              </div>
              <div className="grid max-h-80 grid-cols-1 gap-1 overflow-y-auto pr-1">
                {bloques.map((b) => (
                  <div key={b.clave} className="grid grid-cols-1 gap-1">
                    {b.titulo && (
                      <span className="mt-1 truncate text-[11px] font-bold text-azul" title={b.titulo}>
                        {b.numeral} · {b.titulo}
                      </span>
                    )}
                    {b.grupos.map((g) => {
                      const color = colorDeEstandar(g.estandar)
                      return (
                        <button
                          key={g.clave}
                          onClick={() => irAGrupo(b.clave, g.clave)}
                          className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] font-medium ${color.fondo} ${color.texto} hover:opacity-75`}
                          title={g.estandar}
                        >
                          <span className={`flex h-4 min-w-4 shrink-0 items-center justify-center rounded px-0.5 ${color.badge} text-[9px] font-bold tabular-nums text-white`}>
                            {g.numero}
                          </span>
                          <span className="truncate">{g.estandar.replace('Estándar de ', '')}</span>
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

function FiltroRespuestas({
  valor,
  onCambiar,
}: {
  valor: FiltroRespuestaValor
  onCambiar: (f: FiltroRespuestaValor) => void
}) {
  const opciones: { valor: FiltroRespuestaValor; label: string; activo: string }[] = [
    { valor: 'todos', label: 'Todos', activo: 'bg-slate-700 text-white' },
    { valor: 'cumple', label: 'Cumple', activo: 'bg-emerald-600 text-white' },
    { valor: 'no_cumple', label: 'No Cumple', activo: 'bg-red-600 text-white' },
    { valor: 'no_aplica', label: 'No Aplica', activo: 'bg-slate-500 text-white' },
    { valor: 'pendiente', label: 'Pendiente', activo: 'bg-amber-500 text-white' },
  ]
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-medium text-slate-500">Ver:</span>
      {opciones.map((o) => (
        <button
          key={o.valor}
          onClick={(e) => {
            e.stopPropagation()
            onCambiar(o.valor)
          }}
          className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
            valor === o.valor ? o.activo : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// Algunos criterios (p. ej. ISO 9001) traen el texto principal seguido de
// "NOTA:" y varias "[NOTA n]" pegadas en el mismo párrafo. Se separan en
// párrafos propios para que el evaluador las distinga de un vistazo.
function renderCriterioTexto(texto: string) {
  const partes = texto
    .split(/(?=NOTA:)|(?=\[NOTA\s*\d+\])/)
    .map((parte) => parte.trim())
    .filter(Boolean)

  if (partes.length <= 1) return <p>{texto}</p>

  return partes.map((parte, i) => <p key={i}>{parte}</p>)
}

function FilaCriterio({
  criterio,
  color,
  fondoItem,
  respuesta,
  soloLectura,
  guardando,
  onResponder,
  onObservacion,
}: {
  criterio: Criterio
  color: { borde: string; fondo: string; texto: string; badge: string }
  fondoItem: string
  respuesta?: RespuestaLocal
  soloLectura: boolean
  guardando: boolean
  onResponder: (r: Respuesta) => void
  onObservacion: (obs: string) => void
}) {
  const botones: { valor: Respuesta; icono: ReactNode; activo: string; label: string }[] = [
    { valor: 'cumple', icono: <Check size={14} />, activo: 'border-emerald-600 bg-emerald-600 text-white', label: 'Cumple' },
    { valor: 'no_cumple', icono: <X size={14} />, activo: 'border-red-600 bg-red-600 text-white', label: 'No Cumple' },
    { valor: 'no_aplica', icono: <MinusCircle size={14} />, activo: 'border-slate-500 bg-slate-500 text-white', label: 'No Aplica' },
  ]
  // Sin responder: se tiñe con el color de origen (universal/propio) para que
  // se note incluso antes de contestar. Ya respondido: el color de la
  // respuesta manda (más útil para revisar el avance).
  const tintFondo =
    respuesta?.respuesta === 'cumple'
      ? 'bg-emerald-50/60'
      : respuesta?.respuesta === 'no_cumple'
        ? 'bg-red-50/50'
        : respuesta?.respuesta === 'no_aplica'
          ? 'bg-slate-50'
          : fondoItem

  return (
    <div className={`rounded-xl border border-slate-300 ${tintFondo} p-2.5 shadow-sm transition-shadow hover:shadow-md`}>
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 flex h-5 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-bold tabular-nums text-white ${color.badge}`}
        >
          {numeroMostrado(criterio)}
        </span>
        <div className="flex-1 space-y-2 text-xs leading-relaxed text-slate-700">{renderCriterioTexto(criterio.criterio)}</div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
        {guardando && <Loader2 size={14} className="animate-spin text-slate-400" />}
        <div className="flex shrink-0 items-center gap-1.5">
          {botones.map((b) => (
            <button
              key={b.valor}
              disabled={soloLectura}
              onClick={() => onResponder(b.valor)}
              title={b.label}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                respuesta?.respuesta === b.valor
                  ? b.activo
                  : 'border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              {b.icono}
              {b.label}
            </button>
          ))}
        </div>
        <input
          placeholder="Observación (opcional)"
          disabled={soloLectura}
          defaultValue={respuesta?.observacion ?? ''}
          onBlur={(e) => onObservacion(e.target.value)}
          className="campo min-w-[180px] flex-1"
        />
      </div>
    </div>
  )
}

// Anillo de progreso: Cumple y No Cumple sobre los criterios que aplican (sin
// "No Aplica"); el resto del aro queda gris = pendiente.
function AnilloAvance({ avance }: { avance: Avance }) {
  const size = 56
  const grosor = 7
  const radio = (size - grosor) / 2
  const circunferencia = 2 * Math.PI * radio
  const segmentos = [
    { pct: avance.pctCumple, color: '#059669' },
    { pct: avance.pctNoCumple, color: '#dc2626' },
  ]
  let acumulado = 0

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radio} stroke="#e2e8f0" strokeWidth={grosor} fill="none" />
        {segmentos.map((s, i) => {
          if (s.pct <= 0) return null
          const largo = (s.pct / 100) * circunferencia
          const el = (
            <circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={radio}
              stroke={s.color}
              strokeWidth={grosor}
              fill="none"
              strokeDasharray={`${largo} ${circunferencia - largo}`}
              strokeDashoffset={-acumulado}
            />
          )
          acumulado += largo
          return el
        })}
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-azul">
        {avance.pctCumple}%
      </div>
    </div>
  )
}

// Fila etiqueta:valor para los filtros seleccionados en la cabecera —
// patrón de fila con fondo de color tomado de PanelResumen (permisos_tthh).
function FilaEtiqueta({ etiqueta, valor, tono }: { etiqueta: string; valor: string; tono: string }) {
  return (
    <div className={`flex items-center justify-between gap-2 px-2.5 py-1 ${tono}`}>
      <span className="shrink-0 text-slate-500">{etiqueta}</span>
      <span className="min-w-0 truncate font-medium text-slate-700" title={valor}>
        {valor}
      </span>
    </div>
  )
}

function Campo({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block text-xs ${className}`}>
      <span className="mb-1 block font-medium text-slate-600">{label}</span>
      {children}
    </label>
  )
}


import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Badge, Boton, Card, FilterBar, Modal, SelectorDesplegable, Spinner } from '../../components/ui/ui'
import { exportarCriteriosExcel, exportarServiciosExcel } from '../../lib/exportarCatalogo'
import { RESOLUCIONES, type ResolucionKey } from '../../domain/resoluciones'
import {
  aplicarCriterios,
  aplicarServicios,
  descargarPlantillaCriterios,
  descargarPlantillaServicios,
  leerPlantillaCriterios,
  leerPlantillaServicios,
} from '../../lib/plantillaCatalogo'
import { ModalImportarPlantilla } from '../../components/catalogos/ModalImportarPlantilla'

const LOGO_URL = `${import.meta.env.BASE_URL}images/logo_cacsb2.png`

type Tab =
  | 'servicios1732'
  | 'criterios1732'
  | 'servicios3100'
  | 'criterios3100'
  | 'serviciosIso9001'
  | 'criteriosIso9001'
  | 'empresas'
  | 'sedes'
  | 'periodicidades'

export default function Catalogos() {
  const [tab, setTab] = useState<Tab>('servicios1732')

  return (
    <div>
      {/* Cabecera de pestañas fija al hacer scroll (pedido 2026-09-02, punto
          4) — fondo solido igual al de la pagina para que las filas de la
          tabla no se transparenten al quedar debajo. */}
      <div className="sticky top-0 z-20 mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 bg-[#dde3ee] pb-2 pt-1">
        <h1 className="text-lg font-semibold text-azul">Catálogos</h1>
        <div className="flex flex-wrap gap-1">
          <BotonTab activo={tab === 'servicios1732'} onClick={() => setTab('servicios1732')}>
            Servicios Res.1732
          </BotonTab>
          <BotonTab activo={tab === 'criterios1732'} onClick={() => setTab('criterios1732')}>
            Criterios Res.1732
          </BotonTab>
          <BotonTab activo={tab === 'servicios3100'} onClick={() => setTab('servicios3100')}>
            Servicios Res.3100
          </BotonTab>
          <BotonTab activo={tab === 'criterios3100'} onClick={() => setTab('criterios3100')}>
            Criterios Res.3100
          </BotonTab>
          <BotonTab activo={tab === 'serviciosIso9001'} onClick={() => setTab('serviciosIso9001')}>
            Capítulos ISO 9001
          </BotonTab>
          <BotonTab activo={tab === 'criteriosIso9001'} onClick={() => setTab('criteriosIso9001')}>
            Criterios ISO 9001
          </BotonTab>
          <BotonTab activo={tab === 'empresas'} onClick={() => setTab('empresas')}>
            Empresas
          </BotonTab>
          <BotonTab activo={tab === 'sedes'} onClick={() => setTab('sedes')}>
            Sedes
          </BotonTab>
          <BotonTab activo={tab === 'periodicidades'} onClick={() => setTab('periodicidades')}>
            Periodicidad
          </BotonTab>
        </div>
      </div>

      {tab === 'servicios1732' && <ServiciosCatalogoTab resolucion="res1732" />}
      {tab === 'criterios1732' && <CriteriosCatalogoTab resolucion="res1732" />}
      {tab === 'servicios3100' && <ServiciosCatalogoTab resolucion="res3100" />}
      {tab === 'criterios3100' && <CriteriosCatalogoTab resolucion="res3100" />}
      {tab === 'serviciosIso9001' && <ServiciosCatalogoTab resolucion="iso9001" />}
      {tab === 'criteriosIso9001' && <CriteriosCatalogoTab resolucion="iso9001" />}
      {tab === 'empresas' && <EmpresasTab />}
      {tab === 'sedes' && <SedesTab />}
      {tab === 'periodicidades' && <PeriodicidadesTab />}
    </div>
  )
}

// Campo de filtro con ancho fijo (en vez de w-full) para que varios quepan
// en una sola línea de la FilterBar sin ocupar el ancho completo cada uno.
function CampoFiltro({
  label,
  className = '',
  children,
}: {
  label: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <label className={`shrink-0 text-xs ${className}`}>
      <span className="mb-1 block truncate font-medium text-slate-600">{label}</span>
      {children}
    </label>
  )
}

function BotonTab({
  activo,
  onClick,
  children,
}: {
  activo: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
        activo ? 'bg-azul text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
      }`}
    >
      {children}
    </button>
  )
}

// ============================================================
// Servicios — catálogo genérico de la resolución (39 valores reales de la
// columna G en Res.1732; catálogo equivalente de servicios en Res.3100).
// Parametrizado por `resolucion` (pedido 2026-09-01, punto 3) en vez de
// duplicar el componente por cada resolución.
// ============================================================

type Grupo = { id: number; nombre: string }
type ServicioCatalogo = {
  id: number
  numeral: string
  nombre: string
  descripcion: string | null
  estructura: string | null
  grupo_id: number
  activo: boolean
  grupo: { nombre: string } | null
}

function ServiciosCatalogoTab({ resolucion }: { resolucion: ResolucionKey }) {
  const cfg = RESOLUCIONES[resolucion]
  const [servicios, setServicios] = useState<ServicioCatalogo[]>([])
  const [grupos, setGrupos] = useState<Grupo[]>([])
  const [cargando, setCargando] = useState(true)
  const [editando, setEditando] = useState<ServicioCatalogo | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [grupoFiltro, setGrupoFiltro] = useState<number | ''>('')
  const [exportando, setExportando] = useState(false)
  const [generandoPlantilla, setGenerandoPlantilla] = useState(false)
  const [importando, setImportando] = useState(false)

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolucion])

  async function cargar() {
    setCargando(true)
    const [{ data: sr }, { data: gr }] = await Promise.all([
      supabase
        .from(cfg.tablaServicios)
        .select(`id, numeral, nombre, descripcion, estructura, grupo_id:${cfg.columnaGrupoId}, activo, grupo:${cfg.tablaGrupos}(nombre)`)
        .neq('numeral', cfg.numeralUniversal)
        .order('nombre'),
      supabase.from(cfg.tablaGrupos).select('id, nombre').neq('numeral', cfg.numeralUniversal).order('nombre'),
    ])
    setServicios((sr as unknown as ServicioCatalogo[]) ?? [])
    setGrupos((gr as Grupo[]) ?? [])
    setCargando(false)
  }

  const filtrados = servicios.filter((s) => {
    if (grupoFiltro && s.grupo_id !== grupoFiltro) return false
    if (busqueda && !s.nombre.toLowerCase().includes(busqueda.toLowerCase())) return false
    return true
  })

  // Inactivar/activar (pedido 2026-09-03, punto 1): no se elimina el
  // servicio (las auto-evaluaciones ya creadas lo referencian por FK), solo
  // se oculta de los desplegables activos de la app (ver filtro `.activo` en
  // NuevaAutoevaluacion y en el selector de Servicio de este mismo módulo).
  async function alternarActivo(s: ServicioCatalogo) {
    await supabase.from(cfg.tablaServicios).update({ activo: !s.activo }).eq('id', s.id)
    cargar()
  }

  async function exportarExcel() {
    setExportando(true)
    try {
      await exportarServiciosExcel({
        filtros: [
          ['Buscar servicio', busqueda || 'Todos'],
          ['Grupo', grupos.find((g) => g.id === grupoFiltro)?.nombre ?? 'Todos'],
        ],
        servicios: filtrados.map((s) => ({
          nombre: s.nombre,
          grupo: s.grupo?.nombre ?? '—',
          descripcion: s.descripcion ?? '',
          estructura: s.estructura ?? '',
        })),
        logoUrl: LOGO_URL,
        resolucionLabel: cfg.labelCorto,
      })
    } finally {
      setExportando(false)
    }
  }

  // Plantilla para diligenciar a mano (pedido 2026-10-29): trae los
  // servicios visibles con su ID para editarlos, y se le agregan filas
  // nuevas al final — ver plantillaCatalogo.ts.
  async function descargarPlantilla() {
    setGenerandoPlantilla(true)
    try {
      await descargarPlantillaServicios({
        cfg,
        grupos: grupos.map((g) => g.nombre),
        servicios: filtrados.map((s) => ({
          id: s.id,
          numeral: s.numeral,
          grupo: s.grupo?.nombre ?? '',
          nombre: s.nombre,
          descripcion: s.descripcion,
          estructura: s.estructura,
          activo: s.activo,
        })),
      })
    } finally {
      setGenerandoPlantilla(false)
    }
  }

  return (
    <Card>
      <p className="mb-4 text-xs text-slate-500">
        Catálogo de servicios de la {cfg.label} (tabla {cfg.tablaServicios}). Este es el catálogo que alimenta el
        selector "Servicio" al crear una auto-evaluación con esta resolución — no tiene Sede asociada, la Sede solo
        se captura al iniciar la auto-evaluación.
      </p>

      <FilterBar sticky className="top-12">
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Buscar servicio</span>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className="campo" />
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Grupo</span>
          <select
            value={grupoFiltro}
            onChange={(e) => setGrupoFiltro(e.target.value ? Number(e.target.value) : '')}
            className="campo"
          >
            <option value="">Todos</option>
            {grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nombre}
              </option>
            ))}
          </select>
        </label>
        <Boton
          variante="secundario"
          onClick={() => {
            setBusqueda('')
            setGrupoFiltro('')
          }}
          disabled={!busqueda && !grupoFiltro}
          style={{ color: 'var(--azul-2)', backgroundColor: '#bae6fd', borderColor: '#bae6fd' }}
        >
          Limpiar filtros
        </Boton>
        <Boton
          variante="secundario"
          onClick={descargarPlantilla}
          disabled={generandoPlantilla || cargando}
          className="ml-auto"
          title="Descargar la plantilla Excel para diligenciar e importar"
        >
          {generandoPlantilla ? 'Generando…' : 'Plantilla'}
        </Boton>
        <Boton variante="secundario" onClick={() => setImportando(true)} title="Importar una plantilla diligenciada">
          Importar
        </Boton>
        <Boton variante="secundario" onClick={exportarExcel} disabled={exportando}>
          {exportando ? 'Exportando…' : 'Exportar Excel'}
        </Boton>
      </FilterBar>

      {cargando ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-azul text-left text-white">
                <th className="py-1 pr-3">Servicio</th>
                <th className="py-1 pr-3">Grupo</th>
                <th className="py-1 pr-3">Descripción</th>
                <th className="py-1 pr-3">Estado</th>
                <th className="py-1 pr-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtrados.map((s) => (
                <tr key={s.id} className={!s.activo ? 'bg-red-50/70' : undefined}>
                  <td className={`py-1 pr-3 font-medium ${s.activo ? 'text-slate-700' : 'text-slate-400 line-through'}`}>
                    {s.nombre}
                  </td>
                  <td className="py-1 pr-3">{s.grupo?.nombre ?? '—'}</td>
                  <td className="max-w-md truncate py-1 pr-3 text-slate-500">{s.descripcion ?? '—'}</td>
                  <td className="py-1 pr-3">
                    <Badge tono={s.activo ? 'exito' : 'peligro'}>{s.activo ? 'Activo' : 'Inactivo'}</Badge>
                  </td>
                  <td className="flex gap-3 py-1 pr-3 text-right text-xs">
                    <button onClick={() => setEditando(s)} className="font-medium text-azul2 hover:underline">
                      Editar
                    </button>
                    <button
                      onClick={() => alternarActivo(s)}
                      className={`font-medium hover:underline ${s.activo ? 'text-red-600' : 'text-emerald-600'}`}
                    >
                      {s.activo ? 'Inactivar' : 'Activar'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ModalEditarServicioCatalogo
        resolucion={resolucion}
        registro={editando}
        grupos={grupos}
        onClose={() => setEditando(null)}
        onGuardado={cargar}
      />

      <ModalImportarPlantilla
        open={importando}
        onClose={() => setImportando(false)}
        titulo={`Importar servicios (${cfg.labelCorto})`}
        leer={(archivo) => leerPlantillaServicios(archivo, cfg)}
        aplicar={(lectura) => aplicarServicios(cfg, lectura)}
        onImportado={cargar}
      />
    </Card>
  )
}

function ModalEditarServicioCatalogo({
  resolucion,
  registro,
  grupos,
  onClose,
  onGuardado,
}: {
  resolucion: ResolucionKey
  registro: ServicioCatalogo | null
  grupos: Grupo[]
  onClose: () => void
  onGuardado: () => void
}) {
  const cfg = RESOLUCIONES[resolucion]
  const [nombre, setNombre] = useState('')
  const [grupoId, setGrupoId] = useState<number | null>(null)
  const [descripcion, setDescripcion] = useState('')
  const [estructura, setEstructura] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (registro) {
      setNombre(registro.nombre)
      setGrupoId(registro.grupo_id)
      setDescripcion(registro.descripcion ?? '')
      setEstructura(registro.estructura ?? '')
    }
  }, [registro])

  async function guardar() {
    if (!registro || !nombre || !grupoId) return
    setGuardando(true)
    await supabase
      .from(cfg.tablaServicios)
      .update({ nombre, [cfg.columnaGrupoId]: grupoId, descripcion: descripcion || null, estructura: estructura || null })
      .eq('id', registro.id)
    setGuardando(false)
    onGuardado()
    onClose()
  }

  return (
    <Modal open={!!registro} onClose={onClose} titulo={`Editar servicio (${cfg.labelCorto})`}>
      <div className="flex flex-col gap-4">
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Servicio</span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} className="campo" />
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Grupo</span>
          <select value={grupoId ?? ''} onChange={(e) => setGrupoId(Number(e.target.value))} className="campo">
            {grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Descripción</span>
          <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="campo" rows={4} />
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Estructura</span>
          <textarea value={estructura} onChange={(e) => setEstructura(e.target.value)} className="campo" rows={3} />
        </label>
        <div className="flex gap-2">
          <Boton variante="secundario" onClick={onClose} className="flex-1">
            Cancelar
          </Boton>
          <Boton onClick={guardar} disabled={guardando} className="flex-1">
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      </div>
    </Modal>
  )
}

// ============================================================
// Criterios — tabla maestra de criterios de la resolución (3.557 filas en
// Res.1732, columnas C:L del Excel; 3.814 filas en Res.3100). Parametrizado
// por `resolucion` (pedido 2026-09-01, punto 3), igual que ServiciosCatalogoTab.
// El filtro de Complejidad/Modalidad usa SelectorDesplegable (lista
// desplegable con checkboxes) en vez del <select multiple> nativo — el
// nativo se veía roto/truncado (punto 2 del mismo pedido).
// ============================================================

type CriterioCatalogo = {
  id: number
  llave: string
  numero: number
  item: string | null
  pagina: string | null
  criterio: string
  grupo_id: number
  servicio_id: number
  numeral_grupo: string
  numeral_servicio: string
  estandar: string
  complejidad: string
  modalidad: string | null
  grupo: { nombre: string } | null
  servicio: { nombre: string } | null
}

type PosicionCriterio = {
  numero: number
  numeral_servicio: string | null
  anterior: { item: string | null; criterio: string; numeral_servicio: string } | null
}

const POR_PAGINA = 25

// PostgREST corta cada respuesta en 1.000 filas — las tablas de criterios
// tienen 3.500+ (Res.1732/Res.3100), así que las opciones de los filtros
// (valores distintos de Estándar/Página/Numerales…) se arman leyendo todas
// las filas por bloques; si no, quedaban opciones faltantes.
async function leerTodasLasFilas<T>(
  armarQuery: () => { range: (desde: number, hasta: number) => PromiseLike<{ data: unknown }> },
): Promise<T[]> {
  const BLOQUE = 1000
  const filas: T[] = []
  for (let desde = 0; ; desde += BLOQUE) {
    const { data } = await armarQuery().range(desde, desde + BLOQUE - 1)
    const lote = (data ?? []) as T[]
    filas.push(...lote)
    if (lote.length < BLOQUE) break
  }
  return filas
}

// Orden "natural" para numerales y páginas: 11.2 < 11.10, 2 < 10.
function ordenNatural(a: string, b: string) {
  return a.localeCompare(b, 'es', { numeric: true })
}

type FilaOpcionesFiltro = {
  estandar: string
  complejidad: string
  modalidad: string | null
  pagina: string | number | null
  numeral_grupo: string
  numeral_servicio: string
}

function CriteriosCatalogoTab({ resolucion }: { resolucion: ResolucionKey }) {
  const cfg = RESOLUCIONES[resolucion]
  const [criterios, setCriterios] = useState<CriterioCatalogo[]>([])
  const [total, setTotal] = useState(0)
  const [pagina, setPagina] = useState(0)
  const [busqueda, setBusqueda] = useState('')
  const [servicioFiltro, setServicioFiltro] = useState<number | ''>('')
  const [grupoFiltro, setGrupoFiltro] = useState<number | ''>('')
  const [estandarFiltro, setEstandarFiltro] = useState('')
  // Multi-selección (pedido 2026-08-28, punto 8): arrays vacíos = "Todas".
  const [complejidadFiltro, setComplejidadFiltro] = useState<string[]>([])
  const [modalidadFiltro, setModalidadFiltro] = useState<string[]>([])
  // Filtros para la revisión manual de la data cargada contra el PDF (pedido
  // 2026-10-09, punto 2): No. e Item como texto (coincidencia exacta);
  // Página y Numerales como desplegables con los valores reales.
  const [numeroFiltro, setNumeroFiltro] = useState('')
  const [itemFiltro, setItemFiltro] = useState('')
  const [paginaFiltro, setPaginaFiltro] = useState('')
  const [numeralGrupoFiltro, setNumeralGrupoFiltro] = useState('')
  const [numeralServicioFiltro, setNumeralServicioFiltro] = useState('')
  const [opcionesPaginaFiltro, setOpcionesPaginaFiltro] = useState<string[]>([])
  const [opcionesNumeralGrupoFiltro, setOpcionesNumeralGrupoFiltro] = useState<string[]>([])
  const [opcionesNumeralServicioFiltro, setOpcionesNumeralServicioFiltro] = useState<string[]>([])
  const [serviciosFull, setServiciosFull] = useState<{ id: number; nombre: string; grupo_id: number; activo: boolean }[]>([])
  const [grupos, setGrupos] = useState<Grupo[]>([])
  // Globales, sin filtrar — alimentan el modal de edición (ahí sí se puede
  // asignar cualquier Estándar/Complejidad/Modalidad a un criterio nuevo).
  const [opcionesEstandar, setOpcionesEstandar] = useState<string[]>([])
  const [opcionesComplejidad, setOpcionesComplejidad] = useState<string[]>([])
  const [opcionesModalidad, setOpcionesModalidad] = useState<string[]>([])
  // Filtros en cascada, igual que en "Nueva auto-evaluación": Grupo acota
  // el desplegable de Servicio, y Grupo/Servicio acotan las opciones reales
  // de Estándar/Complejidad/Modalidad de la barra de filtros.
  const [opcionesEstandarFiltro, setOpcionesEstandarFiltro] = useState<string[]>([])
  const [opcionesComplejidadFiltro, setOpcionesComplejidadFiltro] = useState<string[]>([])
  const [opcionesModalidadFiltro, setOpcionesModalidadFiltro] = useState<string[]>([])
  const [cargando, setCargando] = useState(true)
  const [exportando, setExportando] = useState(false)
  const [generandoPlantilla, setGenerandoPlantilla] = useState(false)
  const [importando, setImportando] = useState(false)
  const [editando, setEditando] = useState<CriterioCatalogo | 'nuevo' | null>(null)
  const [eliminando, setEliminando] = useState<CriterioCatalogo | null>(null)
  const [errorEliminar, setErrorEliminar] = useState('')
  useEffect(() => setErrorEliminar(''), [eliminando])

  // El desplegable de filtro solo debe ofrecer servicios activos (pedido
  // 2026-09-03, punto 1) — salvo que el filtro ya seleccionado apunte a uno
  // inactivo (se deja visible para no perder el filtro aplicado).
  const servicios = serviciosFull.filter((s) => s.activo || s.id === servicioFiltro)
  const serviciosDelGrupo = grupoFiltro ? servicios.filter((s) => s.grupo_id === grupoFiltro) : servicios

  useEffect(() => {
    const columnasServiciosFull: string = `id, nombre, grupo_id:${cfg.columnaGrupoId}, activo`
    supabase
      .from(cfg.tablaServicios)
      .select(columnasServiciosFull)
      .order('nombre')
      .then(({ data }) => setServiciosFull((data as unknown as { id: number; nombre: string; grupo_id: number; activo: boolean }[]) ?? []))
    supabase
      .from(cfg.tablaGrupos)
      .select('id, nombre')
      .order('nombre')
      .then(({ data }) => setGrupos((data as Grupo[]) ?? []))
    // Opciones globales (modal): valores reales ya existentes en la tabla,
    // para no permitir texto libre suelto.
    leerTodasLasFilas<FilaOpcionesFiltro>(() =>
      supabase.from(cfg.tablaCriterios).select('estandar, complejidad, modalidad').order('id'),
    ).then((filas) => {
      setOpcionesEstandar(Array.from(new Set(filas.map((f) => f.estandar).filter(Boolean))).sort())
      setOpcionesComplejidad(Array.from(new Set(filas.map((f) => f.complejidad).filter(Boolean))).sort())
      setOpcionesModalidad(Array.from(new Set(filas.map((f) => f.modalidad).filter(Boolean))).sort() as string[])
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolucion])

  // Si el Grupo cambia y el Servicio elegido ya no pertenece a él, se limpia
  // (mismo comportamiento que el selector de servicio de la auto-evaluación).
  useEffect(() => {
    if (servicioFiltro && !serviciosFull.some((s) => s.id === servicioFiltro && s.grupo_id === grupoFiltro)) {
      setServicioFiltro('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grupoFiltro])

  // Opciones de Estándar/Complejidad/Modalidad de la barra de filtros,
  // acotadas al Grupo/Servicio elegidos — si el valor actual deja de existir
  // en la nueva lista, se limpia también.
  useEffect(() => {
    let cancelado = false
    async function cargarOpcionesFiltro() {
      const filas = await leerTodasLasFilas<FilaOpcionesFiltro>(() => {
        let q = supabase
          .from(cfg.tablaCriterios)
          .select('estandar, complejidad, modalidad, pagina, numeral_grupo, numeral_servicio')
          .order('id')
        if (grupoFiltro) q = q.eq(cfg.columnaGrupoId, grupoFiltro)
        if (servicioFiltro) q = q.eq(cfg.columnaServicioId, servicioFiltro)
        return q
      })
      if (cancelado) return
      const estandares = Array.from(new Set(filas.map((f) => f.estandar).filter(Boolean))).sort()
      const complejidades = Array.from(new Set(filas.map((f) => f.complejidad).filter(Boolean))).sort()
      const modalidades = Array.from(new Set(filas.map((f) => f.modalidad).filter(Boolean))).sort() as string[]
      const paginas = Array.from(
        new Set(filas.map((f) => (f.pagina == null ? '' : String(f.pagina))).filter(Boolean)),
      ).sort(ordenNatural)
      const numeralesGrupo = Array.from(new Set(filas.map((f) => f.numeral_grupo).filter(Boolean))).sort(ordenNatural)
      const numeralesServicio = Array.from(new Set(filas.map((f) => f.numeral_servicio).filter(Boolean))).sort(ordenNatural)
      setOpcionesPaginaFiltro(paginas)
      setOpcionesNumeralGrupoFiltro(numeralesGrupo)
      setOpcionesNumeralServicioFiltro(numeralesServicio)
      setPaginaFiltro((prev) => (prev && !paginas.includes(prev) ? '' : prev))
      setNumeralGrupoFiltro((prev) => (prev && !numeralesGrupo.includes(prev) ? '' : prev))
      setNumeralServicioFiltro((prev) => (prev && !numeralesServicio.includes(prev) ? '' : prev))
      setOpcionesEstandarFiltro(estandares)
      setOpcionesComplejidadFiltro(complejidades)
      setOpcionesModalidadFiltro(modalidades)
      if (estandarFiltro && !estandares.includes(estandarFiltro)) setEstandarFiltro('')
      setComplejidadFiltro((prev) => prev.filter((v) => complejidades.includes(v)))
      setModalidadFiltro((prev) => prev.filter((v) => modalidades.includes(v)))
    }
    cargarOpcionesFiltro()
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grupoFiltro, servicioFiltro])

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pagina,
    busqueda,
    servicioFiltro,
    grupoFiltro,
    estandarFiltro,
    complejidadFiltro,
    modalidadFiltro,
    numeroFiltro,
    itemFiltro,
    paginaFiltro,
    numeralGrupoFiltro,
    numeralServicioFiltro,
  ])

  // Reusado por cargar() (paginado) y exportarExcel() (sin paginar) para que
  // el Excel siempre coincida exactamente con los filtros activos en pantalla.
  function construirQuery(columnas: string, conteo: boolean) {
    let query = supabase
      .from(cfg.tablaCriterios)
      .select(columnas, conteo ? { count: 'exact' } : undefined)
      .order('numero')
      // Desempate por id: `numero` se repite y, sin un orden total, la
      // lectura por bloques podía duplicar u omitir filas entre un bloque y otro.
      .order('id')

    if (busqueda) query = query.ilike('criterio', `%${busqueda}%`)
    if (servicioFiltro) query = query.eq(cfg.columnaServicioId, servicioFiltro)
    if (grupoFiltro) query = query.eq(cfg.columnaGrupoId, grupoFiltro)
    if (estandarFiltro) query = query.eq('estandar', estandarFiltro)
    if (complejidadFiltro.length > 0) query = query.in('complejidad', complejidadFiltro)
    if (modalidadFiltro.length > 0) query = query.in('modalidad', modalidadFiltro)
    // No. es columna integer: si se escribe algo que no son dígitos se ignora
    // en vez de mandar una consulta que Postgres rechazaría.
    if (/^\d+$/.test(numeroFiltro.trim())) query = query.eq('numero', Number(numeroFiltro.trim()))
    if (itemFiltro.trim()) query = query.eq('item', itemFiltro.trim())
    if (paginaFiltro) query = query.eq('pagina', paginaFiltro)
    if (numeralGrupoFiltro) query = query.eq('numeral_grupo', numeralGrupoFiltro)
    if (numeralServicioFiltro) query = query.eq('numeral_servicio', numeralServicioFiltro)
    return query
  }

  async function cargar() {
    setCargando(true)
    const columnas = `id, llave, numero, item, pagina, criterio, grupo_id:${cfg.columnaGrupoId}, servicio_id:${cfg.columnaServicioId}, numeral_grupo, numeral_servicio, estandar, complejidad, modalidad, grupo:${cfg.tablaGrupos}(nombre), servicio:${cfg.tablaServicios}(nombre)`
    const query = construirQuery(columnas, true).range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1)
    const { data, count } = await query
    setCriterios((data as unknown as CriterioCatalogo[]) ?? [])
    setTotal(count ?? 0)
    setCargando(false)
  }

  async function exportarExcel() {
    setExportando(true)
    try {
      const columnas = `numero, item, pagina, criterio, numeral_grupo, numeral_servicio, estandar, complejidad, modalidad, grupo:${cfg.tablaGrupos}(nombre), servicio:${cfg.tablaServicios}(nombre)`
      // Por bloques: PostgREST corta en 1.000 filas y Res.3100 tiene ~3.900
      // criterios — sin esto el Excel salía incompleto.
      const filas = await leerTodasLasFilas<Omit<CriterioCatalogo, 'id' | 'llave' | 'grupo_id' | 'servicio_id'>>(
        () => construirQuery(columnas, false),
      )
      await exportarCriteriosExcel({
        filtros: [
          ['Buscar en criterio', busqueda || 'Todos'],
          ['Grupo', grupos.find((g) => g.id === grupoFiltro)?.nombre ?? 'Todos'],
          ['Servicio', servicios.find((s) => s.id === servicioFiltro)?.nombre ?? 'Todos'],
          ['Estándar', estandarFiltro || 'Todos'],
          ['Complejidad', complejidadFiltro.length ? complejidadFiltro.join(', ') : 'Todas'],
          ['Modalidad', modalidadFiltro.length ? modalidadFiltro.join(', ') : 'Todas'],
          ['No.', numeroFiltro.trim() || 'Todos'],
          ['Item', itemFiltro.trim() || 'Todos'],
          ['Página', paginaFiltro || 'Todas'],
          ['Numeral grupo', numeralGrupoFiltro || 'Todos'],
          ['Numeral servicio', numeralServicioFiltro || 'Todos'],
        ],
        criterios: filas.map((c) => ({
          numero: c.numero,
          item: c.item ?? '',
          pagina: c.pagina ?? '',
          criterio: c.criterio,
          numeralGrupo: c.numeral_grupo,
          numeralServicio: c.numeral_servicio,
          grupo: c.grupo?.nombre ?? '—',
          servicio: c.servicio?.nombre ?? '—',
          estandar: c.estandar,
          complejidad: c.complejidad,
          modalidad: c.modalidad ?? '',
        })),
        logoUrl: LOGO_URL,
        resolucionLabel: cfg.labelCorto,
      })
    } finally {
      setExportando(false)
    }
  }

  // Plantilla para diligenciar a mano (pedido 2026-10-29): mismos filtros
  // que la tabla, con el ID de cada criterio para poder editarlo; las
  // listas desplegables salen de los valores reales del catálogo.
  async function descargarPlantilla() {
    setGenerandoPlantilla(true)
    try {
      const columnas = `id, numero, item, pagina, criterio, numeral_servicio, estandar, complejidad, modalidad, grupo:${cfg.tablaGrupos}(nombre), servicio:${cfg.tablaServicios}(nombre)`
      const filas = await leerTodasLasFilas<CriterioCatalogo>(() => construirQuery(columnas, false))
      await descargarPlantillaCriterios({
        cfg,
        grupos: grupos.map((g) => g.nombre),
        servicios: Array.from(new Set(serviciosFull.filter((s) => s.activo).map((s) => s.nombre))).sort(),
        estandares: opcionesEstandar,
        complejidades: opcionesComplejidad,
        modalidades: opcionesModalidad,
        criterios: filas.map((c) => ({
          id: c.id,
          numero: c.numero,
          item: c.item,
          pagina: c.pagina,
          criterio: c.criterio,
          grupo: c.grupo?.nombre ?? '',
          servicio: c.servicio?.nombre ?? '',
          numeral_servicio: c.numeral_servicio,
          estandar: c.estandar,
          complejidad: c.complejidad,
          modalidad: c.modalidad,
        })),
      })
    } finally {
      setGenerandoPlantilla(false)
    }
  }

  async function eliminar() {
    if (!eliminando) return
    // La función de la base elimina y corre hacia abajo los siguientes No.,
    // para que la numeración no quede con huecos (migración 0024).
    const { error } = await supabase.rpc('catalogo_eliminar_criterio', {
      p_tabla: cfg.tablaCriterios,
      p_id: eliminando.id,
    })
    if (error) {
      setErrorEliminar(
        error.code === '23503'
          ? 'No se puede eliminar: este criterio ya tiene respuestas en alguna autoevaluación.'
          : `No se pudo eliminar: ${error.message}`,
      )
      return
    }
    setEliminando(null)
    cargar()
  }

  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA))
  const hayFiltros =
    !!busqueda ||
    !!servicioFiltro ||
    !!grupoFiltro ||
    !!estandarFiltro ||
    complejidadFiltro.length > 0 ||
    modalidadFiltro.length > 0 ||
    !!numeroFiltro ||
    !!itemFiltro ||
    !!paginaFiltro ||
    !!numeralGrupoFiltro ||
    !!numeralServicioFiltro

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Tabla maestra de criterios de la {cfg.label} (tabla {cfg.tablaCriterios}) — {total.toLocaleString()}{' '}
          registros.
        </p>
        <Boton onClick={() => setEditando('nuevo')}>Nuevo criterio</Boton>
      </div>

      {/* Filtros en cascada (Grupo acota Servicio; Grupo/Servicio acotan
          Estándar/Complejidad/Modalidad a los valores que realmente existen
          para esa combinación) — mismo patrón que Nueva auto-evaluación.
          Ancho fijo por campo para que quepan los 6 filtros + Exportar en
          una sola línea. */}
      <FilterBar sticky className="top-12">
        <CampoFiltro label="No." className="w-14">
          <input
            value={numeroFiltro}
            inputMode="numeric"
            onChange={(e) => {
              setPagina(0)
              setNumeroFiltro(e.target.value)
            }}
            className="campo"
          />
        </CampoFiltro>
        <CampoFiltro label="Item" className="w-14">
          <input
            value={itemFiltro}
            onChange={(e) => {
              setPagina(0)
              setItemFiltro(e.target.value)
            }}
            className="campo"
          />
        </CampoFiltro>
        <CampoFiltro label="Página" className="w-16">
          <select
            value={paginaFiltro}
            onChange={(e) => {
              setPagina(0)
              setPaginaFiltro(e.target.value)
            }}
            className="campo"
          >
            <option value="">Todas</option>
            {opcionesPaginaFiltro.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </CampoFiltro>
        <CampoFiltro label="Num. grupo" className="w-20">
          <select
            value={numeralGrupoFiltro}
            onChange={(e) => {
              setPagina(0)
              setNumeralGrupoFiltro(e.target.value)
            }}
            className="campo"
          >
            <option value="">Todos</option>
            {opcionesNumeralGrupoFiltro.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </CampoFiltro>
        <CampoFiltro label="Num. servicio" className="w-24">
          <select
            value={numeralServicioFiltro}
            onChange={(e) => {
              setPagina(0)
              setNumeralServicioFiltro(e.target.value)
            }}
            className="campo"
          >
            <option value="">Todos</option>
            {opcionesNumeralServicioFiltro.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </CampoFiltro>
        <CampoFiltro label="Buscar en criterio" className="w-24">
          <input
            value={busqueda}
            onChange={(e) => {
              setPagina(0)
              setBusqueda(e.target.value)
            }}
            className="campo"
          />
        </CampoFiltro>
        <CampoFiltro label="Grupo" className="w-24">
          <select
            value={grupoFiltro}
            onChange={(e) => {
              setPagina(0)
              setGrupoFiltro(e.target.value ? Number(e.target.value) : '')
            }}
            className="campo"
          >
            <option value="">Todos</option>
            {grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nombre}
              </option>
            ))}
          </select>
        </CampoFiltro>
        <CampoFiltro label="Servicio" className="w-24">
          <select
            value={servicioFiltro}
            onChange={(e) => {
              setPagina(0)
              setServicioFiltro(e.target.value ? Number(e.target.value) : '')
            }}
            className="campo"
          >
            <option value="">Todos</option>
            {serviciosDelGrupo.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </CampoFiltro>
        <CampoFiltro label="Estándar" className="w-28">
          <select
            value={estandarFiltro}
            onChange={(e) => {
              setPagina(0)
              setEstandarFiltro(e.target.value)
            }}
            className="campo"
          >
            <option value="">Todos</option>
            {opcionesEstandarFiltro.map((o) => (
              <option key={o} value={o}>
                {o.replace('Estándar de ', '')}
              </option>
            ))}
          </select>
        </CampoFiltro>
        {/* Lista desplegable (SelectorDesplegable) en vez del <select
            multiple> nativo — el nativo se veía roto/truncado con las
            opciones reales de Complejidad/Modalidad, que traen comas y
            frases largas (punto 2 del pedido 2026-09-01). Sin selección =
            "Todas". */}
        <CampoFiltro label="Complejidad" className="w-40">
          <SelectorDesplegable
            opciones={opcionesComplejidadFiltro}
            seleccionados={complejidadFiltro}
            onCambiar={(v) => {
              setPagina(0)
              setComplejidadFiltro(v)
            }}
          />
        </CampoFiltro>
        <CampoFiltro label="Modalidad" className="w-40">
          <SelectorDesplegable
            opciones={opcionesModalidadFiltro}
            seleccionados={modalidadFiltro}
            onCambiar={(v) => {
              setPagina(0)
              setModalidadFiltro(v)
            }}
          />
        </CampoFiltro>
        <Boton
          variante="secundario"
          className="shrink-0 px-3"
          onClick={() => {
            setPagina(0)
            setBusqueda('')
            setServicioFiltro('')
            setGrupoFiltro('')
            setEstandarFiltro('')
            setComplejidadFiltro([])
            setModalidadFiltro([])
            setNumeroFiltro('')
            setItemFiltro('')
            setPaginaFiltro('')
            setNumeralGrupoFiltro('')
            setNumeralServicioFiltro('')
          }}
          disabled={!hayFiltros}
        >
          Limpiar
        </Boton>
        <Boton
          variante="secundario"
          onClick={descargarPlantilla}
          disabled={generandoPlantilla}
          className="shrink-0 px-3"
          title="Descargar la plantilla Excel para diligenciar e importar"
        >
          {generandoPlantilla ? 'Generando…' : 'Plantilla'}
        </Boton>
        <Boton
          variante="secundario"
          onClick={() => setImportando(true)}
          className="shrink-0 px-3"
          title="Importar una plantilla diligenciada"
        >
          Importar
        </Boton>
        <Boton variante="secundario" onClick={exportarExcel} disabled={exportando} className="shrink-0 px-3">
          {exportando ? 'Exportando…' : 'Exportar'}
        </Boton>
      </FilterBar>

      {cargando ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-azul text-left text-white">
                  <th className="py-1 pr-3">No.</th>
                  <th className="py-1 pr-3">Item</th>
                  <th className="py-1 pr-3">Página</th>
                  <th className="py-1 pr-3">Criterio</th>
                  <th className="py-1 pr-3">Grupo</th>
                  <th className="py-1 pr-3">Servicio</th>
                  <th className="py-1 pr-3">Numeral Grupo</th>
                  <th className="py-1 pr-3">Numeral Servicio</th>
                  <th className="py-1 pr-3">Estándar</th>
                  <th className="py-1 pr-3">Complejidad</th>
                  <th className="py-1 pr-3">Modalidad</th>
                  <th className="py-1 pr-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {criterios.map((c) => (
                  <tr key={c.id}>
                    <td className="py-1 pr-3 text-slate-500">{c.numero}</td>
                    <td className="py-1 pr-3 text-slate-500">{c.item ?? '—'}</td>
                    <td className="py-1 pr-3 text-slate-500">{c.pagina ?? '—'}</td>
                    <td className="max-w-lg py-1 pr-3">
                      <span className="line-clamp-2">{c.criterio}</span>
                    </td>
                    <td className="py-1 pr-3">{c.grupo?.nombre ?? '—'}</td>
                    <td className="py-1 pr-3">{c.servicio?.nombre ?? '—'}</td>
                    <td className="py-1 pr-3 text-slate-500">{c.numeral_grupo}</td>
                    <td className="py-1 pr-3 text-slate-500">{c.numeral_servicio}</td>
                    <td className="py-1 pr-3">{c.estandar}</td>
                    <td className="py-1 pr-3">{c.complejidad}</td>
                    <td className="py-1 pr-3">{c.modalidad ?? '—'}</td>
                    <td className="flex gap-3 py-1 pr-3 text-right text-xs">
                      <button onClick={() => setEditando(c)} className="font-medium text-azul2 hover:underline">
                        Editar
                      </button>
                      <button
                        onClick={() => setEliminando(c)}
                        className="font-medium text-red-600 hover:underline"
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
            <span>
              Página {pagina + 1} de {totalPaginas} — {total.toLocaleString()} registros
            </span>
            <div className="flex gap-2">
              <Boton variante="secundario" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>
                Anterior
              </Boton>
              <Boton
                variante="secundario"
                disabled={pagina + 1 >= totalPaginas}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
              </Boton>
            </div>
          </div>
        </>
      )}

      <ModalEditarCriterioCatalogo
        resolucion={resolucion}
        registro={editando}
        grupos={grupos}
        servicios={serviciosFull.filter(
          (s) => s.activo || (editando !== 'nuevo' && editando?.servicio_id === s.id),
        )}
        opcionesEstandar={opcionesEstandar}
        opcionesComplejidad={opcionesComplejidad}
        opcionesModalidad={opcionesModalidad}
        onClose={() => setEditando(null)}
        onGuardado={cargar}
      />

      <ModalImportarPlantilla
        open={importando}
        onClose={() => setImportando(false)}
        titulo={`Importar criterios (${cfg.labelCorto})`}
        leer={(archivo) => leerPlantillaCriterios(archivo, cfg)}
        aplicar={(lectura) => aplicarCriterios(cfg, lectura)}
        onImportado={cargar}
      />

      <Modal open={!!eliminando} onClose={() => setEliminando(null)} titulo="Eliminar criterio">
        <p className="mb-4 text-xs text-slate-600">
          ¿Eliminar el criterio {eliminando?.numero}? Esta acción no se puede deshacer. Los criterios siguientes
          bajarán un número para que la numeración quede continua.
        </p>
        {errorEliminar && <p className="mb-3 rounded bg-red-50 px-3 py-2 text-xs text-red-700">{errorEliminar}</p>}
        <div className="flex gap-2">
          <Boton variante="secundario" onClick={() => setEliminando(null)} className="flex-1">
            Cancelar
          </Boton>
          <Boton variante="peligro" onClick={eliminar} className="flex-1">
            Eliminar
          </Boton>
        </div>
      </Modal>
    </Card>
  )
}

function ModalEditarCriterioCatalogo({
  resolucion,
  registro,
  grupos,
  servicios,
  opcionesEstandar,
  opcionesComplejidad,
  opcionesModalidad,
  onClose,
  onGuardado,
}: {
  resolucion: ResolucionKey
  registro: CriterioCatalogo | 'nuevo' | null
  grupos: Grupo[]
  servicios: { id: number; nombre: string }[]
  opcionesEstandar: string[]
  opcionesComplejidad: string[]
  opcionesModalidad: string[]
  onClose: () => void
  onGuardado: () => void
}) {
  const cfg = RESOLUCIONES[resolucion]
  const esNuevo = registro === 'nuevo'
  const [llave, setLlave] = useState('')
  const [numero, setNumero] = useState('')
  const [item, setItem] = useState('')
  const [pagina, setPagina] = useState('')
  const [criterio, setCriterio] = useState('')
  const [grupoId, setGrupoId] = useState<number | null>(null)
  const [servicioId, setServicioId] = useState<number | null>(null)
  const [estandar, setEstandar] = useState('')
  const [complejidad, setComplejidad] = useState('')
  const [modalidad, setModalidad] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [posicion, setPosicion] = useState<PosicionCriterio | null>(null)
  const [calculando, setCalculando] = useState(false)

  // Numeral de servicio con el que se ubica el criterio: si no se cambia el
  // Servicio se conserva el del registro (los del grupo universal de la
  // Res.3100 usan sub-numerales 11.1.x); si no, el del Servicio elegido.
  async function numeralDestino(): Promise<string | null> {
    if (!servicioId) return null
    if (registro && registro !== 'nuevo' && registro.servicio_id === servicioId) return registro.numeral_servicio
    const { data: s } = await supabase.from(cfg.tablaServicios).select('numeral').eq('id', servicioId).single()
    return s?.numeral ?? null
  }

  // Vista previa del No.: se recalcula al cambiar Servicio, Estándar o Ítem.
  useEffect(() => {
    if (!registro || !servicioId) {
      setPosicion(null)
      return
    }
    let vigente = true
    setCalculando(true)
    const t = setTimeout(async () => {
      const { data, error: e } = await supabase.rpc('catalogo_posicion_criterio', {
        p_tabla: cfg.tablaCriterios,
        p_servicio_id: servicioId,
        p_numeral: await numeralDestino(),
        p_estandar: estandar || null,
        p_item: item.trim() || null,
        p_id: registro !== 'nuevo' ? registro.id : null,
      })
      if (!vigente) return
      setPosicion(e ? null : (data as PosicionCriterio))
      setCalculando(false)
    }, 350)
    return () => {
      vigente = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registro, servicioId, estandar, item, cfg.tablaCriterios])

  useEffect(() => {
    if (registro && registro !== 'nuevo') {
      setLlave(registro.llave)
      setNumero(String(registro.numero))
      setItem(registro.item ?? '')
      setPagina(registro.pagina ?? '')
      setCriterio(registro.criterio)
      setGrupoId(registro.grupo_id)
      setServicioId(registro.servicio_id)
      setEstandar(registro.estandar)
      setComplejidad(registro.complejidad)
      setModalidad(registro.modalidad ?? '')
      setError('')
    } else if (registro === 'nuevo') {
      setError('')
      setLlave('')
      setNumero('')
      setItem('')
      setPagina('')
      setCriterio('')
      setGrupoId(grupos[0]?.id ?? null)
      setServicioId(servicios[0]?.id ?? null)
      setEstandar('')
      setComplejidad('')
      setModalidad('')
    }
  }, [registro, grupos, servicios])

  async function guardar() {
    if (!criterio.trim() || !item.trim() || !grupoId || !servicioId || !estandar || !complejidad) {
      setError('Completa Ítem, Criterio, Estándar y Complejidad: el Ítem se usa para ubicar el No. del criterio.')
      return
    }
    setError('')
    setGuardando(true)

    // numeral_grupo/numeral_servicio se derivan del Grupo/Servicio elegidos,
    // para que no queden inconsistentes con las FKs reales — salvo que el
    // Servicio no cambie: los criterios del grupo universal (Res.3100 11.1)
    // guardan el sub-numeral del estándar (11.1.4, 11.1.5…) que no existe en
    // la tabla de servicios, y recalcularlo lo pisaba con "11.1".
    const { data: g } = await supabase.from(cfg.tablaGrupos).select('numeral').eq('id', grupoId).single()
    const { data: s } = await supabase.from(cfg.tablaServicios).select('numeral').eq('id', servicioId).single()
    const mismoServicio = registro && registro !== 'nuevo' && registro.servicio_id === servicioId
    const numeralServicio = mismoServicio ? registro.numeral_servicio : s?.numeral ?? ''

    // El No. (numero) no se envía: lo asigna la base según Servicio e Ítem y
    // corre los criterios siguientes (migración 0024).
    const payload = {
      llave: esNuevo ? `${item.trim()};${criterio.trim()}` : llave,
      item: item.trim(),
      pagina: pagina || null,
      criterio: criterio.trim(),
      [cfg.columnaGrupoId]: grupoId,
      [cfg.columnaServicioId]: servicioId,
      numeral_grupo: g?.numeral ?? '',
      numeral_servicio: numeralServicio,
      estandar,
      complejidad,
      modalidad: modalidad || null,
    }

    let fallo: string | null = null
    if (esNuevo) {
      const { error: e } = await supabase.rpc('catalogo_insertar_criterio', { p_tabla: cfg.tablaCriterios, p_datos: payload })
      if (e) fallo = e.message
    } else if (registro) {
      const { data, error: e } = await supabase.from(cfg.tablaCriterios).update(payload).eq('id', registro.id).select('id')
      if (e) fallo = e.message
      else if (!data?.length) fallo = 'No se guardó ningún cambio (¿tienes permiso de administrador?).'
      else {
        const cambioUbicacion =
          registro.item !== payload.item || registro.servicio_id !== servicioId || registro.estandar !== estandar
        if (cambioUbicacion) {
          const { error: e2 } = await supabase.rpc('catalogo_reubicar_criterio', { p_tabla: cfg.tablaCriterios, p_id: registro.id })
          if (e2) fallo = `Se guardó, pero no se pudo reubicar el No.: ${e2.message}`
        }
      }
    }
    setGuardando(false)
    if (fallo) {
      setError(fallo)
      return
    }
    onGuardado()
    onClose()
  }

  const numeroActual = registro && registro !== 'nuevo' ? registro.numero : null
  const textoPosicion = !servicioId
    ? ''
    : calculando
      ? 'Calculando posición…'
      : !posicion
        ? ''
        : numeroActual === posicion.numero
          ? 'Conserva su posición.'
          : posicion.anterior
            ? `Quedará después de: ${posicion.anterior.numeral_servicio} · ${posicion.anterior.criterio.slice(0, 90)}`
            : 'Quedará como el primer criterio del catálogo.'

  return (
    <Modal
      open={!!registro}
      onClose={onClose}
      titulo={esNuevo ? 'Nuevo criterio' : `Editar criterio ${numero}`}
      ancho="max-w-2xl"
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-3">
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">No. (automático)</span>
            <input
              value={calculando ? '…' : posicion ? String(posicion.numero) : numero}
              readOnly
              title="Se calcula según el Servicio y el Ítem; los criterios siguientes se corren un número."
              className="campo cursor-not-allowed bg-slate-50 text-slate-500"
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">Página</span>
            <input value={pagina} onChange={(e) => setPagina(e.target.value)} className="campo" />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">Item</span>
            <input value={item} onChange={(e) => setItem(e.target.value)} className="campo" />
          </label>
        </div>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Criterio</span>
          <textarea value={criterio} onChange={(e) => setCriterio(e.target.value)} className="campo" rows={3} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">Grupo</span>
            <select value={grupoId ?? ''} onChange={(e) => setGrupoId(Number(e.target.value))} className="campo">
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">Servicio</span>
            <select value={servicioId ?? ''} onChange={(e) => setServicioId(Number(e.target.value))} className="campo">
              {servicios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </label>
        </div>
        {registro && registro !== 'nuevo' && (
          <div className="grid grid-cols-2 gap-3 text-xs text-slate-400">
            <div>Numeral Grupo: {registro.numeral_grupo} (se recalcula al guardar)</div>
            <div>Numeral Servicio: {registro.numeral_servicio} (se recalcula si cambias el Servicio)</div>
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">Estándar</span>
            <select value={estandar} onChange={(e) => setEstandar(e.target.value)} className="campo">
              <option value="">Selecciona…</option>
              {opcionesEstandar.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">Complejidad</span>
            <select value={complejidad} onChange={(e) => setComplejidad(e.target.value)} className="campo">
              <option value="">Selecciona…</option>
              {opcionesComplejidad.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium text-slate-600">Modalidad</span>
            <select value={modalidad} onChange={(e) => setModalidad(e.target.value)} className="campo">
              <option value="">Selecciona…</option>
              {opcionesModalidad.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        </div>
        {textoPosicion && (
          <p className="rounded bg-sky-50 px-3 py-2 text-xs text-sky-800">
            <span className="font-semibold">No. {posicion && !calculando ? posicion.numero : '…'}</span> — {textoPosicion}
          </p>
        )}
        {error && <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div className="mt-1 flex gap-2">
          <Boton variante="secundario" onClick={onClose} className="flex-1">
            Cancelar
          </Boton>
          <Boton onClick={guardar} disabled={guardando || calculando} className="flex-1">
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      </div>
    </Modal>
  )
}

// ============================================================
// Empresas / Sedes / Periodicidad — catálogos simples (tabla independiente
// cada uno). Empresas y Periodicidad son listas planas {id, nombre}; Sedes
// agrega el desplegable de Empresa.
// ============================================================

type RegistroSimple = { id: number; nombre: string }

// Mensaje de error de Postgres cuando el registro está referenciado por FK
// (ej. una autoevaluación ya usa esa Sede) — se traduce a un texto legible
// en vez de mostrar el detalle crudo de Postgres.
function mensajeErrorEliminar(error: { code?: string; message?: string } | null, etiqueta: string) {
  if (error?.code === '23503') {
    return `No se puede eliminar: ${etiqueta} está en uso por una o más auto-evaluaciones.`
  }
  return error?.message ?? 'No se pudo eliminar el registro.'
}

function EmpresasTab() {
  return (
    <CatalogoSimpleTab
      tabla="empresas"
      etiquetaSingular="empresa"
      etiquetaPlural="Empresas"
      descripcion="Empresas del grupo — hoy solo CACSB. Catálogo independiente usado por la cabecera de Nueva auto-evaluación."
    />
  )
}

function PeriodicidadesTab() {
  return (
    <CatalogoSimpleTab
      tabla="periodicidades"
      etiquetaSingular="periodicidad"
      etiquetaPlural="Periodicidad"
      descripcion="Motivo/frecuencia de la auto-evaluación (Anual, Nuevo Servicio, Extraordinario). Catálogo independiente usado por la cabecera de Nueva auto-evaluación."
    />
  )
}

// Componente genérico reusado por Empresas y Periodicidad: ambas son tablas
// {id, nombre} con el mismo patrón de listar/crear/editar/eliminar.
function CatalogoSimpleTab({
  tabla,
  etiquetaSingular,
  etiquetaPlural,
  descripcion,
}: {
  tabla: 'empresas' | 'periodicidades'
  etiquetaSingular: string
  etiquetaPlural: string
  descripcion: string
}) {
  const [registros, setRegistros] = useState<RegistroSimple[]>([])
  const [cargando, setCargando] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [editando, setEditando] = useState<RegistroSimple | 'nuevo' | null>(null)
  const [eliminando, setEliminando] = useState<RegistroSimple | null>(null)
  const [errorEliminar, setErrorEliminar] = useState('')

  useEffect(() => {
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabla])

  async function cargar() {
    setCargando(true)
    const { data } = await supabase.from(tabla).select('id, nombre').order('nombre')
    setRegistros((data as RegistroSimple[]) ?? [])
    setCargando(false)
  }

  async function eliminar() {
    if (!eliminando) return
    setErrorEliminar('')
    const { error } = await supabase.from(tabla).delete().eq('id', eliminando.id)
    if (error) {
      setErrorEliminar(mensajeErrorEliminar(error, eliminando.nombre))
      return
    }
    setEliminando(null)
    cargar()
  }

  const filtrados = registros.filter((r) => !busqueda || r.nombre.toLowerCase().includes(busqueda.toLowerCase()))

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">{descripcion}</p>
        <Boton onClick={() => setEditando('nuevo')}>Nueva {etiquetaSingular}</Boton>
      </div>

      <FilterBar sticky className="top-12">
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Buscar</span>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className="campo" />
        </label>
      </FilterBar>

      {cargando ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : filtrados.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400">No hay registros para mostrar.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-azul text-left text-white">
                <th className="py-1 pr-3">{etiquetaPlural}</th>
                <th className="py-1 pr-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtrados.map((r) => (
                <tr key={r.id}>
                  <td className="py-1 pr-3 font-medium text-slate-700">{r.nombre}</td>
                  <td className="flex gap-3 py-1 pr-3 text-right text-xs">
                    <button onClick={() => setEditando(r)} className="font-medium text-azul2 hover:underline">
                      Editar
                    </button>
                    <button
                      onClick={() => {
                        setErrorEliminar('')
                        setEliminando(r)
                      }}
                      className="font-medium text-red-600 hover:underline"
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ModalEditarSimple
        tabla={tabla}
        etiquetaSingular={etiquetaSingular}
        registro={editando}
        onClose={() => setEditando(null)}
        onGuardado={cargar}
      />

      <Modal open={!!eliminando} onClose={() => setEliminando(null)} titulo={`Eliminar ${etiquetaSingular}`}>
        <p className="mb-4 text-xs text-slate-600">
          ¿Eliminar <strong>{eliminando?.nombre}</strong>? Esta acción no se puede deshacer.
        </p>
        {errorEliminar && <p className="mb-4 text-xs text-red-600">{errorEliminar}</p>}
        <div className="flex gap-2">
          <Boton variante="secundario" onClick={() => setEliminando(null)} className="flex-1">
            Cancelar
          </Boton>
          <Boton variante="peligro" onClick={eliminar} className="flex-1">
            Eliminar
          </Boton>
        </div>
      </Modal>
    </Card>
  )
}

function ModalEditarSimple({
  tabla,
  etiquetaSingular,
  registro,
  onClose,
  onGuardado,
}: {
  tabla: 'empresas' | 'periodicidades'
  etiquetaSingular: string
  registro: RegistroSimple | 'nuevo' | null
  onClose: () => void
  onGuardado: () => void
}) {
  const esNuevo = registro === 'nuevo'
  const [nombre, setNombre] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
    if (registro && registro !== 'nuevo') setNombre(registro.nombre)
    else if (registro === 'nuevo') setNombre('')
  }, [registro])

  async function guardar() {
    if (!nombre.trim()) return
    setGuardando(true)
    setError('')
    const { error: err } = esNuevo
      ? await supabase.from(tabla).insert({ nombre: nombre.trim() })
      : await supabase.from(tabla).update({ nombre: nombre.trim() }).eq('id', (registro as RegistroSimple).id)
    setGuardando(false)
    if (err) {
      setError(err.code === '23505' ? 'Ya existe un registro con ese nombre.' : err.message)
      return
    }
    onGuardado()
    onClose()
  }

  return (
    <Modal open={!!registro} onClose={onClose} titulo={esNuevo ? `Nueva ${etiquetaSingular}` : `Editar ${etiquetaSingular}`}>
      <div className="flex flex-col gap-4">
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Nombre</span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} className="campo" autoFocus />
        </label>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="flex gap-2">
          <Boton variante="secundario" onClick={onClose} className="flex-1">
            Cancelar
          </Boton>
          <Boton onClick={guardar} disabled={guardando || !nombre.trim()} className="flex-1">
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------
// Sedes — igual patrón que Empresas/Periodicidad pero con FK a Empresa.
// ------------------------------------------------------------

type SedeRegistro = { id: number; nombre: string; empresa_id: number; empresa: { nombre: string } | null }

function SedesTab() {
  const [sedes, setSedes] = useState<SedeRegistro[]>([])
  const [empresas, setEmpresas] = useState<RegistroSimple[]>([])
  const [cargando, setCargando] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [editando, setEditando] = useState<SedeRegistro | 'nuevo' | null>(null)
  const [eliminando, setEliminando] = useState<SedeRegistro | null>(null)
  const [errorEliminar, setErrorEliminar] = useState('')

  useEffect(() => {
    cargar()
  }, [])

  async function cargar() {
    setCargando(true)
    const [{ data: sd }, { data: emp }] = await Promise.all([
      supabase.from('sedes').select('id, nombre, empresa_id, empresa:empresas(nombre)').order('nombre'),
      supabase.from('empresas').select('id, nombre').order('nombre'),
    ])
    setSedes((sd as unknown as SedeRegistro[]) ?? [])
    setEmpresas((emp as RegistroSimple[]) ?? [])
    setCargando(false)
  }

  async function eliminar() {
    if (!eliminando) return
    setErrorEliminar('')
    const { error } = await supabase.from('sedes').delete().eq('id', eliminando.id)
    if (error) {
      setErrorEliminar(mensajeErrorEliminar(error, eliminando.nombre))
      return
    }
    setEliminando(null)
    cargar()
  }

  const filtradas = sedes.filter((s) => !busqueda || s.nombre.toLowerCase().includes(busqueda.toLowerCase()))

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Sedes de la Empresa (Torre, Urgencias, Centro de Especialistas). Catálogo independiente usado por la
          cabecera de Nueva auto-evaluación.
        </p>
        <Boton onClick={() => setEditando('nuevo')} disabled={empresas.length === 0}>
          Nueva sede
        </Boton>
      </div>

      <FilterBar sticky className="top-12">
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Buscar</span>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className="campo" />
        </label>
      </FilterBar>

      {cargando ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : filtradas.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400">No hay registros para mostrar.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-azul text-left text-white">
                <th className="py-1 pr-3">Sede</th>
                <th className="py-1 pr-3">Empresa</th>
                <th className="py-1 pr-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtradas.map((s) => (
                <tr key={s.id}>
                  <td className="py-1 pr-3 font-medium text-slate-700">{s.nombre}</td>
                  <td className="py-1 pr-3 text-slate-500">{s.empresa?.nombre ?? '—'}</td>
                  <td className="flex gap-3 py-1 pr-3 text-right text-xs">
                    <button onClick={() => setEditando(s)} className="font-medium text-azul2 hover:underline">
                      Editar
                    </button>
                    <button
                      onClick={() => {
                        setErrorEliminar('')
                        setEliminando(s)
                      }}
                      className="font-medium text-red-600 hover:underline"
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ModalEditarSede
        registro={editando}
        empresas={empresas}
        onClose={() => setEditando(null)}
        onGuardado={cargar}
      />

      <Modal open={!!eliminando} onClose={() => setEliminando(null)} titulo="Eliminar sede">
        <p className="mb-4 text-xs text-slate-600">
          ¿Eliminar <strong>{eliminando?.nombre}</strong>? Esta acción no se puede deshacer.
        </p>
        {errorEliminar && <p className="mb-4 text-xs text-red-600">{errorEliminar}</p>}
        <div className="flex gap-2">
          <Boton variante="secundario" onClick={() => setEliminando(null)} className="flex-1">
            Cancelar
          </Boton>
          <Boton variante="peligro" onClick={eliminar} className="flex-1">
            Eliminar
          </Boton>
        </div>
      </Modal>
    </Card>
  )
}

function ModalEditarSede({
  registro,
  empresas,
  onClose,
  onGuardado,
}: {
  registro: SedeRegistro | 'nuevo' | null
  empresas: RegistroSimple[]
  onClose: () => void
  onGuardado: () => void
}) {
  const esNuevo = registro === 'nuevo'
  const [nombre, setNombre] = useState('')
  const [empresaId, setEmpresaId] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
    if (registro && registro !== 'nuevo') {
      setNombre(registro.nombre)
      setEmpresaId(registro.empresa_id)
    } else if (registro === 'nuevo') {
      setNombre('')
      setEmpresaId(empresas[0]?.id ?? null)
    }
  }, [registro, empresas])

  async function guardar() {
    if (!nombre.trim() || !empresaId) return
    setGuardando(true)
    setError('')
    const payload = { nombre: nombre.trim(), empresa_id: empresaId }
    const { error: err } = esNuevo
      ? await supabase.from('sedes').insert(payload)
      : await supabase.from('sedes').update(payload).eq('id', (registro as SedeRegistro).id)
    setGuardando(false)
    if (err) {
      setError(err.message)
      return
    }
    onGuardado()
    onClose()
  }

  return (
    <Modal open={!!registro} onClose={onClose} titulo={esNuevo ? 'Nueva sede' : 'Editar sede'}>
      <div className="flex flex-col gap-4">
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Nombre</span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} className="campo" autoFocus />
        </label>
        <label className="text-xs">
          <span className="mb-1 block font-medium text-slate-600">Empresa</span>
          <select value={empresaId ?? ''} onChange={(e) => setEmpresaId(Number(e.target.value))} className="campo">
            {empresas.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="flex gap-2">
          <Boton variante="secundario" onClick={onClose} className="flex-1">
            Cancelar
          </Boton>
          <Boton onClick={guardar} disabled={guardando || !nombre.trim() || !empresaId} className="flex-1">
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      </div>
    </Modal>
  )
}

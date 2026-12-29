import { useEffect, useState } from 'react'
import { Boton, Modal } from '../ui/ui'

// Al publicar una versión nueva desaparecen los módulos de la anterior: una
// pestaña que siga abierta no puede cargar los que usa bajo demanda (ej.
// Exportar Excel) y el botón no hacía nada. Vite avisa con este evento.
export default function AvisoVersion() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const avisar = () => setVisible(true)
    window.addEventListener('vite:preloadError', avisar)
    return () => window.removeEventListener('vite:preloadError', avisar)
  }, [])
  return (
    <Modal open={visible} onClose={() => setVisible(false)} titulo="Recarga para continuar">
      <p className="mb-4 text-xs text-slate-600">
        No se pudo cargar esta función. Lo más probable es que se haya publicado una versión nueva de la aplicación
        mientras tenías esta pestaña abierta. Recarga la página y vuelve a intentarlo.
      </p>
      <div className="flex gap-2">
        <Boton variante="secundario" onClick={() => setVisible(false)} className="flex-1">
          Ahora no
        </Boton>
        <Boton onClick={() => window.location.reload()} className="flex-1">
          Recargar
        </Boton>
      </div>
    </Modal>
  )
}

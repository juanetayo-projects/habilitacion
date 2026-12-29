import { colorAvance } from '../../lib/seguimientos'

// Barra de avance con el color de su nivel; el número va siempre escrito.
export default function BarraAvance({ avance }: { avance: number }) {
  const color = colorAvance(avance)
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full" style={{ width: `${avance}%`, backgroundColor: color }} />
      </div>
      <span className="w-9 text-right text-xs font-bold tabular-nums" style={{ color }}>
        {avance}%
      </span>
    </div>
  )
}

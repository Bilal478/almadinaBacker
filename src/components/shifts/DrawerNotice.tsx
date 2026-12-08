import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Info } from 'lucide-react'
import { useShiftStore } from '@/store/shiftStore'

/**
 * Every money action needs the user's own open shift. False only once we know there isn't
 * one (while still loading, the server stays the judge).
 */
export function useCanRecordMoney(): boolean {
  const shift = useShiftStore((s) => s.current)
  const loaded = useShiftStore((s) => s.loaded)
  return !loaded || !!shift
}

/**
 * Shown on every form that takes or pays out money: which drawer it lands in, or — with no
 * shift open — that one must be started first (the form's save button is disabled meanwhile).
 */
export function DrawerNotice({ onNavigate }: { onNavigate?: () => void }) {
  const navigate = useNavigate()
  const shift = useShiftStore((s) => s.current)
  const loaded = useShiftStore((s) => s.loaded)
  if (!loaded) return null

  if (!shift) {
    return (
      <div className="flex items-start gap-2 rounded border border-warning/40 bg-warning-bg px-2.5 py-2 text-[12px] text-warning">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        <span className="flex-1">
          You have no open shift. Every payment is recorded against a shift — start yours first.
        </span>
        <button
          type="button"
          onClick={() => {
            onNavigate?.()
            navigate('/my-shift')
          }}
          className="shrink-0 font-semibold underline hover:no-underline"
        >
          Start shift
        </button>
      </div>
    )
  }

  return (
    <div className="flex gap-2 rounded border border-info/30 bg-info-bg px-2.5 py-2 text-[12px] text-info">
      <Info size={14} className="mt-0.5 shrink-0" />
      <span>
        Recorded in your shift <b>{shift.shift_no}</b> ({shift.counter}). Cash paid out or taken in here changes the cash you hand over.
      </span>
    </div>
  )
}

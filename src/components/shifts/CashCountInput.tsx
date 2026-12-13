import { useMemo } from 'react'
import { inputClass } from '@/components/common/FilterBar'
import { formatAmount, formatCurrency } from '@/lib/format'
import { useSettingsStore } from '@/store/settingsStore'
import { notesFor } from '@/components/shifts/shiftFormat'

export interface CashCount {
  /** note value -> how many */
  notes: Record<number, string>
  coins: string
}

export const emptyCashCount = (): CashCount => ({ notes: {}, coins: '' })

export function cashCountTotal(count: CashCount): number {
  const notes = Object.entries(count.notes).reduce((sum, [value, qty]) => sum + Number(value) * (parseInt(qty, 10) || 0), 0)
  return Math.round((notes + (Number(count.coins) || 0)) * 100) / 100
}

export function cashCountRows(count: CashCount): { value: number; count: number }[] {
  return Object.entries(count.notes)
    .map(([value, qty]) => ({ value: Number(value), count: parseInt(qty, 10) || 0 }))
    .filter((r) => r.count > 0)
}

/** Note-by-note drawer count: the cashier types how many of each note, the total adds itself up. */
export function CashCountInput({ value, onChange, autoFocus }: { value: CashCount; onChange: (next: CashCount) => void; autoFocus?: boolean }) {
  const currencyCode = useSettingsStore((s) => s.settings?.currencyCode)
  const notes = useMemo(() => notesFor(currencyCode), [currencyCode])
  const total = cashCountTotal(value)

  return (
    <div className="rounded border border-border">
      <div className="grid grid-cols-[1fr_90px_1fr] gap-x-2 border-b border-border bg-panel-alt px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-ink-faint">
        <span>Note</span>
        <span className="text-center">Count</span>
        <span className="text-right">Amount</span>
      </div>
      <div className="divide-y divide-border">
        {notes.map((note, i) => {
          const qty = value.notes[note] ?? ''
          return (
            <div key={note} className="grid grid-cols-[1fr_90px_1fr] items-center gap-x-2 px-3 py-1">
              <span className="text-sm font-medium tabular-nums">{formatAmount(note).replace(/\.00$/, '')}</span>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={qty}
                autoFocus={autoFocus && i === 0}
                onFocus={(e) => e.target.select()}
                onChange={(e) => onChange({ ...value, notes: { ...value.notes, [note]: e.target.value.replace(/[^\d]/g, '') } })}
                className={`${inputClass} py-1 text-center tabular-nums`}
                aria-label={`Number of ${note} notes`}
              />
              <span className="text-right text-sm tabular-nums text-ink-soft">{formatAmount(note * (parseInt(qty, 10) || 0))}</span>
            </div>
          )
        })}
        <div className="grid grid-cols-[1fr_90px_1fr] items-center gap-x-2 px-3 py-1">
          <span className="text-sm font-medium">Coins / loose</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={value.coins}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onChange({ ...value, coins: e.target.value })}
            className={`${inputClass} py-1 text-center tabular-nums`}
            aria-label="Coins and loose cash amount"
          />
          <span className="text-right text-sm tabular-nums text-ink-soft">{formatAmount(Number(value.coins) || 0)}</span>
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-border bg-panel-alt px-3 py-2">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-soft">Counted total</span>
        <span className="text-base font-bold tabular-nums text-ink">{formatCurrency(total)}</span>
      </div>
    </div>
  )
}

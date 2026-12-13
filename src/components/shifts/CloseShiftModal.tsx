import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Modal } from '@/components/common/Modal'
import { Button } from '@/components/common/Button'
import { inputClass } from '@/components/common/FilterBar'
import { CashCountInput, cashCountRows, cashCountTotal, emptyCashCount, type CashCount } from '@/components/shifts/CashCountInput'
import { isBalanced } from '@/components/shifts/shiftFormat'
import { useShiftStore } from '@/store/shiftStore'
import { useAuthStore } from '@/store/authStore'
import { useUiStore } from '@/store/uiStore'
import { apiErrorMessage } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import type { Shift } from '@/types/shift'

/**
 * Closing is two steps on purpose. Step 1 is a count — the expected figure is not shown, so
 * the count is what is physically in the drawer, not a number nudged toward what the system
 * says. Step 2 reveals expected vs counted, requires a reason for any difference, and splits
 * the cash into what stays in the drawer for the next shift and what is removed.
 */
export function CloseShiftModal({ shift, onClose, onClosed }: { shift: Shift | null; onClose: () => void; onClosed: (shift: Shift) => void }) {
  const closeShift = useShiftStore((s) => s.closeShift)
  const fetchShift = useShiftStore((s) => s.fetchShift)
  const pushToast = useUiStore((s) => s.pushToast)
  const myId = useAuthStore((s) => s.user?.id)

  const [step, setStep] = useState<'count' | 'review'>('count')
  const [mode, setMode] = useState<'notes' | 'total'>('notes')
  const [count, setCount] = useState<CashCount>(emptyCashCount)
  const [total, setTotal] = useState('')
  const [expected, setExpected] = useState<number | null>(null)
  const [left, setLeft] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!shift) return
    setStep('count')
    setMode('notes')
    setCount(emptyCashCount())
    setTotal('')
    setLeft('')
    setNote('')
    setExpected(null)
  }, [shift])

  if (!shift) return null

  const counted = mode === 'notes' ? cashCountTotal(count) : Number(total) || 0
  const difference = expected === null ? 0 : Math.round((counted - expected) * 100) / 100
  const leftValue = Math.min(Number(left) || 0, counted)
  const removed = Math.round((counted - leftValue) * 100) / 100
  const forced = String(shift.user_id) !== myId

  async function goToReview() {
    if (!shift) return
    try {
      // Re-read now: sales may have landed since the page last refreshed.
      const fresh = await fetchShift(shift.id)
      if (fresh.status !== 'open') {
        pushToast('warning', 'This shift has already been closed.')
        onClose()
        return
      }
      setExpected(fresh.report?.cash.expected ?? 0)
      setLeft(String(Math.min(counted, shift.opening_cash)))
      setStep('review')
    } catch (e) {
      pushToast('error', apiErrorMessage(e, 'Could not load the latest shift figures.'))
    }
  }

  async function handleClose() {
    if (!shift || submitting) return
    if (!isBalanced(difference) && !note.trim()) {
      pushToast('error', 'Explain why the cash is over or short before closing.')
      return
    }
    if ((Number(left) || 0) > counted + 0.001) {
      pushToast('error', 'You cannot leave more cash in the drawer than you counted.')
      return
    }
    setSubmitting(true)
    try {
      const closed = await closeShift(shift.id, {
        counted_cash: counted,
        cash_left_in_drawer: leftValue,
        ...(mode === 'notes' ? { denominations: cashCountRows(count), coins: Number(count.coins) || 0 } : {}),
        note: note.trim() || undefined,
      })
      pushToast('success', `Shift ${closed.shift_no} closed.`)
      onClosed(closed)
    } catch (e) {
      pushToast('error', apiErrorMessage(e, 'Could not close the shift.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={!!shift}
      title={forced ? `Close ${shift.user?.name}'s shift` : 'Close Shift'}
      subtitle={`${shift.shift_no} · ${shift.counter} · step ${step === 'count' ? '1 of 2: count the drawer' : '2 of 2: reconcile & hand over'}`}
      onClose={onClose}
      width="md"
      footer={
        step === 'count' ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={goToReview}>
              Next: Reconcile
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep('count')} disabled={submitting}>
              Back to count
            </Button>
            <Button variant="danger" onClick={handleClose} disabled={submitting}>
              {submitting ? 'Closing…' : 'Close Shift'}
            </Button>
          </>
        )
      }
    >
      {step === 'count' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[12.5px] text-ink-soft">Count every note and coin in the drawer.</p>
            <div className="flex overflow-hidden rounded border border-border-strong text-[12px]">
              {(['notes', 'total'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={clsx('px-2.5 py-1 font-medium', mode === m ? 'bg-brand-600 text-white' : 'bg-panel text-ink-soft hover:bg-panel-alt')}
                >
                  {m === 'notes' ? 'Count by notes' : 'Enter total'}
                </button>
              ))}
            </div>
          </div>
          {mode === 'notes' ? (
            <CashCountInput value={count} onChange={setCount} autoFocus />
          ) : (
            <input
              type="number"
              min={0}
              autoFocus
              value={total}
              onChange={(e) => setTotal(e.target.value)}
              placeholder="0.00"
              className={`${inputClass} w-full text-right text-lg font-semibold tabular-nums`}
            />
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <Figure label="Expected" value={formatCurrency(expected ?? 0)} />
            <Figure label="Counted" value={formatCurrency(counted)} />
            <Figure
              label={isBalanced(difference) ? 'Balanced' : difference > 0 ? 'Over' : 'Short'}
              value={formatCurrency(difference)}
              tone={isBalanced(difference) ? 'success' : 'danger'}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">Leave in drawer for next shift</label>
              <input
                type="number"
                min={0}
                max={counted}
                value={left}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setLeft(e.target.value)}
                className={`${inputClass} text-right font-semibold tabular-nums`}
              />
              <span className="text-[11px] text-ink-faint">The next cashier will be asked to confirm this amount.</span>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">Remove from drawer</label>
              <div className="rounded border border-border bg-panel-alt px-2 py-1.5 text-right text-sm font-semibold tabular-nums">{formatCurrency(removed)}</div>
              <span className="text-[11px] text-ink-faint">Hand this to the manager / put it in the safe.</span>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">
              Closing note {!isBalanced(difference) ? <span className="text-danger">(required — explain the difference)</span> : '(optional — anything the next shift should know)'}
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={1000}
              className={clsx(inputClass, !isBalanced(difference) && !note.trim() && 'border-danger')}
            />
          </div>
        </div>
      )}
    </Modal>
  )
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'danger' }) {
  return (
    <div
      className={clsx(
        'rounded border p-2 text-center',
        tone === 'success' && 'border-success/30 bg-success-bg text-success',
        tone === 'danger' && 'border-danger/30 bg-danger-bg text-danger',
        !tone && 'border-border bg-panel text-ink',
      )}
    >
      <div className="text-[10.5px] font-medium uppercase tracking-wide opacity-80">{label}</div>
      <div className="text-lg font-bold tabular-nums">{value}</div>
    </div>
  )
}

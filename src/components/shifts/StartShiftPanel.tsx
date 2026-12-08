import { useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, ArrowRightLeft, ChevronDown, ChevronUp, PlayCircle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { inputClass } from '@/components/common/FilterBar'
import { CashCountInput, cashCountTotal, emptyCashCount, type CashCount } from '@/components/shifts/CashCountInput'
import { ShiftReportView } from '@/components/shifts/ShiftReportView'
import { isBalanced } from '@/components/shifts/shiftFormat'
import { ReopenShiftModal } from '@/components/shifts/ReopenShiftModal'
import { useAuthStore } from '@/store/authStore'
import { useShiftStore } from '@/store/shiftStore'
import { useUiStore } from '@/store/uiStore'
import { apiErrorMessage } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/format'

/**
 * Opening a shift: count the drawer. If the previous cashier on this counter left cash
 * behind, show their handover (with the full report one click away) and compare the count
 * with what they said they left — any difference must be explained before taking over.
 */
export function StartShiftPanel({ onStarted }: { onStarted?: () => void }) {
  const pending = useShiftStore((s) => s.pendingHandover)
  const storeCounter = useShiftStore((s) => s.counter)
  const inUseBy = useShiftStore((s) => s.counterInUseBy)
  const fetchCurrent = useShiftStore((s) => s.fetchCurrent)
  const openShift = useShiftStore((s) => s.openShift)
  const pushToast = useUiStore((s) => s.pushToast)

  const [counter, setCounter] = useState(storeCounter ?? '')
  const [mode, setMode] = useState<'notes' | 'total'>('notes')
  const [count, setCount] = useState<CashCount>(emptyCashCount)
  const [total, setTotal] = useState('')
  const [note, setNote] = useState('')
  const [showReport, setShowReport] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [reopening, setReopening] = useState(false)
  const myId = useAuthStore((s) => s.user?.id)
  // The waiting handover is this user's own shift: they closed it and nobody has taken over.
  const ownPending = !!pending && !pending.force_closed && String(pending.user_id) === String(myId)

  const counted = mode === 'notes' ? cashCountTotal(count) : Number(total) || 0
  const expected = pending?.cash_left_in_drawer ?? null
  const variance = expected === null ? 0 : Math.round((counted - expected) * 100) / 100
  const needsNote = expected !== null && !isBalanced(variance)

  function changeCounter() {
    const next = counter.trim()
    if (next && next !== storeCounter) {
      fetchCurrent(next).catch(() => {})
    }
  }

  async function handleStart() {
    if (submitting) return
    if (needsNote && !note.trim()) {
      pushToast('error', 'Explain the difference from the handed-over cash before starting.')
      return
    }
    setSubmitting(true)
    try {
      const shift = await openShift({ opening_cash: counted, counter: counter.trim() || undefined, note: note.trim() || undefined })
      pushToast('success', `Shift ${shift.shift_no} started on ${shift.counter}.`)
      onStarted?.()
    } catch (e) {
      pushToast('error', apiErrorMessage(e, 'Could not start the shift.'))
      fetchCurrent(counter.trim() || undefined).catch(() => {})
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3">
      <div className="rounded border border-border bg-panel p-4">
        <div className="flex items-center gap-2">
          <PlayCircle className="text-brand-600" size={22} />
          <div>
            <h2 className="text-[15px] font-semibold text-ink">Start your shift</h2>
            <p className="text-[12px] text-ink-faint">
              Count the cash in the drawer before your first sale. Every sale, collection, refund and expense you record
              will be counted against this drawer until you close the shift.
            </p>
          </div>
        </div>
      </div>

      {pending && (
        <div className="rounded border border-info/30 bg-info-bg p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <ArrowRightLeft className="mt-0.5 text-info" size={18} />
              <div className="text-[13px] text-ink">
                <div className="font-semibold">
                  Handover from {pending.user?.name} — shift {pending.shift_no}
                </div>
                <div className="text-ink-soft">
                  Closed {pending.closed_at ? formatDateTime(pending.closed_at) : ''} · left{' '}
                  <b className="text-ink">{formatCurrency(pending.cash_left_in_drawer ?? 0)}</b> in the drawer
                  {pending.cash_difference !== null && !isBalanced(pending.cash_difference) && (
                    <span className="font-semibold text-danger">
                      {' '}
                      · their count was {pending.cash_difference > 0 ? 'over' : 'short'} by {formatCurrency(Math.abs(pending.cash_difference))}
                    </span>
                  )}
                </div>
                {pending.closing_note && <div className="text-ink-soft">Note: <i>{pending.closing_note}</i></div>}
                {pending.report && (
                  <div className="mt-1 text-[12px] text-ink-soft">
                    Sales {formatCurrency(pending.report.sales.gross)} · Pay-later given {formatCurrency(pending.report.credit.issued_amount)} ·
                    Collected {formatCurrency(pending.report.credit.recovered_amount)} · Expenses {formatCurrency(pending.report.expenses.total)}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ownPending && (
                <Button variant="primary" size="sm" onClick={() => setReopening(true)} title="Closed by mistake? Carry on with the same shift">
                  <RotateCcw size={13} /> Reopen my shift
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => setShowReport((v) => !v)}>
                {showReport ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {showReport ? 'Hide' : 'View'} full handover report
              </Button>
            </div>
          </div>
          {ownPending && (
            <div className="mt-2 text-[12px] text-ink-soft">
              This is your own shift. Closed it by mistake? <b>Reopen</b> it to carry on, or start a new shift below.
            </div>
          )}
          {showReport && pending.report && (
            <div className="mt-3">
              <ShiftReportView shift={pending} report={pending.report} />
            </div>
          )}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-[1fr_320px]">
        <div className="rounded border border-border bg-panel p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">Opening cash count</span>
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

        <div className="flex flex-col gap-3 rounded border border-border bg-panel p-3">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">Counter / drawer</label>
            <input
              value={counter}
              onChange={(e) => setCounter(e.target.value)}
              onBlur={changeCounter}
              onKeyDown={(e) => e.key === 'Enter' && changeCounter()}
              placeholder="Counter 1"
              className={inputClass}
            />
          </div>

          {inUseBy && (
            <div className="flex gap-2 rounded border border-danger/30 bg-danger-bg p-2 text-[12px] text-danger">
              <AlertTriangle size={15} className="shrink-0" />
              <span>
                This counter is in use by <b>{inUseBy.name}</b> ({inUseBy.shift_no}). They must close their shift first.
              </span>
            </div>
          )}

          <div className="space-y-1 rounded border border-border bg-panel-alt p-2 text-[13px]">
            <div className="flex justify-between">
              <span className="text-ink-soft">Counted</span>
              <b className="tabular-nums">{formatCurrency(counted)}</b>
            </div>
            {expected !== null && (
              <>
                <div className="flex justify-between">
                  <span className="text-ink-soft">Handed over</span>
                  <span className="tabular-nums">{formatCurrency(expected)}</span>
                </div>
                <div className={clsx('flex justify-between font-semibold', isBalanced(variance) ? 'text-success' : 'text-danger')}>
                  <span>{isBalanced(variance) ? 'Matches handover' : variance > 0 ? 'Over' : 'Short'}</span>
                  <span className="tabular-nums">{formatCurrency(variance)}</span>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">
              Note {needsNote ? <span className="text-danger">(required — explain the difference)</span> : '(optional)'}
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={500}
              className={clsx(inputClass, needsNote && !note.trim() && 'border-danger')}
            />
          </div>

          <Button variant="success" size="lg" onClick={handleStart} disabled={submitting || !!inUseBy}>
            <PlayCircle size={16} /> {submitting ? 'Starting…' : pending ? 'Accept Handover & Start Shift' : 'Start Shift'}
          </Button>
        </div>
      </div>
      <ReopenShiftModal shift={reopening ? pending : null} onClose={() => setReopening(false)} onReopened={() => setReopening(false)} />
    </div>
  )
}

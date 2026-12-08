import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Modal } from '@/components/common/Modal'
import { Button } from '@/components/common/Button'
import { inputClass, selectClass } from '@/components/common/FilterBar'
import { useShiftStore } from '@/store/shiftStore'
import { useUiStore } from '@/store/uiStore'
import { apiErrorMessage } from '@/lib/api'
import { formatCurrency } from '@/lib/format'

/** Cash that goes into or out of the drawer for something other than a sale or an expense. */
export function CashMovementModal({ direction, onClose }: { direction: 'in' | 'out' | null; onClose: () => void }) {
  const categories = useShiftStore((s) => s.categories)
  const expected = useShiftStore((s) => s.current?.report?.cash.expected ?? 0)
  const addCashMovement = useShiftStore((s) => s.addCashMovement)
  const pushToast = useUiStore((s) => s.pushToast)

  const options = useMemo(() => categories.filter((c) => c.type === direction), [categories, direction])
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const [party, setParty] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!direction) return
    setCategory(options[0]?.key ?? '')
    setAmount('')
    setParty('')
    setNote('')
  }, [direction, options])

  if (!direction) return null

  const isLoan = category.startsWith('loan_')
  const value = Number(amount) || 0

  async function handleSave() {
    if (submitting) return
    if (value <= 0) return pushToast('error', 'Enter an amount.')
    if (isLoan && !party.trim()) return pushToast('error', 'Enter who the loan is with.')
    if (direction === 'out' && value > expected + 0.001) {
      return pushToast('error', `The drawer should only hold ${formatCurrency(expected)}.`)
    }
    setSubmitting(true)
    try {
      await addCashMovement({ category, amount: value, party_name: party.trim() || undefined, note: note.trim() || undefined })
      pushToast('success', `${formatCurrency(value)} recorded as cash ${direction}.`)
      onClose()
    } catch (e) {
      pushToast('error', apiErrorMessage(e, 'Could not record the cash movement.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      title={direction === 'in' ? 'Cash In' : 'Cash Out'}
      subtitle={direction === 'in' ? 'Money put into the drawer' : `Money taken out of the drawer · drawer should hold ${formatCurrency(expected)}`}
      onClose={onClose}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant={direction === 'in' ? 'success' : 'danger'} onClick={handleSave} disabled={submitting}>
            {submitting ? 'Saving…' : `Record Cash ${direction === 'in' ? 'In' : 'Out'}`}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Reason">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={selectClass}>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount">
          <input
            type="number"
            min={0}
            autoFocus
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSave()}
            className={`${inputClass} text-right font-semibold tabular-nums`}
          />
        </Field>
        <Field label={isLoan ? 'Loan with (required)' : 'Given to / received from (optional)'}>
          <input
            value={party}
            onChange={(e) => setParty(e.target.value)}
            maxLength={150}
            placeholder={isLoan ? 'Person or business name' : ''}
            className={clsx(inputClass, isLoan && !party.trim() && 'border-danger')}
          />
        </Field>
        <Field label="Note (optional)">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={inputClass} />
        </Field>
      </div>
    </Modal>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">{label}</label>
      {children}
    </div>
  )
}

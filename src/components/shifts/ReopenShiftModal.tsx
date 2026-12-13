import { useEffect, useState } from 'react'
import { Modal } from '@/components/common/Modal'
import { Button } from '@/components/common/Button'
import { inputClass } from '@/components/common/FilterBar'
import { useShiftStore } from '@/store/shiftStore'
import { useUiStore } from '@/store/uiStore'
import { apiErrorMessage } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import type { Shift } from '@/types/shift'

/**
 * Undo a close made by mistake. Possible only until the next shift starts on the counter.
 * The earlier close stays in the audit log; the shift simply carries on from where it was.
 */
export function ReopenShiftModal({ shift, onClose, onReopened }: { shift: Shift | null; onClose: () => void; onReopened: (shift: Shift) => void }) {
  const reopenShift = useShiftStore((s) => s.reopenShift)
  const pushToast = useUiStore((s) => s.pushToast)
  const [reason, setReason] = useState('')
  const [cashTaken, setCashTaken] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!shift) return
    setReason('')
    setCashTaken(false)
  }, [shift])

  if (!shift) return null
  const removed = shift.cash_removed ?? 0

  async function handleReopen() {
    if (!shift || submitting) return
    if (reason.trim().length < 3) return pushToast('error', 'Say why the shift is being reopened.')
    setSubmitting(true)
    try {
      const reopened = await reopenShift(shift.id, reason.trim(), cashTaken)
      pushToast('success', `Shift ${reopened.shift_no} is open again.`)
      onReopened(reopened)
    } catch (e) {
      pushToast('error', apiErrorMessage(e, 'Could not reopen the shift.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      title={`Reopen Shift ${shift.shift_no}`}
      subtitle={`${shift.user?.name ?? ''} · ${shift.counter}`}
      onClose={onClose}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleReopen} disabled={submitting}>
            {submitting ? 'Reopening…' : 'Reopen Shift'}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[13px]">
        <p className="text-ink-soft">
          The shift goes back to open and carries on with all its sales and payments. The earlier close and its cash count are kept
          in the audit log. You will count the drawer again when you close.
        </p>
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">Reason (required)</label>
          <input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleReopen()}
            maxLength={500}
            placeholder="e.g. Closed by mistake, customers still waiting"
            className={inputClass}
          />
        </div>
        {removed > 0 && (
          <label className="flex cursor-pointer items-start gap-2 rounded border border-border bg-panel-alt p-2.5">
            <input type="checkbox" checked={cashTaken} onChange={(e) => setCashTaken(e.target.checked)} className="mt-0.5" />
            <span>
              The <b>{formatCurrency(removed)}</b> marked "removed" at close has already been taken out of the drawer (to the safe /
              manager).
              <span className="block text-[12px] text-ink-faint">
                It will be recorded as a cash drop so the expected cash stays correct. Leave unticked if the money is still in the drawer.
              </span>
            </span>
          </label>
        )}
      </div>
    </Modal>
  )
}

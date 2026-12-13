import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDownCircle, ArrowUpCircle, CheckCircle2, LogOut, Printer, RefreshCw, RotateCcw, ShoppingCart, StopCircle } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { StartShiftPanel } from '@/components/shifts/StartShiftPanel'
import { ShiftReportView } from '@/components/shifts/ShiftReportView'
import { CloseShiftModal } from '@/components/shifts/CloseShiftModal'
import { CashMovementModal } from '@/components/shifts/CashMovementModal'
import { ReopenShiftModal } from '@/components/shifts/ReopenShiftModal'
import { useShiftPrinter } from '@/components/shifts/ShiftReportPrint'
import { useShiftStore } from '@/store/shiftStore'
import { useAuthStore } from '@/store/authStore'
import { useUiStore } from '@/store/uiStore'
import { apiErrorMessage } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import type { Shift } from '@/types/shift'

/** The cashier's own shift: start it, watch it live (X-report), move cash, close and hand over. */
export function MyShiftPage() {
  const navigate = useNavigate()
  const current = useShiftStore((s) => s.current)
  const loading = useShiftStore((s) => s.loading)
  const fetchCurrent = useShiftStore((s) => s.fetchCurrent)
  const logout = useAuthStore((s) => s.logout)
  const pushToast = useUiStore((s) => s.pushToast)
  const { printSlip, print } = useShiftPrinter()

  const [closing, setClosing] = useState<Shift | null>(null)
  const [closedShift, setClosedShift] = useState<Shift | null>(null)
  const [cashDirection, setCashDirection] = useState<'in' | 'out' | null>(null)
  const [reopening, setReopening] = useState<Shift | null>(null)

  function refresh() {
    fetchCurrent().catch((e) => pushToast('error', apiErrorMessage(e, 'Could not load your shift.')))
  }

  useEffect(refresh, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleLogout() {
    await logout()
    navigate('/login')
  }

  if (closedShift?.report) {
    const report = closedShift.report
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-success/30 bg-success-bg p-3">
          <div className="flex items-start gap-2 text-[13px] text-ink">
            <CheckCircle2 className="mt-0.5 text-success" size={20} />
            <div>
              <div className="font-semibold">Shift {closedShift.shift_no} closed — handover is ready for the next cashier.</div>
              <div className="text-ink-soft">
                Leave <b className="text-ink">{formatCurrency(closedShift.cash_left_in_drawer ?? 0)}</b> in the drawer and hand{' '}
                <b className="text-ink">{formatCurrency(closedShift.cash_removed ?? 0)}</b> to the manager / safe. Print the report and
                sign it with the next cashier.
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => print(closedShift)}>
              <Printer size={14} /> Print Shift Report
            </Button>
            <Button variant="secondary" onClick={() => setReopening(closedShift)} title="Closed by mistake? Carry on with the same shift">
              <RotateCcw size={14} /> Reopen Shift
            </Button>
            <Button variant="secondary" onClick={() => setClosedShift(null)}>
              Start New Shift
            </Button>
            <Button variant="danger" onClick={handleLogout}>
              <LogOut size={14} /> Log Out
            </Button>
          </div>
        </div>
        <ShiftReportView shift={closedShift} report={report} />
        <ReopenShiftModal
          shift={reopening}
          onClose={() => setReopening(null)}
          onReopened={() => {
            setReopening(null)
            setClosedShift(null)
          }}
        />
        {printSlip}
      </div>
    )
  }

  if (!current) {
    return <StartShiftPanel />
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="secondary" onClick={() => navigate('/pos')}>
          <ShoppingCart size={14} /> Go to POS
        </Button>
        <Button variant="success" onClick={() => setCashDirection('in')}>
          <ArrowDownCircle size={14} /> Cash In
        </Button>
        <Button variant="secondary" onClick={() => setCashDirection('out')}>
          <ArrowUpCircle size={14} /> Cash Out
        </Button>
        <Button variant="secondary" onClick={refresh} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </Button>
        <Button variant="secondary" onClick={() => print(current)}>
          <Printer size={14} /> Print X-Report
        </Button>
        <Button variant="danger" onClick={() => setClosing(current)}>
          <StopCircle size={14} /> Close Shift
        </Button>
      </div>

      {current.report && <ShiftReportView shift={current} report={current.report} />}

      <CashMovementModal direction={cashDirection} onClose={() => setCashDirection(null)} />
      <CloseShiftModal
        shift={closing}
        onClose={() => setClosing(null)}
        onClosed={(shift) => {
          setClosing(null)
          setClosedShift(shift)
          fetchCurrent().catch(() => {})
        }}
      />
      {printSlip}
    </div>
  )
}

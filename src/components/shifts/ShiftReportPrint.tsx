import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSettingsStore } from '@/store/settingsStore'
import { formatAmount, formatDateTime } from '@/lib/format'
import type { Shift, ShiftReport } from '@/types/shift'
import { METHOD_LABELS, TENDERS, isBalanced } from '@/components/shifts/shiftFormat'

/**
 * The shift report as a slip for the receipt printer — an "X-report" while the shift is open,
 * the "Z-report" once closed. Rendered off-screen into the same `.receipt-print-area` the
 * sales receipt uses (index.css), so window.print() prints only this, sized for an 80mm roll.
 * Mount it only while printing.
 */
export function ShiftReportPrint({ shift, report }: { shift: Shift; report: ShiftReport }) {
  const storeName = useSettingsStore((s) => s.settings?.storeName) ?? 'Bakery POS'
  const closing = report.closing
  const c = report.cash

  return createPortal(
    <div className="receipt-print-area">
      <div style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 1.35 }}>
        <Center bold>{storeName}</Center>
        <Center bold>{closing ? 'SHIFT CLOSE (Z) REPORT' : 'SHIFT (X) REPORT'}</Center>
        <Rule />
        <Row l="Shift" r={shift.shift_no} />
        <Row l="Counter" r={shift.counter} />
        <Row l="Cashier" r={shift.user?.name ?? '—'} />
        <Row l="Opened" r={formatDateTime(shift.opened_at)} />
        {shift.closed_at && <Row l="Closed" r={formatDateTime(shift.closed_at)} />}
        {shift.previous_shift && <Row l="Took over" r={`${shift.previous_shift.user_name ?? ''}`} />}

        <Title>CASH DRAWER</Title>
        <Row l="Opening cash" r={formatAmount(c.opening)} />
        <Row l="+ Cash sales" r={formatAmount(c.cash_sales)} />
        <Row l="+ Pay-later collected" r={formatAmount(c.cash_recoveries)} />
        <Row l="+ Cash in" r={formatAmount(c.cash_in)} />
        <Row l="- Return refunds" r={formatAmount(c.return_refunds)} />
        <Row l="- Void refunds" r={formatAmount(c.void_refunds)} />
        <Row l="- Expenses" r={formatAmount(c.expenses)} />
        <Row l="- Supplier payments" r={formatAmount(c.supplier_payments)} />
        <Row l="- Cash out" r={formatAmount(c.cash_out)} />
        <Rule />
        <Row l="EXPECTED CASH" r={formatAmount(c.expected)} bold />
        {closing && (
          <>
            <Row l="COUNTED CASH" r={formatAmount(closing.counted_cash)} bold />
            <Row
              l={isBalanced(closing.difference) ? 'DIFFERENCE' : closing.difference > 0 ? 'OVER' : 'SHORT'}
              r={formatAmount(closing.difference)}
              bold
            />
            <Row l="Left in drawer" r={formatAmount(closing.cash_left_in_drawer)} />
            <Row l="Removed (safe/owner)" r={formatAmount(closing.cash_removed)} />
          </>
        )}

        <Title>SALES</Title>
        <Row l="Invoices" r={String(report.sales.count)} />
        <Row l="Gross sales" r={formatAmount(report.sales.gross)} />
        <Row l="Discounts" r={formatAmount(report.sales.discount)} />
        {[...TENDERS, 'CREDIT' as const].map((m) => (
          <Row key={m} l={`  ${METHOD_LABELS[m]}`} r={formatAmount(report.sales.by_method[m])} />
        ))}
        <Row l={`Returns (${report.sales.returns.count})`} r={formatAmount(report.sales.returns.amount)} />
        <Row l={`Voids (${report.sales.voids.count})`} r={formatAmount(report.sales.voids.amount)} />
        <Row l="NET SALES" r={formatAmount(report.sales.net)} bold />

        <Title>PAY LATER</Title>
        <Row l={`Credit given (${report.credit.issued_count})`} r={formatAmount(report.credit.issued_amount)} />
        <Row l={`Collected (${report.credit.recovered_count})`} r={formatAmount(report.credit.recovered_amount)} />
        <Row l="Owed (store-wide)" r={formatAmount(report.credit.outstanding_total)} />

        <Title>PAYMENTS OUT</Title>
        <Row l={`Expenses (${report.expenses.count})`} r={formatAmount(report.expenses.total)} />
        {report.expenses.by_category.map((cat) => (
          <Row key={cat.category} l={`  ${cat.category}`} r={formatAmount(cat.amount)} />
        ))}
        <Row l={`Supplier paid (${report.supplier_payments.count})`} r={formatAmount(report.supplier_payments.total)} />

        {report.cash_movements.items.length > 0 && (
          <>
            <Title>CASH IN / OUT</Title>
            {report.cash_movements.items.map((m) => (
              <Row key={m.id} l={`${m.type === 'in' ? '+' : '-'} ${m.label}${m.party_name ? ` (${m.party_name})` : ''}`} r={formatAmount(m.amount)} />
            ))}
          </>
        )}

        <Title>NON-CASH RECEIVED</Title>
        <Row l="Card" r={formatAmount(report.non_cash_received.CARD)} />
        <Row l="Bank transfer" r={formatAmount(report.non_cash_received.BANK_TRANSFER)} />
        <Row l="Other" r={formatAmount(report.non_cash_received.OTHER)} />

        <Rule />
        <Row l="TOTAL MONEY IN" r={formatAmount(report.totals.money_in)} bold />
        <Row l="TOTAL MONEY OUT" r={formatAmount(report.totals.money_out)} bold />
        {(shift.opening_note || shift.closing_note) && <Rule />}
        {shift.opening_note && <div>Open note: {shift.opening_note}</div>}
        {shift.closing_note && <div>Close note: {shift.closing_note}</div>}
        <Rule />
        {closing && (
          <>
            <div style={{ marginTop: 18 }}>Handed over by: ____________</div>
            <div style={{ marginTop: 18 }}>Received by: ______________</div>
          </>
        )}
        <Center>Printed {formatDateTime(new Date().toISOString())}</Center>
      </div>
    </div>,
    document.body,
  )
}

/** `{ printSlip, print }`: render `printSlip` anywhere, call `print(shift)` to print its report. */
export function useShiftPrinter() {
  const [target, setTarget] = useState<Shift | null>(null)

  useEffect(() => {
    if (!target) return
    const clear = () => setTarget(null)
    window.addEventListener('afterprint', clear)
    // Let the portal commit before the print dialog snapshots the page.
    const timer = window.setTimeout(() => window.print(), 50)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', clear)
    }
  }, [target])

  return {
    printSlip: target?.report ? <ShiftReportPrint shift={target} report={target.report} /> : null,
    print: (shift: Shift) => setTarget(shift.report ? { ...shift } : null),
  }
}

function Row({ l, r, bold }: { l: string; r: string; bold?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontWeight: bold ? 800 : undefined }}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l}</span>
      <span style={{ whiteSpace: 'nowrap' }}>{r}</span>
    </div>
  )
}

function Title({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Rule />
      <div style={{ fontWeight: 800 }}>{children}</div>
    </>
  )
}

function Center({ children, bold }: { children: React.ReactNode; bold?: boolean }) {
  return <div style={{ textAlign: 'center', fontWeight: bold ? 800 : undefined }}>{children}</div>
}

function Rule() {
  return <div style={{ borderTop: '1px dashed #000', margin: '4px 0' }} />
}

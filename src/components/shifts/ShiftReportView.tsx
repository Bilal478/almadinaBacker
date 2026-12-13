import clsx from 'clsx'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/format'
import type { Shift, ShiftReport } from '@/types/shift'
import { METHOD_LABELS, TENDERS, isBalanced, shiftDuration } from '@/components/shifts/shiftFormat'
import { ShiftActivityLog } from '@/components/shifts/ShiftActivityLog'

/**
 * The full shift report: drawer reconciliation first (what the cashier is accountable for),
 * then the business picture (sales, pay-later, expenses), then every individual entry so the
 * next shift or the owner can trace any figure back to what happened.
 */
export function ShiftReportView({ shift, report, activitySearch }: { shift: Shift; report: ShiftReport; activitySearch?: string }) {
  const closing = report.closing
  const c = report.cash

  return (
    <div className="space-y-3 text-[13px]">
      <ShiftHeader shift={shift} />

      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <Tile label="Gross Sales" value={formatCurrency(report.sales.gross)} sub={`${formatNumber(report.sales.count)} invoices`} />
        <Tile label="Net Sales" value={formatCurrency(report.sales.net)} sub="after returns & voids" />
        <Tile label="Money In" value={formatCurrency(report.totals.money_in)} sub="all tenders" tone="success" />
        <Tile label="Money Out" value={formatCurrency(report.totals.money_out)} sub="all tenders" tone="danger" />
        {closing ? (
          <Tile
            label={isBalanced(closing.difference) ? 'Cash Balanced' : closing.difference > 0 ? 'Cash Over' : 'Cash Short'}
            value={formatCurrency(closing.difference)}
            sub={`counted ${formatCurrency(closing.counted_cash)}`}
            tone={isBalanced(closing.difference) ? 'success' : 'warning'}
          />
        ) : (
          <Tile label="Expected Cash" value={formatCurrency(c.expected)} sub="should be in drawer" tone="brand" />
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Section title="Cash Drawer Reconciliation">
          <Line label="Opening cash" value={c.opening} />
          <Line label="Cash sales" value={c.cash_sales} sign="+" />
          <Line label="Pay-later cash collected" value={c.cash_recoveries} sign="+" />
          <Line label="Cash put in (float, loans, other)" value={c.cash_in} sign="+" />
          <Line label="Cash refunds on returns" value={c.return_refunds} sign="-" />
          <Line label="Cash refunds on voided sales" value={c.void_refunds} sign="-" />
          <Line label="Cash expenses" value={c.expenses} sign="-" />
          <Line label="Cash supplier payments" value={c.supplier_payments} sign="-" />
          <Line label="Cash taken out (drops, withdrawals, loans)" value={c.cash_out} sign="-" />
          <Line label="Expected cash in drawer" value={c.expected} strong />
          {closing && (
            <>
              <Line label="Counted cash" value={closing.counted_cash} strong />
              <Line
                label={isBalanced(closing.difference) ? 'Difference' : closing.difference > 0 ? 'Over' : 'Short'}
                value={closing.difference}
                strong
                tone={isBalanced(closing.difference) ? 'success' : 'danger'}
              />
              <Line label="Left in drawer for next shift" value={closing.cash_left_in_drawer} />
              <Line label="Removed from drawer (to safe / owner)" value={closing.cash_removed} />
            </>
          )}
        </Section>

        <Section title="Sales">
          <Line label="Invoices" text={formatNumber(report.sales.count)} />
          <Line label="Gross sales" value={report.sales.gross} />
          <Line label="Discounts given" value={report.sales.discount} muted />
          {[...TENDERS, 'CREDIT' as const].map((m) => (
            <Line key={m} label={`  ${METHOD_LABELS[m]}`} value={report.sales.by_method[m]} muted />
          ))}
          <Line label={`Returns (${report.sales.returns.count})`} value={report.sales.returns.amount} sign="-" />
          <Line label={`Voided sales (${report.sales.voids.count})`} value={report.sales.voids.amount} sign="-" />
          <Line label="Net sales" value={report.sales.net} strong />
        </Section>

        <Section title="Pay Later (Customer Credit)">
          <Line label={`Credit given (${report.credit.issued_count} invoices)`} value={report.credit.issued_amount} />
          <Line label={`Collected (${report.credit.recovered_count} payments)`} value={report.credit.recovered_amount} />
          {TENDERS.map((m) => (
            <Line key={m} label={`  ${METHOD_LABELS[m]}`} value={report.credit.recovered_by_method[m]} muted />
          ))}
          <Line label="Total owed by customers (store-wide)" value={report.credit.outstanding_total} strong />
        </Section>

        <Section title="Payments Out & Non-Cash">
          <Line label={`Expenses (${report.expenses.count})`} value={report.expenses.total} />
          {report.expenses.by_category.map((cat) => (
            <Line key={cat.category} label={`  ${cat.category}`} value={cat.amount} muted />
          ))}
          <Line label={`Supplier payments (${report.supplier_payments.count})`} value={report.supplier_payments.total} />
          <Line label="Card received" value={report.non_cash_received.CARD} />
          <Line label="Bank transfer received" value={report.non_cash_received.BANK_TRANSFER} />
          <Line label="Other received" value={report.non_cash_received.OTHER} />
        </Section>
      </div>

      <ShiftActivityLog report={report} initialQuery={activitySearch} />

      <div className="text-right text-[11px] text-ink-faint">
        {closing ? 'Final report frozen at close' : 'Live figures'} · generated {formatDateTime(report.generated_at)}
      </div>
    </div>
  )
}

export function ShiftHeader({ shift }: { shift: Shift }) {
  const variance = shift.opening_variance
  return (
    <div className="rounded border border-border bg-panel p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-[15px] font-bold text-ink">
            {shift.shift_no} <span className="font-medium text-ink-soft">· {shift.counter}</span>
          </div>
          <div className="text-[12px] text-ink-soft">
            {shift.user?.name ?? '—'} · {formatDateTime(shift.opened_at)}
            {shift.closed_at ? ` → ${formatDateTime(shift.closed_at)}` : ''} ({shiftDuration(shift.opened_at, shift.closed_at)})
          </div>
        </div>
        <span
          className={clsx(
            'rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide',
            shift.status === 'open' ? 'border-success/30 bg-success-bg text-success' : 'border-border-strong bg-panel-alt text-ink-soft',
          )}
        >
          {shift.status === 'open' ? 'Open' : shift.force_closed ? `Closed by ${shift.closed_by?.name ?? 'manager'}` : 'Closed'}
        </span>
      </div>
      <div className="mt-2 grid gap-x-6 gap-y-1 text-[12px] text-ink-soft md:grid-cols-2">
        <div>
          Opening cash: <b className="text-ink">{formatCurrency(shift.opening_cash)}</b>
          {shift.opening_expected !== null && (
            <>
              {' '}· handed over {formatCurrency(shift.opening_expected)}
              {!isBalanced(variance) && (
                <span className="font-semibold text-danger"> ({variance > 0 ? 'over' : 'short'} {formatCurrency(Math.abs(variance))})</span>
              )}
            </>
          )}
        </div>
        {shift.previous_shift && (
          <div>
            Took over from <b className="text-ink">{shift.previous_shift.user_name}</b> ({shift.previous_shift.shift_no})
          </div>
        )}
        {shift.opening_note && <div className="md:col-span-2">Opening note: <i>{shift.opening_note}</i></div>}
        {shift.closing_note && <div className="md:col-span-2">Closing note: <i>{shift.closing_note}</i></div>}
        {shift.reopen_count > 0 && (
          <div className="md:col-span-2 text-warning">
            Reopened {shift.reopen_count === 1 ? 'once' : `${shift.reopen_count} times`}
            {shift.last_reopened_at ? ` · last ${formatDateTime(shift.last_reopened_at)}` : ''}
            {shift.last_reopened_by ? ` by ${shift.last_reopened_by.name}` : ''}
            {shift.reopen_reason ? ` — ${shift.reopen_reason}` : ''}
          </div>
        )}
        {shift.handed_over_to && (
          <div className="md:col-span-2">
            Handed over to <b className="text-ink">{shift.handed_over_to.name}</b>
            {shift.handover_acknowledged_at ? ` · accepted ${formatDateTime(shift.handover_acknowledged_at)}` : ''}
          </div>
        )}
      </div>
    </div>
  )
}

const TILE_TONES = {
  neutral: 'border-border bg-panel text-ink',
  success: 'border-success/30 bg-success-bg text-success',
  danger: 'border-danger/30 bg-danger-bg text-danger',
  warning: 'border-warning/30 bg-warning-bg text-warning',
  brand: 'border-brand-500/30 bg-brand-50 text-brand-700',
}

function Tile({ label, value, sub, tone = 'neutral' }: { label: string; value: string; sub?: string; tone?: keyof typeof TILE_TONES }) {
  return (
    <div className={clsx('rounded border p-2.5', TILE_TONES[tone])}>
      <div className="text-[10.5px] font-medium uppercase tracking-wide opacity-80">{label}</div>
      <div className="text-lg font-bold tabular-nums">{value}</div>
      {sub && <div className="text-[11px] opacity-70">{sub}</div>}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded border border-border bg-panel">
      <div className="border-b border-border bg-panel-alt px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
        {title}
      </div>
      <div className="divide-y divide-border/60 px-3">{children}</div>
    </div>
  )
}

function Line({
  label,
  value,
  text,
  sign,
  strong,
  muted,
  tone,
}: {
  label: string
  value?: number
  text?: string
  sign?: '+' | '-'
  strong?: boolean
  muted?: boolean
  tone?: 'success' | 'danger'
}) {
  return (
    <div
      className={clsx(
        'flex items-center justify-between py-1',
        strong && 'font-bold text-ink',
        muted && 'text-[12px] text-ink-faint',
        tone === 'success' && 'text-success',
        tone === 'danger' && 'text-danger',
      )}
    >
      <span className="whitespace-pre">{label}</span>
      <span className="tabular-nums">
        {text ?? (
          <>
            {sign && value ? <span className="mr-0.5 text-ink-faint">{sign === '+' ? '+' : '−'}</span> : null}
            {formatCurrency(value ?? 0)}
          </>
        )}
      </span>
    </div>
  )
}

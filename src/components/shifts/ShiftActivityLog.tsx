import { Fragment, useMemo, useState } from 'react'
import clsx from 'clsx'
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import { formatCurrency, formatNumber } from '@/lib/format'
import type { ShiftInvoice, ShiftReport } from '@/types/shift'
import { METHOD_LABELS } from '@/components/shifts/shiftFormat'

type Kind = 'sale' | 'credit_sale' | 'collection' | 'return' | 'void' | 'expense' | 'supplier' | 'cash_in' | 'cash_out'

const KINDS: { key: Kind; label: string }[] = [
  { key: 'sale', label: 'Sales' },
  { key: 'credit_sale', label: 'Pay Later' },
  { key: 'collection', label: 'Collections' },
  { key: 'return', label: 'Returns' },
  { key: 'void', label: 'Voids' },
  { key: 'expense', label: 'Expenses' },
  { key: 'supplier', label: 'Supplier' },
  { key: 'cash_in', label: 'Cash In' },
  { key: 'cash_out', label: 'Cash Out' },
]

const KIND_BADGE: Record<Kind, string> = {
  sale: 'bg-success-bg text-success',
  credit_sale: 'bg-warning-bg text-warning',
  collection: 'bg-success-bg text-success',
  return: 'bg-danger-bg text-danger',
  void: 'bg-danger-bg text-danger',
  expense: 'bg-danger-bg text-danger',
  supplier: 'bg-danger-bg text-danger',
  cash_in: 'bg-info-bg text-info',
  cash_out: 'bg-info-bg text-info',
}

interface Row {
  key: string
  at: string | null
  kind: Kind
  ref: string
  party: string
  detail: string
  method: string
  amount: number
  /** in = money came in, out = money went out, none = nothing changed hands (pay-later sale). */
  flow: 'in' | 'out' | 'none'
  invoice?: ShiftInvoice
  haystack: string
}

const methodLabel = (m: string) => METHOD_LABELS[m] ?? m

function buildRows(report: ShiftReport): Row[] {
  const rows: Omit<Row, 'haystack'>[] = []

  if (report.invoices) {
    for (const inv of report.invoices) {
      const voided = inv.status === 'voided'
      rows.push({
        key: `inv-${inv.id}`,
        at: inv.at,
        kind: inv.is_credit ? 'credit_sale' : 'sale',
        ref: inv.invoice_no,
        party: [inv.customer_name, inv.customer_phone].filter(Boolean).join(' · ') || 'Walk-in',
        detail:
          `${formatNumber(inv.items_count)} item${inv.items_count === 1 ? '' : 's'}` +
          (inv.discount > 0 ? ` · discount ${formatCurrency(inv.discount)}` : '') +
          (inv.is_credit && !voided ? ` · owes ${formatCurrency(inv.balance_due)}` : '') +
          (voided ? ' · VOIDED' : ''),
        method: inv.is_credit ? 'Pay Later' : inv.methods.map(methodLabel).join(' + ') || '—',
        amount: inv.total,
        flow: inv.is_credit ? 'none' : 'in',
        invoice: inv,
      })
    }
  } else {
    // Reports frozen before invoices were listed: only pay-later invoices were itemised.
    report.credit.issued.forEach((s, i) =>
      rows.push({
        key: `cr-${i}`,
        at: s.at,
        kind: 'credit_sale',
        ref: s.invoice_no,
        party: [s.customer_name, s.customer_phone].filter(Boolean).join(' · ') || '—',
        detail: s.status === 'voided' ? 'VOIDED' : '',
        method: 'Pay Later',
        amount: s.amount,
        flow: 'none',
      }),
    )
  }

  report.credit.recoveries.forEach((p, i) =>
    rows.push({
      key: `rec-${i}`,
      at: p.at,
      kind: 'collection',
      ref: p.invoice_no,
      party: p.customer_name ?? '—',
      detail: p.reference ? `Ref ${p.reference}` : 'Pay-later payment received',
      method: methodLabel(p.method),
      amount: p.amount,
      flow: 'in',
    }),
  )
  report.sales.returns.items.forEach((r, i) =>
    rows.push({
      key: `ret-${i}`,
      at: r.at,
      kind: 'return',
      ref: r.invoice_no ?? '—',
      party: r.customer_name ?? '—',
      detail:
        `Returned ${formatCurrency(r.amount)}` +
        (r.credit_adjustment > 0 ? ` · ${formatCurrency(r.credit_adjustment)} off balance due` : '') +
        (r.reason ? ` · ${r.reason}` : ''),
      method: r.refunded > 0 ? methodLabel(r.method) : '—',
      amount: r.refunded,
      flow: 'out',
    }),
  )
  report.sales.voids.items.forEach((v, i) =>
    rows.push({
      key: `void-${i}`,
      at: v.at,
      kind: 'void',
      ref: v.invoice_no,
      party: v.customer_name ?? '—',
      detail:
        `Sale total ${formatCurrency(v.amount)}` +
        (v.refunded_other > 0 ? ` · ${formatCurrency(v.refunded_cash)} cash, ${formatCurrency(v.refunded_other)} other` : ''),
      method: v.refunded_other > 0 && v.refunded_cash > 0 ? 'Mixed' : v.refunded_other > 0 ? 'Non-cash' : 'Cash',
      amount: v.refunded_cash + v.refunded_other,
      flow: 'out',
    }),
  )
  report.expenses.items.forEach((e, i) =>
    rows.push({
      key: `exp-${i}`,
      at: e.at,
      kind: 'expense',
      ref: e.category ?? 'Expense',
      party: '—',
      detail: e.description,
      method: methodLabel(e.method),
      amount: e.amount,
      flow: 'out',
    }),
  )
  report.supplier_payments.items.forEach((p, i) =>
    rows.push({
      key: `sup-${i}`,
      at: p.at,
      kind: 'supplier',
      ref: p.reference ?? 'Supplier payment',
      party: p.supplier ?? '—',
      detail: '',
      method: methodLabel(p.method),
      amount: p.amount,
      flow: 'out',
    }),
  )
  report.cash_movements.items.forEach((m) =>
    rows.push({
      key: `mv-${m.id}`,
      at: m.at,
      kind: m.type === 'in' ? 'cash_in' : 'cash_out',
      ref: m.label,
      party: m.party_name ?? '—',
      detail: [m.note, m.by ? `by ${m.by}` : null].filter(Boolean).join(' · '),
      method: 'Cash',
      amount: m.amount,
      flow: m.type,
    }),
  )

  return rows
    .map((r) => ({
      ...r,
      haystack: [r.ref, r.party, r.detail, r.method, r.amount.toFixed(2), ...(r.invoice?.items.map((i) => i.name) ?? [])]
        .join(' ')
        .toLowerCase(),
    }))
    .sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))
}

/**
 * Everything that happened in the shift, in time order: every invoice (expandable to its
 * lines), collection, refund, expense, supplier payment and cash movement — searchable and
 * filterable by type, so any figure in the summary can be traced to the entries behind it.
 */
export function ShiftActivityLog({ report, initialQuery = '' }: { report: ShiftReport; initialQuery?: string }) {
  const rows = useMemo(() => buildRows(report), [report])
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [query, setQuery] = useState(initialQuery)
  const [open, setOpen] = useState<Set<string>>(new Set())

  const counts = useMemo(() => {
    const c: Partial<Record<Kind, number>> = {}
    for (const r of rows) c[r.kind] = (c[r.kind] ?? 0) + 1
    return c
  }, [rows])

  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const visible = rows.filter((r) => (kind === 'all' || r.kind === kind) && terms.every((t) => r.haystack.includes(t)))
  const totalIn = visible.reduce((s, r) => s + (r.flow === 'in' ? r.amount : 0), 0)
  const totalOut = visible.reduce((s, r) => s + (r.flow === 'out' ? r.amount : 0), 0)

  function toggle(key: string) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <div className="rounded border border-border bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-panel-alt px-3 py-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">Shift Activity ({rows.length})</div>
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice, customer, product, amount…"
            className="h-7 w-72 rounded border border-border bg-panel pl-7 pr-7 text-[12.5px] text-ink outline-none focus:border-brand-500"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink" title="Clear">
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-border px-3 py-2">
        <Chip active={kind === 'all'} onClick={() => setKind('all')} label="All" count={rows.length} />
        {KINDS.filter((k) => counts[k.key]).map((k) => (
          <Chip key={k.key} active={kind === k.key} onClick={() => setKind(k.key)} label={k.label} count={counts[k.key] ?? 0} />
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-ink-faint">
              <th className="w-6 px-2 py-1.5" />
              <th className="px-2 py-1.5 font-medium">Time</th>
              <th className="px-2 py-1.5 font-medium">Type</th>
              <th className="px-2 py-1.5 font-medium">Invoice / Ref</th>
              <th className="px-2 py-1.5 font-medium">Customer / Party</th>
              <th className="px-2 py-1.5 font-medium">Details</th>
              <th className="px-2 py-1.5 font-medium">Method</th>
              <th className="px-3 py-1.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {visible.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-ink-faint">
                  {rows.length === 0 ? 'Nothing has happened in this shift yet.' : 'No activity matches your search.'}
                </td>
              </tr>
            )}
            {visible.map((r) => {
              const expandable = !!r.invoice && r.invoice.items.length > 0
              const isOpen = open.has(r.key)
              const voided = r.invoice?.status === 'voided'
              return (
                <Fragment key={r.key}>
                  <tr
                    className={clsx(expandable && 'cursor-pointer hover:bg-panel-alt', voided && 'text-ink-faint')}
                    onClick={expandable ? () => toggle(r.key) : undefined}
                  >
                    <td className="px-2 py-1.5 text-ink-faint">{expandable && (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">{time(r.at)}</td>
                    <td className="px-2 py-1.5">
                      <span className={clsx('whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold', KIND_BADGE[r.kind])}>
                        {KINDS.find((k) => k.key === r.kind)?.label}
                      </span>
                    </td>
                    <td className={clsx('whitespace-nowrap px-2 py-1.5 font-medium', voided && 'line-through')}>{r.ref}</td>
                    <td className="px-2 py-1.5">{r.party}</td>
                    <td className="px-2 py-1.5 text-ink-soft">{r.detail || '—'}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">{r.method}</td>
                    <td
                      className={clsx(
                        'whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums',
                        r.flow === 'in' && !voided && 'text-success',
                        r.flow === 'out' && 'text-danger',
                      )}
                    >
                      {r.flow === 'in' ? '+' : r.flow === 'out' ? '−' : ''}
                      {formatCurrency(r.amount)}
                    </td>
                  </tr>
                  {expandable && isOpen && <InvoiceLines invoice={r.invoice!} />}
                </Fragment>
              )
            })}
          </tbody>
          {visible.length > 0 && (
            <tfoot>
              <tr className="border-t border-border bg-panel-alt text-[12px]">
                <td colSpan={7} className="px-3 py-1.5 text-ink-soft">
                  {visible.length} of {rows.length} entries
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                  <span className="text-success">+{formatCurrency(totalIn)}</span>
                  <span className="mx-1.5 text-ink-faint">/</span>
                  <span className="text-danger">−{formatCurrency(totalOut)}</span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}

function InvoiceLines({ invoice }: { invoice: ShiftInvoice }) {
  return (
    <tr className="bg-panel-alt/60">
      <td />
      <td colSpan={7} className="px-2 pb-2.5 pt-1">
        <table className="w-full max-w-3xl text-[12px]">
          <thead>
            <tr className="text-left text-[10.5px] uppercase tracking-wide text-ink-faint">
              <th className="py-1 font-medium">Product</th>
              <th className="py-1 text-right font-medium">Qty</th>
              <th className="py-1 text-right font-medium">Price</th>
              <th className="py-1 text-right font-medium">Discount</th>
              <th className="py-1 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item, i) => (
              <tr key={i}>
                <td className="py-0.5">
                  {item.name}
                  {item.returned_quantity > 0 && <span className="ml-1.5 text-[11px] text-danger">({formatNumber(item.returned_quantity)} returned)</span>}
                </td>
                <td className="py-0.5 text-right tabular-nums">{formatNumber(item.quantity)}</td>
                <td className="py-0.5 text-right tabular-nums">{formatCurrency(item.unit_price)}</td>
                <td className="py-0.5 text-right tabular-nums">{item.discount > 0 ? formatCurrency(item.discount) : '—'}</td>
                <td className="py-0.5 text-right font-medium tabular-nums">{formatCurrency(item.line_total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="text-ink-soft">
            {invoice.discount > 0 && (
              <tr>
                <td colSpan={4} className="pt-1 text-right">Invoice discount</td>
                <td className="pt-1 text-right tabular-nums">−{formatCurrency(invoice.discount)}</td>
              </tr>
            )}
            <tr className="font-semibold text-ink">
              <td colSpan={4} className="pt-1 text-right">Total</td>
              <td className="pt-1 text-right tabular-nums">{formatCurrency(invoice.total)}</td>
            </tr>
            {!invoice.is_credit && invoice.amount_received > 0 && (
              <tr>
                <td colSpan={4} className="text-right">
                  Received {formatCurrency(invoice.amount_received)} · change
                </td>
                <td className="text-right tabular-nums">{formatCurrency(invoice.change)}</td>
              </tr>
            )}
          </tfoot>
        </table>
      </td>
    </tr>
  )
}

function Chip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'rounded-full border px-2.5 py-0.5 text-[12px] font-medium',
        active ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-border text-ink-soft hover:bg-panel-alt',
      )}
    >
      {label} <span className="opacity-60">{count}</span>
    </button>
  )
}

function time(at: string | null) {
  return at ? new Date(at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '—'
}

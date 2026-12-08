import { useCallback, useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Eye, Printer, RefreshCw, RotateCcw, Search, StopCircle } from 'lucide-react'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FilterBar, FilterField, inputClass, selectClass } from '@/components/common/FilterBar'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { Button } from '@/components/common/Button'
import { Modal } from '@/components/common/Modal'
import { StatusBadge } from '@/components/common/StatusBadge'
import { ShiftReportView } from '@/components/shifts/ShiftReportView'
import { CloseShiftModal } from '@/components/shifts/CloseShiftModal'
import { ReopenShiftModal } from '@/components/shifts/ReopenShiftModal'
import { useShiftPrinter } from '@/components/shifts/ShiftReportPrint'
import { isBalanced, shiftDuration } from '@/components/shifts/shiftFormat'
import { useShiftStore, type ShiftListFilter } from '@/store/shiftStore'
import { useUserStore } from '@/store/userStore'
import { useAuthStore } from '@/store/authStore'
import { useUiStore } from '@/store/uiStore'
import { apiErrorMessage } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/format'
import type { Shift } from '@/types/shift'

const today = () => new Date().toISOString().slice(0, 10)
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

/** Every shift: who worked which drawer, how the cash came out, and the full report for each. */
export function ShiftsPage() {
  const fetchList = useShiftStore((s) => s.fetchList)
  const fetchShift = useShiftStore((s) => s.fetchShift)
  const users = useUserStore((s) => s.users)
  const canManage = useAuthStore((s) => s.hasPermission('manage_shifts'))
  const pushToast = useUiStore((s) => s.pushToast)
  const { printSlip, print } = useShiftPrinter()

  const [filter, setFilter] = useState<ShiftListFilter>({ status: 'all', dateFrom: daysAgo(30), dateTo: today() })
  const [rows, setRows] = useState<Shift[]>([])
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<Shift | null>(null)
  const [closing, setClosing] = useState<Shift | null>(null)
  const [search, setSearch] = useState('')
  const [reopening, setReopening] = useState<Shift | null>(null)

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setFilter((f) => (f.search === search ? f : { ...f, search })), 350)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(() => {
    setLoading(true)
    fetchList(filter)
      .then(setRows)
      .catch((e) => pushToast('error', apiErrorMessage(e, 'Failed to load shifts.')))
      .finally(() => setLoading(false))
  }, [filter, fetchList, pushToast])

  useEffect(load, [load])

  async function openDetail(shift: Shift) {
    try {
      setDetail(await fetchShift(shift.id))
    } catch (e) {
      pushToast('error', apiErrorMessage(e, 'Failed to load the shift report.'))
    }
  }

  const totals = useMemo(() => {
    const closed = rows.filter((r) => r.status === 'closed')
    return {
      open: rows.length - closed.length,
      sales: closed.reduce((s, r) => s + (r.totals?.sales ?? 0), 0),
      short: closed.reduce((s, r) => s + Math.min(0, r.cash_difference ?? 0), 0),
      over: closed.reduce((s, r) => s + Math.max(0, r.cash_difference ?? 0), 0),
    }
  }, [rows])

  const columns: DataTableColumn<Shift>[] = [
    { key: 'no', header: 'Shift', sortValue: (s) => s.shift_no, render: (s) => <span className="font-semibold">{s.shift_no}</span> },
    { key: 'user', header: 'Cashier', sortValue: (s) => s.user?.name, render: (s) => s.user?.name ?? '—' },
    { key: 'counter', header: 'Counter', sortValue: (s) => s.counter, render: (s) => s.counter },
    { key: 'opened', header: 'Opened', sortValue: (s) => s.opened_at, render: (s) => formatDateTime(s.opened_at) },
    {
      key: 'duration',
      header: 'Duration',
      render: (s) => shiftDuration(s.opened_at, s.closed_at),
    },
    { key: 'sales', header: 'Sales', align: 'right', sortValue: (s) => s.totals?.sales, render: (s) => (s.totals ? formatCurrency(s.totals.sales) : '—') },
    { key: 'expected', header: 'Expected', align: 'right', sortValue: (s) => s.expected_cash, render: (s) => (s.expected_cash !== null ? formatCurrency(s.expected_cash) : '—') },
    { key: 'counted', header: 'Counted', align: 'right', sortValue: (s) => s.counted_cash, render: (s) => (s.counted_cash !== null ? formatCurrency(s.counted_cash) : '—') },
    {
      key: 'diff',
      header: 'Over / Short',
      align: 'right',
      sortValue: (s) => s.cash_difference,
      render: (s) =>
        s.cash_difference === null ? (
          '—'
        ) : (
          <span className={clsx('font-bold tabular-nums', isBalanced(s.cash_difference) ? 'text-success' : 'text-danger')}>
            {formatCurrency(s.cash_difference)}
          </span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (s) => s.status,
      render: (s) =>
        s.status === 'open' ? (
          <StatusBadge tone="success">Open</StatusBadge>
        ) : s.force_closed ? (
          <StatusBadge tone="warning">Force closed</StatusBadge>
        ) : (
          <StatusBadge tone="neutral">Closed</StatusBadge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'center',
      width: '220px',
      render: (s) => (
        <div className="flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button variant="secondary" size="sm" onClick={() => openDetail(s)}>
            <Eye size={13} /> View
          </Button>
          {s.status === 'open' && canManage && (
            <Button variant="danger" size="sm" onClick={() => setClosing(s)} title="Close this shift on the cashier's behalf">
              <StopCircle size={13} /> Close
            </Button>
          )}
          {s.status === 'closed' && !s.handed_over_to && canManage && (
            <Button variant="secondary" size="sm" onClick={() => setReopening(s)} title="Reopen — possible until the next shift starts on this counter">
              <RotateCcw size={13} /> Reopen
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Open Shifts" value={String(totals.open)} />
        <Tile label="Sales (closed shifts)" value={formatCurrency(totals.sales)} />
        <Tile label="Total Short" value={formatCurrency(totals.short)} tone={totals.short < 0 ? 'danger' : undefined} />
        <Tile label="Total Over" value={formatCurrency(totals.over)} tone={totals.over > 0 ? 'warning' : undefined} />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-2">
        <FilterBar>
          <FilterField label="Search">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-faint" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Invoice no, customer, cashier, shift…"
                className={`${inputClass} w-64 pl-7`}
              />
            </div>
          </FilterField>
          <FilterField label="Opened between">
            <DateRangePicker
              from={filter.dateFrom ?? ''}
              to={filter.dateTo ?? ''}
              onFromChange={(v) => setFilter((f) => ({ ...f, dateFrom: v }))}
              onToChange={(v) => setFilter((f) => ({ ...f, dateTo: v }))}
            />
          </FilterField>
          {canManage && (
            <FilterField label="Cashier">
              <select value={filter.userId ?? ''} onChange={(e) => setFilter((f) => ({ ...f, userId: e.target.value || undefined }))} className={selectClass}>
                <option value="">All</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </FilterField>
          )}
          <FilterField label="Status">
            <select
              value={filter.status}
              onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as ShiftListFilter['status'] }))}
              className={selectClass}
            >
              <option value="all">All</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </select>
          </FilterField>
        </FilterBar>
        <Button variant="secondary" onClick={load} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </Button>
      </div>

      <div className="min-h-0 flex-1">
        <DataTable columns={columns} rows={rows} keyField={(s) => String(s.id)} onRowClick={openDetail} emptyMessage={loading ? 'Loading…' : filter.search ? 'No shift in this period matches your search.' : 'No shifts in this period.'} />
      </div>

      <Modal
        open={!!detail}
        title={detail ? `Shift Report — ${detail.shift_no}` : ''}
        subtitle={detail ? `${detail.user?.name ?? ''} · ${detail.counter}` : undefined}
        onClose={() => setDetail(null)}
        width="xl"
        footer={
          detail && (
            <Button variant="primary" onClick={() => print(detail)}>
              <Printer size={14} /> Print
            </Button>
          )
        }
      >
        {detail?.report && <ShiftReportView shift={detail} report={detail.report} activitySearch={filter.search} />}
      </Modal>

      <CloseShiftModal
        shift={closing}
        onClose={() => setClosing(null)}
        onClosed={(shift) => {
          setClosing(null)
          setDetail(shift)
          load()
        }}
      />
      <ReopenShiftModal
        shift={reopening}
        onClose={() => setReopening(null)}
        onReopened={() => {
          setReopening(null)
          load()
        }}
      />
      {printSlip}
    </div>
  )
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'warning' }) {
  return (
    <div
      className={clsx(
        'rounded border p-3',
        tone === 'danger' && 'border-danger/30 bg-danger-bg',
        tone === 'warning' && 'border-warning/30 bg-warning-bg',
        !tone && 'border-border bg-panel',
      )}
    >
      <div className="text-[10.5px] font-medium uppercase tracking-wide text-ink-faint">{label}</div>
      <div className={clsx('text-lg font-bold tabular-nums', tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-ink')}>{value}</div>
    </div>
  )
}

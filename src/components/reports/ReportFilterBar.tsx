import { FilterBar, FilterField, selectClass } from '@/components/common/FilterBar'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { ProductSearchSelect } from '@/components/common/ProductSearchSelect'
import { SearchBar } from '@/components/common/SearchBar'
import { useProductStore } from '@/store/productStore'
import { useSupplierStore } from '@/store/supplierStore'
import { useUserStore } from '@/store/userStore'
import { localMonthStartIso, localTodayIso } from '@/lib/format'
import type { SalePaymentMethod } from '@/types'

export interface ReportFilters {
  from: string
  to: string
  productId: string
  sellerId: string
  supplierId: string
  paymentMethod: string
  invoiceNo: string
}

interface ReportFilterBarProps {
  filters: ReportFilters
  onChange: (patch: Partial<ReportFilters>) => void
  show?: { invoiceNo?: boolean; product?: boolean; seller?: boolean; supplier?: boolean; paymentMethod?: boolean }
}

const PAYMENT_METHODS: SalePaymentMethod[] = ['cash', 'card', 'bank_transfer', 'other', 'credit']

export function ReportFilterBar({ filters, onChange, show = {} }: ReportFilterBarProps) {
  const products = useProductStore((s) => s.products)
  const suppliers = useSupplierStore((s) => s.suppliers)
  const users = useUserStore((s) => s.users)

  return (
    <FilterBar>
      <FilterField label="Date From">
        <DateRangePicker from={filters.from} to={filters.to} onFromChange={(v) => onChange({ from: v })} onToChange={(v) => onChange({ to: v })} />
      </FilterField>
      {show.invoiceNo && (
        <FilterField label="Invoice No.">
          <SearchBar value={filters.invoiceNo} onChange={(invoiceNo) => onChange({ invoiceNo })} placeholder="Search invoice number" className="w-48" />
        </FilterField>
      )}
      {show.product && (
        <FilterField label="Product">
          <ProductSearchSelect
            products={products}
            value={filters.productId}
            onChange={(productId) => onChange({ productId })}
            allOption={{ value: 'All', label: 'All Products' }}
            placeholder="All Products"
            className="w-56"
          />
        </FilterField>
      )}
      {show.seller && (
        <FilterField label="Seller">
          <select value={filters.sellerId} onChange={(e) => onChange({ sellerId: e.target.value })} className={selectClass}>
            <option value="All">All Sellers</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </FilterField>
      )}
      {show.supplier && (
        <FilterField label="Supplier">
          <select value={filters.supplierId} onChange={(e) => onChange({ supplierId: e.target.value })} className={selectClass}>
            <option value="All">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FilterField>
      )}
      {show.paymentMethod && (
        <FilterField label="Payment Method">
          <select value={filters.paymentMethod} onChange={(e) => onChange({ paymentMethod: e.target.value })} className={selectClass}>
            <option value="All">All Methods</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m === 'credit' ? 'pay later' : m.replace('_', ' ')}
              </option>
            ))}
          </select>
        </FilterField>
      )}
    </FilterBar>
  )
}

/** Defaults to THIS MONTH (1st → today) — the same window the Dashboard's month card uses, so
 *  opening Reports straight from the Dashboard shows the same numbers. Built fresh on every
 *  call (not a module constant) so a till left open past midnight / month-end isn't stuck on
 *  stale dates. */
export function defaultReportFilters(range?: { from?: string | null; to?: string | null }): ReportFilters {
  return {
    from: range?.from || localMonthStartIso(),
    to: range?.to || localTodayIso(),
    productId: 'All',
    sellerId: 'All',
    supplierId: 'All',
    paymentMethod: 'All',
    invoiceNo: '',
  }
}

// Cashier shifts. These mirror the API's shapes as-is (snake_case): the report is a large,
// read-only nested document produced by ShiftReportService, so translating every key would
// only add a place for the two sides to drift apart.

export type TenderMethod = 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'OTHER'
export type MethodTotals = Record<TenderMethod, number>

export interface ShiftCashBlock {
  opening: number
  cash_sales: number
  cash_recoveries: number
  cash_in: number
  return_refunds: number
  void_refunds: number
  expenses: number
  supplier_payments: number
  cash_out: number
  expected: number
}

export interface ShiftReport {
  generated_at: string
  sales: {
    count: number
    gross: number
    discount: number
    by_method: MethodTotals & { CREDIT: number }
    returns: {
      count: number
      amount: number
      refunded: number
      refunded_cash: number
      credit_adjustment: number
      items: { invoice_no: string | null; customer_name: string | null; amount: number; refunded: number; method: string; credit_adjustment: number; reason: string | null; at: string | null }[]
    }
    voids: {
      count: number
      amount: number
      refunded_cash: number
      refunded_other: number
      items: { invoice_no: string; customer_name: string | null; amount: number; refunded_cash: number; refunded_other: number; at: string | null }[]
    }
    net: number
  }
  credit: {
    issued_count: number
    issued_amount: number
    issued: { invoice_no: string; customer_name: string | null; customer_phone: string | null; amount: number; status: string; at: string | null }[]
    recovered_count: number
    recovered_amount: number
    recovered_by_method: MethodTotals
    recoveries: { invoice_no: string; customer_name: string | null; amount: number; method: string; reference: string | null; at: string | null }[]
    outstanding_total: number
  }
  expenses: {
    count: number
    total: number
    by_method: MethodTotals
    by_category: { category: string; count: number; amount: number }[]
    items: { category: string | null; description: string; amount: number; method: string; at: string | null }[]
  }
  supplier_payments: {
    count: number
    total: number
    by_method: MethodTotals
    items: { supplier: string | null; amount: number; method: string; reference: string | null; at: string | null }[]
  }
  cash_movements: {
    in: number
    out: number
    items: CashMovementRow[]
  }
  non_cash_received: Omit<MethodTotals, 'CASH'>
  totals: { money_in: number; money_out: number; net: number }
  cash: ShiftCashBlock
  /** Every invoice rung up in the shift, oldest first. */
  invoices?: ShiftInvoice[]
  /** Present once the shift is closed. */
  closing?: {
    counted_cash: number
    expected_cash: number
    difference: number
    cash_left_in_drawer: number
    cash_removed: number
    note: string | null
    closed_by: string
    force_closed: boolean
    closed_at: string
  }
}

export interface ShiftInvoice {
  id: number
  invoice_no: string
  customer_name: string | null
  customer_phone: string | null
  items_count: number
  subtotal: number
  discount: number
  total: number
  is_credit: boolean
  balance_due: number
  status: 'completed' | 'voided'
  /** Tenders taken at the till; empty for pay-later invoices. */
  methods: string[]
  amount_received: number
  change: number
  at: string | null
  items: { name: string; quantity: number; unit_price: number; discount: number; line_total: number; returned_quantity: number }[]
}

export interface CashMovementRow {
  id: number
  type: 'in' | 'out'
  category: string
  label: string
  amount: number
  party_name: string | null
  note: string | null
  by: string | null
  at: string | null
}

export interface CashMovementCategory {
  key: string
  type: 'in' | 'out'
  label: string
}

export interface Shift {
  id: number
  shift_no: string
  status: 'open' | 'closed'
  counter: string
  user?: { id: number; name: string }
  user_id: number
  opened_at: string
  opening_cash: number
  opening_expected: number | null
  opening_variance: number
  opening_note: string | null
  previous_shift?: { id: number; shift_no: string; user_name: string | null; cash_left_in_drawer: number | null; closed_at: string | null } | null
  closed_at: string | null
  closed_by?: { id: number; name: string } | null
  force_closed: boolean
  expected_cash: number | null
  counted_cash: number | null
  cash_difference: number | null
  denominations: { notes: { value: number; count: number }[]; coins: number } | null
  cash_left_in_drawer: number | null
  cash_removed: number | null
  closing_note: string | null
  handed_over_to?: { id: number; name: string } | null
  handover_acknowledged_at: string | null
  reopen_count: number
  last_reopened_at: string | null
  last_reopened_by?: { id: number; name: string } | null
  reopen_reason: string | null
  totals: { sales: number; net_sales: number; money_in: number; money_out: number } | null
  report?: ShiftReport
}

export interface CurrentShiftState {
  counter: string
  shift: Shift | null
  pending_handover: Shift | null
  counter_in_use_by: { name: string; shift_no: string } | null
  cash_movement_categories: CashMovementCategory[]
}

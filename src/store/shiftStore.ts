import { create } from 'zustand'
import { api, getAll } from '@/lib/api'
import type { PermissionKey } from '@/types'
import type { CashMovementCategory, CurrentShiftState, Shift } from '@/types/shift'

/**
 * Every money action needs an open shift, so anyone who may take or pay out money runs one
 * (mirrors Shift::MONEY_PERMISSIONS on the server).
 */
export const SHIFT_PERMISSIONS: PermissionKey[] = [
  'create_sale', 'void_sale', 'manage_receivables', 'manage_expenses', 'manage_supplier_payments', 'manage_purchases',
]

export interface CloseShiftPayload {
  counted_cash: number
  cash_left_in_drawer: number
  denominations?: { value: number; count: number }[]
  coins?: number
  note?: string
}

export interface ShiftListFilter {
  status?: 'open' | 'closed' | 'all'
  userId?: string
  dateFrom?: string
  dateTo?: string
  /** Shift no, counter, cashier, or an invoice no / customer rung up in the shift. */
  search?: string
}

interface ShiftState {
  /** The signed-in user's open shift (with its live report), or null. */
  current: Shift | null
  /** The previous shift on this counter, waiting to be taken over. */
  pendingHandover: Shift | null
  counter: string | null
  counterInUseBy: CurrentShiftState['counter_in_use_by']
  categories: CashMovementCategory[]
  loaded: boolean
  loading: boolean

  fetchCurrent: (counter?: string) => Promise<void>
  openShift: (payload: { opening_cash: number; counter?: string; note?: string }) => Promise<Shift>
  addCashMovement: (payload: { category: string; amount: number; party_name?: string; note?: string }) => Promise<void>
  closeShift: (shiftId: number, payload: CloseShiftPayload) => Promise<Shift>
  /** Undo a close made by mistake; refreshes the signed-in user's own shift afterwards. */
  reopenShift: (shiftId: number, reason: string, cashRemovedTaken: boolean) => Promise<Shift>
  fetchShift: (shiftId: number) => Promise<Shift>
  fetchList: (filter: ShiftListFilter) => Promise<Shift[]>
  reset: () => void
}

export const useShiftStore = create<ShiftState>((set, get) => ({
  current: null,
  pendingHandover: null,
  counter: null,
  counterInUseBy: null,
  categories: [],
  loaded: false,
  loading: false,

  fetchCurrent: async (counter) => {
    set({ loading: true })
    try {
      const qs = counter ? `?counter=${encodeURIComponent(counter)}` : ''
      const state = await api.get<CurrentShiftState>(`/shifts/current${qs}`)
      set({
        current: state.shift,
        pendingHandover: state.pending_handover,
        counter: state.counter,
        counterInUseBy: state.counter_in_use_by,
        categories: state.cash_movement_categories,
        loaded: true,
      })
    } finally {
      set({ loading: false })
    }
  },

  openShift: async (payload) => {
    const shift = await api.post<Shift>('/shifts/open', payload)
    set({ current: shift, pendingHandover: null, counter: shift.counter, counterInUseBy: null })
    return shift
  },

  addCashMovement: async (payload) => {
    await api.post('/shifts/current/cash-movements', payload)
    await get().fetchCurrent()
  },

  closeShift: async (shiftId, payload) => {
    const shift = await api.post<Shift>(`/shifts/${shiftId}/close`, payload)
    if (get().current?.id === shiftId) set({ current: null })
    return shift
  },

  reopenShift: async (shiftId, reason, cashRemovedTaken) => {
    const shift = await api.post<Shift>(`/shifts/${shiftId}/reopen`, { reason, cash_removed_taken: cashRemovedTaken })
    await get().fetchCurrent().catch(() => {})
    return shift
  },

  fetchShift: (shiftId) => api.get<Shift>(`/shifts/${shiftId}`),

  fetchList: (filter) => {
    const params = new URLSearchParams()
    if (filter.status && filter.status !== 'all') params.set('status', filter.status)
    if (filter.userId) params.set('user_id', filter.userId)
    if (filter.dateFrom) params.set('date_from', filter.dateFrom)
    if (filter.dateTo) params.set('date_to', filter.dateTo)
    if (filter.search?.trim()) params.set('search', filter.search.trim())
    const qs = params.toString()
    return getAll<Shift>(`/shifts${qs ? `?${qs}` : ''}`)
  },

  reset: () => set({ current: null, pendingHandover: null, counter: null, counterInUseBy: null, loaded: false }),
}))

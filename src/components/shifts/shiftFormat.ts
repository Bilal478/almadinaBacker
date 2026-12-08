import type { TenderMethod } from '@/types/shift'

export const METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank Transfer',
  OTHER: 'Other',
  CREDIT: 'Pay Later',
}

export const TENDERS: TenderMethod[] = ['CASH', 'CARD', 'BANK_TRANSFER', 'OTHER']

/** Notes in circulation, largest first — what a cashier actually counts out of the drawer. */
const NOTES_BY_CURRENCY: Record<string, number[]> = {
  PKR: [5000, 1000, 500, 100, 50, 20, 10],
  INR: [500, 200, 100, 50, 20, 10],
  USD: [100, 50, 20, 10, 5, 1],
  GBP: [50, 20, 10, 5],
  EUR: [500, 200, 100, 50, 20, 10, 5],
  AED: [1000, 500, 200, 100, 50, 20, 10, 5],
  SAR: [500, 200, 100, 50, 10, 5, 1],
}

export function notesFor(currencyCode: string | undefined): number[] {
  return NOTES_BY_CURRENCY[(currencyCode ?? 'PKR').toUpperCase()] ?? NOTES_BY_CURRENCY.PKR
}

/** "3h 25m" — how long a shift has been (or was) running. */
export function shiftDuration(from: string, to?: string | null): string {
  const ms = Math.max(0, (to ? new Date(to) : new Date()).getTime() - new Date(from).getTime())
  const minutes = Math.floor(ms / 60_000)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

/** Below a paisa/cent is rounding, not a difference — same tolerance the server uses. */
export const isBalanced = (diff: number) => Math.abs(diff) < 0.01

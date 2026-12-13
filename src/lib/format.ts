import { useSettingsStore } from '@/store/settingsStore'

/** The number part only — no currency symbol — e.g. "1,234.50" or "-1,234.50". */
export function formatAmount(amount: number): string {
  const rounded = Math.round(amount * 100) / 100
  const sign = rounded < 0 ? '-' : ''
  const abs = Math.abs(rounded)
  const parts = abs.toFixed(2).split('.')
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${sign}${parts[0]}.${parts[1]}`
}

export function formatCurrency(amount: number): string {
  const symbol = useSettingsStore.getState().settings?.currencySymbol ?? 'Rs.'
  // Sign goes before the symbol ("-Rs. 5.00"), not between symbol and number — formatAmount's
  // own leading sign would otherwise land in the wrong place, so pull it out here. Computed
  // from the ROUNDED value, not the raw one, so e.g. -0.001 (rounds to 0.00) isn't shown as
  // "-Rs. 0.00".
  const rounded = Math.round(amount * 100) / 100
  const sign = rounded < 0 ? '-' : ''
  return `${sign}${symbol} ${formatAmount(Math.abs(rounded))}`
}

export function formatNumber(n: number): string {
  return n.toLocaleString('en-US')
}

// Kilogram/Litre are the two "bulk, fractional" units this app seeds by default — selling
// 0.3 kg of something is correct math, but "300 g" is what a customer actually reads on a
// receipt. Anything not in this map (pcs, dozen, box…) has no natural smaller unit, so it's
// left as-is.
const SUB_UNITS: Record<string, { symbol: string; factor: number }> = {
  kg: { symbol: 'g', factor: 1000 },
  ltr: { symbol: 'ml', factor: 1000 },
}

/** Formats a quantity for display, switching to the natural smaller unit under 1 (0.3 kg
 *  becomes "300 g", 0.3 dozen stays "0.3 dozen" — there's no smaller everyday unit for that). */
/** How many products a line contributes to a "Total Qty" count. A weighed/measured line
 *  (0.5 kg of cake, 2 ltr of milk) is one product however much of it there is; a counted line
 *  (3 pcs) contributes its quantity. */
export function countableQty(qty: number, unitSymbol: string): number {
  if (qty <= 0) return 0
  return SUB_UNITS[unitSymbol.toLowerCase()] ? 1 : qty
}

export function formatQuantity(qty: number, unitSymbol: string): string {
  const sub = SUB_UNITS[unitSymbol.toLowerCase()]
  if (sub && qty > 0 && qty < 1) {
    return `${Math.round(qty * sub.factor)} ${sub.symbol}`
  }
  return `${formatNumber(qty)} ${unitSymbol}`
}

/** The bare number only, no unit suffix — for the receipt's Qty column, which is a narrow
 *  fixed-width slot on both the HTML print and the raw ESC/POS thermal path: appending a unit
 *  ("12 pcs") is exactly wide enough to overflow that column and break every column after it
 *  out of alignment on real print output. */
export function formatQty(qty: number): string {
  return formatNumber(qty)
}

/** Today as YYYY-MM-DD in the shop's LOCAL time. toISOString() is UTC, which in Pakistan
 *  (UTC+5) still says "yesterday" until 5 AM — so never use it for "today". */
export function localTodayIso(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** First day of the current local month, YYYY-MM-01. */
export function localMonthStartIso(): string {
  return `${localTodayIso().slice(0, 7)}-01`
}

export function formatDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  return `${formatDate(iso)}  ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`
}

export function formatTime(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

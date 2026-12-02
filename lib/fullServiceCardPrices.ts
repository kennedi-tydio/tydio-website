// The price estimates on the "Book a Standard Cleaning" / "Book a Deep
// Cleaning" cards on the customer's Home, taken from abandoned carts
// (pricing_quotes, lib/pricingQuotes): what customers who started an
// entire-home cleaning and left were quoted.
//
//   Standard Cleaning: "Estimated price $low–$high", the average of the lowest and the
//     average of the highest Tidy Pro price each of them was shown.
//   Deep Cleaning:     "Average price $low", the average of the lowest.
//     Not "From": it's an average, so some customers are quoted less.
//
// Quotes save the Tidy Pro's price before booking fees, so the Trust & Support
// fee and card fee are added the way checkout adds them (bookingChargeTotal, at
// the US card rate). Only entire-home quotes with nothing else in them count:
// chosen rooms or added Tidy Tasks would pull the average away from the price
// of the cleaning itself. With no such quotes for a service, its card shows no
// price. The founder's test accounts (lib/testAccounts) are left out, as on
// the admin Abandoned Carts page.

import type { createAdminClient } from '@/lib/supabase/admin'
import { FULL_SERVICE_LABEL, FULL_SERVICE_TYPES, type FullServiceType } from './fullService'
import { bookingChargeTotal } from './pricingRules'
import { isTestAccount } from './testAccounts'

type Admin = ReturnType<typeof createAdminClient>

// Recent enough to reflect Tidy Pros' current rates.
export const CARD_PRICE_LOOKBACK_DAYS = 90

export type CardPrice = { low: number; high: number }
export type FullServiceCardPrices = Partial<Record<FullServiceType, CardPrice>>

export type AbandonedQuote = {
  customer_user_id?: string | null
  task_names: string[] | null
  lowest_price: number | string | null
  highest_price: number | string | null
  details?: unknown
}

// The quote's service, when it was an entire-home cleaning and nothing else.
// task_names[0] is selectionLabel(), e.g. "Standard Cleaning · Entire home".
export function entireHomeService(q: AbandonedQuote): FullServiceType | null {
  const names = q.task_names ?? []
  if (names.length !== 1) return null
  const tasks = (q.details as { tasks?: unknown } | null | undefined)?.tasks
  if (Array.isArray(tasks) && tasks.length > 0) return null
  return FULL_SERVICE_TYPES.find((type) => names[0] === `${FULL_SERVICE_LABEL[type]} · Entire home`) ?? null
}

function num(value: number | string | null): number | null {
  const n = value == null ? NaN : Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

function average(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length
}

export function cardPricesFromQuotes(quotes: AbandonedQuote[]): FullServiceCardPrices {
  const prices: FullServiceCardPrices = {}
  for (const type of FULL_SERVICE_TYPES) {
    const lows: number[] = []
    const highs: number[] = []
    for (const q of quotes) {
      if (isTestAccount(q.customer_user_id) || entireHomeService(q) !== type) continue
      const low = num(q.lowest_price)
      if (low == null) continue
      lows.push(low)
      highs.push(Math.max(low, num(q.highest_price) ?? low))
    }
    if (lows.length === 0) continue
    // Whole dollars, rounded outward so the range doesn't understate either end.
    const low = Math.floor(bookingChargeTotal(average(lows)))
    const high = Math.ceil(bookingChargeTotal(average(highs)))
    prices[type] = { low, high: Math.max(low, high) }
  }
  return prices
}

// Standard Cleaning: "$270–$281" (one number when they round the same),
// captioned "Estimated price". Deep Cleaning: "$408" captioned "Average price".
export function cardPriceParts(type: FullServiceType, price: CardPrice): { caption: string; amount: string } {
  if (type === 'deep') return { caption: 'Average price', amount: `$${price.low}` }
  return { caption: 'Estimated price', amount: price.high > price.low ? `$${price.low}–$${price.high}` : `$${price.low}` }
}

// The same as one line, e.g. "Average price $408", for analytics.
export function cardPriceLabel(type: FullServiceType, price: CardPrice): string {
  const { caption, amount } = cardPriceParts(type, price)
  return `${caption} ${amount}`
}

// Never throws: the cards still work without a price.
export async function loadFullServiceCardPrices(admin: Admin, now: Date = new Date()): Promise<FullServiceCardPrices> {
  try {
    const since = new Date(now.getTime() - CARD_PRICE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString()
    const { data, error } = await admin
      .from('pricing_quotes')
      .select('customer_user_id, task_names, lowest_price, highest_price, details')
      .not('abandoned_at', 'is', null)
      .not('lowest_price', 'is', null)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1000)
    if (error) throw new Error(error.message)
    return cardPricesFromQuotes((data ?? []) as AbandonedQuote[])
  } catch (err) {
    console.error('[Tydio] Loading full-service card prices failed:', err)
    return {}
  }
}

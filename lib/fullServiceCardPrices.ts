// The prices on the "Book a Standard Cleaning" / "Book a Deep Cleaning" cards
// on the customer's Home: the average starting price across Tidy Pros, i.e. the
// average of the base prices Tidy Pros have set (tidypro_full_service_rates),
// captioned "Average starting price".
//
// Base prices are the Tidy Pro's take-home, so each is grossed up to the
// customer price (customerPriceForTakeHome) and the Trust & Support fee and card
// fee are added the way checkout adds them (bookingChargeTotal, at the US card
// rate), then rounded to the nearest dollar. A Tidy Pro without a valid base
// price for a service doesn't count toward it; with none, its card shows no
// price. The founder's own Tidy Pro accounts (lib/testAccounts) are left out.

import type { createAdminClient } from '@/lib/supabase/admin'
import { FULL_SERVICE_TYPES, customerPriceForTakeHome, type FullServiceType } from './fullService'
import { resolveRates, type FullServiceRatesRow } from './fullServiceRates'
import { bookingChargeTotal } from './pricingRules'
import { isTestAccount } from './testAccounts'

type Admin = ReturnType<typeof createAdminClient>

// Whole dollars, booking fees included.
export type FullServiceCardPrices = Partial<Record<FullServiceType, number>>

export type ProBaseRates = {
  tidy_pro_id: string
  standard_base_take_home: FullServiceRatesRow['standard_base_take_home']
  deep_base_take_home: FullServiceRatesRow['deep_base_take_home']
}

export function cardPricesFromRates(rows: ProBaseRates[]): FullServiceCardPrices {
  const prices: FullServiceCardPrices = {}
  for (const type of FULL_SERVICE_TYPES) {
    const customerPrices: number[] = []
    for (const row of rows) {
      if (isTestAccount(row.tidy_pro_id)) continue
      const rates = resolveRates({ ...row, standard_room_percents: {}, deep_room_percents: {}, add_ons: {} })
      const base = rates[type]?.baseTakeHome
      if (base != null) customerPrices.push(customerPriceForTakeHome(base))
    }
    if (customerPrices.length === 0) continue
    const average = customerPrices.reduce((a, b) => a + b, 0) / customerPrices.length
    prices[type] = Math.round(bookingChargeTotal(average))
  }
  return prices
}

// "Average starting price" / "$202".
export function cardPriceParts(price: number): { caption: string; amount: string } {
  return { caption: 'Average starting price', amount: `$${price}` }
}

// The same as one line, e.g. "Average starting price $202", for analytics.
export function cardPriceLabel(price: number): string {
  const { caption, amount } = cardPriceParts(price)
  return `${caption} ${amount}`
}

// Never throws: the cards still work without a price.
export async function loadFullServiceCardPrices(admin: Admin): Promise<FullServiceCardPrices> {
  try {
    const { data, error } = await admin
      .from('tidypro_full_service_rates')
      .select('tidy_pro_id, standard_base_take_home, deep_base_take_home')
    if (error) throw new Error(error.message)
    return cardPricesFromRates((data ?? []) as ProBaseRates[])
  } catch (err) {
    console.error('[Tydio] Loading full-service card prices failed:', err)
    return {}
  }
}

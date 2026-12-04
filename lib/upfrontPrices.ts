// Prices shown before a booking starts: on Browse Tidy Pros and a Tidy Pro's
// profile. Every number comes from the same functions that price a real
// booking, so what a customer sees here is what they're charged at checkout
// (before booking fees).
//
//   Standard / Deep Cleaning: each Tidy Pro's own rates (lib/fullServicePricing),
//     at the customer's home size, plus that Tidy Pro's per-booking extras
//     (Top Tidy Pro, distance), the same way the Tidy Pro list adds them.
//   Tidy Tasks: the same with every Tidy Pro, the state's 4-hour median
//     scaled by minutes (lib/pricingRules calculatePrice). The hourly rate is
//     the starting rate: Light mess, no extra issues, no home-size scaling.

import { BASE_PRICE_DIVISOR_MINUTES, CLEANING_TYPE_SURCHARGE, servicePriceForCleaner, squareFootageMultiplier } from './pricingRules'
import {
  FULL_SERVICE_TYPES,
  ROOM_TYPES,
  addOnsFor,
  customerPriceForTakeHome,
  emptySelection,
  round2,
  type FullServiceType,
} from './fullService'
import { tryPriceFullService } from './fullServicePricing'
import type { FullServiceRates } from './fullServiceRates'
import { isSquareFootage, type SquareFootage } from './squareFootage'

// With no home size saved, prices are shown for the smallest home, as "From".
export const STARTING_SQUARE_FOOTAGE: SquareFootage = 'under_1000'

export function priceSquareFootage(squareFootage: string | null | undefined): {
  squareFootage: SquareFootage
  isStartingPrice: boolean
} {
  return isSquareFootage(squareFootage)
    ? { squareFootage, isStartingPrice: false }
    : { squareFootage: STARTING_SQUARE_FOOTAGE, isStartingPrice: true }
}

// ── Tidy Tasks ───────────────────────────────────────────────────────────────

export function taskHourlyRate(medianFourHourPrice: number): number {
  return round2((medianFourHourPrice * 60) / BASE_PRICE_DIVISOR_MINUTES)
}

// A typical Tidy Task: 12 minutes at Standard cleaning, the median of the
// tasks real customers had saved on 2026-12-03 (17 tasks; sweep / mop floor,
// clean toilet, vacuum, tub / shower...). Priced like calculatePrice prices a
// regular room task: its share of the state's 4-hour median plus the Standard
// cleaning charge. $15.75 at Georgia's $215, shown as "about $16" on Home
// ("Most tasks are about $16") and in the Tidy Tasks note on Browse Tidy Pros
// and Tidy Pro profiles. Recheck against real bookings as they grow.
export const TYPICAL_TASK_MINUTES = 12

export function typicalTaskPrice(medianFourHourPrice: number): number {
  return round2((TYPICAL_TASK_MINUTES / BASE_PRICE_DIVISOR_MINUTES) * medianFourHourPrice + CLEANING_TYPE_SURCHARGE.standard)
}

// The typical task price as shown: whole dollars.
export function typicalTaskDollars(medianFourHourPrice: number): number {
  return Math.round(typicalTaskPrice(medianFourHourPrice))
}

export function formatPrice(n: number): string {
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`
}

export type TaskRateNote = { typical: string; stateName: string }

export function taskRateNote(medianFourHourPrice: number, stateName: string): TaskRateNote {
  return { typical: formatPrice(typicalTaskDollars(medianFourHourPrice)), stateName }
}

// ── Standard / Deep Cleaning ─────────────────────────────────────────────────

export type EntireHomePrices = Partial<Record<FullServiceType, number>>

// The Tidy Pro's own entire-home price for each service they've priced.
export function entireHomePrices(rates: FullServiceRates, squareFootage: SquareFootage): EntireHomePrices {
  const prices: EntireHomePrices = {}
  for (const type of FULL_SERVICE_TYPES) {
    const quote = tryPriceFullService(emptySelection(type), rates, squareFootage)
    if (quote) prices[type] = quote.customer_total
  }
  return prices
}

// Adds the Tidy Pro's per-booking extras (Top Tidy Pro, distance), as the Tidy
// Pro list does once per booking.
export function withCleanerExtras(
  prices: EntireHomePrices,
  cleaner: { isTopTidyPro: boolean; distanceMiles: number | null }
): EntireHomePrices {
  const out: EntireHomePrices = {}
  for (const type of FULL_SERVICE_TYPES) {
    const p = prices[type]
    if (p != null) out[type] = round2(servicePriceForCleaner(p, cleaner))
  }
  return out
}

export type PriceItem = { key: string; label: string; price: number; per?: string }

export type ServicePriceList = {
  type: FullServiceType
  entireHome: number
  rooms: PriceItem[]
  addOns: PriceItem[]
}

// One of each room and add-on, priced the way priceFullService prices a line.
export function servicePriceList(
  rates: FullServiceRates,
  type: FullServiceType,
  squareFootage: SquareFootage
): ServicePriceList | null {
  const serviceRates = rates[type]
  const home = tryPriceFullService(emptySelection(type), rates, squareFootage)
  if (!serviceRates || !home) return null
  const m = squareFootageMultiplier(squareFootage)
  return {
    type,
    entireHome: home.customer_total,
    rooms: ROOM_TYPES.map((room) => ({
      key: room.key,
      label: room.label,
      price: customerPriceForTakeHome(round2(serviceRates.baseTakeHome * m * (serviceRates.roomPercents[room.key] / 100))),
    })),
    addOns: addOnsFor(type)
      .filter((a) => rates.addOns[a.key].enabled)
      .map((a) => ({
        key: a.key,
        label: a.label,
        price: customerPriceForTakeHome(rates.addOns[a.key].takeHome),
        per: a.unit,
      })),
  }
}

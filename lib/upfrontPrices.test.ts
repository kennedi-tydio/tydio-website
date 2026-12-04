import { describe, expect, it } from 'vitest'
import { emptySelection } from './fullService'
import { resolveRates } from './fullServiceRates'
import { priceFullService } from './fullServicePricing'
import { calculatePrice, DISTANCE_SURCHARGE_BANDS, TOP_TIDY_PRO_SURCHARGE } from './pricingRules'
import {
  entireHomePrices,
  formatPrice,
  priceSquareFootage,
  servicePriceList,
  taskHourlyRate,
  typicalTaskDollars,
  typicalTaskPrice,
  taskRateNote,
  withCleanerExtras,
} from './upfrontPrices'

const rates = resolveRates({
  standard_base_take_home: 200,
  deep_base_take_home: 320,
  standard_room_percents: { full_bath: 25 },
  deep_room_percents: {},
  add_ons: { inside_oven: { enabled: true, take_home: 40 }, inside_freezer: { enabled: false, take_home: null } },
})
const standardOnly = resolveRates({
  standard_base_take_home: 200,
  deep_base_take_home: null,
  standard_room_percents: {},
  deep_room_percents: {},
  add_ons: {},
})

describe('Tidy Task hourly rate', () => {
  it('is the 4-hour state median ÷ 4', () => {
    expect(taskHourlyRate(212)).toBe(53)
    expect(taskHourlyRate(150.5)).toBe(37.63)
  })

  it('matches what calculatePrice charges for an hour, and a half hour is half of it', () => {
    const task = { normalized_task_name: 'Wipe counters', tier: 'Standard', cleaning_type_surcharge: 0, additional_issue_surcharge: 0 }
    expect(calculatePrice([{ ...task, estimated_minutes: 60 }], 'GA', 212).total_customer_charge).toBe(taskHourlyRate(212))
    expect(calculatePrice([{ ...task, estimated_minutes: 30 }], 'GA', 212).total_customer_charge).toBe(26.5)
  })

  it('builds the note copy from the typical task price', () => {
    expect(taskRateNote(215, 'Georgia')).toEqual({ typical: '$16', stateName: 'Georgia' })
  })

  it('prices a typical task the way calculatePrice prices a 12-minute Standard cleaning task', () => {
    const task = { normalized_task_name: 'Mop floor', tier: 'Quick', estimated_minutes: 12, cleaning_type_surcharge: 5, additional_issue_surcharge: 0 }
    expect(typicalTaskPrice(215)).toBe(15.75)
    expect(calculatePrice([task], 'GA', 215).total_customer_charge).toBe(typicalTaskPrice(215))
    expect(typicalTaskDollars(215)).toBe(16)
  })

  it('formats whole and cent prices', () => {
    expect(formatPrice(250)).toBe('$250')
    expect(formatPrice(37.5)).toBe('$37.50')
  })
})

describe('entire-home prices', () => {
  it('match priceFullService at the same home size', () => {
    const prices = entireHomePrices(rates, '1000_1999')
    expect(prices.standard).toBe(priceFullService(emptySelection('standard'), rates, '1000_1999').customer_total)
    expect(prices.deep).toBe(priceFullService(emptySelection('deep'), rates, '1000_1999').customer_total)
  })

  it('leave out a service the Tidy Pro hasn’t priced', () => {
    expect(entireHomePrices(standardOnly, 'under_1000')).toEqual({ standard: 250 })
  })

  it('add Top Tidy Pro and distance extras like the Tidy Pro list', () => {
    const band = DISTANCE_SURCHARGE_BANDS[1]
    expect(withCleanerExtras({ standard: 250 }, { isTopTidyPro: true, distanceMiles: band.upToMiles })).toEqual({
      standard: 250 + TOP_TIDY_PRO_SURCHARGE + band.surcharge,
    })
  })
})

describe('home size for display', () => {
  it('uses the saved size, or the smallest as a starting price', () => {
    expect(priceSquareFootage('2000_2999')).toEqual({ squareFootage: '2000_2999', isStartingPrice: false })
    expect(priceSquareFootage(null)).toEqual({ squareFootage: 'under_1000', isStartingPrice: true })
  })
})

describe('servicePriceList', () => {
  it('prices one room and one add-on the way a booking would', () => {
    const list = servicePriceList(rates, 'standard', '1000_1999')!
    const bath = priceFullService(
      { ...emptySelection('standard'), scope: 'rooms', rooms: { full_bath: 1 } },
      rates,
      '1000_1999'
    ).customer_total
    expect(list.rooms.find((r) => r.key === 'full_bath')?.price).toBe(bath)
    const oven = priceFullService({ ...emptySelection('standard'), addOns: { inside_oven: 1 } }, rates, '1000_1999')
    expect(list.addOns.find((a) => a.key === 'inside_oven')?.price).toBe(oven.lines.find((l) => l.kind === 'addon')?.customer_price)
  })

  it('lists only add-ons the Tidy Pro offers', () => {
    const keys = servicePriceList(rates, 'standard', 'under_1000')!.addOns.map((a) => a.key)
    expect(keys).toContain('inside_oven')
    expect(keys).not.toContain('inside_freezer')
  })

  it('is null for a service the Tidy Pro hasn’t priced', () => {
    expect(servicePriceList(standardOnly, 'deep', 'under_1000')).toBeNull()
  })
})

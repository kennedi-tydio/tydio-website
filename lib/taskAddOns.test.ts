import { describe, expect, it, vi } from 'vitest'
import {
  addOnKeyForTaskName,
  addOnPricesFromRates,
  addOnTotalFor,
  hasBrokenAddOn,
  offersTaskAddOns,
  taskAddOn,
  taskAddOnDetail,
} from './taskAddOns'
import { resolveAddOns } from './fullServiceRates'
import { AddOnNotOfferedError, isTaskPriceable, priceTaskListForState } from '@/app/dashboard/taskPricing'
import { paidAddOnTotal, priceTasksPart, repriceAddOnLines } from './bookingPricing'
import { CLEANING_TYPE_SURCHARGE, ADDITIONAL_ISSUE_SURCHARGE_PER_ITEM } from './pricingRules'
import type { TidyTask } from '@/app/dashboard/types'

vi.mock('@/lib/aiTaskEstimate', () => ({ estimateTaskDuration: vi.fn() }))

function task(overrides: Partial<TidyTask> = {}): TidyTask {
  return { id: 't1', name: 'Clean inside the fridge', notes: '', room: 'Kitchen', dirtLevel: 'standard', unusual: [], completed: true, ...overrides }
}

// Tydio's defaults: the customer pays the catalog price.
const DEFAULT_PRICES = addOnPricesFromRates(resolveAddOns(null))

describe('addOnKeyForTaskName', () => {
  it.each([
    ['Clean inside the fridge', 'inside_fridge'],
    ['Clean out refrigerator', 'inside_fridge'],
    ['Defrost and wipe the freezer', 'inside_freezer'],
    ['Clean the oven', 'inside_oven'],
    ['Wipe inside the cabinets', 'inside_cabinets'],
    ['Clean out the drawers', 'inside_drawers'],
    ['Clean interior windows', 'interior_windows'],
    ['Wash windows', 'interior_windows'],
    ['Clean window tracks', 'window_tracks'],
    ['Dust the window blinds', 'detailed_blinds'],
    ['Change bed sheets', 'change_linens'],
    ['Wash dishes', 'wash_dishes'],
    ['Load the dishwasher', 'wash_dishes'],
    ['Remove dog hair from couch', 'heavy_pet_hair'],
    ['Wipe baseboards', 'detailed_baseboards'],
    ['Dust ceiling fan', 'detailed_ceiling_fan'],
    ['Wipe down doors and door frames', 'detailed_doors'],
    ['Spot clean scuffs on walls', 'wall_spot_cleaning'],
  ])('"%s" is %s', (name, key) => {
    expect(addOnKeyForTaskName(name)).toBe(key)
  })

  it.each([
    'Wipe the outside of the fridge',
    'Wipe the microwave oven',
    'Wipe cabinet fronts',
    'Wipe window sills',
    'Scrub shower walls',
    'Clean the shower door',
    'Wipe doorknobs',
    'Make the bed',
    'Scrub the toilet',
    'Wipe counters',
  ])('"%s" is not an add-on', (name) => {
    expect(addOnKeyForTaskName(name)).toBeNull()
  })
})

describe('taskAddOn', () => {
  it('counts only while the stored add-on matches the name', () => {
    expect(taskAddOn(task({ addOn: { key: 'inside_fridge', quantity: 2 } }))?.quantity).toBe(2)
    // Renamed to something else, or tagged as a cheaper add-on than it is.
    const mismatched = task({ name: 'Clean inside the fridge', addOn: { key: 'inside_drawers', quantity: 1 } })
    expect(taskAddOn(mismatched)).toBeNull()
    expect(hasBrokenAddOn(mismatched)).toBe(true)
    expect(isTaskPriceable(mismatched)).toBe(false)
  })

  it('rejects counts outside 1 to the add-onâ€™s limit', () => {
    expect(taskAddOn(task({ addOn: { key: 'inside_fridge', quantity: 0 } }))).toBeNull()
    expect(taskAddOn(task({ addOn: { key: 'inside_fridge', quantity: 4 } }))).toBeNull()
    expect(taskAddOn(task({ addOn: { key: 'inside_fridge', quantity: 1.5 } }))).toBeNull()
  })

  it('is priceable with no estimate, and shows its count', () => {
    const t = task({ name: 'Clean interior windows', addOn: { key: 'interior_windows', quantity: 12 } })
    expect(isTaskPriceable(t)).toBe(true)
    expect(taskAddOnDetail(t)).toBe('12 windows')
  })
})

describe('pricing add-on tasks', () => {
  const fridge = task({ addOn: { key: 'inside_fridge', quantity: 2 }, dirtLevel: 'heavy', unusual: ['Strong odor'] })

  it('is pending (0 for the add-on) before a Tidy Pro is picked, surcharges still on', () => {
    const b = priceTaskListForState([fridge], 'GA', 215, 'under_1000')
    expect(b.task_list[0].add_on).toEqual({ key: 'inside_fridge', quantity: 2, unit_price: null })
    expect(b.task_list[0].flat_price).toBe(0)
    expect(b.total_customer_charge).toBe(CLEANING_TYPE_SURCHARGE.heavy + ADDITIONAL_ISSUE_SURCHARGE_PER_ITEM)
  })

  it('charges the Tidy Proâ€™s price Ã— count plus mess level and additional issues', () => {
    const prices = { ...DEFAULT_PRICES, inside_fridge: 50 }
    const b = priceTasksPart([fridge], 'GA', 215, 'under_1000', prices)
    expect(b.task_list[0].flat_price).toBe(100)
    expect(b.total_customer_charge).toBe(100 + CLEANING_TYPE_SURCHARGE.heavy + ADDITIONAL_ISSUE_SURCHARGE_PER_ITEM)
    expect(b.cleaner_payout).toBe(Math.round(b.total_customer_charge * 0.8 * 100) / 100)
    expect(paidAddOnTotal(b)).toBe(100)
  })

  it('is never scaled by home size, and times the visit by the add-onâ€™s minutes', () => {
    const small = priceTasksPart([fridge], 'GA', 215, 'under_1000', DEFAULT_PRICES)
    const big = priceTasksPart([fridge], 'GA', 215, '3000_plus', DEFAULT_PRICES)
    expect(big.total_customer_charge).toBe(small.total_customer_charge)
    expect(small.total_task_minutes).toBe(60)
  })

  it('throws when the Tidy Pro has switched the add-on off', () => {
    const { inside_fridge: _off, ...prices } = DEFAULT_PRICES
    void _off
    expect(offersTaskAddOns([fridge], prices)).toBe(false)
    expect(() => priceTasksPart([fridge], 'GA', 215, 'under_1000', prices)).toThrow(AddOnNotOfferedError)
  })

  it('adds up a list and re-prices a booking for another Tidy Pro', () => {
    const windows = task({ id: 't2', name: 'Clean interior windows', addOn: { key: 'interior_windows', quantity: 10 } })
    const prices = { ...DEFAULT_PRICES, inside_fridge: 40, interior_windows: 8 }
    expect(addOnTotalFor([fridge, windows], prices)).toBe(160)

    const booked = priceTasksPart([fridge, windows], 'GA', 215, 'under_1000', prices)
    const other = repriceAddOnLines(booked, { ...prices, interior_windows: 10 })!
    expect(other.total_customer_charge).toBe(booked.total_customer_charge + 20)
    expect(other.task_list[1].add_on?.unit_price).toBe(10)
    expect(repriceAddOnLines(booked, { inside_fridge: 40 })).toBeNull()
  })
})

import { describe, it, expect, beforeAll, vi } from 'vitest'
import Stripe from 'stripe'
import fs from 'node:fs'
import { admin, assertTestMode, readState, LOG_FILE, TEST_LAT, TEST_LNG, type TestState } from './shared'

// Asking another Tidy Pro, price differences, and expiring requests, against Stripe TEST
// mode and the shared database. Only "who's available" is stubbed: the test Tidy Pros are
// kept out of search on purpose, so the real matcher would never offer them. Everything
// that charges or refunds runs for real.
//   npx vitest run --config scripts/stripe-test-mode/vitest.config.ts scripts/stripe-test-mode/askAnother.e2e.ts
// Then run cleanup.e2e.ts.

let available: string[] = []
vi.mock('@/lib/cleanerMatching', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/cleanerMatching')>()
  return {
    ...actual,
    findAvailableCleaners: async () =>
      available.map((id) => ({ id, name: 'Stripe Test Pro', photoUrl: null, rating: 5, reviewCount: 0, isVerified: true, isTopTidyPro: false, distanceMiles: 0 })),
  }
})

import { stripe } from '@/lib/stripe'
import { getOrCreateStripeCustomerId } from '@/lib/stripe/customer'
import { placeBooking } from '@/lib/placeBooking'
import { cancelOtherRequests, refundBookingTotal, NO_REPLACEMENT_REASON } from '@/lib/bookingRequestGroups'
import { askAnotherTidyPro, askAnotherState, loadAskAnotherBooking } from '@/lib/askAnotherTidyPro'
import { chargeDifference } from '@/lib/replacementChain'
import { expireRequestForTidyPro, declineRequestForTidyPro } from '@/lib/tidyProCancellation'
import { upchargeCustomerCharge } from '@/lib/bookingUpcharges'
import { stripePercentageForCardCountry } from '@/lib/pricingRules'
import type { TidyTask } from '@/app/dashboard/types'

const TZ = 'America/New_York'
let s: TestState
const db = admin()
let visa: string
let homeAddressId: string
let day = 40

const task = (id: string): TidyTask =>
  ({ id, name: 'Wipe down bathroom sink', room: 'Bathroom', notes: '', dirtLevel: 'standard', unusual: [], completed: true, tier: 'Standard' }) as TidyTask

function dateInDays(days: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + days * 86_400_000))
}

async function addCard(token: string): Promise<string> {
  const customer = await getOrCreateStripeCustomerId(s.customerId)
  const pm = await stripe.paymentMethods.attach(token, { customer })
  const { data, error } = await db
    .from('payment_methods')
    .insert({ user_id: s.customerId, stripe_payment_method_id: pm.id, card_brand: pm.card!.brand, card_last4: pm.card!.last4, card_exp_month: pm.card!.exp_month, card_exp_year: pm.card!.exp_year })
    .select('id')
    .single()
  if (error) throw error
  return data!.id
}

async function ensureTestHome(): Promise<string> {
  const address = {
    user_id: s.customerId,
    label: 'Stripe Test Home',
    street_address: '1 Test Rd',
    city: 'Thomasville',
    state: 'GA',
    zip_code: '31792',
    latitude: TEST_LAT,
    longitude: TEST_LNG,
    is_default: true,
    square_footage: '1000_1999',
  }
  const { data: existing } = await db.from('user_addresses').select('id').eq('user_id', s.customerId).eq('label', address.label).maybeSingle()
  if (existing) return existing.id
  const { data, error } = await db.from('user_addresses').insert(address).select('id').single()
  if (error) throw error
  return data!.id
}

async function book() {
  available = [s.proId]
  const result = await placeBooking(db, {
    customerId: s.customerId,
    tidyProId: s.proId,
    date: dateInDays(day++),
    time: '10:00',
    timeZone: TZ,
    location: { type: 'address', addressId: homeAddressId, label: 'Stripe Test Home', line: '1 Test Rd, Thomasville, GA', latitude: TEST_LAT, longitude: TEST_LNG },
    taskList: [task('t1')],
    notes: null,
    entryInstructions: null,
    suppliesProvided: true,
    paymentMethodId: visa,
  })
  if ('error' in result) throw new Error('placeBooking: ' + result.error)
  const { data: booking } = await db.from('bookings').select('*').eq('id', result.bookingId).single()
  return booking!
}

async function charge(paymentIntentId: string) {
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge.balance_transaction'] })
  const ch = pi.latest_charge as Stripe.Charge
  const bt = ch.balance_transaction as Stripe.BalanceTransaction | null
  return { received: pi.amount_received, refunded: ch.amount_refunded, fee: bt?.fee ?? null }
}

// The Tidy Pro accepting, through the same database function as the Accept button.
async function acceptAs(bookingId: string, tidyProId: string) {
  const { data: outcome, error } = await db.rpc('accept_booking_request', { p_booking_id: bookingId, p_tidy_pro_id: tidyProId })
  if (error) throw error
  expect(outcome).toBe('accepted')
  const { data: row } = await db.from('bookings').select('request_group_id').eq('id', bookingId).single()
  if (row!.request_group_id) await cancelOtherRequests(db, row!.request_group_id, bookingId)
}

// A second request for pro2 in the booking's group, at its own price, as askAnotherTidyPro
// makes for a Standard / Deep Cleaning (whose pricing needs Tidy Pro rates the test
// accounts don't have). The money moves through the same functions it uses.
async function groupWithSecondRequest(booking: Record<string, any>, chargedPrice: number) {
  const { data: group } = await db
    .from('booking_request_groups')
    .insert({ user_id: s.customerId, primary_booking_id: booking.id, stripe_payment_intent_id: booking.stripe_payment_intent_id, amount_cents: Math.round(Number(booking.total_customer_charge) * 100) })
    .select('id')
    .single()
  await db.from('bookings').update({ request_group_id: group!.id }).eq('id', booking.id)
  const { id: _i, created_at: _c, updated_at: _u, ...rest } = booking
  const { data: second } = await db
    .from('bookings')
    .insert({ ...rest, tidy_pro_id: s.pro2Id, tidy_pro_name: 'Stripe Test Pro Two', request_group_id: group!.id, charged_price: chargedPrice } as never)
    .select('id')
    .single()
  return { groupId: group!.id, secondId: second!.id }
}

const log = (label: string, data: unknown) => fs.appendFileSync(LOG_FILE, `[askAnother ${label}] ${JSON.stringify(data)}\n`)

describe('Stripe test mode: asking another Tidy Pro, price differences, expiring requests', () => {
  beforeAll(async () => {
    assertTestMode()
    s = readState()
    homeAddressId = await ensureTestHome()
    visa = await addCard('pm_card_visa')
  })

  it('A. asking another Tidy Pro on a task booking: same price, no new charge; the second accepting withdraws the first', async () => {
    const booking = await book()
    const pi = booking.stripe_payment_intent_id
    const before = await charge(pi)

    available = [s.proId, s.pro2Id]
    const loaded = await loadAskAnotherBooking(db, booking.id, s.customerId)
    expect(await askAnotherState(db, loaded!)).toBe(true)
    const result = await askAnotherTidyPro(db, { customerId: s.customerId, bookingId: booking.id, tidyProId: s.pro2Id, expectedDifferenceCents: 0 })
    expect(result).toEqual({ success: true })

    const { data: rows } = await db.from('bookings').select('id, tidy_pro_id, status, request_group_id, total_customer_charge, cleaner_pay').eq('stripe_payment_intent_id', pi)
    expect(rows).toHaveLength(2)
    const second = rows!.find((r) => r.tidy_pro_id === s.pro2Id)!
    expect(second.status).toBe('pending')
    expect(second.request_group_id).toBeTruthy()
    expect(rows!.every((r) => r.request_group_id === second.request_group_id)).toBe(true)
    expect(Number(second.total_customer_charge)).toBe(Number(booking.total_customer_charge))
    expect(Number(second.cleaner_pay)).toBe(Number(booking.cleaner_pay))

    // Can't ask the same Tidy Pro twice.
    const again = await askAnotherTidyPro(db, { customerId: s.customerId, bookingId: booking.id, tidyProId: s.pro2Id, expectedDifferenceCents: 0 })
    expect(again).toMatchObject({ error: expect.stringContaining('no longer available') })

    await acceptAs(second.id, s.pro2Id)
    const { data: first } = await db.from('bookings').select('status, cancelled_reason').eq('id', booking.id).single()
    expect(first).toEqual({ status: 'cancelled', cancelled_reason: 'filled_by_other' })
    const after = await charge(pi)
    log('A', { before, after })
    expect(after.received).toBe(before.received)
    expect(after.refunded).toBe(0)
  })

  it('B. higher price: the difference is charged first, and refunded in full when the first Tidy Pro accepts instead', async () => {
    const booking = await book()
    const higher = Number(booking.charged_price) + 20
    const { secondId } = await groupWithSecondRequest(booking, higher)
    const { data: pm } = await db.from('payment_methods').select('stripe_payment_method_id').eq('id', visa).single()
    const difference = 20
    const extraCharge = upchargeCustomerCharge(difference, stripePercentageForCardCountry('US'))
    const charged = await chargeDifference(db, s.customerId, secondId, pm!.stripe_payment_method_id, { difference, extraCharge }, `ask-another-${secondId}`)
    expect(charged).toEqual({ success: true })
    const { data: upcharge } = await db.from('booking_upcharges').select('stripe_payment_intent_id, status, customer_charge').eq('booking_id', secondId).single()
    const paid = await charge(upcharge!.stripe_payment_intent_id!)
    expect(paid.received).toBe(Math.round(extraCharge * 100))

    await acceptAs(booking.id, s.proId)
    const refunded = await charge(upcharge!.stripe_payment_intent_id!)
    const { data: after } = await db.from('booking_upcharges').select('status').eq('booking_id', secondId).single()
    const main = await charge(booking.stripe_payment_intent_id)
    log('B', { paid, refunded, main })
    expect(refunded.refunded).toBe(refunded.received) // in full, card fee included
    expect(after!.status).toBe('refunded')
    expect(main.refunded).toBe(0) // the booking's own payment is untouched
  })

  it('C. higher price: the difference is refunded in full when that Tidy Pro declines', async () => {
    const booking = await book()
    const { secondId } = await groupWithSecondRequest(booking, Number(booking.charged_price) + 15)
    const { data: pm } = await db.from('payment_methods').select('stripe_payment_method_id').eq('id', visa).single()
    const extraCharge = upchargeCustomerCharge(15, stripePercentageForCardCountry('US'))
    expect(await chargeDifference(db, s.customerId, secondId, pm!.stripe_payment_method_id, { difference: 15, extraCharge }, `ask-another-${secondId}`)).toEqual({ success: true })
    const { data: upcharge } = await db.from('booking_upcharges').select('stripe_payment_intent_id').eq('booking_id', secondId).single()

    available = [s.proId, s.pro2Id]
    expect(await declineRequestForTidyPro(db, { bookingId: secondId, tidyProId: s.pro2Id })).toEqual({ success: true })
    const refunded = await charge(upcharge!.stripe_payment_intent_id!)
    const { data: first } = await db.from('bookings').select('status').eq('id', booking.id).single()
    log('C', { refunded })
    expect(refunded.refunded).toBe(refunded.received)
    expect(first!.status).toBe('pending') // the first request is still open
  })

  it('D. lower price: nothing moves until they accept, then the difference comes back, and a later cancel refunds the rest minus fees', async () => {
    const booking = await book()
    const paidPrice = Number(booking.charged_price)
    const lower = Math.round((paidPrice - 3.25) * 100) / 100
    const { secondId } = await groupWithSecondRequest(booking, lower)
    const pi = booking.stripe_payment_intent_id
    expect((await charge(pi)).refunded).toBe(0)

    await acceptAs(secondId, s.pro2Id)
    const afterAccept = await charge(pi)
    const refunds = await stripe.refunds.list({ payment_intent: pi })
    log('D accept', { paidPrice, lower, afterAccept, refunds: refunds.data.map((r) => ({ amount: r.amount, meta: r.metadata })) })
    expect(afterAccept.refunded).toBe(325)
    expect(refunds.data[0].metadata?.tydio_refund).toBe('replacement_difference')

    // The customer then cancels: they get back what's left, minus the booking fees.
    const { data: accepted } = await db.from('bookings').select('id, stripe_payment_intent_id').eq('id', secondId).single()
    await refundBookingTotal(db, accepted!, 'minus_fee')
    const final = await charge(pi)
    const intent = await stripe.paymentIntents.retrieve(pi)
    const trustFeeCents = Math.round(Number(intent.metadata?.trust_support_fee ?? 0) * 100)
    log('D cancel', { final, trustFeeCents })
    expect(final.refunded).toBe(final.received - (final.fee ?? 0) - trustFeeCents)
  })

  it('E. a request that runs out of time with someone else available: the customer can choose a replacement', async () => {
    const booking = await book()
    available = [s.proId, s.pro2Id]
    expect(await expireRequestForTidyPro(db, { bookingId: booking.id, tidyProId: s.proId })).toEqual({ success: true })
    const { data: row } = await db.from('bookings').select('status, decision_status, cancelled_reason, stripe_refund_id').eq('id', booking.id).single()
    log('E', row)
    expect(row).toEqual({ status: 'declined', decision_status: 'expired', cancelled_reason: 'response_expired', stripe_refund_id: null })
    expect((await charge(booking.stripe_payment_intent_id)).refunded).toBe(0)
  })

  it('F. a request that runs out of time with nobody else available: canceled and refunded minus the booking fees', async () => {
    const booking = await book()
    available = [s.proId] // only the Tidy Pro who let it expire
    expect(await expireRequestForTidyPro(db, { bookingId: booking.id, tidyProId: s.proId })).toEqual({ success: true })
    const { data: row } = await db.from('bookings').select('status, decision_status, cancelled_reason, stripe_refund_id').eq('id', booking.id).single()
    const c = await charge(booking.stripe_payment_intent_id)
    const intent = await stripe.paymentIntents.retrieve(booking.stripe_payment_intent_id)
    const trustFeeCents = Math.round(Number(intent.metadata?.trust_support_fee ?? 0) * 100)
    log('F', { row, c, trustFeeCents })
    expect(row!.status).toBe('cancelled')
    expect(row!.decision_status).toBe('expired') // still kept out of their acceptance rate
    expect(row!.cancelled_reason).toBe(NO_REPLACEMENT_REASON)
    expect(row!.stripe_refund_id).toBeTruthy()
    expect(c.refunded).toBe(c.received - (c.fee ?? 0) - trustFeeCents)
  })
})

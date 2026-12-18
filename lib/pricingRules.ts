import type { SquareFootage } from './squareFootage'

// v11: bookings can include Standard / Deep Cleaning priced by the Tidy Pro
// (lib/bookingPricing.ts). Tidy Task prices are unchanged from v10.
export const PRICING_VERSION = 'v11-full-service'

export const CLEANER_PAYOUT_RATE = 0.80
export const PLATFORM_FEE_RATE = 0.20

// No service fee in MVP v1
// Tips pass 100% to cleaner on top of 80% payout

// Stripe's standard US card processing rate — passed through to the
// customer rather than absorbed by the platform or the cleaner, on both the
// booking charge and tip charges. Measured against real test charges rather
// than assumed; re-verify against Dashboard > Settings > Pricing if this
// account ever moves to a negotiated rate.
export const STRIPE_PERCENTAGE_FEE = 0.029
export const STRIPE_FIXED_FEE = 0.30
// What Stripe charges for a card issued outside the US (measured the same way).
export const STRIPE_INTERNATIONAL_PERCENTAGE_FEE = 0.044

// An unknown country gets the standard rate.
export function stripePercentageForCardCountry(country: string | null | undefined): number {
  return country && country !== 'US' ? STRIPE_INTERNATIONAL_PERCENTAGE_FEE : STRIPE_PERCENTAGE_FEE
}

// Grosses up `netAmount` so that, after Stripe deducts its processing fee
// from the resulting charge, the platform/cleaner still nets exactly
// `netAmount` — i.e. solves `charge - (charge * rate + fixed) = netAmount`
// for `charge`. Used for both the booking total and tip charges so neither
// the platform's margin nor the cleaner's payout/tip is diminished by card
// processing costs.
export function grossUpForStripeFee(netAmount: number, percentage: number = STRIPE_PERCENTAGE_FEE): number {
  return Math.round(((netAmount + STRIPE_FIXED_FEE) / (1 - percentage)) * 100) / 100
}

// A flat Trust & Support fee Tydio adds once to every booking payment (a new booking,
// an approved quote, each recurring visit). Tips, upcharges, added tasks and
// replacement-price differences don't carry it. Shown with Stripe's fee as one line,
// "Booking fees" (app/components/BookingFeesRow), and nonrefundable along with it: a "minus the fee"
// refund keeps both. Bookings record it in pricing_breakdown.trust_support_fee and on
// the PaymentIntent's metadata, so bookings paid before it existed are handled as before.
export const TRUST_SUPPORT_FEE = 1.99

// What the customer's card is charged for a booking: its price plus the Trust & Support
// fee, grossed up for Stripe's fee so Tydio nets the full $1.99.
export function bookingChargeTotal(servicePrice: number, percentage: number = STRIPE_PERCENTAGE_FEE): number {
  return grossUpForStripeFee(servicePrice + TRUST_SUPPORT_FEE, percentage)
}

// The Trust & Support fee a booking was charged, from its pricing_breakdown: 0 for
// bookings paid before the fee existed.
export function trustSupportFeeOf(breakdown: unknown): number {
  const fee = (breakdown as { trust_support_fee?: unknown } | null)?.trust_support_fee
  return typeof fee === 'number' && Number.isFinite(fee) ? fee : 0
}

// The inverse of grossUpForStripeFee: what a charge was before Stripe's fee
// was added on top. Can be a cent off the original, so callers showing both
// halves should derive the fee as `charge - net` to keep the sum exact.
export function netOfStripeFee(charge: number, percentage: number = STRIPE_PERCENTAGE_FEE): number {
  return Math.max(0, Math.round((charge * (1 - percentage) - STRIPE_FIXED_FEE) * 100) / 100)
}

export const TIER_ORDER =['Tiny', 'Quick', 'Standard', 'Heavy'] as const
export type Tier = (typeof TIER_ORDER)[number]

// Cosmetic display minutes for line items that don't come from an AI
// estimate (dishwashing/laundry have fixed tiers, not estimated ones).
export const TIER_MINUTE_MIDPOINTS: Record<Tier, number> = {
  Tiny: 7,
  Quick: 12,
  Standard: 20,
  Heavy: 27,
}

// Maps an AI-estimated task duration to a price tier. Boundaries match the
// tier table above (Tiny 5-10, Quick 10-15, Standard 15-25, Heavy 25-30).
// Anything under 5 minutes (but not negative) clamps to Tiny; 30+ minutes or
// a negative/missing estimate is invalid (must be rejected, or split into
// smaller tasks) and returns null. Negative input is what callers pass to
// mean "the AI never produced an estimate for this task" — it must not
// silently resolve to Tiny, or an unestimated task gets priced as if it were
// a confident 7-minute estimate instead of being flagged as unpriceable.
export function tierFromEstimatedMinutes(minutes: number): Tier | null {
  if (minutes < 0) return null
  if (minutes < 10) return 'Tiny'
  if (minutes < 15) return 'Quick'
  if (minutes < 25) return 'Standard'
  if (minutes < 30) return 'Heavy'
  return null
}

// Denominator for the base-price ratio: a 4-hour (240 minute) full clean is
// priced at exactly the admin-configured state median.
export const BASE_PRICE_DIVISOR_MINUTES = 240

// Per-task cleaning-type surcharge, keyed by that task's dirt level. Only
// Light touch-ups carry no surcharge; Standard is +$5 and Heavy (deep
// cleaning) is +$10.
export const CLEANING_TYPE_SURCHARGE: Record<'light' | 'standard' | 'heavy', number> = {
  light: 0,
  standard: 5,
  heavy: 10,
}

// Flat surcharge added per selected "additional issue" (pet mess, mold,
// hard water stains, etc.) on a task.
export const ADDITIONAL_ISSUE_SURCHARGE_PER_ITEM = 10

// Added per cleaner (not per booking) when that cleaner is a Top Tidy Pro —
// applied downstream of calculatePrice, once cleaner search results are
// known, not inside this module.
export const TOP_TIDY_PRO_SURCHARGE = 5

// Added per cleaner by how far they are from the job — applied the same way
// as the Top Tidy Pro surcharge, downstream of calculatePrice. Each band
// covers distances over the previous band's limit up to and including its
// own; 5 miles or closer is free.
export const DISTANCE_SURCHARGE_BANDS: { upToMiles: number; surcharge: number }[] = [
  { upToMiles: 5, surcharge: 0 },
  { upToMiles: 10, surcharge: 5 },
  { upToMiles: 15, surcharge: 10 },
  { upToMiles: 20, surcharge: 15 },
  { upToMiles: 25, surcharge: 20 },
  { upToMiles: 30, surcharge: 30 },
]

// Unknown distance (no coordinates) adds nothing. Past the last band, the
// top surcharge applies.
export function distanceSurcharge(distanceMiles: number | null | undefined): number {
  if (distanceMiles == null || !Number.isFinite(distanceMiles)) return 0
  const band = DISTANCE_SURCHARGE_BANDS.find((b) => distanceMiles <= b.upToMiles)
  return band ? band.surcharge : DISTANCE_SURCHARGE_BANDS[DISTANCE_SURCHARGE_BANDS.length - 1].surcharge
}

// Scales the whole task price (base + cleaning-type + additional-issue
// surcharges) by the size of the home being cleaned. Per-cleaner surcharges
// and the card fee are added on afterwards and aren't scaled.
export const SQUARE_FOOTAGE_MULTIPLIER: Record<SquareFootage, number> = {
  under_1000: 1.0,
  '1000_1999': 1.1,
  '2000_2999': 1.2,
  '3000_plus': 1.3,
}

// Unknown size (current-location bookings, or an address saved before square
// footage was required) prices at the base rate.
export function squareFootageMultiplier(squareFootage: SquareFootage | null | undefined): number {
  return squareFootage ? SQUARE_FOOTAGE_MULTIPLIER[squareFootage] : 1
}

export interface ValidatedTask {
  normalized_task_name: string
  tier: string
  estimated_minutes: number
  // False for tasks whose tier is fixed by task type (dishwashing, laundry)
  // rather than an actual AI time estimate — `estimated_minutes` on those is
  // just the tier's midpoint, not a real duration, so it shouldn't be shown
  // to the customer as one.
  has_estimated_duration?: boolean
  cleaning_type_surcharge: number
  additional_issue_surcharge: number
  // A fixed dollar price (e.g. ironing at $5 an item). When set, the task's
  // minutes still count toward the booking's length but not its base price,
  // and this amount is never scaled by home size.
  flat_price?: number
  // True only for tasks whose effort grows with the size of the home: Entire
  // home tasks and floor sweeping/mopping. Defaults to false, so every other
  // task is priced without the square footage multiplier.
  scales_with_home_size?: boolean
  // True for Entire home tasks: a bigger home takes longer, so the task's
  // time on site is also scaled by the square footage multiplier (see
  // visitMinutes). `estimated_minutes` stays the unscaled base.
  scales_time_with_home_size?: boolean
  // Minutes charged at the state rate, when not all of estimated_minutes is: a
  // household task done while laundry runs is covered by the laundry's time (see
  // buildValidatedTaskPool), so only what runs past it is charged. The home-size
  // multiplier and the surcharges still apply to the task in full.
  priced_minutes?: number
  // One of the Standard / Deep Cleaning add-ons, as a Tidy Task (lib/taskAddOns).
  // flat_price is the Tidy Pro's add-on price × quantity; unit_price is null
  // (and flat_price 0) until a Tidy Pro is picked: the price is pending.
  add_on?: TaskAddOnLine
  unusual_notes?: string
}

export type TaskAddOnLine = { key: string; quantity: number; unit_price: number | null }

// A task's time on site at this home: its base minutes, scaled by the square
// footage multiplier for tasks whose time grows with the size of the home.
export function visitMinutes(
  task: Pick<ValidatedTask, 'estimated_minutes' | 'scales_time_with_home_size'>,
  squareFootage: SquareFootage | null | undefined
): number {
  if (task.scales_time_with_home_size !== true) return task.estimated_minutes
  return Math.round(task.estimated_minutes * squareFootageMultiplier(squareFootage))
}

export interface TaskLineItem {
  name: string
  tier: string
  estimated_minutes: number
  has_estimated_duration: boolean
  cleaning_type_surcharge: number
  additional_issue_surcharge: number
  flat_price?: number
  scales_with_home_size?: boolean
  // Set when only part of the task's time is charged (see ValidatedTask).
  priced_minutes?: number
  add_on?: TaskAddOnLine
  unusual_notes?: string
}

export interface PricingBreakdown {
  pricing_version: string
  state: string
  median_four_hour_price: number
  total_task_minutes: number
  base_price: number
  cleaning_type_surcharge: number
  additional_issue_surcharge: number
  square_footage: SquareFootage | null
  square_footage_multiplier: number
  // What the multiplier added on top of the three amounts above (it applies
  // only to tasks that scale with home size).
  square_footage_adjustment: number
  // Fixed-price tasks (see ValidatedTask.flat_price), never scaled.
  flat_price_total: number
  // base_price + cleaning_type_surcharge + additional_issue_surcharge
  // + square_footage_adjustment + flat_price_total. Does NOT include the Top Tidy Pro surcharge — that's per-cleaner and
  // applied by the caller once cleaner search results are known.
  total_customer_charge: number
  cleaner_payout: number
  platform_fee: number
  task_list: TaskLineItem[]
  calculated_at: string
  // Set only on bookings with Standard / Deep Cleaning (lib/bookingPricing.ts).
  // total_customer_charge then covers both parts: task_subtotal (the Tidy
  // Tasks, priced as above) + full_service_customer_total (the Tidy Pro's
  // rates, see lib/fullServicePricing.ts).
  task_subtotal?: number
  full_service_type?: 'standard' | 'deep'
  full_service_customer_total?: number
  full_service_take_home_total?: number
  // Set when the booking is paid with the Trust & Support fee (TRUST_SUPPORT_FEE). Not
  // part of total_customer_charge here; it's added with Stripe's fee at checkout.
  trust_support_fee?: number
}

// Structured pricing context an AI service may be given to estimate/validate
// task durations. The AI may populate totalTaskMinutes; it must never
// determine or override medianFourHourBookingPrice — that value always comes
// from the administrator-configured state_pricing record in the database.
export interface AIPricingContext {
  serviceState: string
  totalTaskMinutes: number
  medianFourHourBookingPrice: number
  cleaningType: 'standard' | 'deep'
  additionalIssues: string[]
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

// Prices a booking directly off the administrator-configured state median for
// a 4-hour clean, scaled by total task effort, plus flat per-task surcharges
// for cleaning type (dirt level) and additional issues, all scaled by the
// home's square footage multiplier. This is the sole,
// backend-only price computation — it never accepts a total from the
// frontend or an AI response, only the raw task list and the DB-sourced
// median price.
export function calculatePrice(
  tasks: ValidatedTask[],
  state: string,
  medianFourHourPrice: number,
  squareFootage: SquareFootage | null = null
): PricingBreakdown {
  if (tasks.length === 0) {
    throw new Error('At least one task is required')
  }

  // Line items are priced from their base minutes; the square footage
  // multiplier below covers the extra time a bigger home takes. Their
  // estimated_minutes are then set to the time on site (visitMinutes).
  const taskLineItems: TaskLineItem[] = tasks.map((task) => ({
    name: task.normalized_task_name,
    tier: task.tier,
    estimated_minutes: task.estimated_minutes,
    has_estimated_duration: task.has_estimated_duration ?? true,
    cleaning_type_surcharge: task.cleaning_type_surcharge,
    additional_issue_surcharge: task.additional_issue_surcharge,
    ...(task.flat_price != null ? { flat_price: task.flat_price } : {}),
    ...(task.scales_with_home_size === true ? { scales_with_home_size: true } : {}),
    ...(task.priced_minutes != null ? { priced_minutes: task.priced_minutes } : {}),
    ...(task.add_on ? { add_on: task.add_on } : {}),
    unusual_notes: task.unusual_notes,
  }))

  // Every task's minutes make up the booking's length; only tasks without a
  // fixed price are charged by the minute. ownMinutePrice is what the task's
  // whole time is worth; minutePrice is what's charged for it, less any time
  // covered by laundry (priced_minutes).
  const ownMinutePrice = (t: TaskLineItem) =>
    t.flat_price != null ? 0 : (t.estimated_minutes / BASE_PRICE_DIVISOR_MINUTES) * medianFourHourPrice
  const minutePrice = (t: TaskLineItem) =>
    t.flat_price != null ? 0 : ((t.priced_minutes ?? t.estimated_minutes) / BASE_PRICE_DIVISOR_MINUTES) * medianFourHourPrice
  const scales = (t: TaskLineItem) => t.flat_price == null && t.scales_with_home_size === true
  const subtotal = (t: TaskLineItem) => minutePrice(t) + t.cleaning_type_surcharge + t.additional_issue_surcharge
  // The multiplier is worked out on the task's whole time, covered or not.
  const ownSubtotal = (t: TaskLineItem) => ownMinutePrice(t) + t.cleaning_type_surcharge + t.additional_issue_surcharge

  const onSiteMinutes = tasks.map((task) => visitMinutes(task, squareFootage))
  const totalTaskMinutes = onSiteMinutes.reduce((sum, m) => sum + m, 0)
  const cleaningTypeSurcharge = taskLineItems.reduce((sum, t) => sum + t.cleaning_type_surcharge, 0)
  const additionalIssueSurcharge = taskLineItems.reduce((sum, t) => sum + t.additional_issue_surcharge, 0)
  const flatPriceTotal = round2(taskLineItems.reduce((sum, t) => sum + (t.flat_price ?? 0), 0))
  const basePrice = taskLineItems.reduce((sum, t) => sum + minutePrice(t), 0)

  const multiplier = squareFootageMultiplier(squareFootage)
  const scaledSubtotal = taskLineItems.reduce((sum, t) => sum + (scales(t) ? ownSubtotal(t) : 0), 0)
  const unscaledSubtotal = taskLineItems.reduce((sum, t) => sum + (scales(t) ? 0 : subtotal(t)), 0)
  const scaledCharge = round2(scaledSubtotal * multiplier)
  const squareFootageAdjustment = round2(scaledCharge - scaledSubtotal)
  // A scaling task's time covered by laundry isn't charged again; its share of
  // the multiplier (in squareFootageAdjustment) still is.
  const coveredScaledTime = taskLineItems.reduce((sum, t) => sum + (scales(t) ? ownMinutePrice(t) - minutePrice(t) : 0), 0)
  const totalCustomerCharge = round2(scaledCharge - coveredScaledTime + unscaledSubtotal + flatPriceTotal)

  const cleanerPayout = round2(totalCustomerCharge * CLEANER_PAYOUT_RATE)
  const platformFee = round2(totalCustomerCharge * PLATFORM_FEE_RATE)

  return {
    pricing_version: PRICING_VERSION,
    state,
    median_four_hour_price: medianFourHourPrice,
    total_task_minutes: totalTaskMinutes,
    base_price: round2(basePrice),
    cleaning_type_surcharge: cleaningTypeSurcharge,
    additional_issue_surcharge: additionalIssueSurcharge,
    square_footage: squareFootage,
    square_footage_multiplier: multiplier,
    square_footage_adjustment: squareFootageAdjustment,
    flat_price_total: flatPriceTotal,
    total_customer_charge: totalCustomerCharge,
    cleaner_payout: cleanerPayout,
    platform_fee: platformFee,
    task_list: taskLineItems.map((t, i) => ({ ...t, estimated_minutes: onSiteMinutes[i] })),
    calculated_at: new Date().toISOString(),
  }
}

// What a booking costs with this cleaner, before Stripe's fee: the task price plus
// their per-cleaner surcharges.
export function servicePriceForCleaner(
  taskPrice: number,
  cleaner: { isTopTidyPro: boolean; distanceMiles: number | null }
): number {
  return (
    taskPrice +
    (cleaner.isTopTidyPro ? TOP_TIDY_PRO_SURCHARGE : 0) +
    distanceSurcharge(cleaner.distanceMiles)
  )
}

// A cleaner earns 80% of the booking's price before Stripe's fee (task price plus
// their surcharges); Tydio keeps the other 20%. The card processing fee is passed
// through to Stripe and isn't split, and the Trust & Support fee is Tydio's. Tips are separate and go to them in full.
export function cleanerPayoutForServicePrice(servicePrice: number): number {
  return round2(servicePrice * CLEANER_PAYOUT_RATE)
}

// Stripe keeps its fee on a refund, so it's nonrefundable and disclosed as such on the
// payment page. Everything else the customer paid comes back.
export function stripeProcessingFee(totalCharge: number, percentage: number = STRIPE_PERCENTAGE_FEE): number {
  return round2(totalCharge * percentage + STRIPE_FIXED_FEE)
}

export function refundableAmount(totalCharge: number, percentage: number = STRIPE_PERCENTAGE_FEE): number {
  return round2(totalCharge - stripeProcessingFee(totalCharge, percentage))
}

// A customer canceling an accepted booking within LATE_CANCEL_WINDOW_HOURS of its start
// (see lib/bookingTime) gets 50% of what they paid back, worked out on the price after the
// booking fees (Stripe's and the Trust & Support fee), which are nonrefundable — pass that
// amount, not the total charge. The 50% kept is split as usual:
// the cleaner, who held that time for them, gets 80% of it and Tydio 20%. That makes the
// cleaner's pay 50% of what they would have earned (the booking's `cleaner_pay`), i.e.
// 40% of the Service Price.
export const LATE_CANCEL_REFUND_RATE = 0.5
export const LATE_CANCEL_CLEANER_PAY_RATE = 0.5

export function lateCancelRefund(totalCharge: number): number {
  return round2(totalCharge * LATE_CANCEL_REFUND_RATE)
}

export function lateCancelCleanerPay(cleanerPay: number): number {
  return round2(cleanerPay * LATE_CANCEL_CLEANER_PAY_RATE)
}

// The admin's "half refund" (canceling a booking, or settling an incident): half of
// what they paid back, and the cleaner is paid half their usual pay. Like the late cancel,
// pass the price after the nonrefundable booking fees, not the total charge.
export const HALF_REFUND_RATE = 0.5

export function halfRefund(totalCharge: number): number {
  return round2(totalCharge * HALF_REFUND_RATE)
}

export function halfRefundCleanerPay(cleanerPay: number): number {
  return round2(cleanerPay * (1 - HALF_REFUND_RATE))
}

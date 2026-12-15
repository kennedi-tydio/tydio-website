// Tidy Pro accounts that only certain customers can see: the founder's own Pro profiles,
// kept for testing the booking flow on the live site. Every other customer never finds
// them in search, as a replacement or extra Tidy Pro, or as a "now available" match, and
// can't open their profile or send them a booking or quote request.
//
// Tidy Pro profile id → the customer profile ids allowed to see it.
const PRIVATE_TIDY_PROS: Record<string, readonly string[]> = {
  // Kennedi Coats (kennedicoats773@gmail.com)
  '26c6fa0a-3fff-4d86-97b5-340400c8d93d': ['df53cdfe-4ccf-4e13-a52f-19af0727ea33'],
  // Kennedi (Test) Coats (rvrblossom@gmail.com)
  '853ac2a7-a148-4521-bf4a-b250319abc8e': ['df53cdfe-4ccf-4e13-a52f-19af0727ea33'],
}

// True when this customer can't see or book this Tidy Pro. With no customer (nobody to
// check against), a private Tidy Pro stays hidden.
export function isHiddenFromCustomer(tidyProId: string | null, customerId: string | null | undefined): boolean {
  if (!tidyProId) return false
  const allowed = PRIVATE_TIDY_PROS[tidyProId]
  if (!allowed) return false
  return !customerId || !allowed.includes(customerId)
}

// The Stripe test-mode harness's accounts (scripts/stripe-test-mode), made 2026-11-22.
const STRIPE_HARNESS_ACCOUNT_IDS = [
  '2d3f8cdd-a0a8-4510-a31a-f39245e9b18e', // Stripe Test Customer (kennedicoats773+stripetest)
  '47ec51ff-7c7b-4586-ae9b-538f1b173e89', // Stripe Test Pro (rvrblossom+stripetest)
  'abc5ed36-254c-44d0-ae15-9e78bc957298', // Stripe Test Pro Two (rvrblossom+stripetest2)
]

// The founder's own accounts used for testing on the live site: the private Tidy Pros,
// the customer accounts allowed to book them, and the Stripe harness's accounts. Left
// out of admin counts so test activity doesn't inflate real activity.
const TEST_ACCOUNT_IDS = new Set<string>([
  ...Object.entries(PRIVATE_TIDY_PROS).flatMap(([tidyProId, customerIds]) => [tidyProId, ...customerIds]),
  ...STRIPE_HARNESS_ACCOUNT_IDS,
])

export function isFounderTestAccount(profileId: string | null | undefined): boolean {
  return !!profileId && TEST_ACCOUNT_IDS.has(profileId)
}

export const FOUNDER_TEST_ACCOUNT_IDS: readonly string[] = [...TEST_ACCOUNT_IDS]

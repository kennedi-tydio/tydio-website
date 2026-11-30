// The founder's own accounts, used to test booking on the live site. Their bookings and
// quotes are left out of the admin booking and abandoned-cart lists so they don't mix
// with real customers' (or skew the numbers). The data itself is kept.
const TEST_ACCOUNT_IDS = new Set<string>([
  // Kennedi Coats, customer (kennedicoats773@gmail.com)
  'df53cdfe-4ccf-4e13-a52f-19af0727ea33',
  // Kennedi Coats, Tidy Pro (kennedicoats773@gmail.com)
  '26c6fa0a-3fff-4d86-97b5-340400c8d93d',
  // Kennedi (Test) Coats, Tidy Pro (rvrblossom@gmail.com)
  '853ac2a7-a148-4521-bf4a-b250319abc8e',
])

export function isTestAccount(id: string | null | undefined): boolean {
  return !!id && TEST_ACCOUNT_IDS.has(id)
}

// True when either side of a booking is one of the founder's test accounts.
export function isTestBooking(b: { user_id: string | null; tidy_pro_id: string | null }): boolean {
  return isTestAccount(b.user_id) || isTestAccount(b.tidy_pro_id)
}

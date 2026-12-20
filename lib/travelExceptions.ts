// Tidy Pros who show up for particular customers a little beyond their own travel
// distance (and MAX_TRAVEL_RADIUS_MILES), set by hand when a customer is just past it.
// Only search uses this (findAvailableCleaners); booking itself doesn't check distance.
//
// Tidy Pro profile id → customer profile id → the furthest that customer can be, in miles.
const TRAVEL_EXCEPTIONS: Record<string, Record<string, number>> = {
  // LaShauna Young: Tasha Ojiaku (2845 Stonewall Ln SW, Atlanta) is 25.2 mi from her,
  // just past her 25 mi. Added 2026-12-20.
  '478e7d80-f3b7-4668-a891-2e9290573bd8': {
    '7f697f88-ebb6-4a11-966b-30f57077df7d': 27,
  },
}

// How far this Tidy Pro reaches for this customer: their usual radius, or further
// when there's an exception for the pair.
export function travelReachMiles(tidyProId: string, customerId: string | null | undefined, usualMiles: number): number {
  const exception = customerId ? TRAVEL_EXCEPTIONS[tidyProId]?.[customerId] : undefined
  return exception != null ? Math.max(usualMiles, exception) : usualMiles
}

import type { createAdminClient } from '@/lib/supabase/admin'
import type { ScheduledLocation } from '@/app/book/schedule/actions'
import { normalizeEntryInstructions } from './entryInstructions'
import {
  isOccupancy,
  parseEntryMethodDetails,
  parseEntryMethods,
  type EntryMethod,
  type EntryMethodDetails,
  type HomeAccess,
} from './homeAccess'

type Admin = ReturnType<typeof createAdminClient>

// The entry instructions saved on the booking's address, if it's a saved address.
export async function savedEntryInstructionsForLocation(
  admin: Admin,
  profileId: string,
  location: ScheduledLocation | null
): Promise<string | null> {
  if (location?.type !== 'address') return null
  const { data } = await admin
    .from('user_addresses')
    .select('entry_instructions')
    .eq('id', location.addressId)
    .eq('user_id', profileId)
    .maybeSingle()
  return normalizeEntryInstructions(data?.entry_instructions)
}

// What the booking gets: whatever the customer typed on the review step (even if
// they cleared it), or the address's saved instructions if they never touched it.
export async function draftEntryInstructions(
  admin: Admin,
  profileId: string,
  draftValue: string | null,
  location: ScheduledLocation | null
): Promise<string | null> {
  if (draftValue !== null) return normalizeEntryInstructions(draftValue)
  return savedEntryInstructionsForLocation(admin, profileId, location)
}

export interface SavedHomeAccess {
  methods: EntryMethod[]
  details: EntryMethodDetails
}

// The ways in saved on the booking's address, if it's a saved address with any.
export async function savedHomeAccessForLocation(
  admin: Admin,
  profileId: string,
  location: ScheduledLocation | null
): Promise<SavedHomeAccess | null> {
  if (location?.type !== 'address') return null
  const { data } = await admin
    .from('user_addresses')
    .select('entry_methods, entry_method_details')
    .eq('id', location.addressId)
    .eq('user_id', profileId)
    .maybeSingle()
  const methods = parseEntryMethods(data?.entry_methods)
  if (!methods || methods.length === 0) return null
  return { methods, details: parseEntryMethodDetails(data?.entry_method_details) }
}

// What the booking gets: the draft's methods and details once the customer has touched
// them, else the address's saved ones; occupancy is always the draft's (it's per booking).
export function draftHomeAccess(
  draft: { entry_methods?: unknown; entry_method_details?: unknown; occupancy?: unknown },
  saved: SavedHomeAccess | null
): HomeAccess {
  const draftMethods = parseEntryMethods(draft.entry_methods)
  const fromDraft = draftMethods != null
  return {
    methods: fromDraft ? draftMethods : (saved?.methods ?? []),
    details: fromDraft ? parseEntryMethodDetails(draft.entry_method_details) : (saved?.details ?? {}),
    occupancy: isOccupancy(draft.occupancy) ? draft.occupancy : null,
  }
}

// Loads the address's saved ways in when the draft hasn't any of its own yet.
export async function loadDraftHomeAccess(
  admin: Admin,
  profileId: string,
  draft: { entry_methods?: unknown; entry_method_details?: unknown; occupancy?: unknown },
  location: ScheduledLocation | null
): Promise<HomeAccess> {
  const saved = parseEntryMethods(draft.entry_methods) == null ? await savedHomeAccessForLocation(admin, profileId, location) : null
  return draftHomeAccess(draft, saved)
}

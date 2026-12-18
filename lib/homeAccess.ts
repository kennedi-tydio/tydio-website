// Home Access Instructions: how the Tidy Pro gets in, and whether anyone will be home.
//
// Stored on drafts, bookings, recurring series, quote requests and saved addresses as
//   entry_methods         text[]  the ways in the customer picked (EntryMethod keys)
//   entry_method_details  jsonb   { [method]: text } — codes, key spots, who to ask
//   occupancy             text    Occupancy (not on addresses: it's per booking)
// next to the older free-text entry_instructions, which stays as optional extra notes.
//
// The methods and occupancy are fine for any Tidy Pro reviewing a request to see. The
// details and the free text can hold door codes and where a key is kept, so a Tidy Pro
// only gets them through canSeeAccessDetails: the confirmed Tidy Pro, shortly before the
// start, until the booking is canceled, given to someone else, or done.
//
// Bookings made before this existed have null methods and occupancy: readHomeAccess
// returns null for them and they show their free text exactly as before.

import { bookingStartInstant } from './bookingTime'

export const ENTRY_METHODS = [
  { key: 'doorbell', label: 'Ring the doorbell' },
  { key: 'knock', label: 'Knock on the door' },
  { key: 'message_on_arrival', label: 'Message me upon arrival' },
  { key: 'call_on_arrival', label: 'Call me upon arrival' },
  { key: 'lockbox', label: 'Use a lockbox', detailsLabel: 'Lockbox location and code', placeholder: 'e.g. On the back door handle, code 4821' },
  { key: 'keypad', label: 'Use a door keypad', detailsLabel: 'Which door, and the code', placeholder: 'e.g. Front door keypad, code 1357#' },
  { key: 'spare_key', label: 'Use a designated spare key', detailsLabel: 'Where the key is, and where to leave it after', placeholder: 'e.g. Under the blue planter by the garage; put it back when you leave' },
  { key: 'concierge', label: 'Check in with concierge or front desk', detailsLabel: 'What to tell the front desk', placeholder: 'e.g. Give my name and unit 12B; they have a key' },
  { key: 'other', label: 'Other', detailsLabel: 'How your Tidy Pro should get in', placeholder: 'Describe how to get in' },
] as const satisfies readonly { key: string; label: string; detailsLabel?: string; placeholder?: string }[]

export type EntryMethod = (typeof ENTRY_METHODS)[number]['key']

// These need instructions before the booking can be sent.
export const METHODS_NEEDING_DETAILS: readonly EntryMethod[] = ['lockbox', 'keypad', 'spare_key', 'concierge', 'other']

export const OCCUPANCY_OPTIONS = [
  { key: 'yes', label: 'Yes', proLabel: 'Someone will be home' },
  { key: 'no', label: 'No', proLabel: 'No one will be home' },
  { key: 'partial', label: 'For part of the cleaning', proLabel: 'Someone will be home for part of the cleaning' },
  { key: 'unsure', label: 'Unsure', proLabel: 'The customer isn’t sure if someone will be home' },
] as const

export type Occupancy = (typeof OCCUPANCY_OPTIONS)[number]['key']

export const MAX_ENTRY_METHOD_DETAILS_LENGTH = 300

// How long before the start the confirmed Tidy Pro can see codes and key spots. The
// same 2 hours as the late-cancellation window, and before "I'm on the way" (1 hour).
export const ACCESS_DETAILS_LEAD_MINUTES = 120

export type EntryMethodDetails = Partial<Record<EntryMethod, string>>

export interface HomeAccess {
  methods: EntryMethod[]
  details: EntryMethodDetails
  occupancy: Occupancy | null
}

export const EMPTY_HOME_ACCESS: HomeAccess = { methods: [], details: {}, occupancy: null }

const METHOD_KEYS = new Set<string>(ENTRY_METHODS.map((m) => m.key))
const OCCUPANCY_KEYS = new Set<string>(OCCUPANCY_OPTIONS.map((o) => o.key))

export function isEntryMethod(value: unknown): value is EntryMethod {
  return typeof value === 'string' && METHOD_KEYS.has(value)
}

export function isOccupancy(value: unknown): value is Occupancy {
  return typeof value === 'string' && OCCUPANCY_KEYS.has(value)
}

export function needsDetails(method: EntryMethod): boolean {
  return METHODS_NEEDING_DETAILS.includes(method)
}

export function entryMethodLabel(method: EntryMethod): string {
  return ENTRY_METHODS.find((m) => m.key === method)!.label
}

export function occupancyLabel(occupancy: Occupancy): string {
  return OCCUPANCY_OPTIONS.find((o) => o.key === occupancy)!.label
}

// What a Tidy Pro reads: "Someone will be home for part of the cleaning".
export function occupancyProLabel(occupancy: Occupancy): string {
  return OCCUPANCY_OPTIONS.find((o) => o.key === occupancy)!.proLabel
}

// Known methods only, each once, in the order they're offered. null stays null
// (never set), so a draft can tell "not touched" from "cleared".
export function parseEntryMethods(raw: unknown): EntryMethod[] | null {
  if (raw == null) return null
  if (!Array.isArray(raw)) return []
  const picked = new Set(raw.filter(isEntryMethod))
  return ENTRY_METHODS.map((m) => m.key).filter((k) => picked.has(k))
}

// Trimmed, capped text for known methods; blanks dropped. Details for methods that
// aren't picked are kept (unticking and reticking a box shouldn't lose a code) but
// homeAccessColumns stores only the picked ones.
export function parseEntryMethodDetails(raw: unknown): EntryMethodDetails {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: EntryMethodDetails = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isEntryMethod(key) || typeof value !== 'string') continue
    const text = value.trim().slice(0, MAX_ENTRY_METHOD_DETAILS_LENGTH)
    if (text) out[key] = text
  }
  return out
}

interface HomeAccessRow {
  entry_methods?: unknown
  entry_method_details?: unknown
  occupancy?: unknown
}

// null for a row that has never had any (a booking from before this, or an untouched draft).
export function readHomeAccess(row: HomeAccessRow | null | undefined): HomeAccess | null {
  if (!row) return null
  const methods = parseEntryMethods(row.entry_methods)
  const occupancy = isOccupancy(row.occupancy) ? row.occupancy : null
  if (methods == null && occupancy == null) return null
  return { methods: methods ?? [], details: parseEntryMethodDetails(row.entry_method_details), occupancy }
}

// Only the picked methods' details are stored, so an unticked lockbox's code is gone.
export function onlyPickedDetails(access: HomeAccess): EntryMethodDetails {
  const out: EntryMethodDetails = {}
  for (const m of access.methods) {
    const text = access.details[m]?.trim()
    if (text && needsDetails(m)) out[m] = text.slice(0, MAX_ENTRY_METHOD_DETAILS_LENGTH)
  }
  return out
}

// The columns for an insert or update. null (no access info) writes nulls.
export function homeAccessColumns(access: HomeAccess | null): {
  entry_methods: EntryMethod[] | null
  entry_method_details: EntryMethodDetails | null
  occupancy: Occupancy | null
} {
  if (!access) return { entry_methods: null, entry_method_details: null, occupancy: null }
  return { entry_methods: access.methods, entry_method_details: onlyPickedDetails(access), occupancy: access.occupancy }
}

// Copies a row's access columns as they are onto another row (replacements, recurring visits).
export function copyHomeAccessColumns(row: HomeAccessRow) {
  return homeAccessColumns(readHomeAccess(row))
}

export interface HomeAccessProblems {
  methods?: string
  occupancy?: string
  details: Partial<Record<EntryMethod, string>>
}

export function homeAccessProblems(access: HomeAccess): HomeAccessProblems {
  const problems: HomeAccessProblems = { details: {} }
  if (access.methods.length === 0) problems.methods = 'Choose at least one way for your Tidy Pro to get in.'
  if (!access.occupancy) problems.occupancy = 'Let your Tidy Pro know whether someone will be home.'
  for (const m of access.methods) {
    if (needsDetails(m) && !access.details[m]?.trim()) {
      problems.details[m] = 'Add instructions for this one.'
    }
  }
  return problems
}

export function hasHomeAccessProblems(problems: HomeAccessProblems): boolean {
  return !!problems.methods || !!problems.occupancy || Object.keys(problems.details).length > 0
}

export const HOME_ACCESS_INCOMPLETE_MESSAGE =
  'Finish Home Access Instructions: how your Tidy Pro gets in (with instructions where asked) and whether someone will be home.'

export interface AccessGateBooking {
  tidy_pro_id: string | null
  status: string | null
  progress_status: string | null
  cleaner_marked_complete_at?: string | null
  suspended_for_upcharge_at?: string | null
  suspended_for_payment_at?: string | null
  scheduled_date: string | null
  scheduled_time: string | null
  time_zone: string | null
}

// When the Tidy Pro looking at a booking may see its door codes, key spots and free-text
// directions. Checked on every read, so it ends by itself on cancellation ('cancelled'),
// reassignment (another tidy_pro_id; a replacement is a new booking row) and completion.
export function canSeeAccessDetails(booking: AccessGateBooking, viewerId: string, now: Date = new Date()): boolean {
  if (!booking.tidy_pro_id || booking.tidy_pro_id !== viewerId) return false
  if (booking.status !== 'scheduled') return false
  if (booking.progress_status === 'done' || booking.cleaner_marked_complete_at) return false
  if (booking.suspended_for_upcharge_at || booking.suspended_for_payment_at) return false
  // Already on the way, at the door, or cleaning.
  if (booking.progress_status != null) return true
  if (!booking.scheduled_date || !booking.scheduled_time) return false
  const start = bookingStartInstant(booking.scheduled_date, booking.scheduled_time, booking.time_zone ?? undefined)
  return now.getTime() >= start.getTime() - ACCESS_DETAILS_LEAD_MINUTES * 60_000
}

// One line per piece, for admin pages and emails (which see everything).
export function homeAccessLines(access: HomeAccess | null): string[] {
  if (!access) return []
  const lines = access.methods.map((m) => {
    const details = access.details[m]
    return details ? `${entryMethodLabel(m)}: ${details}` : entryMethodLabel(m)
  })
  if (access.occupancy) lines.push(`Home during the cleaning: ${occupancyLabel(access.occupancy)}`)
  return lines
}

// One line for an admin table cell or email: "Use a lockbox: code 4821 · Home: No".
export function homeAccessSummary(access: HomeAccess | null): string | null {
  const lines = homeAccessLines(access)
  return lines.length ? lines.join(' · ') : null
}

// What a Tidy Pro's page is given. Built on the server, so details they can't see yet
// never reach the browser at all.
export interface ProHomeAccessView {
  methods: { key: EntryMethod; label: string; details: string | null }[]
  occupancy: string | null
  // The free-text "Additional instructions", when visible.
  additional: string | null
  detailsVisible: boolean
  // There are codes, key spots or notes they'll see once detailsVisible.
  hasHiddenDetails: boolean
}

export function homeAccessForPro(
  access: HomeAccess | null,
  freeText: string | null,
  detailsVisible: boolean
): ProHomeAccessView | null {
  const additional = freeText?.trim() || null
  const picked = access ? onlyPickedDetails(access) : {}
  const hasDetails = Object.keys(picked).length > 0 || additional != null
  if (!access && !additional) return null
  return {
    methods: (access?.methods ?? []).map((m) => ({
      key: m,
      label: entryMethodLabel(m),
      details: detailsVisible ? (picked[m] ?? null) : null,
    })),
    occupancy: access?.occupancy ? occupancyProLabel(access.occupancy) : null,
    additional: detailsVisible ? additional : null,
    detailsVisible,
    hasHiddenDetails: !detailsVisible && hasDetails,
  }
}

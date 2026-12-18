import { describe, expect, it } from 'vitest'
import {
  ACCESS_DETAILS_LEAD_MINUTES,
  canSeeAccessDetails,
  hasHomeAccessProblems,
  homeAccessColumns,
  homeAccessForPro,
  homeAccessLines,
  homeAccessProblems,
  parseEntryMethods,
  readHomeAccess,
  type AccessGateBooking,
  type HomeAccess,
} from './homeAccess'
import { draftHomeAccess } from './entryInstructionsData'

describe('parseEntryMethods', () => {
  it('keeps known methods once, in the offered order', () => {
    expect(parseEntryMethods(['lockbox', 'doorbell', 'nope', 'lockbox'])).toEqual(['doorbell', 'lockbox'])
  })
  it('tells never-set from cleared', () => {
    expect(parseEntryMethods(null)).toBeNull()
    expect(parseEntryMethods([])).toEqual([])
  })
})

describe('homeAccessProblems', () => {
  it('needs a method and occupancy', () => {
    const problems = homeAccessProblems({ methods: [], details: {}, occupancy: null })
    expect(problems.methods).toBeTruthy()
    expect(problems.occupancy).toBeTruthy()
  })

  it('needs instructions for lockbox, keypad, spare key, concierge and other only', () => {
    const access: HomeAccess = {
      methods: ['doorbell', 'knock', 'message_on_arrival', 'call_on_arrival', 'lockbox', 'keypad', 'spare_key', 'concierge', 'other'],
      details: { keypad: '  ' },
      occupancy: 'no',
    }
    expect(Object.keys(homeAccessProblems(access).details).sort()).toEqual(['concierge', 'keypad', 'lockbox', 'other', 'spare_key'])
  })

  it('passes when complete', () => {
    const access: HomeAccess = { methods: ['doorbell', 'lockbox'], details: { lockbox: 'Code 4821' }, occupancy: 'partial' }
    expect(hasHomeAccessProblems(homeAccessProblems(access))).toBe(false)
  })
})

describe('homeAccessColumns / readHomeAccess', () => {
  it('stores only the ticked methods’ details', () => {
    const cols = homeAccessColumns({ methods: ['doorbell'], details: { lockbox: 'Code 4821' }, occupancy: 'yes' })
    expect(cols).toEqual({ entry_methods: ['doorbell'], entry_method_details: {}, occupancy: 'yes' })
  })

  it('reads old bookings as having none', () => {
    expect(readHomeAccess({ entry_methods: null, entry_method_details: null, occupancy: null })).toBeNull()
  })

  it('round-trips', () => {
    const access: HomeAccess = { methods: ['keypad'], details: { keypad: 'Front door, 1357#' }, occupancy: 'no' }
    expect(readHomeAccess(homeAccessColumns(access))).toEqual(access)
  })
})

describe('draftHomeAccess', () => {
  const saved = { methods: ['spare_key' as const], details: { spare_key: 'Under the planter' } }
  it('prefills from the address until the draft has its own', () => {
    expect(draftHomeAccess({ entry_methods: null, occupancy: 'yes' }, saved)).toEqual({ ...saved, occupancy: 'yes' })
  })
  it('keeps a cleared draft cleared', () => {
    expect(draftHomeAccess({ entry_methods: [], entry_method_details: {} }, saved)).toEqual({ methods: [], details: {}, occupancy: null })
  })
})

describe('canSeeAccessDetails', () => {
  // 2026-12-20 10:00 in New York is 15:00 UTC.
  const start = new Date('2026-12-20T15:00:00Z')
  const booking: AccessGateBooking = {
    tidy_pro_id: 'pro-1',
    status: 'scheduled',
    progress_status: null,
    cleaner_marked_complete_at: null,
    scheduled_date: '2026-12-20',
    scheduled_time: '10:00',
    time_zone: 'America/New_York',
  }
  const before = (minutes: number) => new Date(start.getTime() - minutes * 60_000)

  it('opens for the confirmed Tidy Pro shortly before the start', () => {
    expect(canSeeAccessDetails(booking, 'pro-1', before(ACCESS_DETAILS_LEAD_MINUTES + 1))).toBe(false)
    expect(canSeeAccessDetails(booking, 'pro-1', before(ACCESS_DETAILS_LEAD_MINUTES))).toBe(true)
    expect(canSeeAccessDetails(booking, 'pro-1', before(5))).toBe(true)
  })

  it('never shows a pending request', () => {
    expect(canSeeAccessDetails({ ...booking, status: 'pending' }, 'pro-1', before(5))).toBe(false)
  })

  it('is only for the Tidy Pro on the booking (reassignment)', () => {
    expect(canSeeAccessDetails({ ...booking, tidy_pro_id: 'pro-2' }, 'pro-1', before(5))).toBe(false)
  })

  it('ends on cancellation and completion', () => {
    expect(canSeeAccessDetails({ ...booking, status: 'cancelled' }, 'pro-1', before(5))).toBe(false)
    expect(canSeeAccessDetails({ ...booking, status: 'completed' }, 'pro-1', before(5))).toBe(false)
    expect(canSeeAccessDetails({ ...booking, progress_status: 'done' }, 'pro-1', before(5))).toBe(false)
    expect(canSeeAccessDetails({ ...booking, progress_status: 'cleaning', cleaner_marked_complete_at: '2026-12-20T17:00:00Z' }, 'pro-1', before(5))).toBe(false)
  })

  it('stays open while on the way, at the door or cleaning', () => {
    for (const progress of ['on_the_way', 'arrived', 'cleaning']) {
      expect(canSeeAccessDetails({ ...booking, progress_status: progress }, 'pro-1', before(-90))).toBe(true)
    }
  })

  it('is closed while the booking is on hold', () => {
    expect(canSeeAccessDetails({ ...booking, suspended_for_payment_at: '2026-12-19T15:00:00Z' }, 'pro-1', before(5))).toBe(false)
  })
})

describe('homeAccessForPro', () => {
  const access: HomeAccess = { methods: ['doorbell', 'lockbox'], details: { lockbox: 'Code 4821' }, occupancy: 'partial' }

  it('leaves codes and free text out until visible', () => {
    const view = homeAccessForPro(access, 'Gate code 99', false)!
    expect(JSON.stringify(view)).not.toContain('4821')
    expect(JSON.stringify(view)).not.toContain('Gate code')
    expect(view.methods.map((m) => m.label)).toEqual(['Ring the doorbell', 'Use a lockbox'])
    expect(view.occupancy).toBe('Someone will be home for part of the cleaning')
    expect(view.hasHiddenDetails).toBe(true)
  })

  it('shows everything once visible', () => {
    const view = homeAccessForPro(access, 'Gate code 99', true)!
    expect(view.methods[1].details).toBe('Code 4821')
    expect(view.additional).toBe('Gate code 99')
    expect(view.hasHiddenDetails).toBe(false)
  })

  it('keeps old bookings’ free text behind the same gate', () => {
    expect(homeAccessForPro(null, 'Code 1234', false)).toMatchObject({ methods: [], additional: null, hasHiddenDetails: true })
    expect(homeAccessForPro(null, null, true)).toBeNull()
  })
})

describe('homeAccessLines', () => {
  it('lists each way in and occupancy for admins', () => {
    expect(homeAccessLines({ methods: ['knock', 'concierge'], details: { concierge: 'Ask for Sam' }, occupancy: 'unsure' })).toEqual([
      'Knock on the door',
      'Check in with concierge or front desk: Ask for Sam',
      'Home during the cleaning: Unsure',
    ])
  })
})

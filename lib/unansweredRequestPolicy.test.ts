import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent = vi.hoisted(() => ({ sms: [] as string[], push: [] as string[], email: [] as string[], banned: [] as string[] }))
// Nothing should ever ban automatically; this records it if anything tries.

vi.mock('@/lib/sms', () => ({
  canSendSms: (consent: string | null, phone: string | null) => consent === 'opted_in' && !!phone,
  sendSmsForPayload: async (_to: string, p: { title: string }) => void sent.sms.push(p.title),
}))
vi.mock('@/lib/push', () => ({ sendPushForPayload: async (_id: string, p: { title: string }) => void sent.push.push(p.title) }))
vi.mock('@/lib/email', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/email')>()),
  sendEmail: async (m: { subject: string }) => void sent.email.push(m.subject),
}))
vi.mock('@/lib/banAccount', () => ({ banAccount: async (_a: unknown, id: string) => void sent.banned.push(id) }))

import { handleUnansweredRequest, sentPolicyNotice, unansweredAction, unansweredWarningEmail } from './unansweredRequestPolicy'

type Row = Record<string, unknown>

// Just enough of the Supabase client for the policy: filtered selects and inserts.
function fakeAdmin(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = []
      const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)))
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
        in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), q),
        lte: (k: string, v: string) => (filters.push((r) => String(r[k]) <= v), q),
        or: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: rows()[0] ?? null }),
        then: (resolve: (v: { data: Row[] }) => void) =>
          resolve({ data: table === 'risk_events' ? rows().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))) : rows() }),
        insert: async (row: Row) => {
          ;(tables[table] ??= []).push({ created_at: '2026-12-15T23:00:00Z', ...row })
          return { error: null }
        },
      }
      return q
    },
  } as never
}

const PRO = { id: 'pro-1', role: 'TIDYPRO', email: 'pro@example.com', first_name: 'Sam', last_name: 'Lee', banned_at: null }
const booking = (id: string, at: string, decision_status: string | null = null) => ({
  id,
  tidy_pro_id: 'pro-1',
  created_at: at,
  response_window_started_at: at,
  decision_status,
})
const missed = (bookingId: string, at: string) => ({
  event_type: 'request_unanswered',
  booking_id: bookingId,
  user_id: 'pro-1',
  created_at: at,
  metadata: { streak: 1, action: 'warning', request_sent_at: at },
})

describe('unanswered request policy', () => {
  let tables: Record<string, Row[]>
  beforeEach(() => {
    for (const list of Object.values(sent)) list.length = 0
    tables = {
      profiles: [{ ...PRO }],
      tidypro_profiles: [{ id: 'pro-1', phone: '+15555550100', sms_consent: 'opted_in' }],
      bookings: [booking('b0', '2026-12-10T10:00:00Z', 'declined'), booking('b2', '2026-12-15T10:00:00Z')],
      booking_messages: [],
      risk_events: [],
      // Signed Amendment No. 2 (the policy) before any of these requests.
      agreement_signatures: [{ pro_id: 'pro-1', agreement_version: '2026-11-04.2+amendment-2', signed_at: '2026-12-01T00:00:00Z' }],
    }
  })

  it('warns on one and flags the ban threshold at two in a row', () => {
    expect(unansweredAction(1)).toBe('warning')
    expect(unansweredAction(2)).toBe('ban_threshold')
  })

  it('files a report and warns the Tidy Pro the first time', async () => {
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toMatchObject({ recorded: true, streak: 1, action: 'warning' })
    expect(sentPolicyNotice(outcome)).toBe(true)
    expect(tables.risk_events[0]).toMatchObject({ event_type: 'request_unanswered', booking_id: 'b2', user_id: 'pro-1' })
    expect(sent.sms).toEqual(['Warning: unanswered booking request'])
    expect(sent.push).toEqual(['Warning: unanswered booking request'])
    expect(sent.email).toEqual(['Warning: you didn’t answer a booking request', 'Unanswered request: Sam Lee was warned'])
    expect(sent.banned).toEqual([])
  })

  it('emails only the admin after two unanswered in a row, and bans nobody', async () => {
    tables.bookings.push(booking('b1', '2026-12-12T10:00:00Z'))
    tables.risk_events.push(missed('b1', '2026-12-12T10:00:00Z'))
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toMatchObject({ recorded: true, streak: 2, action: 'ban_threshold' })
    // The caller sends the usual "Request expired" notice instead.
    expect(sentPolicyNotice(outcome)).toBe(false)
    expect(sent.banned).toEqual([])
    expect(sent.sms).toEqual([])
    expect(sent.push).toEqual([])
    expect(sent.email).toEqual(['Ban review: Sam Lee left 2 requests unanswered in a row'])
    expect(tables.risk_events.at(-1)).toMatchObject({ severity: 'high', metadata: expect.objectContaining({ streak: 2, action: 'ban_threshold' }) })
  })

  it('starts over when they answered a request in between', async () => {
    tables.bookings.push(booking('b1', '2026-12-12T10:00:00Z'), booking('b1b', '2026-12-13T10:00:00Z', 'accepted'))
    tables.risk_events.push(missed('b1', '2026-12-12T10:00:00Z'))
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toMatchObject({ recorded: true, streak: 1, action: 'warning' })
    expect(sent.banned).toEqual([])
  })

  it('counts suggesting another time in between as an answer', async () => {
    tables.bookings.push(booking('b1', '2026-12-12T10:00:00Z'), booking('b1b', '2026-12-13T10:00:00Z'))
    tables.booking_messages.push({ booking_id: 'b1b', kind: 'time_proposal' })
    tables.risk_events.push(missed('b1', '2026-12-12T10:00:00Z'))
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toMatchObject({ streak: 1, action: 'warning' })
  })

  it('counts a request only once', async () => {
    tables.risk_events.push(missed('b2', '2026-12-15T10:00:00Z'))
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toEqual({ recorded: false, reason: 'already_recorded' })
    expect(sent.sms).toEqual([])
  })

  it('treats suggesting another time on this request as an answer', async () => {
    tables.booking_messages.push({ booking_id: 'b2', kind: 'time_proposal' })
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toEqual({ recorded: false, reason: 'answered' })
    expect(tables.risk_events).toHaveLength(0)
  })

  it('files a request from before they signed the amendment quietly: no warning, not counted', async () => {
    tables.agreement_signatures = []
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toEqual({ recorded: false, reason: 'not_agreed' })
    // The caller sends the usual "Request expired" notice instead.
    expect(sentPolicyNotice(outcome)).toBe(false)
    expect(tables.risk_events[0]).toMatchObject({ booking_id: 'b2', metadata: expect.objectContaining({ notified: false, streak: 0 }) })
    expect(sent.sms).toEqual([])
    expect(sent.email).toEqual([])
  })

  it('counts the policy as agreed when their signed agreement already contains it', async () => {
    tables.agreement_signatures = [
      {
        pro_id: 'pro-1',
        agreement_version: '2026-11-04.2',
        signed_at: '2026-12-01T00:00:00Z',
        document_sha256: 'cc8bd082d68af2e0446c0e5037681cba0f85f7608c0fadb5f93186011191c9e8',
      },
    ]
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toEqual({ recorded: true, streak: 1, action: 'warning' })
  })

  it('doesn’t count it from an agreement copy without the policy', async () => {
    tables.agreement_signatures = [
      {
        pro_id: 'pro-1',
        agreement_version: '2026-11-04.2',
        signed_at: '2026-12-01T00:00:00Z',
        document_sha256: 'b4cd10072822c815175cddcb08feda79623660fb999ca035cee5fd4a4eb70a1a',
      },
    ]
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toEqual({ recorded: false, reason: 'not_agreed' })
  })

  it('treats a request received before signing as before the policy', async () => {
    tables.agreement_signatures[0].signed_at = '2026-12-15T12:00:00Z'
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toEqual({ recorded: false, reason: 'not_agreed' })
  })

  it('doesn’t count a quiet report toward two in a row', async () => {
    tables.bookings.push(booking('b1', '2026-12-12T10:00:00Z'))
    tables.risk_events.push({ ...missed('b1', '2026-12-12T10:00:00Z'), metadata: { streak: 0, action: 'warning', notified: false, request_sent_at: '2026-12-12T10:00:00Z' } })
    const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
    expect(outcome).toMatchObject({ recorded: true, streak: 1, action: 'warning' })
  })

  describe('while they have an agreement amendment to sign', () => {
    // An agreement copy with the policy but the old 12-hour cutoff, so Amendment No. 3 is due.
    const withPolicy = {
      pro_id: 'pro-1',
      agreement_version: '2026-11-04.2',
      signed_at: '2026-12-01T00:00:00Z',
      document_sha256: 'a7852ab3c737a31ac8143f378b1294bb6423c32191d4fd0d0895adf59b698539',
    }
    const signedThree = (at: string) => ({ pro_id: 'pro-1', agreement_version: '2026-11-04.2+amendment-3', signed_at: at })

    it('files a request they still couldn’t answer quietly: no warning, not counted', async () => {
      tables.agreement_signatures = [withPolicy]
      const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
      expect(outcome).toEqual({ recorded: false, reason: 'not_agreed' })
      expect(tables.risk_events[0]).toMatchObject({
        description: expect.stringContaining('before signing an update to their agreement'),
        metadata: expect.objectContaining({ notified: false, streak: 0 }),
      })
      expect(sent.sms).toEqual([])
      expect(sent.email).toEqual([])
    })

    it('doesn’t count one they got before signing it', async () => {
      tables.agreement_signatures = [withPolicy, signedThree('2026-12-15T12:00:00Z')]
      const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
      expect(outcome).toEqual({ recorded: false, reason: 'not_agreed' })
    })

    it('counts one they got after signing it', async () => {
      tables.agreement_signatures = [withPolicy, signedThree('2026-12-14T12:00:00Z')]
      const outcome = await handleUnansweredRequest(fakeAdmin(tables), { bookingId: 'b2', tidyProId: 'pro-1' })
      expect(outcome).toEqual({ recorded: true, streak: 1, action: 'warning' })
    })
  })

  it('escapes the name in the email', () => {
    expect(unansweredWarningEmail('<b>').html).toContain('Hi &lt;b&gt;')
  })
})

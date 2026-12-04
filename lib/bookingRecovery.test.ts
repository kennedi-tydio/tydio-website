import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  emailShell: (body: string) => body,
  TYDIO_ADMIN_EMAIL: 'admin@example.com',
  escapeHtml: (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
}))
vi.mock('@/lib/push', () => ({ sendPush: vi.fn().mockResolvedValue(1) }))
vi.mock('@/lib/posthogServer', () => ({ captureServerEvent: vi.fn().mockResolvedValue(undefined) }))

import {
  inQuietHours,
  nextRecoveryAction,
  pickVariant,
  quoteKind,
  recoveryEmail,
  recoveryEmailLink,
  recoveryPush,
  recoveryTimeZone,
  summarizeRecovery,
  matchRecoveryOpens,
  recoveryEmailSubject,
  recoveryPreview,
  canBeReminded,
  firstSendableTime,
  type StepRecord,
} from './bookingRecovery'

const NY = 'America/New_York'
// 2 p.m. Eastern on Dec 1 (EST, UTC-5).
const anchor = new Date('2026-12-01T19:00:00Z')
const at = (minutes: number) => new Date(anchor.getTime() + minutes * 60_000)
const sent = (step: StepRecord['step'], minutesAfterAnchor: number): StepRecord => ({ step, status: 'sent', sent_at: at(minutesAfterAnchor).toISOString() })

describe('quiet hours', () => {
  it('is quiet from 9 p.m. to 9 a.m. local time', () => {
    expect(inQuietHours(new Date('2026-12-01T14:00:00Z'), NY)).toBe(false) // 9:00 a.m.
    expect(inQuietHours(new Date('2026-12-01T13:59:00Z'), NY)).toBe(true) // 8:59 a.m.
    expect(inQuietHours(new Date('2026-12-02T01:59:00Z'), NY)).toBe(false) // 8:59 p.m.
    expect(inQuietHours(new Date('2026-12-02T02:00:00Z'), NY)).toBe(true) // 9:00 p.m.
  })

  it('uses the customer’s zone', () => {
    // 9:30 p.m. Eastern is 6:30 p.m. Pacific.
    const now = new Date('2026-12-02T02:30:00Z')
    expect(inQuietHours(now, NY)).toBe(true)
    expect(inQuietHours(now, 'America/Los_Angeles')).toBe(false)
  })

  it('falls back to Eastern for an unknown state or bad zone', () => {
    expect(recoveryTimeZone('CA')).toBe('America/Los_Angeles')
    expect(recoveryTimeZone(null)).toBe(NY)
    expect(inQuietHours(new Date('2026-12-02T02:30:00Z'), 'Not/AZone')).toBe(true)
  })
})

describe('nextRecoveryAction', () => {
  const seq = (messages: StepRecord[] = [], anchorAt = anchor) => ({ anchorAt: anchorAt.toISOString(), timeZone: NY, messages })

  it('waits until 30 minutes after the last price they saw', () => {
    expect(nextRecoveryAction(seq(), at(29))).toEqual({ action: 'wait', reason: 'not_due' })
    expect(nextRecoveryAction(seq(), at(30))).toEqual({ action: 'send', step: 'push_30m' })
  })

  it('sends the email at 2 hours and the last push at 24 hours', () => {
    expect(nextRecoveryAction(seq([sent('push_30m', 30)]), at(119))).toEqual({ action: 'wait', reason: 'not_due' })
    expect(nextRecoveryAction(seq([sent('push_30m', 30)]), at(120))).toEqual({ action: 'send', step: 'email_2h' })
    const both = [sent('push_30m', 30), sent('email_2h', 120)]
    // 24 h after 2 p.m. is 2 p.m. the next day: not quiet.
    expect(nextRecoveryAction(seq(both), at(24 * 60))).toEqual({ action: 'send', step: 'push_24h' })
    expect(nextRecoveryAction(seq([...both, sent('push_24h', 24 * 60)]), at(24 * 60 + 5))).toEqual({ action: 'complete' })
  })

  it('holds a due reminder through quiet hours', () => {
    // Saw the price at 8:45 p.m.: the 30-minute push falls at 9:15 p.m.
    const late = new Date('2026-12-02T01:45:00Z')
    expect(nextRecoveryAction(seq([], late), new Date(late.getTime() + 30 * 60_000))).toEqual({ action: 'wait', reason: 'quiet_hours' })
  })

  it('skips a reminder the next one has overtaken instead of sending it late', () => {
    const late = new Date('2026-12-02T01:45:00Z') // 8:45 p.m.
    const nineAm = new Date('2026-12-02T14:00:00Z')
    expect(nextRecoveryAction(seq([], late), nineAm)).toEqual({ action: 'skip', step: 'push_30m', reason: 'outdated' })
    const skipped: StepRecord = { step: 'push_30m', status: 'skipped', sent_at: null }
    expect(nextRecoveryAction(seq([skipped], late), nineAm)).toEqual({ action: 'send', step: 'email_2h' })
  })

  it('drops the last push once it is more than 13 hours stale', () => {
    const done = [sent('push_30m', 30), sent('email_2h', 120)]
    expect(nextRecoveryAction(seq(done), at(24 * 60 + 13 * 60))).toEqual({ action: 'skip', step: 'push_24h', reason: 'outdated' })
  })

  it('keeps two reminders at least 30 minutes apart', () => {
    // The 30-minute push went out late, at 1 h 50 m; the email is due at 2 h.
    expect(nextRecoveryAction(seq([sent('push_30m', 110)]), at(120))).toEqual({ action: 'wait', reason: 'gap' })
    expect(nextRecoveryAction(seq([sent('push_30m', 110)]), at(140))).toEqual({ action: 'send', step: 'email_2h' })
  })

  it('never sends a step twice, even one still being sent', () => {
    const sending: StepRecord = { step: 'push_30m', status: 'sending', sent_at: null }
    expect(nextRecoveryAction(seq([sending]), at(45))).toEqual({ action: 'wait', reason: 'not_due' })
  })
})

describe('quoteKind', () => {
  it('reads the saved details', () => {
    const details = { full_service: { service: 'Deep Cleaning', scope: 'Entire home', add_ons: [], priorities: [] }, tasks: [], pricing: [] }
    expect(quoteKind({ details, task_names: [] })).toBe('full_service')
    expect(quoteKind({ details: { ...details, full_service: null }, task_names: ['Dishes'] })).toBe('tidy_tasks')
  })

  it('falls back to the task names on older quotes', () => {
    expect(quoteKind({ task_names: ['Standard Cleaning · Entire home'] })).toBe('full_service')
    expect(quoteKind({ task_names: ['Scrub shower (Bathroom)'] })).toBe('tidy_tasks')
  })
})

describe('variants', () => {
  it('picks each of the three versions', () => {
    expect(pickVariant(() => 0)).toBe(1)
    expect(pickVariant(() => 0.5)).toBe(2)
    expect(pickVariant(() => 0.9999)).toBe(3)
    expect(pickVariant(() => 1)).toBe(3)
  })

  it('has three distinct versions of every push', () => {
    for (const [step, kind] of [
      ['push_30m', 'full_service'],
      ['push_24h', 'full_service'],
      ['push_24h', 'tidy_tasks'],
    ] as const) {
      const titles = new Set([1, 2, 3].map((v) => recoveryPush(step, kind, v as 1 | 2 | 3).title))
      expect(titles.size).toBe(3)
    }
  })

  it('keeps the original copy as version 1', () => {
    expect(recoveryPush('push_30m', 'full_service', 1)).toEqual({
      title: 'Your clean home is one step away! ✨',
      body: 'Still thinking about booking? Let a Tidy Pro handle the mess.',
    })
    expect(recoveryPush('push_24h', 'full_service', 1).title).toBe('Small tasks. Big relief. 🧹')
    expect(recoveryEmail({ firstName: 'Ana', kind: 'full_service', taskNames: [], token: 't', variant: 1 }).subject).toBe('A cleaner home is still within reach ✨')
  })

  it('never pitches Tidy Tasks on a Tidy Task reminder', () => {
    for (const v of [1, 2, 3] as const) {
      expect(recoveryPush('push_24h', 'tidy_tasks', v).body).not.toMatch(/full-home|for less/i)
      const email = recoveryEmail({ firstName: 'Ana', kind: 'tidy_tasks', taskNames: ['Dishes'], token: 't', variant: v })
      expect(email.html).not.toContain('Explore Tidy Tasks')
      expect(email.html).not.toMatch(/full-home/i)
    }
  })

  it('has three distinct email subjects for each kind, as plain text', () => {
    for (const kind of ['full_service', 'tidy_tasks'] as const) {
      const subjects = [1, 2, 3].map((v) => recoveryEmail({ firstName: 'Ana', kind, taskNames: ['Dishes'], token: 't', variant: v as 1 | 2 | 3 }).subject)
      expect(new Set(subjects).size).toBe(3)
      for (const subject of subjects) expect(subject).not.toContain('&')
    }
  })
})

describe('recoveryEmail', () => {
  const token = 'a'.repeat(32)

  it('greets them by first name, with both buttons going to tydioapp.com', () => {
    const { html } = recoveryEmail({ firstName: 'Ana', kind: 'full_service', taskNames: [], token })
    expect(html).toContain('Hey Ana,')
    expect(html).toContain('Continue Booking')
    expect(html).toContain('Explore Tidy Tasks')
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
    expect(links).toHaveLength(2)
    for (const link of links) expect(new URL(link).origin).toBe('https://www.tydioapp.com')
    expect(links[0]).toContain('utm_content=continue')
    expect(links[1]).toContain('utm_content=tidy_tasks')
    expect(html).toContain('Happy tidying,<br/>The Tydio Team')
  })

  it('says “there” without a first name and escapes the tasks it lists', () => {
    const { html } = recoveryEmail({ firstName: null, kind: 'tidy_tasks', taskNames: ['<b>Dishes</b>', 'B', 'C', 'D', 'E', 'F', 'G'], token })
    expect(html).toContain('Hey there,')
    expect(html).toContain('&lt;b&gt;Dishes&lt;/b&gt;')
    expect(html).not.toContain('>F<')
    expect(html).toContain('and 2 more')
  })

  it('tags the link with the click token', () => {
    const url = new URL(recoveryEmailLink('continue', token))
    expect(url.pathname).toBe('/')
    expect(url.searchParams.get('rc')).toBe(token)
    expect(url.searchParams.get('utm_campaign')).toBe('booking_recovery')
  })
})

describe('canBeReminded', () => {
  const ok = { role: 'USER', suspended_at: null, banned_at: null, booking_access_status: 'booking_allowed' }
  it('only reminds customers who can book', () => {
    expect(canBeReminded(ok)).toBe(true)
    expect(canBeReminded({ ...ok, role: 'TIDYPRO' })).toBe(false)
    expect(canBeReminded({ ...ok, suspended_at: 'x' })).toBe(false)
    expect(canBeReminded({ ...ok, banned_at: 'x' })).toBe(false)
    expect(canBeReminded({ ...ok, booking_access_status: 'waitlisted' })).toBe(false)
    expect(canBeReminded(null)).toBe(false)
  })
})

describe('summarizeRecovery', () => {
  it('counts delivery, clicks, recoveries, revenue and Tidy Task conversions', () => {
    const base = { recovered_revenue: null, recovered_kind: null, recovered_after_click: null, cancel_reason: null }
    const sequences = [
      { ...base, id: 's1', kind: 'full_service' as const, status: 'recovered' as const, recovered_revenue: '45.50', recovered_kind: 'tidy_tasks' as const, recovered_after_click: true },
      { ...base, id: 's2', kind: 'tidy_tasks' as const, status: 'recovered' as const, recovered_revenue: 30, recovered_kind: 'tidy_tasks' as const, recovered_after_click: false },
      { ...base, id: 's3', kind: 'full_service' as const, status: 'completed' as const },
      { ...base, id: 's4', kind: 'tidy_tasks' as const, status: 'cancelled' as const, cancel_reason: 'booked' },
    ]
    const msg = (sequence_id: string, step: 'push_30m' | 'email_2h' | 'push_24h', kind: 'full_service' | 'tidy_tasks', extra: object = {}) => ({
      sequence_id,
      step,
      kind,
      status: 'sent' as const,
      variant: 1 as const,
      skip_reason: null,
      devices: null,
      first_clicked_at: null,
      ...extra,
    })
    const messages = [
      msg('s1', 'push_30m', 'full_service', { first_clicked_at: 'x', variant: 2 }),
      msg('s1', 'email_2h', 'full_service'),
      msg('s2', 'push_30m', 'tidy_tasks'),
      msg('s3', 'push_30m', 'full_service', { status: 'skipped', skip_reason: 'no_push_device', variant: null }),
      msg('s3', 'email_2h', 'full_service', { first_clicked_at: 'x' }),
      msg('other', 'push_30m', 'full_service'),
    ]
    const stats = summarizeRecovery(sequences, messages)
    expect(stats).toMatchObject({
      started: 4,
      cancelled: 1,
      reached: 3,
      recovered: 2,
      recoveredAfterClick: 1,
      recoveredRevenue: 75.5,
      pitchedTidyTasks: 2,
      convertedToTidyTasks: 1,
    })
    expect(stats.recoveryRate).toBeCloseTo(2 / 3)
    const first = stats.steps.find((s) => s.step === 'push_30m')!
    expect(first).toMatchObject({ sent: 2, skipped: 1, clicked: 1, skipReasons: { no_push_device: 1 } })
    const email = stats.steps.find((s) => s.step === 'email_2h')!
    expect(email).toMatchObject({ sent: 2, clicked: 1, clickRate: 0.5 })
    expect(stats.variants.find((v) => v.step === 'push_30m' && v.variant === 2)).toMatchObject({ sent: 1, clicked: 1, recovered: 1 })
    expect(stats.variants.find((v) => v.step === 'push_30m' && v.variant === 1)).toMatchObject({ sent: 1, recovered: 1 })
  })

  it('counts email opens, with a click counting as an open, and none for pushes', () => {
    const sequences = [{ id: 's1', kind: 'full_service' as const, status: 'completed' as const, recovered_revenue: null, recovered_kind: null, recovered_after_click: null, cancel_reason: null }]
    const base = { sequence_id: 's1', kind: 'full_service' as const, status: 'sent' as const, skip_reason: null, devices: null, first_clicked_at: null }
    const stats = summarizeRecovery(sequences, [
      { ...base, step: 'email_2h', variant: 1, first_opened_at: '2026-12-02T10:00:00Z' },
      { ...base, sequence_id: 's1', step: 'push_30m', variant: 1 },
    ])
    expect(stats.steps.find((s) => s.step === 'email_2h')).toMatchObject({ opened: 1, openRate: 1 })
    expect(stats.steps.find((s) => s.step === 'push_30m')).toMatchObject({ opened: null, openRate: null })
    const clickedOnly = summarizeRecovery(sequences, [{ ...base, step: 'email_2h', variant: 2, first_clicked_at: 'x', first_opened_at: null }])
    expect(clickedOnly.variants.find((v) => v.step === 'email_2h' && v.variant === 2)).toMatchObject({ opened: 1, openRate: 1 })
  })
})

describe('matchRecoveryOpens', () => {
  const sent = '2026-12-01T20:00:00.000Z'
  it('matches by Brevo message id and keeps the first open', () => {
    const opens = matchRecoveryOpens(
      [{ id: 'm1', kind: 'tidy_tasks', variant: 2, sent_at: sent, brevo_message_id: '<a@b>', email: 'x@y.com' }],
      [
        { email: 'x@y.com', date: '2026-12-02T09:00:00.000Z', messageId: '<a@b>' },
        { email: 'x@y.com', date: '2026-12-01T21:00:00.000Z', messageId: '<a@b>' },
        { email: 'x@y.com', date: '2026-12-01T20:30:00.000Z', messageId: '<other@b>', subject: recoveryEmailSubject('tidy_tasks', 2) },
      ]
    )
    expect(opens.get('m1')).toBe('2026-12-01T21:00:00.000Z')
  })

  it('without a message id, matches address and subject after the send', () => {
    const subject = recoveryEmailSubject('full_service', 3)
    const email = { id: 'm1', kind: 'full_service' as const, variant: 3 as const, sent_at: sent, brevo_message_id: null, email: 'X@Y.com' }
    expect(matchRecoveryOpens([email], [{ email: 'x@y.com', date: '2026-12-01T22:00:00.000Z', subject }]).get('m1')).toBe('2026-12-01T22:00:00.000Z')
    // Wrong subject, earlier than the send, or another address: no match.
    expect(matchRecoveryOpens([email], [{ email: 'x@y.com', date: '2026-12-01T22:00:00.000Z', subject: recoveryEmailSubject('full_service', 1) }]).size).toBe(0)
    expect(matchRecoveryOpens([email], [{ email: 'x@y.com', date: '2026-11-30T22:00:00.000Z', subject }]).size).toBe(0)
    expect(matchRecoveryOpens([email], [{ email: 'z@y.com', date: '2026-12-01T22:00:00.000Z', subject }]).size).toBe(0)
  })
})

describe('recoveryPreview', () => {
  it('shows pushes as sent and emails with an example customer', () => {
    expect(recoveryPreview('push_24h', 'tidy_tasks', 2)).toEqual({ channel: 'push', ...recoveryPush('push_24h', 'tidy_tasks', 2) })
    const email = recoveryPreview('email_2h', 'tidy_tasks', 1)
    expect(email.channel).toBe('email')
    if (email.channel === 'email') {
      expect(email.subject).toBe('Your Tidy Tasks are still waiting ✨')
      expect(email.html).toContain('Hey Jordan')
      expect(email.html).toContain('Scrub the shower')
    }
  })
})

describe('backfill timing', () => {
  it('sends straight away outside quiet hours, else at 9 a.m. local', () => {
    const evening = new Date('2026-12-02T00:20:00Z') // 7:20 p.m. Eastern
    expect(firstSendableTime(evening, NY)).toEqual(evening)
    const night = new Date('2026-12-02T03:00:00Z') // 10 p.m. Eastern
    expect(firstSendableTime(night, NY).toISOString()).toBe('2026-12-02T14:00:00.000Z')
  })

  it('with push: push now, email 1½ hours later, last push the next day', () => {
    const now = new Date('2026-12-02T00:20:00Z')
    const anchorAt = new Date(now.getTime() - 30 * 60_000).toISOString()
    const later = (m: number) => new Date(now.getTime() + m * 60_000)
    expect(nextRecoveryAction({ anchorAt, timeZone: 'America/Los_Angeles', messages: [] }, now)).toEqual({ action: 'send', step: 'push_30m' })
    const pushed: StepRecord[] = [{ step: 'push_30m', status: 'sent', sent_at: now.toISOString() }]
    expect(nextRecoveryAction({ anchorAt, timeZone: 'America/Los_Angeles', messages: pushed }, later(89))).toEqual({ action: 'wait', reason: 'not_due' })
    expect(nextRecoveryAction({ anchorAt, timeZone: 'America/Los_Angeles', messages: pushed }, later(90))).toEqual({ action: 'send', step: 'email_2h' })
  })

  it('without push: the email goes now', () => {
    const now = new Date('2026-12-02T00:20:00Z')
    const anchorAt = new Date(now.getTime() - 120 * 60_000).toISOString()
    const skipped: StepRecord[] = [{ step: 'push_30m', status: 'skipped', sent_at: null }]
    expect(nextRecoveryAction({ anchorAt, timeZone: NY, messages: skipped }, now)).toEqual({ action: 'send', step: 'email_2h' })
  })
})

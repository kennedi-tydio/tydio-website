/* eslint-disable @typescript-eslint/no-explicit-any -- test-only chainable Supabase query mock */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  emailShell: (body: string) => body,
  escapeHtml: (value: string) => value,
  TYDIO_ADMIN_EMAIL: 'admin@example.com',
}))
vi.mock('@/lib/legal/contractorAgreement', () => ({ hasSignedCurrentAgreement: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/sms', () => ({
  canSendSms: (consent: string | null, phone: string | null) => consent === 'opted_in' && !!phone,
  sendSmsForPayload: vi.fn().mockResolvedValue(undefined),
}))

import { sendEmail } from '@/lib/email'
import { sendSmsForPayload } from '@/lib/sms'
import { customersNearbySentence, onboardingReminderDue, onboardingReminderText, onboardingTextDue, remainingSteps, sendOnboardingReminders } from './onboardingReminders'

const email = vi.mocked(sendEmail)
const sms = vi.mocked(sendSmsForPayload)
const now = new Date('2026-11-05T15:00:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000).toISOString()

const finished = {
  terms_accepted: true,
  cleaner_status: 'approved',
  email_notifications_enabled: true,
  profile_photo_url: 'x.jpg',
  bio: 'Hi',
  availability: { mon: [['09:00', '17:00']] },
  stripe_onboarding_completed: true,
  travel_radius_miles: 10,
  services_provided: ['taskBased'],
  latitude: 1,
  longitude: 1,
  has_push: true,
}

function cleaner(overrides: any = {}) {
  return { id: 'p1', created_at: daysAgo(3.5), onboarding_reminder_sent_at: null, onboarding_final_reminder_sent_at: null, ...finished, bio: null, ...overrides }
}

const goodProfile = { id: 'p1', email: 'pro@example.com', first_name: 'Nia', last_name: 'T', email_verified_at: daysAgo(4), booking_access_status: 'booking_allowed', suspended_at: null, banned_at: null }

function fakeAdmin(rows: any[], profile: any = goodProfile, check: any = null, customers: any[] = []) {
  const updates: any[] = []
  const admin = {
    from: (table: string) => {
      let isUpdate = false
      let customerQuery = false
      const chain: any = {
        select: () => chain,
        update: (values: any) => {
          isUpdate = true
          updates.push(values)
          return chain
        },
        eq: (column: string, value: string) => {
          if (column === 'role' && value === 'USER') customerQuery = true
          return chain
        },
        order: () => chain,
        range: () => chain,
        is: () => chain,
        lte: () => chain,
        gt: () => chain,
        or: () => chain,
        in: () => chain,
        then: (resolve: any) => {
          if (isUpdate) return resolve({ data: [{ id: 'p1' }], error: null })
          if (table === 'profiles' && customerQuery) return resolve({ data: customers, error: null })
          if (table === 'user_addresses') return resolve({ data: [], error: null })
          if (table === 'profiles') return resolve({ data: profile ? [profile] : [] })
          if (table === 'push_subscriptions') return resolve({ data: rows.map((r) => ({ profile_id: r.id })), error: null })
          if (table === 'background_checks') return resolve({ data: check ? [{ pro_id: 'p1', ...check }] : [] })
          return resolve({ data: rows, error: null })
        },
      }
      return chain
    },
  } as any
  return { admin, updates }
}

beforeEach(() => {
  email.mockClear()
  sms.mockClear()
})

describe('onboardingReminderDue', () => {
  const base = { onboarding_reminder_sent_at: null, onboarding_final_reminder_sent_at: null }
  it('waits until 3 days', () => expect(onboardingReminderDue({ ...base, created_at: daysAgo(2.9) }, now)).toBeNull())
  it('sends the first at 3 days', () => expect(onboardingReminderDue({ ...base, created_at: daysAgo(3) }, now)).toBe('first'))
  it('sends the first only once', () =>
    expect(onboardingReminderDue({ ...base, onboarding_reminder_sent_at: daysAgo(1), created_at: daysAgo(4) }, now)).toBeNull())
  it('sends the final at 7 days, even if the first was missed', () => expect(onboardingReminderDue({ ...base, created_at: daysAgo(7) }, now)).toBe('final'))
  it('sends the final only once', () =>
    expect(onboardingReminderDue({ ...base, onboarding_final_reminder_sent_at: daysAgo(1), created_at: daysAgo(8) }, now)).toBeNull())
  it('leaves old accounts alone', () => expect(onboardingReminderDue({ ...base, created_at: daysAgo(30) }, now)).toBeNull())
})

describe('remainingSteps', () => {
  it('is empty once everything is done', () => expect(remainingSteps(cleaner({ bio: 'Hi' }), null, true)).toEqual([]))
  it('lists the agreement and background check before profile steps', () => {
    const steps = remainingSteps(cleaner({ terms_accepted: false, cleaner_status: 'applied' }), null, false)
    expect(steps.map((s) => s.label)).toEqual(['Sign your contractor agreement', 'Start your background check', 'Write your bio'])
  })
  it('does not ask for anything while a background check is pending', () => {
    const steps = remainingSteps(cleaner({ cleaner_status: 'applied', bio: 'Hi' }), { status: 'pending', requested_at: 'x', link_sent_at: 'x', submitted_at: 'x', denied_at: null }, true)
    expect(steps).toEqual([])
  })
})

describe('sendOnboardingReminders', () => {
  it('emails only the cleaner at 3 days', async () => {
    const { admin, updates } = fakeAdmin([cleaner()])
    expect(await sendOnboardingReminders(admin, now)).toEqual({ first: 1, final: 0, texts: 0, failed: 0 })
    expect(updates[0]).toHaveProperty('onboarding_reminder_sent_at')
    expect(email).toHaveBeenCalledTimes(1)
    expect(email.mock.calls[0][0].to[0].email).toBe('pro@example.com')
  })

  it('emails the cleaner and the admin at 7 days', async () => {
    const { admin, updates } = fakeAdmin([cleaner({ created_at: daysAgo(7.2), onboarding_reminder_sent_at: daysAgo(4) })])
    expect(await sendOnboardingReminders(admin, now)).toEqual({ first: 0, final: 1, texts: 0, failed: 0 })
    expect(updates[0]).toHaveProperty('onboarding_final_reminder_sent_at')
    expect(email.mock.calls.map((c) => c[0].to[0].email)).toEqual(['pro@example.com', 'admin@example.com'])
  })

  it('still tells the admin when the cleaner has turned emails off', async () => {
    const { admin } = fakeAdmin([cleaner({ created_at: daysAgo(7.2), email_notifications_enabled: false })])
    await sendOnboardingReminders(admin, now)
    expect(email.mock.calls.map((c) => c[0].to[0].email)).toEqual(['admin@example.com'])
  })

  it('skips cleaners who have finished', async () => {
    const { admin, updates } = fakeAdmin([cleaner({ bio: 'Hi' })])
    expect(await sendOnboardingReminders(admin, now)).toEqual({ first: 0, final: 0, texts: 0, failed: 0 })
    expect(updates).toEqual([])
    expect(email).not.toHaveBeenCalled()
  })

  it('skips unverified, banned, and failed-check cleaners', async () => {
    for (const [profile, check] of [
      [{ ...goodProfile, email_verified_at: null }, null],
      [{ ...goodProfile, banned_at: daysAgo(1) }, null],
      [goodProfile, { status: 'failed', requested_at: 'x', link_sent_at: 'x', submitted_at: 'x', denied_at: null }],
    ] as const) {
      const { admin } = fakeAdmin([cleaner({ cleaner_status: 'applied' })], profile, check)
      expect(await sendOnboardingReminders(admin, now)).toEqual({ first: 0, final: 0, texts: 0, failed: 0 })
    }
    expect(email).not.toHaveBeenCalled()
  })

  it('texts the cleaner too when they opted in to texts', async () => {
    const { admin, updates } = fakeAdmin([cleaner({ cleaner_status: 'applied', phone: '+15555550123', sms_consent: 'opted_in' })])
    expect(await sendOnboardingReminders(admin, now)).toEqual({ first: 1, final: 0, texts: 1, failed: 0 })
    expect(updates.map((u) => Object.keys(u)[0])).toEqual(['onboarding_reminder_sent_at', 'onboarding_text_sent_at'])
    expect(sms.mock.calls[0][0]).toBe('+15555550123')
    expect(sms.mock.calls[0][1].body).toContain('Next: Start your background check (+1 more).')
  })

  it('texts a Tidy Pro who signed up long ago, with no email', async () => {
    const { admin, updates } = fakeAdmin([
      cleaner({ created_at: daysAgo(40), onboarding_reminder_sent_at: daysAgo(37), onboarding_final_reminder_sent_at: daysAgo(33), phone: '+15555550123', sms_consent: 'opted_in' }),
    ])
    expect(await sendOnboardingReminders(admin, now)).toEqual({ first: 0, final: 0, texts: 1, failed: 0 })
    expect(updates).toEqual([{ onboarding_text_sent_at: now.toISOString() }])
    expect(email).not.toHaveBeenCalled()
    expect(sms.mock.calls[0][1].body).toContain("you're a few steps away")
  })

  it('sends the final text at 7 days', async () => {
    const { admin } = fakeAdmin([
      cleaner({ created_at: daysAgo(7.2), onboarding_reminder_sent_at: daysAgo(4.2), onboarding_text_sent_at: daysAgo(4.2), phone: '+15555550123', sms_consent: 'opted_in' }),
    ])
    expect(await sendOnboardingReminders(admin, now)).toEqual({ first: 0, final: 1, texts: 1, failed: 0 })
    expect(sms.mock.calls[0][1].body).toContain("customers can't book you")
  })

  it('says how many customers live within their travel radius', async () => {
    const customers = [
      { id: 'c1', first_name: 'A', last_name: null, zip_code: '30305' }, // Buckhead, ~1 mi
      { id: 'c2', first_name: 'B', last_name: null, zip_code: '30308' }, // Midtown, ~5 mi
      { id: 'c3', first_name: 'C', last_name: null, zip_code: '30901' }, // Augusta, far away
    ]
    const pro = cleaner({ cleaner_status: 'applied', latitude: 33.84, longitude: -84.37, phone: '+15555550123', sms_consent: 'opted_in' })
    const { admin } = fakeAdmin([pro], goodProfile, null, customers)
    await sendOnboardingReminders(admin, now)
    expect(email.mock.calls[0][0].htmlContent).toContain('2 customers on Tydio live in your area.')
    expect(sms.mock.calls[0][1].body).toContain('2 customers on Tydio live in your area. Next:')
  })

  it('measures from their ZIP when they have no address yet, and leaves out a zero', async () => {
    const customers = [{ id: 'c1', first_name: 'A', last_name: null, zip_code: '30253' }]
    const noAddress = { cleaner_status: 'applied', latitude: null, longitude: null, travel_radius_miles: null }
    const near = fakeAdmin([cleaner(noAddress)], { ...goodProfile, zip_code: '30253' }, null, customers)
    await sendOnboardingReminders(near.admin, now)
    expect(email.mock.calls[0][0].htmlContent).toContain('1 customer on Tydio lives in your area.')
    email.mockClear()
    const far = fakeAdmin([cleaner(noAddress)], { ...goodProfile, zip_code: '30901' }, null, customers)
    await sendOnboardingReminders(far.admin, now)
    expect(email.mock.calls[0][0].htmlContent).not.toContain('in your area')
  })

  it('does not text without SMS consent or a phone', async () => {
    for (const extra of [{ phone: '+15555550123', sms_consent: 'declined' }, { phone: null, sms_consent: 'opted_in' }]) {
      const { admin } = fakeAdmin([cleaner(extra)])
      await sendOnboardingReminders(admin, now)
    }
    expect(sms).not.toHaveBeenCalled()
    expect(email).toHaveBeenCalledTimes(2)
  })
})

describe('onboardingTextDue', () => {
  it('waits until 3 days', () => expect(onboardingTextDue({ created_at: daysAgo(2.9) }, now)).toBeNull())
  it('sends the first at any age after 3 days', () => expect(onboardingTextDue({ created_at: daysAgo(60) }, now)).toBe('first'))
  it('waits 4 days after the first before the final', () => {
    expect(onboardingTextDue({ created_at: daysAgo(60), onboarding_text_sent_at: daysAgo(3.9) }, now)).toBeNull()
    expect(onboardingTextDue({ created_at: daysAgo(60), onboarding_text_sent_at: daysAgo(4) }, now)).toBe('final')
  })
  it('stops after the final', () =>
    expect(onboardingTextDue({ created_at: daysAgo(60), onboarding_text_sent_at: daysAgo(9), onboarding_final_text_sent_at: daysAgo(5) }, now)).toBeNull())
})

describe('onboardingReminderText', () => {
  it('names the next step and links to onboarding', () => {
    const t = onboardingReminderText('first', 'Nia', [{ label: 'Write your bio', href: '/pro/onboarding' }], 'https://www.tydioapp.com')
    expect(t.body).toBe("Hi Nia, you're a few steps away from getting jobs on Tydio. Next: Write your bio. Finish here:")
    expect(t.url).toBe('https://www.tydioapp.com/pro/onboarding')
  })
})

describe('customersNearbySentence', () => {
  it('leaves out zero and unknown', () => {
    expect(customersNearbySentence(0)).toBeNull()
    expect(customersNearbySentence(null)).toBeNull()
  })
  it('counts one or many', () => {
    expect(customersNearbySentence(1)).toBe('1 customer on Tydio lives in your area.')
    expect(customersNearbySentence(1200)).toBe('1,200 customers on Tydio live in your area.')
  })
})

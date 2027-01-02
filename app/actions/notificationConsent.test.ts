import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/auth/session', () => ({ getSession: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/marketingContacts', () => ({ addMarketingContact: vi.fn(), removeMarketingContact: vi.fn() }))
vi.mock('@/lib/onboardingComplete', () => ({ notifyIfOnboardingComplete: vi.fn() }))

import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { addMarketingContact, removeMarketingContact } from '@/lib/marketingContacts'
import { setEmailNotificationsAction } from './notificationConsent'

const customer = {
  email: 'ana@example.com',
  first_name: 'Ana',
  last_name: 'Lee',
  zip_code: '30305',
  marketing_opt_in_at: '2026-10-01T00:00:00Z' as string | null,
}

function setup(role: 'USER' | 'TIDYPRO', profile = customer, updateError: unknown = null) {
  vi.mocked(getSession).mockResolvedValue({ profileId: 'p1', role, email: profile.email } as never)
  vi.mocked(createAdminClient).mockReturnValue({
    from: () => ({
      update: () => ({ eq: async () => ({ error: updateError }) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }),
    }),
  } as never)
}

beforeEach(() => {
  vi.mocked(addMarketingContact).mockReset().mockResolvedValue(undefined)
  vi.mocked(removeMarketingContact).mockReset().mockResolvedValue(undefined)
})

describe('setEmailNotificationsAction', () => {
  it('re-adds an opted-in customer to the marketing list when they turn email on', async () => {
    setup('USER')
    expect(await setEmailNotificationsAction(true)).toEqual({ success: true })
    expect(addMarketingContact).toHaveBeenCalledWith({
      email: 'ana@example.com', firstName: 'Ana', lastName: 'Lee', zipCode: '30305', role: 'USER',
    })
  })

  it('does not add a customer who never opted in to marketing', async () => {
    setup('USER', { ...customer, marketing_opt_in_at: null })
    expect(await setEmailNotificationsAction(true)).toEqual({ success: true })
    expect(addMarketingContact).not.toHaveBeenCalled()
  })

  it('removes a customer from the marketing list when they turn email off', async () => {
    setup('USER')
    expect(await setEmailNotificationsAction(false)).toEqual({ success: true })
    expect(removeMarketingContact).toHaveBeenCalledWith('ana@example.com', 'USER')
    expect(addMarketingContact).not.toHaveBeenCalled()
  })

  it('leaves the list alone when the save fails or it is a Tidy Pro', async () => {
    setup('USER', customer, { message: 'down' })
    expect(await setEmailNotificationsAction(true)).toHaveProperty('error')
    setup('TIDYPRO')
    await setEmailNotificationsAction(true)
    await setEmailNotificationsAction(false)
    expect(addMarketingContact).not.toHaveBeenCalled()
    expect(removeMarketingContact).not.toHaveBeenCalled()
  })

  it('still saves the setting when Brevo fails', async () => {
    setup('USER')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(addMarketingContact).mockRejectedValue(new Error('Brevo down'))
    vi.mocked(removeMarketingContact).mockRejectedValue(new Error('Brevo down'))
    expect(await setEmailNotificationsAction(true)).toEqual({ success: true })
    expect(await setEmailNotificationsAction(false)).toEqual({ success: true })
  })
})

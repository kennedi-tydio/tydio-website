import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/app/actions/notificationConsent', () => ({
  getPushDeviceStatusAction: vi.fn(),
  setPushConsentAction: vi.fn().mockResolvedValue({ success: true }),
  subscribeToPushAction: vi.fn().mockResolvedValue({ success: true }),
}))

import { getPushDeviceStatusAction, setPushConsentAction, subscribeToPushAction } from '@/app/actions/notificationConsent'
import { disablePushNotifications, enablePushNotifications } from './pushSubscription'

const status = vi.mocked(getPushDeviceStatusAction)
const sub = (endpoint: string) => ({ endpoint, getKey: () => new Uint8Array([1]).buffer, unsubscribe: vi.fn().mockResolvedValue(true) })

let existing: ReturnType<typeof sub> | null
const subscribe = vi.fn()
const requestPermission = vi.fn()

// An installed iPhone app where notifications are already allowed.
beforeEach(() => {
  vi.clearAllMocks()
  existing = sub('phone')
  subscribe.mockReset().mockResolvedValue(sub('fresh'))
  requestPermission.mockReset().mockResolvedValue('denied')
  const pushManager = { getSubscription: async () => existing, subscribe }
  const registration = { pushManager }
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'AAAA')
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }), PushManager: class {}, atob })
  vi.stubGlobal('navigator', { serviceWorker: { ready: Promise.resolve(registration), getRegistration: async () => registration } })
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission })
})

describe('enablePushNotifications', () => {
  it("connects a second account with the phone's existing subscription, without prompting or subscribing again", async () => {
    status.mockResolvedValue({ thisAccount: false, otherAccount: true })
    expect(await enablePushNotifications({ declineOnRefusal: false })).toEqual({ success: true })
    expect(vi.mocked(subscribeToPushAction).mock.calls[0][0].endpoint).toBe('phone')
    expect(subscribe).not.toHaveBeenCalled()
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('replaces a subscription the server dropped as dead', async () => {
    status.mockResolvedValue({ thisAccount: false, otherAccount: false })
    expect(await enablePushNotifications()).toEqual({ success: true })
    expect(existing!.unsubscribe).toHaveBeenCalled()
    expect(vi.mocked(subscribeToPushAction).mock.calls[0][0].endpoint).toBe('fresh')
  })

  it('reports a refused subscribe without changing consent', async () => {
    existing = null
    subscribe.mockRejectedValue(new Error('needs a user gesture'))
    expect(await enablePushNotifications({ declineOnRefusal: false })).toHaveProperty('error')
    expect(setPushConsentAction).not.toHaveBeenCalled()
  })
})

describe('disablePushNotifications', () => {
  it.each([
    [true, 0],
    [false, 1],
  ])('with the other account connected: %s, unsubscribes the phone %i times', async (otherAccount, times) => {
    status.mockResolvedValue({ thisAccount: false, otherAccount })
    await disablePushNotifications()
    expect(existing!.unsubscribe).toHaveBeenCalledTimes(times)
  })
})

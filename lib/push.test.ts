import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  rows: [] as { profile_id: string; endpoint: string; p256dh: string; auth: string }[],
  deleted: [] as [string, string][],
}))
vi.mock('web-push', () => ({ default: { setVapidDetails: vi.fn(), sendNotification: vi.fn() } }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: async (_c: string, id: string) => ({ data: state.rows.filter((r) => r.profile_id === id) }) }),
      delete: () => ({ eq: async (c: string, v: string) => void state.deleted.push([c, v]) }),
    }),
  }),
}))

import webpush from 'web-push'
import { sendPush, sendPushWithResults, type DeviceResult } from '@/lib/push'

const send = vi.mocked(webpush.sendNotification)
const row = (profile_id: string, endpoint: string) => ({ profile_id, endpoint, p256dh: 'k', auth: 'a' })

// One phone with a customer and a Tidy Pro account on it.
beforeEach(() => {
  vi.stubEnv('VAPID_PUBLIC_KEY', 'pub')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'priv')
  state.rows = [row('customer', 'phone'), row('pro', 'phone')]
  state.deleted = []
  send.mockReset().mockResolvedValue({} as never)
})

describe('sendPush with two accounts on one device', () => {
  it('reaches the phone for either account', async () => {
    expect(await sendPush('customer', 't', 'b', '/')).toBe(1)
    expect(await sendPush('pro', 't', 'b', '/')).toBe(1)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('sends a shared announcement once and counts both accounts as reached', async () => {
    const shared = new Map<string, Promise<DeviceResult>>()
    const results = await Promise.all(['customer', 'pro'].map((id) => sendPushWithResults(id, 't', 'b', '/', undefined, shared)))
    expect(results).toEqual([[null], [null]])
    expect(send).toHaveBeenCalledTimes(1)
    expect(shared.size).toBe(1)
  })

  it('removes a dead device for every account', async () => {
    send.mockRejectedValue({ statusCode: 410 })
    expect(await sendPush('customer', 't', 'b', '/')).toBe(0)
    expect(state.deleted).toEqual([['endpoint', 'phone']])
  })

  it.each([
    [{ statusCode: 410 }, 'gone'],
    [{ statusCode: 403 }, 'refused'],
    [{ statusCode: 429 }, 'busy'],
    [{ statusCode: 503 }, 'busy'],
    [new Error('ECONNRESET'), 'network'],
  ])('says why a push missed (%o)', async (err, reason) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    send.mockRejectedValue(err)
    expect(await sendPushWithResults('customer', 't', 'b', '/')).toEqual([reason])
  })
})

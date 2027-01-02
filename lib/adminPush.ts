import type { createAdminClient } from '@/lib/supabase/admin'
import type { PushMissReason } from '@/lib/push'

// Admin-composed push notifications (/admin/push-notifications).
// Only profiles with at least one push_subscriptions row can receive
// anything, so every audience is drawn from that set.

export const PUSH_AUDIENCES = ['all', 'customers', 'pros', 'selected'] as const
export type PushAudience = (typeof PUSH_AUDIENCES)[number]

export const PUSH_TITLE_MAX = 60
export const PUSH_BODY_MAX = 200

export type PushRecipient = {
  id: string
  role: 'USER' | 'TIDYPRO' | 'ADMIN'
  email: string
  firstName: string | null
  lastName: string | null
  devices: number
  // Earliest subscription across their devices.
  subscribedAt: string
}

// Someone a push didn't reach.
export type PushMiss = { profileId: string; reason: PushMissReason }

export const PUSH_MISS_TEXT: Record<PushMissReason, string> = {
  gone: 'Their phone no longer accepts our notifications. They most likely deleted Tydio from their home screen or turned notifications off in their phone settings.',
  refused: 'Apple or Google refused the notification. Let your developer know if this keeps happening.',
  busy: 'Apple’s or Google’s notification service was busy or down. Sending it again should work.',
  network: 'We couldn’t connect to Apple’s or Google’s notification service. Sending it again should work.',
  removed: 'Their phone was disconnected just before the push went out.',
}

// Where to look for a push that failed on several devices: the one worth retrying first.
const MISS_ORDER: PushMissReason[] = ['busy', 'network', 'refused', 'gone', 'removed']
export function mainMissReason(results: (PushMissReason | null)[]): PushMissReason {
  return MISS_ORDER.find((reason) => results.includes(reason)) ?? 'removed'
}

export type PushPerson = { id: string; role: 'USER' | 'TIDYPRO' | 'ADMIN'; email: string; firstName: string | null; lastName: string | null }

export function pushPersonName(p: PushPerson): string {
  return [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email
}

// People who said yes to push but have no phone connected, so no push can reach them. Happens
// after they delete the app or iOS drops the connection.
export async function listDisconnectedPeople(admin: ReturnType<typeof createAdminClient>): Promise<PushPerson[]> {
  const [{ data: customers, error }, { data: pros, error: prosError }, { data: subs, error: subsError }] = await Promise.all([
    admin.from('profiles').select('id').eq('role', 'USER').eq('push_consent', 'opted_in'),
    admin.from('tidypro_profiles').select('id').eq('push_consent', 'opted_in'),
    admin.from('push_subscriptions').select('profile_id'),
  ])
  if (error || prosError || subsError) throw error ?? prosError ?? subsError
  const connected = new Set((subs ?? []).map((s) => s.profile_id))
  return loadPushPeople(admin, [...(customers ?? []), ...(pros ?? [])].map((p) => p.id).filter((id) => !connected.has(id)))
}

export async function loadPushPeople(admin: ReturnType<typeof createAdminClient>, ids: string[]): Promise<PushPerson[]> {
  if (ids.length === 0) return []
  const { data, error } = await admin.from('profiles').select('id, role, email, first_name, last_name').in('id', [...new Set(ids)])
  if (error) throw error
  return (data ?? [])
    .map((p) => ({ id: p.id, role: p.role, email: p.email, firstName: p.first_name, lastName: p.last_name }))
    .sort((a, b) => a.email.localeCompare(b.email))
}

// A miss ready to show to the admin.
export type MissedPerson = { profileId: string; name: string; email: string | null; role: PushPerson['role'] | null; why: string }

export async function describeMisses(admin: ReturnType<typeof createAdminClient>, misses: PushMiss[]): Promise<MissedPerson[]> {
  const people = new Map((await loadPushPeople(admin, misses.map((m) => m.profileId))).map((p) => [p.id, p]))
  return misses.map((m) => {
    const p = people.get(m.profileId)
    return {
      profileId: m.profileId,
      name: p ? pushPersonName(p) : 'Deleted account',
      email: p?.email ?? null,
      role: p?.role ?? null,
      why: PUSH_MISS_TEXT[m.reason],
    }
  })
}

export type AdminPushInput = {
  audience: PushAudience
  selectedIds: string[]
  title: string
  body: string
  url: string
}

export function parseAdminPushForm(formData: FormData): AdminPushInput | { error: string } {
  const audience = formData.get('audience') as PushAudience
  if (!PUSH_AUDIENCES.includes(audience)) return { error: 'Choose who to send to.' }

  const title = ((formData.get('title') as string) ?? '').trim()
  const body = ((formData.get('body') as string) ?? '').trim()
  const url = ((formData.get('url') as string) ?? '').trim() || '/'
  const selectedIds = formData.getAll('ids').map(String).filter(Boolean)

  if (!title) return { error: 'Subject is required.' }
  if (title.length > PUSH_TITLE_MAX) return { error: `Subject must be ${PUSH_TITLE_MAX} characters or fewer.` }
  if (!body) return { error: 'Body is required.' }
  if (body.length > PUSH_BODY_MAX) return { error: `Body must be ${PUSH_BODY_MAX} characters or fewer.` }
  // Same-site paths only, so a notification can't send people off to another domain.
  if (!url.startsWith('/') || url.startsWith('//')) return { error: 'Link must be a path on the site, like /pro/dashboard.' }
  if (audience === 'selected' && selectedIds.length === 0) return { error: 'Select at least one person.' }

  return { audience, selectedIds, title, body, url }
}

// Everyone who currently has a subscribed device, with a device count.
export async function listPushRecipients(admin: ReturnType<typeof createAdminClient>): Promise<PushRecipient[]> {
  const { data: subs, error } = await admin.from('push_subscriptions').select('profile_id, created_at')
  if (error) throw error

  const devicesByProfile = new Map<string, number>()
  const firstSubscribed = new Map<string, string>()
  for (const s of subs ?? []) {
    devicesByProfile.set(s.profile_id, (devicesByProfile.get(s.profile_id) ?? 0) + 1)
    const earliest = firstSubscribed.get(s.profile_id)
    if (!earliest || s.created_at < earliest) firstSubscribed.set(s.profile_id, s.created_at)
  }
  if (devicesByProfile.size === 0) return []

  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('id, role, email, first_name, last_name')
    .in('id', [...devicesByProfile.keys()])
  if (profilesError) throw profilesError

  return (profiles ?? [])
    .map((p) => ({
      id: p.id,
      role: p.role,
      email: p.email,
      firstName: p.first_name,
      lastName: p.last_name,
      devices: devicesByProfile.get(p.id) ?? 0,
      subscribedAt: firstSubscribed.get(p.id) ?? '',
    }))
    .sort((a, b) => a.email.localeCompare(b.email))
}

export function pickRecipients(all: PushRecipient[], audience: PushAudience, selectedIds: string[]): PushRecipient[] {
  if (audience === 'all') return all.filter((r) => r.role !== 'ADMIN')
  if (audience === 'customers') return all.filter((r) => r.role === 'USER')
  if (audience === 'pros') return all.filter((r) => r.role === 'TIDYPRO')
  const wanted = new Set(selectedIds)
  return all.filter((r) => wanted.has(r.id))
}

import { createAdminClient } from '@/lib/supabase/admin'
import { PUSH_MISS_TEXT, describeMisses, listDisconnectedPeople, listPushRecipients, pushPersonName } from '@/lib/adminPush'
import PushNotificationForm from './PushNotificationForm'
import ScheduledPushes, { type ScheduledPush } from './ScheduledPushes'
import SubscriberList from './SubscriberList'

export default async function PushNotificationsPage() {
  const admin = createAdminClient()
  const [allRecipients, { data: scheduledRows }, disconnected] = await Promise.all([
    listPushRecipients(admin),
    // Upcoming pushes, plus recent ones that went out or failed.
    admin
      .from('admin_push_scheduled_sends')
      .select('id, audience, profile_ids, title, body, send_at, status, sent_count, device_count, missed_count, missed, error')
      .neq('status', 'canceled')
      .order('send_at', { ascending: false })
      .limit(50),
    listDisconnectedPeople(admin),
  ])
  const recipients = allRecipients.filter((r) => r.role !== 'ADMIN')
  const customers = recipients.filter((r) => r.role === 'USER').length
  const pros = recipients.filter((r) => r.role === 'TIDYPRO').length

  const missedPeople = new Map(
    (await describeMisses(admin, (scheduledRows ?? []).flatMap((r) => r.missed ?? []))).map((m) => [`${m.profileId}:${m.why}`, m])
  )
  const scheduled: ScheduledPush[] = (scheduledRows ?? []).map((r) => ({
    id: r.id,
    audience: r.audience,
    recipients: r.profile_ids.length,
    title: r.title,
    body: r.body,
    sendAt: r.send_at,
    status: r.status,
    sentCount: r.sent_count,
    deviceCount: r.device_count,
    missedCount: r.missed_count,
    missed: r.missed && r.missed.flatMap((m) => missedPeople.get(`${m.profileId}:${PUSH_MISS_TEXT[m.reason]}`) ?? []),
    error: r.error,
  }))

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900 mb-1">Push Notifications</h1>
      <p className="text-sm text-slate-500 mb-6">
        Only people who turned on push notifications can get these. Right now that&apos;s {customers}{' '}
        {customers === 1 ? 'customer' : 'customers'} and {pros} Tidy {pros === 1 ? 'Pro' : 'Pros'}.
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] items-start">
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
          <PushNotificationForm recipients={recipients} />
        </div>
        <div className="space-y-6">
          <SubscriberList recipients={recipients} />
          {disconnected.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
              <h2 className="font-semibold text-slate-900 text-sm mb-1">Turned push on, but no phone connected ({disconnected.length})</h2>
              <p className="text-xs text-slate-500 mb-3">
                Pushes can&apos;t reach them, and they aren&apos;t counted in a send. They reconnect by opening Tydio from their home screen and signing in to this account.
              </p>
              <ul className="rounded-lg border border-slate-100 divide-y divide-slate-100">
                {disconnected.map((p) => (
                  <li key={p.id} className="px-3 py-2 text-sm">
                    <span className="block text-slate-900 truncate">{pushPersonName(p)}</span>
                    <span className="block text-xs text-slate-500 truncate">
                      {p.role === 'TIDYPRO' ? 'Tidy Pro' : 'Customer'} · {p.email}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <ScheduledPushes pushes={scheduled} />
    </div>
  )
}

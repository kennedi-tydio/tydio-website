import { createAdminClient } from '@/lib/supabase/admin'
import { listPushRecipients } from '@/lib/adminPush'
import PushNotificationForm from './PushNotificationForm'
import ScheduledPushes, { type ScheduledPush } from './ScheduledPushes'
import SubscriberList from './SubscriberList'

export default async function PushNotificationsPage() {
  const admin = createAdminClient()
  const [allRecipients, { data: scheduledRows }] = await Promise.all([
    listPushRecipients(admin),
    // Upcoming pushes, plus recent ones that went out or failed.
    admin
      .from('admin_push_scheduled_sends')
      .select('id, audience, profile_ids, title, body, send_at, status, sent_count, device_count, missed_count, error')
      .neq('status', 'canceled')
      .order('send_at', { ascending: false })
      .limit(50),
  ])
  const recipients = allRecipients.filter((r) => r.role !== 'ADMIN')
  const customers = recipients.filter((r) => r.role === 'USER').length
  const pros = recipients.filter((r) => r.role === 'TIDYPRO').length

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
        <SubscriberList recipients={recipients} />
      </div>

      <ScheduledPushes pushes={scheduled} />
    </div>
  )
}

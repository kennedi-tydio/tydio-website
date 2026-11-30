import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import NotificationConsentModal from '@/app/components/NotificationConsentModal'
import NotificationConsentBanner from '@/app/components/NotificationConsentBanner'
import AccountNotice from '@/app/components/AccountNotice'
import PostHogIdentify from '@/app/components/PostHogIdentify'
import { SUSPENDED_MESSAGE } from '@/lib/accountSuspension'
import { hasAcceptedCurrentVersions } from '@/lib/legal/legalAcceptances'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession()
  if (!session || session.role !== 'USER') redirect('/login')

  const admin = createAdminClient()
  const { data: profile } = await admin
    .from('profiles')
    .select('phone, sms_phone, sms_consent, push_consent, booking_access_status, suspended_at')
    .eq('id', session.profileId)
    .maybeSingle()

  // Waitlisted customers can use the dashboard (profile, Tidy Tasks) but can't
  // book; the dashboard shows a banner and /book redirects back. Denied accounts
  // only see /waitlist.
  if (profile?.booking_access_status === 'denied') redirect('/waitlist')

  // A new version of the Terms or Privacy Policy has to be accepted before going on.
  if (!(await hasAcceptedCurrentVersions(admin, session.profileId))) redirect('/legal/accept')

  return (
    <>
      <PostHogIdentify profileId={session.profileId} role={session.role} />
      {profile?.suspended_at && <AccountNotice title="Account suspended">{SUSPENDED_MESSAGE}</AccountNotice>}
      <NotificationConsentModal
        initialPhone={profile?.sms_phone || profile?.phone || null}
        smsConsent={profile?.sms_consent ?? null}
        pushConsent={profile?.push_consent ?? null}
        confirmSmsOptOut
      />
      <NotificationConsentBanner
        smsConsent={profile?.sms_consent ?? null}
        pushConsent={profile?.push_consent ?? null}
        notificationsHref="/dashboard/profile/notifications"
      />
      {children}
    </>
  )
}

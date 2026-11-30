import type { createAdminClient } from '@/lib/supabase/admin'
import type { NotificationPayload } from '@/lib/notifications'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { textingPhone } from '@/lib/smsPhone'

type Admin = ReturnType<typeof createAdminClient>

function siteUrl(path: string): string {
  return `${process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'}${path}`
}

// 'admin': an admin let them in with Grant Access. 'area': Tydio opened in their ZIP.
export function offWaitlistPayload(role: string | null, reason: 'admin' | 'area' = 'admin'): NotificationPayload {
  if (role === 'TIDYPRO') {
    return {
      title: "You're off the Tydio waitlist!",
      body: "You're off the waitlist! Your Tidy Pro account is ready. Sign in to finish setting up your profile and start accepting jobs.",
      url: siteUrl('/pro/onboarding'),
    }
  }
  return {
    title: reason === 'area' ? 'Tydio is now available in your area!' : "You're off the Tydio waitlist!",
    body: reason === 'area'
      ? 'Tydio is now available in your area! Sign in to book your first cleaning.'
      : "You're off the waitlist! Your Tydio account is ready. Sign in to book your first cleaning.",
    url: siteUrl('/dashboard'),
  }
}

// Texts someone who was just let off the waitlist, if they opted in to texts. Tidy Pros
// are texted from their Tidy Pro profile once they have one (same as the admin Users
// page), customers at their texting number. Never throws: a failed text shouldn't undo
// the grant.
export async function textOffWaitlist(admin: Admin, profileId: string, reason: 'admin' | 'area' = 'admin'): Promise<void> {
  try {
    const { data: profile } = await admin
      .from('profiles')
      .select('role, phone, sms_phone, sms_consent')
      .eq('id', profileId)
      .maybeSingle()
    if (!profile) return

    let to = textingPhone(profile)
    let consent = profile.sms_consent
    if (profile.role === 'TIDYPRO') {
      const { data: pro } = await admin.from('tidypro_profiles').select('phone, sms_consent').eq('id', profileId).maybeSingle()
      if (pro) {
        to = pro.phone ?? profile.phone
        consent = pro.sms_consent
      }
    }

    if (canSendSms(consent, to)) await sendSmsForPayload(to!, offWaitlistPayload(profile.role, reason))
  } catch (err) {
    console.error('[Tydio] Off waitlist SMS failed:', err)
  }
}

'use server'

import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { userFacingError } from '@/lib/userFacingError'
import { addMarketingContact, removeMarketingContact } from '@/lib/marketingContacts'
import { notifyIfOnboardingComplete } from '@/lib/onboardingComplete'
import { customerSmsPhoneUpdate, textingPhone } from '@/lib/smsPhone'

function tableForRole(role: 'USER' | 'TIDYPRO' | 'ADMIN'): 'profiles' | 'tidypro_profiles' | null {
  if (role === 'USER') return 'profiles'
  if (role === 'TIDYPRO') return 'tidypro_profiles'
  return null
}

function profilePathForRole(role: 'USER' | 'TIDYPRO'): string {
  return role === 'USER' ? '/dashboard/profile' : '/pro/profile'
}

export async function setSmsConsentAction(
  consent: 'opted_in' | 'declined',
  phone?: string
): Promise<{ error: string } | { success: true }> {
  const session = await getSession()
  if (!session || (session.role !== 'USER' && session.role !== 'TIDYPRO')) return { error: 'Not authorized' }

  const table = tableForRole(session.role)
  if (!table) return { error: 'Not authorized' }

  const admin = createAdminClient()

  if (consent === 'opted_in') {
    const trimmedPhone = phone?.trim()
    if (table === 'profiles') {
      // Customers keep the phone on their profile; a different number given
      // here is saved as their texting number (lib/smsPhone).
      const { data: existing } = await admin.from('profiles').select('phone, sms_phone').eq('id', session.profileId).maybeSingle()
      if (trimmedPhone) {
        const { error } = await admin
          .from('profiles')
          .update(customerSmsPhoneUpdate(existing?.phone ?? null, trimmedPhone))
          .eq('id', session.profileId)
        if (error) return { error: userFacingError(error) }
      } else if (!textingPhone(existing)) {
        return { error: 'Phone number required.' }
      }
    } else if (trimmedPhone) {
      await admin.from(table).update({ phone: trimmedPhone }).eq('id', session.profileId)
    } else {
      const { data: existing } = await admin.from(table).select('phone').eq('id', session.profileId).maybeSingle()
      if (!existing?.phone) return { error: 'Phone number required.' }
    }
  }

  const { error } = await admin.from(table).update({ sms_consent: consent }).eq('id', session.profileId)
  if (error) return { error: userFacingError(error) }

  revalidatePath(profilePathForRole(session.role))
  return { success: true }
}

export async function setPushConsentAction(
  consent: 'opted_in' | 'declined'
): Promise<{ error: string } | { success: true }> {
  const session = await getSession()
  if (!session || (session.role !== 'USER' && session.role !== 'TIDYPRO')) return { error: 'Not authorized' }

  const table = tableForRole(session.role)
  if (!table) return { error: 'Not authorized' }

  const admin = createAdminClient()
  const { error } = await admin.from(table).update({ push_consent: consent }).eq('id', session.profileId)
  if (error) return { error: userFacingError(error) }

  // sendPush goes by subscription rows, not this flag, so turning push off
  // has to remove every device's subscription for the profile.
  if (consent === 'declined') {
    const { error: deleteError } = await admin.from('push_subscriptions').delete().eq('profile_id', session.profileId)
    if (deleteError) return { error: userFacingError(deleteError) }
  }

  revalidatePath(profilePathForRole(session.role))
  return { success: true }
}

// Takes a customer who turned email off in the app off the Brevo customer lists,
// and puts them back when they turn it on again. They only go back on if they
// opted in to marketing emails at some point: this switch is about booking
// updates, so it isn't marketing consent by itself. Someone who used Brevo's own
// unsubscribe link stays unsubscribed there even once back on the list.
async function syncMarketingList(admin: ReturnType<typeof createAdminClient>, profileId: string, enabled: boolean): Promise<void> {
  try {
    const { data: profile, error } = await admin
      .from('profiles')
      .select('email, first_name, last_name, zip_code, marketing_opt_in_at')
      .eq('id', profileId)
      .maybeSingle()
    if (error) throw error
    if (!profile) return
    if (!enabled) {
      await removeMarketingContact(profile.email, 'USER')
      return
    }
    if (!profile.marketing_opt_in_at) return
    await addMarketingContact({
      email: profile.email,
      firstName: profile.first_name ?? '',
      lastName: profile.last_name ?? '',
      zipCode: profile.zip_code,
      role: 'USER',
    })
  } catch (err) {
    console.error('[Tydio] Updating Brevo marketing contact failed:', err)
  }
}

export async function setEmailNotificationsAction(enabled: boolean): Promise<{ error: string } | { success: true }> {
  const session = await getSession()
  if (!session || (session.role !== 'USER' && session.role !== 'TIDYPRO')) return { error: 'Not authorized' }

  const table = tableForRole(session.role)
  if (!table) return { error: 'Not authorized' }

  const admin = createAdminClient()
  const { error } = await admin.from(table).update({ email_notifications_enabled: enabled }).eq('id', session.profileId)
  if (error) return { error: userFacingError(error) }

  if (session.role === 'USER') await syncMarketingList(admin, session.profileId, enabled)

  revalidatePath(profilePathForRole(session.role))
  return { success: true }
}

// Which accounts this device's push subscription is saved for. The browser only
// knows that the device is subscribed, which may be for the person's other
// account (customer / Tidy Pro).
export async function getPushDeviceStatusAction(
  endpoint: string
): Promise<{ error: string } | { thisAccount: boolean; otherAccount: boolean }> {
  const session = await getSession()
  if (!session || (session.role !== 'USER' && session.role !== 'TIDYPRO')) return { error: 'Not authorized' }

  const admin = createAdminClient()
  const { data, error } = await admin.from('push_subscriptions').select('profile_id').eq('endpoint', endpoint)
  if (error) return { error: userFacingError(error) }
  return {
    thisAccount: data.some((row) => row.profile_id === session.profileId),
    otherAccount: data.some((row) => row.profile_id !== session.profileId),
  }
}

export async function subscribeToPushAction(subscription: {
  endpoint: string
  keys: { p256dh: string; auth: string }
}): Promise<{ error: string } | { success: true }> {
  const session = await getSession()
  if (!session || (session.role !== 'USER' && session.role !== 'TIDYPRO')) return { error: 'Not authorized' }

  const admin = createAdminClient()
  const { error } = await admin.from('push_subscriptions').upsert(
    {
      profile_id: session.profileId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    // One row per account per device: a customer and Tidy Pro account on the
    // same phone share an endpoint, and both keep getting pushes.
    { onConflict: 'endpoint,profile_id' }
  )
  if (error) return { error: userFacingError(error) }

  // Push can be the last onboarding step while it's required (lib/pushRequirement).
  if (session.role === 'TIDYPRO') {
    await notifyIfOnboardingComplete(admin, session.profileId)
    revalidatePath('/pro/dashboard')
  }

  return { success: true }
}

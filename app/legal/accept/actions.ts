'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { deleteSession, getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { clientIp } from '@/lib/rateLimit'
import { safeRedirectPath } from '@/lib/safeRedirect'
import { REACCEPT_CONSENT_TEXT, recordLegalAcceptances } from '@/lib/legal/legalAcceptances'

export type AcceptState = { error?: string }

// An existing account accepting the current Terms and Privacy Policy. Logged like a
// signup (version, wording, time, IP, browser), and unlike signup a failed log is
// reported, since this record is the whole point.
export async function acceptUpdatedTermsAction(_prev: AcceptState, formData: FormData): Promise<AcceptState> {
  const session = await getSession()
  if (!session) redirect('/login')
  if (formData.get('agreed') !== 'on') return { error: 'Please check the box to agree before continuing.' }

  const admin = createAdminClient()
  const { data: profile } = await admin.from('profiles').select('email, first_name, last_name, role').eq('id', session.profileId).maybeSingle()
  if (!profile) redirect('/account-removed')

  const { error } = await recordLegalAcceptances(admin, {
    profileId: session.profileId,
    email: profile.email,
    name: [profile.first_name, profile.last_name].filter(Boolean).join(' ') || null,
    role: profile.role ?? session.role,
    method: 'reaccept',
    ipAddress: await clientIp(),
    userAgent: (await headers()).get('user-agent'),
    acceptedAt: new Date().toISOString(),
    consentText: REACCEPT_CONSENT_TEXT,
  })
  if (error) return { error: 'We couldn’t save that. Please try again.' }

  const home = session.role === 'TIDYPRO' ? '/pro/dashboard' : '/dashboard'
  const next = formData.get('next')
  redirect(safeRedirectPath(typeof next === 'string' ? next : null) ?? home)
}

export async function declineAndLogOutAction() {
  await deleteSession()
  redirect('/')
}

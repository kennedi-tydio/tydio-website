import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { safeRedirectPath } from '@/lib/safeRedirect'
import {
  PRIVACY_EFFECTIVE_DATE,
  PRIVACY_VERSION,
  TERMS_LAST_UPDATED,
  TERMS_VERSION,
  hasAcceptedCurrentVersions,
} from '@/lib/legal/legalAcceptances'
import AcceptForm from './AcceptForm'

export const metadata: Metadata = { title: 'Updated Terms and Privacy Policy — Tydio' }

// Shown by the customer and Tidy Pro layouts (app/dashboard/layout.tsx,
// app/pro/layout.tsx) to anyone whose latest acceptance isn't of the current Terms and
// Privacy Policy. They can read both, accept, or log out; the app stays closed until
// they accept.
export default async function AcceptUpdatedTermsPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await getSession()
  if (!session || session.role === 'ADMIN') redirect('/login')

  const home = session.role === 'TIDYPRO' ? '/pro/dashboard' : '/dashboard'
  const next = safeRedirectPath((await searchParams).next) ?? home
  if (await hasAcceptedCurrentVersions(createAdminClient(), session.profileId)) redirect(next)

  return (
    <main id="main-content" className="min-h-svh bg-white flex flex-col px-6 pt-10 pb-10">
      <div className="max-w-sm mx-auto w-full flex-1 flex flex-col">
        <Image src="/Tydio Logo No Bkg.png" alt="Tydio" width={96} height={35} className="mb-8" />

        <h1 className="text-[2rem] font-bold text-slate-900 leading-tight mb-4">Our Terms and Conditions and Privacy Policy have been updated</h1>
        <p className="text-base text-slate-700 leading-relaxed mb-6">
          Please read the updated{' '}
          <Link href="/terms" target="_blank" className="text-sky-600 underline underline-offset-2">Terms and Conditions</Link>{' '}
          (Version {TERMS_VERSION}, {TERMS_LAST_UPDATED}) and{' '}
          <Link href="/privacy" target="_blank" className="text-sky-600 underline underline-offset-2">Privacy Policy</Link>{' '}
          (Version {PRIVACY_VERSION}, {PRIVACY_EFFECTIVE_DATE}), then accept or decline them.
        </p>

        <AcceptForm next={next} />
      </div>
    </main>
  )
}

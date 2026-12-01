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

export const metadata: Metadata = { title: 'Updated Terms — Tydio' }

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

  const isPro = session.role === 'TIDYPRO'

  return (
    <main id="main-content" className="min-h-svh bg-white flex flex-col px-6 pt-10 pb-10">
      <div className="max-w-sm mx-auto w-full flex-1 flex flex-col">
        <Image src="/Tydio Logo No Bkg.png" alt="Tydio" width={96} height={35} className="mb-8" />

        <h1 className="text-[2rem] font-bold text-slate-900 leading-tight mb-4">We&apos;ve updated our terms</h1>
        <p className="text-base text-slate-700 leading-relaxed mb-6">
          Our <strong>Terms and Conditions</strong> (Version {TERMS_VERSION}, {TERMS_LAST_UPDATED}) and{' '}
          <strong>Privacy Policy</strong> (Version {PRIVACY_VERSION}, {PRIVACY_EFFECTIVE_DATE}) are now final. Please read
          them and agree to keep using Tydio.
        </p>

        <div className="rounded-2xl border border-slate-100 bg-slate-50 p-5 mb-6">
          <p className="text-sm font-bold text-slate-900 mb-2">What&apos;s new</p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 leading-relaxed">
            <li>How booking requests are confirmed and charged, and what&apos;s in your price and booking fees.</li>
            <li>A refund table: what you get back in each situation and whether booking fees are refunded.</li>
            <li>How recurring visits are priced and charged one visit at a time, and how to cancel them.</li>
            <li>What Tydio does, what Tidy Pros do, and what the Verified, Insured and Top Tidy Pro badges mean.</li>
            <li>Private booking content (messages, photos, entry instructions) is never used publicly or in marketing.</li>
            <li>Public reviews and ratings may be featured in Tydio&apos;s marketing.</li>
            {isPro && <li>How background screening and its fee work, kept separate from Checkr&apos;s own consent form.</li>}
          </ul>
        </div>

        <p className="text-sm text-slate-700 mb-6">
          Read the{' '}
          <Link href="/terms" target="_blank" className="text-sky-600 underline underline-offset-2">Terms and Conditions</Link>{' '}
          and{' '}
          <Link href="/privacy" target="_blank" className="text-sky-600 underline underline-offset-2">Privacy Policy</Link>.
        </p>

        <AcceptForm next={next} />
      </div>
    </main>
  )
}

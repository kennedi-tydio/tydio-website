import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import { PRIVACY_EFFECTIVE_DATE, TERMS_LAST_UPDATED } from '@/lib/legal/legalAcceptances'

const TH = 'px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide'
const LIMIT = 1000

const DOCUMENTS = [
  { value: 'all', label: 'Both' },
  { value: 'terms', label: 'Terms & Conditions' },
  { value: 'privacy', label: 'Privacy Policy' },
] as const

const DOCUMENT_LABELS: Record<string, string> = { terms: 'Terms & Conditions', privacy: 'Privacy Policy' }
const METHOD_LABELS: Record<string, string> = {
  signup: 'Signup form',
  google_signup: 'Signup with Google',
  backfill: 'Before log existed',
  reaccept: 'Accepted updated version',
  pro_onboarding: 'Tidy Pro agreements',
}
const ROLE_LABELS: Record<string, string> = { USER: 'Customer', TIDYPRO: 'Tidy Pro', ADMIN: 'Admin' }

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/New_York',
    timeZoneName: 'short',
  })
}

export default async function AdminLegalAcceptancesPage({ searchParams }: { searchParams: Promise<{ q?: string; doc?: string }> }) {
  const { q: rawQuery, doc: docParam } = await searchParams
  const q = (rawQuery ?? '').trim()
  const doc = DOCUMENTS.some((d) => d.value === docParam) ? docParam! : 'all'
  const admin = createAdminClient()

  let query = admin.from('legal_acceptances').select('*').order('accepted_at', { ascending: false }).limit(LIMIT)
  if (doc !== 'all') query = query.eq('document', doc as 'terms' | 'privacy')
  if (q) {
    const like = `%${q.replace(/[%_,()]/g, '')}%`
    query = query.or(`account_email.ilike.${like},account_name.ilike.${like}`)
  }
  const { data, error } = await query
  const rows = data ?? []

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900 mb-2">Terms &amp; Privacy Acceptances</h1>
      <p className="text-sm text-slate-500 mb-1">
        Each time someone accepts the Terms &amp; Conditions or the Privacy Policy, we log who accepted, which version (the date at
        the top of the page), the wording they agreed to, how they signed up, when, and their IP address and browser. Records stay
        after an account is deleted.
      </p>
      <p className="text-sm text-slate-500 mb-6">
        Current versions: Terms &amp; Conditions <span className="font-medium text-slate-700">{TERMS_LAST_UPDATED}</span>, Privacy
        Policy <span className="font-medium text-slate-700">{PRIVACY_EFFECTIVE_DATE}</span>. Rows marked &ldquo;Before log
        existed&rdquo; come from accounts created before this log; only the time was saved for them.
      </p>

      {error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-4">
          Couldn&apos;t load acceptances: {error.message}. If the table is missing, apply migration 104_legal_acceptances.
        </p>
      )}

      <form className="flex flex-wrap items-center gap-2 mb-6" action="/admin/legal-acceptances">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search name or email"
          className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm w-64 focus:outline-none focus:ring-2 focus:ring-sky-400"
        />
        <input type="hidden" name="doc" value={doc} />
        <button type="submit" className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 text-white">
          Search
        </button>
        <span className="mx-2 h-5 w-px bg-slate-200" aria-hidden />
        {DOCUMENTS.map((d) => (
          <Link
            key={d.value}
            href={`/admin/legal-acceptances?${new URLSearchParams({ doc: d.value, ...(q ? { q } : {}) })}`}
            aria-current={doc === d.value ? 'page' : undefined}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              doc === d.value ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-500 hover:text-slate-700'
            }`}
          >
            {d.label}
          </Link>
        ))}
      </form>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-left">
                <th className={TH}>Accepted</th>
                <th className={TH}>Account</th>
                <th className={TH}>Document</th>
                <th className={TH}>Version</th>
                <th className={TH}>How</th>
                <th className={TH}>IP address</th>
                <th className={TH}>Browser</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{formatDateTime(r.accepted_at)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    <div>{r.account_name || '—'}</div>
                    <div className="text-xs text-slate-400">{r.account_email}</div>
                    <div className="text-xs text-slate-400">
                      {(r.account_role && ROLE_LABELS[r.account_role]) || r.account_role || ''}
                      {!r.profile_id && <span className="ml-1 text-amber-600">· account deleted</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                    {r.document_url ? (
                      <a href={r.document_url} className="underline underline-offset-2" target="_blank" rel="noreferrer">
                        {DOCUMENT_LABELS[r.document]}
                      </a>
                    ) : (
                      DOCUMENT_LABELS[r.document]
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{r.document_version ?? 'Not recorded'}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div className="whitespace-nowrap">{METHOD_LABELS[r.method] ?? r.method}</div>
                    {r.consent_text && <div className="text-slate-400 mt-0.5">&ldquo;{r.consent_text}&rdquo;</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap font-mono">{r.ip_address ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-400 max-w-72 break-words">{r.user_agent ?? '—'}</td>
                </tr>
              ))}
              {rows.length === 0 && !error && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400">
                    No acceptances found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {rows.length === LIMIT && (
          <p className="px-4 py-3 text-xs text-slate-400 border-t border-slate-100">
            Showing the latest {LIMIT}. Search by name or email to find older ones.
          </p>
        )}
      </div>
    </div>
  )
}

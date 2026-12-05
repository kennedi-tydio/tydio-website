import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  ABANDON_AFTER_MINUTES,
  QUOTE_COLUMNS,
  STAGE_LABELS,
  money,
  priceRange,
  quoteOutcome,
  quotedPrice,
  statsByPriceBucket,
  summarizeQuotes,
  type QuoteRow,
  type QuoteStats,
} from '@/lib/pricingQuotes'
import { quoteDetailRows, readQuoteDetails } from '@/lib/quoteDetails'
import ReviewTabs from '../ReviewTabs'
import { isTestAccount } from '@/lib/testAccounts'
import {
  RECOVERY_STEPS,
  SKIP_REASON_LABELS,
  STEP_LABELS,
  recoveryPreview,
  summarizeRecovery,
  syncRecoveryEmailOpens,
  type RecoveryKind,
  type RecoveryMessageStat,
  type RecoverySequenceStat,
  type RecoveryStats,
  type RecoveryStep,
} from '@/lib/bookingRecovery'
import RecoveryVersions, { type VersionDetail } from './RecoveryVersions'
import MarkReviewedButton from './MarkReviewedButton'
import { RECOVERY_MESSAGES_REVIEW, REVIEW_EVERY_DAYS, loadReviewReminder, type ReviewReminder } from '@/lib/adminReviewReminders'

const TH = 'px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide'

const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
]

const TABS = ['abandoned', 'booked', 'open', 'all'] as const
type Tab = (typeof TABS)[number]

function fullName(p: { first_name: string | null; last_name: string | null } | undefined): string {
  return [p?.first_name, p?.last_name].filter(Boolean).join(' ') || '—'
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

function percent(rate: number | null): string {
  return rate == null ? '—' : `${Math.round(rate * 100)}%`
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
      <div className="text-xs font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
      <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{value}</div>
      {hint && <div className="text-xs text-slate-400 mt-1">{hint}</div>}
    </div>
  )
}

function OutcomeBadge({ row }: { row: Pick<QuoteRow, 'booked_at' | 'abandoned_at'> }) {
  const outcome = quoteOutcome(row)
  if (outcome === 'booked') {
    return (
      <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700">
        {row.abandoned_at ? 'Came back & booked' : 'Booked'}
      </span>
    )
  }
  if (outcome === 'abandoned') {
    return <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700">Abandoned</span>
  }
  return <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500">In progress</span>
}

function StatsRow({ label, stats }: { label: string; stats: QuoteStats }) {
  return (
    <tr>
      <td className="px-4 py-2.5 text-slate-700 font-medium whitespace-nowrap">{label}</td>
      <td className="px-4 py-2.5 text-slate-600 tabular-nums">{stats.quotes}</td>
      <td className="px-4 py-2.5 text-slate-600 tabular-nums">{stats.booked}</td>
      <td className="px-4 py-2.5 text-slate-600 tabular-nums">{stats.abandoned}</td>
      <td className="px-4 py-2.5 tabular-nums">
        {stats.bookingRate == null ? (
          <span className="text-slate-300">—</span>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-24 h-2 rounded-full bg-red-100 overflow-hidden" aria-hidden>
              <div className="h-full bg-emerald-500" style={{ width: `${Math.round(stats.bookingRate * 100)}%` }} />
            </div>
            <span className="text-slate-700 font-medium">{percent(stats.bookingRate)}</span>
          </div>
        )}
      </td>
    </tr>
  )
}

const KIND_LABELS: Record<RecoveryKind, string> = { full_service: 'Standard / Deep Cleaning', tidy_tasks: 'Tidy Tasks' }

type RecoveryMessageDetail = RecoveryMessageStat & {
  customer_user_id: string
  sent_at: string | null
  last_cta: string | null
}

// Each step's versions, with what they look like and who got them.
function versionDetails(
  stats: RecoveryStats,
  messages: RecoveryMessageDetail[],
  recoveredIds: Set<string>,
  profileById: Map<string, { first_name: string | null; last_name: string | null; email: string | null }>
): VersionDetail[] {
  return stats.variants.map((v) => {
    const channel = RECOVERY_STEPS.find((s) => s.step === v.step)!.channel
    // The first push is the same for both booking types; the others differ.
    const kinds: RecoveryKind[] = v.step === 'push_30m' ? ['full_service'] : ['full_service', 'tidy_tasks']
    const recipients = messages
      .filter((m) => m.step === v.step && m.variant === v.variant && m.status === 'sent')
      .sort((a, b) => {
        const rank = (m: RecoveryMessageDetail) => (m.first_clicked_at ? 0 : m.first_opened_at ? 1 : 2)
        return rank(a) - rank(b) || (b.sent_at ?? '').localeCompare(a.sent_at ?? '')
      })
      .map((m) => {
        const p = profileById.get(m.customer_user_id)
        return {
          id: `${m.sequence_id}-${m.step}`,
          name: fullName(p ?? undefined),
          email: p?.email ?? null,
          kindLabel: KIND_LABELS[m.kind],
          sentAt: m.sent_at ? formatDateTime(m.sent_at) : '—',
          openedAt: m.first_opened_at ? formatDateTime(m.first_opened_at) : null,
          clickedAt: m.first_clicked_at ? formatDateTime(m.first_clicked_at) : null,
          cta: m.last_cta,
          booked: recoveredIds.has(m.sequence_id),
        }
      })
    return {
      key: `${v.step}-${v.variant}`,
      stepLabel: STEP_LABELS[v.step as RecoveryStep],
      variant: v.variant,
      channel,
      sent: v.sent,
      opened: v.opened,
      openRate: percent(v.openRate),
      clickRate: percent(v.clickRate),
      recovered: v.recovered,
      recoveryRate: percent(v.recoveryRate),
      previews: kinds.map((kind) => ({ label: kinds.length > 1 ? KIND_LABELS[kind] : null, preview: recoveryPreview(v.step, kind, v.variant) })),
      recipients,
    }
  })
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })
}

function RecoverySection({
  stats,
  versions,
  error,
  review,
}: {
  stats: RecoveryStats
  versions: VersionDetail[]
  error: string | null
  review: ReviewReminder | null
}) {
  return (
    <section className="mb-8" aria-labelledby="recovery-heading">
      <h2 id="recovery-heading" className="text-lg font-bold text-slate-900 mb-1">
        Booking recovery reminders
      </h2>
      <p className="text-sm text-slate-500 mb-4">
        Customers who leave after seeing a price get a push at 30 minutes, an email at 2 hours and a push at 24 hours (never a text), at most once
        every 7 days, and never 9 p.m. &ndash; 9 a.m. their time. Each step sends one of three versions at random. Standard / Deep Cleaning reminders
        suggest Tidy Tasks. A booking within 7 days of a reminder counts as recovered. Also in PostHog as <code>booking_recovery_*</code> events.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-4">
          Couldn&apos;t load reminders: {error}. If the tables are missing, apply migration 106_booking_recovery.
        </p>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        <StatCard
          label="Sequences"
          value={String(stats.started)}
          hint={`${stats.reached} reached${stats.active > 0 ? ` · ${stats.active} in progress` : ''}${stats.cancelled > 0 ? ` · ${stats.cancelled} stopped` : ''}`}
        />
        <StatCard label="Recovered bookings" value={String(stats.recovered)} hint={`${stats.recoveredAfterClick} after tapping a reminder`} />
        <StatCard label="Recovery rate" value={percent(stats.recoveryRate)} hint="Of sequences a reminder reached" />
        <StatCard label="Recovered revenue" value={money(stats.recoveredRevenue)} hint="Total charged on recovered bookings" />
        <StatCard
          label="Cleaning → Tidy Tasks"
          value={String(stats.convertedToTidyTasks)}
          hint={`of ${stats.pitchedTidyTasks} Standard / Deep Cleaning customers reminded`}
        />
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden self-start">
          <h3 className="px-4 pt-4 pb-2 text-sm font-semibold text-slate-900">Delivery and clicks by step</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-left">
                  <th className={TH}>Step</th>
                  <th className={TH}>Delivered</th>
                  <th className={TH}>Opened</th>
                  <th className={TH}>Clicked</th>
                  <th className={TH}>Click rate</th>
                  <th className={TH}>Not sent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {stats.steps.map((s) => {
                  const reasons = Object.entries(s.skipReasons).map(([reason, n]) => `${n} ${SKIP_REASON_LABELS[reason] ?? reason}`)
                  if (s.failed > 0) reasons.push(`${s.failed} failed`)
                  return (
                    <tr key={s.step}>
                      <td className="px-4 py-2.5 text-slate-700 font-medium whitespace-nowrap">{STEP_LABELS[s.step]}</td>
                      <td className="px-4 py-2.5 text-slate-600 tabular-nums">{s.sent}</td>
                      <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                        {s.opened == null ? (
                          <span className="text-slate-300">—</span>
                        ) : (
                          <>
                            {s.opened} <span className="text-slate-400">({percent(s.openRate)})</span>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 tabular-nums">{s.clicked}</td>
                      <td className="px-4 py-2.5 text-slate-700 font-medium tabular-nums">{percent(s.clickRate)}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">{reasons.length > 0 ? reasons.join(', ') : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-xs text-slate-400">
            Pushes count as delivered once a device accepts them. &ldquo;Overtaken&rdquo; means the next reminder was already due (usually after quiet
            hours), so the older one was dropped.
          </p>
        </div>
        <div
          className={`bg-white rounded-2xl border shadow-sm overflow-hidden self-start ${
            review?.due ? 'border-red-500 ring-2 ring-red-500' : 'border-slate-100'
          }`}
        >
          <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Message versions</h3>
              {review && !review.due && (
                <p className="text-xs text-slate-400 mt-0.5">
                  Last reviewed {formatDate(review.reviewedAt)} · next review {formatDate(review.dueAt)}
                </p>
              )}
            </div>
            {review && <MarkReviewedButton due={review.due} />}
          </div>
          {review?.due && (
            <div role="alert" className="mx-4 mb-3 rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-sm text-red-700">
              <p className="font-semibold">Time to review and adjust these messages</p>
              <p className="text-xs mt-0.5">
                It&apos;s been {REVIEW_EVERY_DAYS + review.daysOverdue} days since the last review. Check which versions get opens, clicks and
                bookings, rewrite or replace the weakest ones, then click Mark reviewed.
              </p>
            </div>
          )}
          <div className="overflow-x-auto">
            <RecoveryVersions versions={versions} />
          </div>
          <p className="px-4 py-3 text-xs text-slate-400">Click a version to see it and who opened, clicked and booked. Version 1 is the original. Opens are for emails only.</p>
        </div>
      </div>
    </section>
  )
}

export default async function AdminAbandonedCartsPage({ searchParams }: { searchParams: Promise<{ tab?: string; period?: string }> }) {
  const { tab: tabParam, period: periodParam } = await searchParams
  const tab: Tab = (TABS as readonly string[]).includes(tabParam ?? '') ? (tabParam as Tab) : 'abandoned'
  const period = PERIODS.some((p) => p.value === periodParam) ? periodParam! : '30'
  const admin = createAdminClient()

  let query = admin
    .from('pricing_quotes')
    .select(QUOTE_COLUMNS)
    .order('last_viewed_at', { ascending: false })
    .limit(2000)
  if (period !== 'all') {
    query = query.gte('first_viewed_at', daysAgoIso(Number(period)))
  }
  const { data, error } = await query
  // The founder's own test quotes stay out of the list and the numbers.
  const all = ((data ?? []) as QuoteRow[]).filter((q) => !isTestAccount(q.customer_user_id) && !isTestAccount(q.selected_tidy_pro_id))

  const stats = summarizeQuotes(all)
  const buckets = statsByPriceBucket(all)
  const byStage = (['cleaners', 'review'] as const).map((stage) => ({
    stage,
    stats: summarizeQuotes(all.filter((q) => q.stage === stage)),
  }))

  const rows = tab === 'all' ? all : all.filter((q) => quoteOutcome(q) === tab)
  const counts = {
    abandoned: all.filter((q) => quoteOutcome(q) === 'abandoned').length,
    booked: all.filter((q) => quoteOutcome(q) === 'booked').length,
    open: all.filter((q) => quoteOutcome(q) === 'open').length,
  }

  const peopleIds = [...new Set(rows.flatMap((r) => [r.customer_user_id, r.selected_tidy_pro_id]).filter((id): id is string => !!id))]
  const { data: profiles } = peopleIds.length
    ? await admin.from('profiles').select('id, first_name, last_name, email, phone, city, state').in('id', peopleIds)
    : { data: [] }
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]))

  let recoveryQuery = admin
    .from('booking_recovery_sequences')
    .select('id, customer_user_id, kind, status, cancel_reason, recovered_revenue, recovered_kind, recovered_after_click')
    .order('created_at', { ascending: false })
    .limit(2000)
  if (period !== 'all') recoveryQuery = recoveryQuery.gte('created_at', daysAgoIso(Number(period)))
  // Pull the latest email opens from Brevo first, without holding the page up for long.
  await Promise.race([
    syncRecoveryEmailOpens(admin).catch((err) => console.error('[Tydio] Syncing recovery email opens failed:', err)),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ])
  const { data: recoveryRows, error: recoveryError } = await recoveryQuery
  // The founder's own test accounts stay out of these numbers too.
  const sequences = ((recoveryRows ?? []) as (RecoverySequenceStat & { customer_user_id: string })[]).filter((s) => !isTestAccount(s.customer_user_id))
  const sequenceIds = sequences.map((s) => s.id)
  const recoveryMessages: RecoveryMessageDetail[] = []
  // In chunks, so a long period doesn't make the request URL too long.
  for (let i = 0; i < sequenceIds.length; i += 200) {
    const { data: chunk } = await admin
      .from('booking_recovery_messages')
      .select('sequence_id, customer_user_id, step, kind, status, variant, skip_reason, devices, sent_at, first_clicked_at, first_opened_at, last_cta')
      .in('sequence_id', sequenceIds.slice(i, i + 200))
    recoveryMessages.push(...((chunk ?? []) as RecoveryMessageDetail[]))
  }
  const recoveryStats = summarizeRecovery(sequences, recoveryMessages)
  const recipientIds = [...new Set(recoveryMessages.filter((m) => m.status === 'sent').map((m) => m.customer_user_id))]
  const recipientProfiles = new Map<string, { first_name: string | null; last_name: string | null; email: string | null }>()
  for (let i = 0; i < recipientIds.length; i += 200) {
    const { data: chunk } = await admin.from('profiles').select('id, first_name, last_name, email').in('id', recipientIds.slice(i, i + 200))
    for (const p of chunk ?? []) recipientProfiles.set(p.id, p)
  }
  const recoveryVersions = versionDetails(
    recoveryStats,
    recoveryMessages,
    new Set(sequences.filter((s) => s.status === 'recovered').map((s) => s.id)),
    recipientProfiles
  )

  const gap =
    stats.avgAbandonedPrice != null && stats.avgBookedPrice != null ? Math.round((stats.avgAbandonedPrice - stats.avgBookedPrice) * 100) / 100 : null

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900 mb-2">Abandoned Carts</h1>
      <p className="text-sm text-slate-500 mb-6">
        Every time a customer sees prices (the Tidy Pro list or the booking review total), we save what they were quoted and everything about the booking (home size, cleaning and add-ons, tasks, schedule, notes). If they
        don&apos;t book within {ABANDON_AFTER_MINUTES} minutes of the last price they saw, it&apos;s marked abandoned and you get an
        email. The price used below is the review total if they got that far, otherwise the cheapest Tidy Pro they were offered.
      </p>

      {error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-4">
          Couldn&apos;t load quotes: {error.message}. If the table is missing, apply migration 081_pricing_quotes.
        </p>
      )}

      <div className="flex flex-wrap gap-2 mb-6">
        {PERIODS.map((p) => (
          <Link
            key={p.value}
            href={`/admin/abandoned-carts?${new URLSearchParams({ tab, period: p.value })}`}
            aria-current={period === p.value ? 'page' : undefined}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              period === p.value ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-500 hover:text-slate-700'
            }`}
          >
            {p.label}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <StatCard label="Saw pricing" value={String(stats.quotes)} hint={stats.open > 0 ? `${stats.open} still in progress` : undefined} />
        <StatCard label="Booked" value={String(stats.booked)} />
        <StatCard label="Abandoned" value={String(stats.abandoned)} />
        <StatCard label="Quote-to-booking rate" value={percent(stats.bookingRate)} hint="Of quotes that ended" />
        <StatCard
          label="Avg price"
          value={`${money(stats.avgAbandonedPrice)}`}
          hint={`abandoned vs ${money(stats.avgBookedPrice)} booked${gap != null && gap !== 0 ? ` (${gap > 0 ? '+' : '−'}${money(Math.abs(gap))})` : ''}`}
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-8">
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
          <h2 className="px-4 pt-4 pb-2 text-sm font-semibold text-slate-900">Quote-to-booking rate by price</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-left">
                  <th className={TH}>Price</th>
                  <th className={TH}>Quotes</th>
                  <th className={TH}>Booked</th>
                  <th className={TH}>Abandoned</th>
                  <th className={TH}>Quote-to-booking rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {buckets.map((b) => (
                  <StatsRow key={b.label} label={b.label} stats={b} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden self-start">
          <h2 className="px-4 pt-4 pb-2 text-sm font-semibold text-slate-900">Furthest step reached</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-left">
                  <th className={TH}>Step</th>
                  <th className={TH}>Quotes</th>
                  <th className={TH}>Booked</th>
                  <th className={TH}>Abandoned</th>
                  <th className={TH}>Quote-to-booking rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {byStage.map((s) => (
                  <StatsRow key={s.stage} label={STAGE_LABELS[s.stage]} stats={s.stats} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-xs text-slate-400">
            Customers who leave at the Tidy Pro list saw a price range; those who leave on review saw their exact total.
          </p>
        </div>
      </div>

      <RecoverySection
        stats={recoveryStats}
        versions={recoveryVersions}
        error={recoveryError?.message ?? null}
        review={await loadReviewReminder(admin, RECOVERY_MESSAGES_REVIEW)}
      />

      <ReviewTabs
        basePath="/admin/abandoned-carts"
        current={tab}
        params={{ period }}
        tabs={[
          { value: 'abandoned', label: 'Abandoned', count: counts.abandoned },
          { value: 'booked', label: 'Booked', count: counts.booked },
          { value: 'open', label: 'In progress', count: counts.open },
          { value: 'all', label: 'All', count: all.length },
        ]}
      />

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-left">
                <th className={TH}>Last saw price</th>
                <th className={TH}>Customer</th>
                <th className={TH}>Outcome</th>
                <th className={TH}>Price</th>
                <th className={TH}>Left at</th>
                <th className={TH}>Booking details</th>
                <th className={TH}>Requested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map((r) => {
                const customer = profileById.get(r.customer_user_id)
                const pro = r.selected_tidy_pro_id ? profileById.get(r.selected_tidy_pro_id) : undefined
                const place = [customer?.city, customer?.state].filter(Boolean).join(', ')
                const details = readQuoteDetails(r.details)
                return (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      <div>{formatDateTime(r.last_viewed_at)}</div>
                      <div className="text-slate-400">
                        {r.view_count} view{r.view_count === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div>{fullName(customer)}</div>
                      <div className="text-xs text-slate-400">{customer?.email}</div>
                      {customer?.phone && <div className="text-xs text-slate-400">{customer.phone}</div>}
                      {place && <div className="text-xs text-slate-400">{place}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <OutcomeBadge row={r} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      <div className="text-sm font-semibold text-slate-900 tabular-nums">{money(quotedPrice(r))}</div>
                      {r.review_total_price != null && (
                        <div>
                          {money(r.review_service_price)} + card fee{pro ? ` · ${fullName(pro)}` : ''}
                        </div>
                      )}
                      {r.lowest_price != null && (
                        <div>
                          List: {priceRange(r)}
                          {r.cleaner_count ? ` (${r.cleaner_count} pro${r.cleaner_count === 1 ? '' : 's'})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{STAGE_LABELS[r.stage]}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 min-w-72">
                      {details ? (
                        <dl className="space-y-1.5">
                          {quoteDetailRows(details).map(([label, lines]) => (
                            <div key={label}>
                              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
                              {lines.map((line, i) => (
                                <dd key={i} className="whitespace-pre-wrap break-words">
                                  {line}
                                </dd>
                              ))}
                            </div>
                          ))}
                        </dl>
                      ) : r.task_names.length > 0 ? (
                        <ul className="space-y-0.5">
                          {r.task_names.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      <div>
                        {r.scheduled_date ?? 'Any day'} {r.scheduled_time ? r.scheduled_time.slice(0, 5) : ''}
                      </div>
                      {r.location_label && <div className="text-slate-400 max-w-56 truncate">{r.location_label}</div>}
                    </td>
                  </tr>
                )
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400">
                    Nothing here for this period yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

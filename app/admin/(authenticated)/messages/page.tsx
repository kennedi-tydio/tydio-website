import Link from 'next/link'
import { messagePreviewText } from '@/lib/messagePhotos'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildThreads, filterThreads, type ThreadMessage, type ThreadPerson } from '@/lib/adminMessageThreads'
import BookingMessages from '../bookings/BookingMessages'
import DirectMessagesSection from './DirectMessagesSection'

type Admin = ReturnType<typeof createAdminClient>

const PAGE = 1000
// PostgREST puts .in() lists in the URL, so look bookings and people up in batches.
const IN_BATCH = 200
// Without a search, only the most recent threads are shown to keep the page quick.
const SHOWN_LIMIT = 200

// Every chat message, paged since PostgREST returns at most 1000 rows a call.
async function getAllMessages(admin: Admin): Promise<{ rows: ThreadMessage[]; error: string | null }> {
  const rows: ThreadMessage[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('booking_messages')
      .select('booking_id, sender_role, body, created_at, photo_path')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) return { rows, error: error.message }
    rows.push(...(data ?? []).map(({ photo_path, ...m }) => ({ ...m, body: messagePreviewText({ body: m.body, photo_path }) })))
    if (!data || data.length < PAGE) return { rows, error: null }
  }
}

async function inBatches<T>(ids: string[], load: (batch: string[]) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += IN_BATCH) {
    const { data } = await load(ids.slice(i, i + IN_BATCH))
    out.push(...(data ?? []))
  }
  return out
}

function fullName(p: { first_name: string | null; last_name: string | null } | undefined): string | null {
  return [p?.first_name, p?.last_name].filter(Boolean).join(' ') || null
}

function statusLabel(b: { status: string | null; progress_status: string | null; cleaner_marked_complete_at: string | null }): string {
  if (b.status === 'completed') return 'Completed'
  if (b.status === 'cancelled') return 'Canceled'
  if (b.status === 'pending') return 'Request'
  if (b.status === 'declined') return 'Declined'
  if (b.cleaner_marked_complete_at) return 'Marked complete'
  if (b.progress_status) return 'In progress'
  return b.status === 'scheduled' ? 'Scheduled' : (b.status ?? '—')
}

// Eastern time, where the business runs.
function shortDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })
}

function visitDate(date: string | null, time: string | null): string {
  if (!date) return '—'
  const d = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return time ? `${d} · ${time.slice(0, 5)}` : d
}

// Every conversation between a customer and a Tidy Pro, one per booking, read-only.
export default async function AdminMessagesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q: qParam } = await searchParams
  const query = (qParam ?? '').trim()
  const admin = createAdminClient()

  const messages = await getAllMessages(admin)
  const bookingIds = [...new Set(messages.rows.map((m) => m.booking_id))]

  const bookings = await inBatches(bookingIds, (batch) =>
    admin
      .from('bookings')
      .select('id, user_id, tidy_pro_id, tidy_pro_name, scheduled_date, scheduled_time, status, progress_status, cleaner_marked_complete_at, time_zone')
      .in('id', batch)
  )
  const bookingById = new Map(bookings.map((b) => [b.id, b]))

  const profileIds = [...new Set(bookings.flatMap((b) => [b.user_id, b.tidy_pro_id]).filter((id): id is string => !!id))]
  const profiles = await inBatches(profileIds, (batch) => admin.from('profiles').select('id, first_name, last_name, email').in('id', batch))
  const profileById = new Map(profiles.map((p) => [p.id, p]))

  const person = (id: string | null, fallbackName: string | null, defaultName: string): ThreadPerson => {
    const p = id ? profileById.get(id) : undefined
    return { name: fullName(p) ?? fallbackName ?? p?.email ?? defaultName, email: p?.email ?? null }
  }

  const allThreads = buildThreads(messages.rows, (bookingId) => {
    const b = bookingById.get(bookingId)
    return {
      customer: person(b?.user_id ?? null, null, 'Deleted customer'),
      tidyPro: person(b?.tidy_pro_id ?? null, b?.tidy_pro_name ?? null, 'No Tidy Pro'),
    }
  })
  const matching = filterThreads(allThreads, query)
  const shown = query ? matching : matching.slice(0, SHOWN_LIMIT)

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Messages</h1>
        <p className="text-sm text-slate-400">
          {allThreads.length} conversations · {messages.rows.length} messages
        </p>
      </div>

      {messages.error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-4">
          Couldn&apos;t load every message: {messages.error}
        </p>
      )}

      <form method="get" className="flex gap-2 mb-4">
        <input
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Search by name, email or message text"
          aria-label="Search messages"
          className="flex-1 max-w-md rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
        />
        <button type="submit" className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white">
          Search
        </button>
        {query && (
          <Link href="/admin/messages" className="rounded-xl px-4 py-2 text-sm text-slate-500 hover:text-slate-700">
            Clear
          </Link>
        )}
      </form>

      <p className="text-sm text-slate-400 mb-4">
        {query
          ? `${matching.length} conversation${matching.length === 1 ? '' : 's'} matching “${query}”.`
          : allThreads.length > SHOWN_LIMIT
            ? `Showing the ${SHOWN_LIMIT} most recent conversations. Search to find older ones.`
            : 'Most recent activity first.'}
      </p>

      <div className="flex flex-col gap-3">
        {shown.map((t) => {
          const b = bookingById.get(t.bookingId)
          const lastFromCustomer = t.lastMessage.senderRole === 'USER'
          return (
            <div key={t.bookingId} className="bg-white rounded-2xl border border-slate-100 shadow-sm px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                  <div>
                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Customer</p>
                    <p className="font-medium text-slate-800">{t.customer.name}</p>
                    {t.customer.email && <p className="text-xs text-slate-400">{t.customer.email}</p>}
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Tidy Pro</p>
                    <p className="font-medium text-slate-800">{t.tidyPro.name}</p>
                    {t.tidyPro.email && <p className="text-xs text-slate-400">{t.tidyPro.email}</p>}
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Booking</p>
                    <p className="text-slate-700">{b ? visitDate(b.scheduled_date, b.scheduled_time) : '—'}</p>
                    <p className="text-xs text-slate-400">{b ? statusLabel(b) : 'Booking not found'}</p>
                  </div>
                </div>
                <div className="text-right text-xs text-slate-400">
                  <p>Last message {shortDateTime(t.lastMessage.at)}</p>
                  <p>
                    {t.messageCount} message{t.messageCount === 1 ? '' : 's'} · {t.customerCount} from customer · {t.tidyProCount} from Tidy Pro
                  </p>
                </div>
              </div>
              <p className="mt-3 text-sm text-slate-600 line-clamp-2 break-words">
                <span className="font-semibold text-slate-500">{lastFromCustomer ? 'Customer' : 'Tidy Pro'}:</span> {t.lastMessage.body}
              </p>
              <div className="mt-2">
                <BookingMessages
                  bookingId={t.bookingId}
                  customerName={t.customer.name}
                  tidyProName={t.tidyPro.name}
                  timeZone={b?.time_zone ?? 'America/New_York'}
                />
              </div>
            </div>
          )
        })}
      </div>

      {shown.length === 0 && !messages.error && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm text-center py-12 text-slate-400 text-sm">
          {query ? 'No conversations match that search.' : 'No messages yet.'}
        </div>
      )}

      <DirectMessagesSection admin={admin} query={query} />
    </div>
  )
}

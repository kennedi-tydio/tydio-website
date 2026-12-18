'use client'

import Link from 'next/link'
import QuoteRequestList, { type QuoteRequestSummary } from '@/app/components/QuoteRequestList'
import type { DirectThreadSummary } from '@/lib/directMessages'
import type { ResponseStats } from '@/lib/responseStats'
import ResponseStatsCard from '@/app/pro/messages/ResponseStatsCard'

export type ProMessageThreadSummary = {
  bookingId: string
  customerName: string
  customerPhotoUrl: string | null
  status: string
  decisionStatus: string
  scheduledDate: string | null
  scheduledTime: string | null
  unread: boolean
  cancelledNote: string | null
  lastMessage: { senderRole: string; body: string } | null
  // Latest message or booking change, in ms, for sorting.
  lastActivityAt: number
}

// One row of the list: a booking's thread, or a direct chat a customer started from this
// Tidy Pro's profile with no booking (lib/directMessages.ts).
type ListRow = {
  key: string
  href: string
  name: string
  photoUrl: string | null
  unread: boolean
  label: string
  dateLabel: string | null
  activityAt: number
}

function bookingRow(thread: ProMessageThreadSummary): ListRow {
  return {
    key: thread.bookingId,
    href: `/pro/messages/${thread.bookingId}`,
    name: thread.customerName,
    photoUrl: thread.customerPhotoUrl,
    unread: thread.unread,
    label: statusLabel(thread),
    dateLabel: thread.scheduledDate ? formatDateLabel(thread.scheduledDate) : null,
    activityAt: thread.lastActivityAt,
  }
}

function directRow(d: DirectThreadSummary): ListRow {
  const at = new Date(d.lastMessageAt)
  return {
    key: `direct-${d.threadId}`,
    href: d.href,
    name: d.name,
    photoUrl: d.photoUrl,
    unread: d.unread,
    label: d.lastMessage ? `${d.lastMessage.senderRole === 'TIDYPRO' ? 'You: ' : ''}${d.lastMessage.body}` : 'New message',
    // No visit date to show, so when the last message was sent.
    dateLabel: `${WEEKDAYS_SHORT[at.getDay()]}, ${MONTHS_SHORT[at.getMonth()]} ${at.getDate()}`,
    activityAt: at.getTime(),
  }
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function formatDateLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  return `${WEEKDAYS_SHORT[d.getDay()]}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`
}

function statusLabel(thread: ProMessageThreadSummary): string {
  if (thread.lastMessage) {
    const prefix = thread.lastMessage.senderRole === 'TIDYPRO' ? 'You: ' : ''
    return `${prefix}${thread.lastMessage.body}`
  }
  if (thread.cancelledNote) return thread.cancelledNote
  if (thread.status === 'cancelled') return 'Customer cancelled'
  if (thread.status === 'declined') return 'You declined'
  if (thread.decisionStatus === 'accepted') return 'Booking confirmed'
  return 'Awaiting your response'
}

function IconHome() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9.5L12 3l9 6.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1V9.5z" />
      <path d="M9 21V12h6v9" />
    </svg>
  )
}

function IconCalendar() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  )
}

function IconMessage({ active }: { active?: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={active ? 'var(--color-brand)' : 'var(--color-slate-400)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
    </svg>
  )
}

function IconUser() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  )
}

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl} alt={name} className="w-12 h-12 rounded-full object-cover flex-shrink-0" />
  }
  return (
    <div className="w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 bg-slate-100 text-slate-500 font-semibold">
      {name.charAt(0).toUpperCase()}
    </div>
  )
}

export default function ProMessagesListView({
  threads: bookingThreads,
  directThreads = [],
  quotes = [],
  unreadMessageCount,
  responseStats,
  searchReasons = [],
}: {
  threads: ProMessageThreadSummary[]
  directThreads?: DirectThreadSummary[]
  quotes?: QuoteRequestSummary[]
  unreadMessageCount: number
  // Their average response time and response rate (lib/responseStats), shown above the
  // requests they answer, and why they rank lower in search, if they do.
  responseStats?: ResponseStats
  searchReasons?: string[]
}) {
  // Booking threads and direct chats together, most recent activity first.
  const threads = [...bookingThreads.map(bookingRow), ...directThreads.map(directRow)].sort((a, b) => b.activityAt - a.activityAt)
  return (
    <main id="main-content" className="min-h-svh bg-white flex flex-col">
      <div className="flex-1 overflow-y-auto px-5 pt-10 pb-28 max-w-sm mx-auto w-full safe-area-inset-bottom">
        <h1 className="text-3xl font-bold text-slate-900 mb-6">Messages</h1>

        {responseStats && <ResponseStatsCard stats={responseStats} searchReasons={searchReasons} className="mb-6" />}

        <QuoteRequestList quotes={quotes} />

        {threads.length === 0 && quotes.length > 0 ? null : threads.length === 0 ? (
          <div className="rounded-2xl border border-slate-100 bg-white p-8 text-center shadow-sm">
            <p className="font-semibold text-slate-900 mb-1">No messages yet</p>
            <p className="text-sm text-slate-400">You&apos;ll be notified when you receive your first booking request!</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-100 bg-white shadow-sm divide-y divide-slate-100 overflow-hidden">
            {threads.map((thread) => (
              <Link
                key={thread.key}
                href={thread.href}
                className="flex items-center gap-3 px-4 py-3.5"
              >
                <span className="relative flex-shrink-0">
                  <Avatar name={thread.name} photoUrl={thread.photoUrl} />
                  {thread.unread && (
                    <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-brand ring-2 ring-white" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm truncate ${thread.unread ? 'font-bold text-slate-900' : 'font-semibold text-slate-900'}`}>
                    {thread.name}
                  </p>
                  <p
                    className={`text-xs truncate ${thread.unread ? 'font-semibold' : 'text-slate-400'}`}
                    style={thread.unread ? { color: 'var(--color-brand)' } : undefined}
                  >
                    {thread.label}
                  </p>
                </div>
                {thread.dateLabel && (
                  <p className="text-xs text-slate-400 flex-shrink-0">{thread.dateLabel}</p>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>

      <nav aria-label="Main" className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-100 safe-area-inset-bottom">
        <div className="flex justify-around items-center py-2 max-w-sm mx-auto px-2">
          {[
            { icon: <IconHome />, label: 'Home', active: false, href: '/pro/dashboard', badge: 0 },
            { icon: <IconCalendar />, label: 'Bookings', active: false, href: '/pro/bookings', badge: 0 },
            { icon: <IconMessage active />, label: 'Messages', active: true, href: '/pro/messages', badge: unreadMessageCount },
            { icon: <IconUser />, label: 'Profile', active: false, href: '/pro/profile', badge: 0 },
          ].map((item) => (
            <Link key={item.label} href={item.href} aria-current={item.active ? 'page' : undefined} className="flex flex-col items-center gap-0.5 px-3 py-1 relative">
              <span className="relative">
                {item.icon}
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-brand text-white text-[10px] font-bold flex items-center justify-center leading-none">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className={`text-[10px] font-medium ${item.active ? 'text-brand' : 'text-slate-400'}`}>
                {item.label}
              </span>
              {item.active && (
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-brand" />
              )}
            </Link>
          ))}
        </div>
      </nav>
    </main>
  )
}

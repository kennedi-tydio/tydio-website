import type { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>

const PAGE = 1000

function fullName(p: { first_name: string | null; last_name: string | null; email: string | null } | undefined, fallback: string): string {
  return [p?.first_name, p?.last_name].filter(Boolean).join(' ') || p?.email || fallback
}

// Eastern time, where the business runs.
function shortDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })
}

// Chats customers started from a Tidy Pro's profile, with no booking (lib/directMessages),
// read-only. Filtered by the same search as the booking conversations above.
export default async function DirectMessagesSection({ admin, query }: { admin: Admin; query: string }) {
  const { data: threads, error } = await admin
    .from('direct_threads')
    .select('id, customer_id, tidy_pro_id, last_message_at')
    .order('last_message_at', { ascending: false })
  if (error) {
    return (
      <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mt-8">
        Couldn&apos;t load direct messages: {error.message}
      </p>
    )
  }
  if (!threads || threads.length === 0) return null

  const messages: { thread_id: string; sender_role: string; body: string; created_at: string }[] = []
  for (let from = 0; ; from += PAGE) {
    const { data } = await admin
      .from('direct_messages')
      .select('thread_id, sender_role, body, created_at')
      .order('created_at', { ascending: true })
      .order('id')
      .range(from, from + PAGE - 1)
    messages.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  const byThread = new Map<string, typeof messages>()
  for (const m of messages) {
    const list = byThread.get(m.thread_id)
    if (list) list.push(m)
    else byThread.set(m.thread_id, [m])
  }

  const ids = [...new Set(threads.flatMap((t) => [t.customer_id, t.tidy_pro_id]))]
  const { data: people } = await admin.from('profiles').select('id, first_name, last_name, email').in('id', ids)
  const personById = new Map((people ?? []).map((p) => [p.id, p]))

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = threads.filter((t) => {
    if (words.length === 0) return true
    const c = personById.get(t.customer_id)
    const p = personById.get(t.tidy_pro_id)
    const haystack = [fullName(c, ''), c?.email, fullName(p, ''), p?.email, ...(byThread.get(t.id) ?? []).map((m) => m.body)]
      .filter(Boolean)
      .join('\n')
      .toLowerCase()
    return words.every((w) => haystack.includes(w))
  })

  return (
    <section aria-labelledby="direct-messages-heading" className="mt-10">
      <h2 id="direct-messages-heading" className="text-lg font-bold text-slate-900 mb-1">
        Direct messages (no booking)
      </h2>
      <p className="text-sm text-slate-400 mb-4">
        Started by a customer from a Tidy Pro&apos;s profile. {shown.length} conversation{shown.length === 1 ? '' : 's'}
        {words.length > 0 ? ' matching your search' : ''}.
      </p>
      <div className="flex flex-col gap-3">
        {shown.map((t) => {
          const customer = fullName(personById.get(t.customer_id), 'Deleted customer')
          const tidyPro = fullName(personById.get(t.tidy_pro_id), 'Deleted Tidy Pro')
          const list = byThread.get(t.id) ?? []
          return (
            <div key={t.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                  <div>
                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Customer</p>
                    <p className="font-medium text-slate-800">{customer}</p>
                    {personById.get(t.customer_id)?.email && <p className="text-xs text-slate-400">{personById.get(t.customer_id)?.email}</p>}
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Tidy Pro</p>
                    <p className="font-medium text-slate-800">{tidyPro}</p>
                    {personById.get(t.tidy_pro_id)?.email && <p className="text-xs text-slate-400">{personById.get(t.tidy_pro_id)?.email}</p>}
                  </div>
                </div>
                <p className="text-right text-xs text-slate-400">
                  Last message {shortDateTime(t.last_message_at)} · {list.length} message{list.length === 1 ? '' : 's'}
                </p>
              </div>
              <details className="group mt-2">
                <summary className="cursor-pointer select-none text-xs font-semibold text-brand py-1 list-none [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">▸ Show messages ({list.length})</span>
                  <span className="hidden group-open:inline">▾ Hide messages ({list.length})</span>
                </summary>
                <ol className="mt-2 bg-slate-50 rounded-xl p-4 text-xs flex flex-col gap-2 max-h-96 overflow-y-auto">
                  {list.map((m, i) => {
                    const fromCustomer = m.sender_role === 'USER'
                    return (
                      <li key={i} className={`flex flex-col max-w-[80%] ${fromCustomer ? 'self-start items-start' : 'self-end items-end'}`}>
                        <span className="text-[10px] text-slate-400 mb-0.5">
                          {fromCustomer ? `${customer} (customer)` : `${tidyPro} (Tidy Pro)`} · {shortDateTime(m.created_at)}
                        </span>
                        <div
                          className={`rounded-lg px-3 py-2 whitespace-pre-wrap break-words ${
                            fromCustomer ? 'bg-white border border-slate-200 text-slate-700' : 'bg-brand/10 border border-brand/20 text-slate-800'
                          }`}
                        >
                          {m.body}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </details>
            </div>
          )
        })}
      </div>
    </section>
  )
}

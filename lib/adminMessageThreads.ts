// Groups booking chat messages into one thread per booking for the admin Messages
// tab, newest activity first, and filters them by a search string.

export type ThreadMessage = { booking_id: string; sender_role: string; body: string; created_at: string }

export type ThreadPerson = { name: string; email: string | null }

export type AdminMessageThread = {
  bookingId: string
  customer: ThreadPerson
  tidyPro: ThreadPerson
  messageCount: number
  customerCount: number
  tidyProCount: number
  lastMessage: { senderRole: string; body: string; at: string }
  // Every message body, lowercased, so a search can match what was said.
  searchText: string
}

export function buildThreads(
  messages: ThreadMessage[],
  people: (bookingId: string) => { customer: ThreadPerson; tidyPro: ThreadPerson }
): AdminMessageThread[] {
  const byBooking = new Map<string, ThreadMessage[]>()
  for (const m of messages) {
    const list = byBooking.get(m.booking_id)
    if (list) list.push(m)
    else byBooking.set(m.booking_id, [m])
  }

  const threads: AdminMessageThread[] = []
  for (const [bookingId, list] of byBooking) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at))
    const last = list[list.length - 1]
    const { customer, tidyPro } = people(bookingId)
    threads.push({
      bookingId,
      customer,
      tidyPro,
      messageCount: list.length,
      customerCount: list.filter((m) => m.sender_role === 'USER').length,
      tidyProCount: list.filter((m) => m.sender_role === 'TIDYPRO').length,
      lastMessage: { senderRole: last.sender_role, body: last.body, at: last.created_at },
      searchText: list.map((m) => m.body.toLowerCase()).join('\n'),
    })
  }
  return threads.sort((a, b) => b.lastMessage.at.localeCompare(a.lastMessage.at))
}

// A thread matches when every word of the search is in a name, an email or a message.
export function filterThreads(threads: AdminMessageThread[], query: string): AdminMessageThread[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return threads
  return threads.filter((t) => {
    const haystack = [t.customer.name, t.customer.email, t.tidyPro.name, t.tidyPro.email, t.searchText]
      .filter(Boolean)
      .join('\n')
      .toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
}

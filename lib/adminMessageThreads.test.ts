import { describe, expect, it } from 'vitest'
import { buildThreads, filterThreads } from './adminMessageThreads'

const people = (id: string) => ({
  customer: { name: id === 'b1' ? 'Ana Lee' : 'Ben Cruz', email: id === 'b1' ? 'ana@example.com' : 'ben@example.com' },
  tidyPro: { name: 'Cara Diaz', email: 'cara@example.com' },
})

const messages = [
  { booking_id: 'b1', sender_role: 'USER', body: 'Hi, the gate code is 4411', created_at: '2026-11-01T10:00:00Z' },
  { booking_id: 'b2', sender_role: 'TIDYPRO', body: 'On my way!', created_at: '2026-11-03T09:00:00Z' },
  { booking_id: 'b1', sender_role: 'TIDYPRO', body: 'Thanks, see you soon', created_at: '2026-11-01T10:05:00Z' },
]

describe('buildThreads', () => {
  it('groups by booking, counts each side, and puts the newest activity first', () => {
    const threads = buildThreads(messages, people)
    expect(threads.map((t) => t.bookingId)).toEqual(['b2', 'b1'])
    const b1 = threads[1]
    expect(b1.messageCount).toBe(2)
    expect(b1.customerCount).toBe(1)
    expect(b1.tidyProCount).toBe(1)
    expect(b1.lastMessage.body).toBe('Thanks, see you soon')
  })
})

describe('filterThreads', () => {
  const threads = buildThreads(messages, people)

  it('returns everything for an empty search', () => {
    expect(filterThreads(threads, '  ')).toHaveLength(2)
  })

  it('matches names, emails and message text, ignoring case', () => {
    expect(filterThreads(threads, 'ana').map((t) => t.bookingId)).toEqual(['b1'])
    expect(filterThreads(threads, 'BEN@example').map((t) => t.bookingId)).toEqual(['b2'])
    expect(filterThreads(threads, 'gate code').map((t) => t.bookingId)).toEqual(['b1'])
    expect(filterThreads(threads, 'cara')).toHaveLength(2)
  })

  it('needs every word to match', () => {
    expect(filterThreads(threads, 'cara gate').map((t) => t.bookingId)).toEqual(['b1'])
    expect(filterThreads(threads, 'ben gate')).toHaveLength(0)
  })
})

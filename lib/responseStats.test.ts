import { describe, expect, it } from 'vitest'
import {
  NO_RESPONSE_STATS,
  formatResponseRate,
  formatResponseTime,
  hasResponseHistory,
  needsResponseWarning,
  rankingPenalty,
  rankingReasons,
  responseRate,
  type ResponseStats,
} from './responseStats'
import { bySearchRank } from './cleanerMatching'

const stats = (s: Partial<ResponseStats>): ResponseStats => ({ ...NO_RESPONSE_STATS, ...s })

describe('response rate', () => {
  it('is null with no requests, which reads as no history', () => {
    expect(responseRate(NO_RESPONSE_STATS)).toBeNull()
    expect(hasResponseHistory(NO_RESPONSE_STATS)).toBe(false)
    expect(formatResponseRate(NO_RESPONSE_STATS)).toBeNull()
  })

  it('counts unanswered requests against them and rounds down', () => {
    expect(formatResponseRate(stats({ answered: 3, unanswered: 1 }))).toBe('75%')
    expect(formatResponseRate(stats({ answered: 799, unanswered: 201 }))).toBe('79%')
    expect(hasResponseHistory(stats({ unanswered: 1 }))).toBe(true)
  })
})

describe('formatResponseTime', () => {
  it('needs a timed answer', () => {
    expect(formatResponseTime(stats({ answered: 2, timed: 0, avgMinutes: null }))).toBeNull()
  })

  it('reads in minutes, hours or days', () => {
    expect(formatResponseTime(stats({ timed: 1, avgMinutes: 0.4 }))).toBe('Under 1 min')
    expect(formatResponseTime(stats({ timed: 1, avgMinutes: 4.3 }))).toBe('4 min')
    expect(formatResponseTime(stats({ timed: 1, avgMinutes: 59.6 }))).toBe('1 hr')
    expect(formatResponseTime(stats({ timed: 1, avgMinutes: 200 }))).toBe('3.3 hrs')
    expect(formatResponseTime(stats({ timed: 1, avgMinutes: 48 * 60 }))).toBe('2 days')
  })

  it('is the plain average: 1 hour and 2 hours read 1.5 hours', () => {
    expect(formatResponseTime(stats({ answered: 2, timed: 2, avgMinutes: (60 + 120) / 2 }))).toBe('1.5 hrs')
  })
})

describe('needsResponseWarning', () => {
  it('warns below 80% or slower than 1 hour on average', () => {
    expect(needsResponseWarning(NO_RESPONSE_STATS)).toBe(false)
    expect(needsResponseWarning(stats({ answered: 4, unanswered: 1, timed: 4, avgMinutes: 60 }))).toBe(false) // 80%, 1 hr
    expect(needsResponseWarning(stats({ answered: 1, unanswered: 1, timed: 1, avgMinutes: 4 }))).toBe(true) // 50%
    expect(needsResponseWarning(stats({ answered: 2, timed: 2, avgMinutes: 61 }))).toBe(true)
  })
})

describe('rankingPenalty', () => {
  const good = stats({ answered: 10, unanswered: 0, timed: 10, avgMinutes: 30 })

  it('leaves a Tidy Pro in good standing, or a new one, at 0', () => {
    expect(rankingPenalty(good, 4.9, 20)).toBe(0)
    expect(rankingPenalty(NO_RESPONSE_STATS, 0, 0)).toBe(0)
    // One early bad review doesn't count yet.
    expect(rankingPenalty(good, 2, 1)).toBe(0)
  })

  it('ranks low response metrics lower: the same lines as the warning', () => {
    expect(rankingPenalty(stats({ answered: 1, unanswered: 1, timed: 1, avgMinutes: 4 }), 5, 10)).toBe(1) // 50%, like Charonda
    expect(rankingPenalty(stats({ answered: 4, unanswered: 1, timed: 4, avgMinutes: 60 }), 5, 10)).toBe(0) // exactly 80%, 1 hr
    expect(rankingPenalty(stats({ answered: 2, timed: 2, avgMinutes: 61 }), 5, 10)).toBe(1) // over 1 hour
  })

  it('ranks a low rating lower, and both lower still', () => {
    expect(rankingPenalty(good, 4.4, 3)).toBe(1)
    expect(rankingPenalty(good, 4.5, 3)).toBe(0)
    expect(rankingPenalty(stats({ answered: 1, unanswered: 4 }), 4.0, 5)).toBe(2)
  })

  it('explains why', () => {
    expect(rankingReasons(good, 5, 10)).toEqual([])
    expect(rankingReasons(stats({ answered: 1, unanswered: 4, timed: 1, avgMinutes: 300 }), 4.0, 5)).toEqual([
      'Response rate below 80%',
      'Average response time over 1 hour',
      'Rating below 4.5',
    ])
  })
})

describe('search order (bySearchRank)', () => {
  it('puts low metrics and ratings at the end, nearest or cheapest first within each group', () => {
    const pros = [
      { id: 'both-low', rankPenalty: 2, distanceMiles: 1, price: 50 },
      { id: 'slow-near', rankPenalty: 1, distanceMiles: 2, price: 60 },
      { id: 'good-far', rankPenalty: 0, distanceMiles: 20, price: 90 },
      { id: 'good-near', rankPenalty: 0, distanceMiles: 3, price: 120 },
      { id: 'low-rated-far', rankPenalty: 1, distanceMiles: 15, price: 40 },
    ]
    const byDistance = [...pros].sort(bySearchRank((a, b) => a.distanceMiles - b.distanceMiles)).map((p) => p.id)
    expect(byDistance).toEqual(['good-near', 'good-far', 'slow-near', 'low-rated-far', 'both-low'])
    const byPrice = [...pros].sort(bySearchRank((a, b) => a.price - b.price)).map((p) => p.id)
    expect(byPrice).toEqual(['good-far', 'good-near', 'low-rated-far', 'slow-near', 'both-low'])
  })
})

import { describe, expect, it } from 'vitest'
import { fitRecurrenceToDate, includesDate, isRecurrenceFrequency, recurrenceWeekdays, isVisitDue, nextVisitDate, recurrenceLabel, recurrenceScheduleLabel, recurringPaymentDueAt, shouldSuspendUnpaidVisit, unpaidVisitAction } from './recurrence'

describe('nextVisitDate', () => {
  it('keeps the same weekday', () => {
    expect(nextVisitDate('2026-11-20', 'weekly')).toBe('2026-11-27')
    expect(nextVisitDate('2026-11-20', 'biweekly')).toBe('2026-12-04')
    expect(nextVisitDate('2026-11-20', 'every_4_weeks')).toBe('2026-12-18')
  })

  it('crosses month and year ends', () => {
    expect(nextVisitDate('2026-12-29', 'weekly')).toBe('2027-01-05')
    expect(nextVisitDate('2028-02-26', 'weekly')).toBe('2028-03-04')
  })
})

describe('nextVisitDate with chosen days', () => {
  // 2026-11-30 is a Monday.
  it('repeats every N days', () => {
    expect(nextVisitDate('2026-11-30', 'd1')).toBe('2026-12-01')
    expect(nextVisitDate('2026-11-30', 'd3')).toBe('2026-12-03')
    expect(nextVisitDate('2026-12-30', 'd3')).toBe('2027-01-02')
    expect(nextVisitDate('2028-02-28', 'd1')).toBe('2028-02-29')
  })

  it('goes through the chosen weekdays, then on to the next week', () => {
    expect(nextVisitDate('2026-11-30', 'w1:1,4')).toBe('2026-12-03')
    expect(nextVisitDate('2026-12-03', 'w1:1,4')).toBe('2026-12-07')
  })

  it('skips the weeks in between', () => {
    expect(nextVisitDate('2026-12-03', 'w2:1,4')).toBe('2026-12-14')
    expect(nextVisitDate('2026-12-03', 'w3:1,4')).toBe('2026-12-21')
    expect(nextVisitDate('2026-12-05', 'w2:0,6')).toBe('2026-12-13')
  })

  it('works on one weekday like the original values', () => {
    expect(nextVisitDate('2026-11-20', 'w1:5')).toBe(nextVisitDate('2026-11-20', 'weekly'))
    expect(nextVisitDate('2026-11-20', 'w2:5')).toBe(nextVisitDate('2026-11-20', 'biweekly'))
    expect(nextVisitDate('2026-11-20', 'w4:5')).toBe(nextVisitDate('2026-11-20', 'every_4_weeks'))
  })

  it('crosses a year end', () => {
    expect(nextVisitDate('2026-12-31', 'w1:1,4')).toBe('2027-01-04')
  })
})

describe('fitRecurrenceToDate / includesDate', () => {
  it('adds the first visit’s weekday to a week rule', () => {
    expect(fitRecurrenceToDate('w1:4', '2026-11-30')).toBe('w1:1,4')
    expect(fitRecurrenceToDate('weekly', '2026-11-30')).toBe('w1:1')
    expect(fitRecurrenceToDate('d2', '2026-11-30')).toBe('d2')
    expect(includesDate('w1:1,4', '2026-11-30')).toBe(true)
    expect(includesDate('w1:4', '2026-11-30')).toBe(false)
    expect(includesDate('d5', '2026-11-30')).toBe(true)
  })
})

describe('isVisitDue', () => {
  it('is due within a week', () => {
    expect(isVisitDue('2026-11-21', '2026-11-14')).toBe(true)
    expect(isVisitDue('2026-11-14', '2026-11-14')).toBe(true)
    expect(isVisitDue('2026-11-22', '2026-11-14')).toBe(false)
  })
})

describe('isRecurrenceFrequency', () => {
  it('accepts only known frequencies', () => {
    expect(isRecurrenceFrequency('weekly')).toBe(true)
    expect(isRecurrenceFrequency('every_4_weeks')).toBe(true)
    expect(isRecurrenceFrequency('daily')).toBe(false)
    expect(isRecurrenceFrequency(null)).toBe(false)
  })

  it('accepts week and day rules within range', () => {
    expect(isRecurrenceFrequency('w1:1,4')).toBe(true)
    expect(isRecurrenceFrequency('w8:0,1,2,3,4,5,6')).toBe(true)
    expect(isRecurrenceFrequency('d1')).toBe(true)
    expect(isRecurrenceFrequency('d6')).toBe(true)
    expect(isRecurrenceFrequency('w9:1')).toBe(false)
    expect(isRecurrenceFrequency('w0:1')).toBe(false)
    expect(isRecurrenceFrequency('w1:')).toBe(false)
    expect(isRecurrenceFrequency('w1:7')).toBe(false)
    expect(isRecurrenceFrequency('w1:1,1')).toBe(false)
    expect(isRecurrenceFrequency('d0')).toBe(false)
    expect(isRecurrenceFrequency('d7')).toBe(false)
  })
})

describe('recurrenceLabel', () => {
  it('reads naturally', () => {
    expect(recurrenceLabel('biweekly')).toBe('Every 2 weeks')
    expect(recurrenceLabel('d1')).toBe('Every day')
    expect(recurrenceLabel('d3')).toBe('Every 3 days')
    expect(recurrenceLabel('w1:1,4')).toBe('Every week on Mon & Thu')
    expect(recurrenceLabel('w3:1,3,5')).toBe('Every 3 weeks on Mon, Wed & Fri')
  })
})

describe('recurrenceScheduleLabel', () => {
  it('names the weekday and time of the first visit', () => {
    // 2026-11-15 is a Sunday.
    expect(recurrenceScheduleLabel('weekly', '2026-11-15', '09:00')).toBe('Every Sunday at 9:00 AM')
    expect(recurrenceScheduleLabel('biweekly', '2026-11-15', '13:30')).toBe('Every other Sunday at 1:30 PM')
    expect(recurrenceScheduleLabel('every_4_weeks', '2026-11-15', '00:15')).toBe('Every 4 weeks on Sunday at 12:15 AM')
  })

  it('names the chosen days', () => {
    expect(recurrenceScheduleLabel('w1:0', '2026-11-15', '09:00')).toBe('Every Sunday at 9:00 AM')
    expect(recurrenceScheduleLabel('w1:1,4', '2026-11-30', '09:00')).toBe('Every Mon & Thu at 9:00 AM')
    expect(recurrenceScheduleLabel('w2:6', '2026-12-05', '09:00')).toBe('Every other Saturday at 9:00 AM')
    expect(recurrenceScheduleLabel('w3:2,5', '2026-12-01', '09:00')).toBe('Every 3 weeks on Tue & Fri at 9:00 AM')
    expect(recurrenceScheduleLabel('d1', '2026-11-30', '09:00')).toBe('Every day at 9:00 AM')
    expect(recurrenceScheduleLabel('d2', '2026-11-30', '14:00')).toBe('Every 2 days at 2:00 PM')
  })

  it('falls back to the plain label without a date or time', () => {
    expect(recurrenceScheduleLabel('weekly', null, '09:00')).toBe('Every week')
  })
})

describe('unpaidVisitAction', () => {
  const start = new Date('2026-12-10T14:00:00Z')
  const due = recurringPaymentDueAt(start)
  const at = (iso: string) => new Date(iso)
  const visit = (attemptedAt: string | null, suspended = false) => ({
    start,
    paymentDueAt: due,
    attemptedAt: attemptedAt ? at(attemptedAt) : null,
    suspended,
  })

  it('charges 3 days before the start', () => {
    expect(due.toISOString()).toBe('2026-12-07T14:00:00.000Z')
    expect(unpaidVisitAction(visit(null), at('2026-12-07T13:59:00Z'))).toBe('wait')
    expect(unpaidVisitAction(visit(null), at('2026-12-07T14:00:00Z'))).toBe('charge')
  })

  it('retries a day after a failed try', () => {
    expect(unpaidVisitAction(visit('2026-12-07T14:00:00Z'), at('2026-12-08T13:59:00Z'))).toBe('wait')
    expect(unpaidVisitAction(visit('2026-12-07T14:00:00Z'), at('2026-12-08T14:00:00Z'))).toBe('charge')
  })

  it('tries once more at the cutoff, even within a day of the last try', () => {
    expect(unpaidVisitAction(visit('2026-12-08T20:00:00Z'), at('2026-12-09T14:00:00Z'))).toBe('charge')
    expect(unpaidVisitAction(visit('2026-12-09T14:00:00Z'), at('2026-12-09T15:00:00Z'))).toBe('wait')
  })

  it('waits on a suspended visit, then cancels it at the start', () => {
    expect(unpaidVisitAction(visit('2026-12-09T14:00:00Z', true), at('2026-12-10T13:59:00Z'))).toBe('wait')
    expect(unpaidVisitAction(visit('2026-12-09T14:00:00Z', true), at('2026-12-10T14:00:00Z'))).toBe('cancel')
  })

  it('suspends from 24 hours before the start', () => {
    expect(shouldSuspendUnpaidVisit(start, at('2026-12-09T13:59:00Z'))).toBe(false)
    expect(shouldSuspendUnpaidVisit(start, at('2026-12-09T14:00:00Z'))).toBe(true)
  })
})

describe('recurrenceWeekdays', () => {
  it('lists the days a series repeats on', () => {
    expect(recurrenceWeekdays('w2:1,4', '2026-11-30')).toEqual([1, 4])
    expect(recurrenceWeekdays('weekly', '2026-11-30')).toEqual([1])
    expect(recurrenceWeekdays('d3', '2026-11-30')).toEqual([0, 1, 2, 3, 4, 5, 6])
  })
})

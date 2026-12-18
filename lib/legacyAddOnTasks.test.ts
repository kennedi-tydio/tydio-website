import { describe, expect, it } from 'vitest'
import { convertLegacyAddOnTasks, needsAddOnCount, sanitizeAddOnTasks } from './legacyAddOnTasks'
import { isTaskPriceable } from '@/app/dashboard/isTaskPriceable'
import type { TidyTask } from '@/app/dashboard/types'

function task(overrides: Partial<TidyTask> = {}): TidyTask {
  return { id: 't1', name: 'Clean inside the fridge', notes: '', room: 'Kitchen', dirtLevel: 'standard', unusual: [], completed: true, tier: 'Standard', estimatedMinutes: 20, ...overrides }
}

describe('convertLegacyAddOnTasks', () => {
  it('turns an older unbooked add-on task into one that needs a count', () => {
    const { tasks, changed } = convertLegacyAddOnTasks([task(), task({ id: 't2', name: 'Wipe counters' })])
    expect(changed).toBe(true)
    expect(tasks[0].addOn).toEqual({ key: 'inside_fridge', quantity: 0 })
    expect(tasks[0].completed).toBe(false)
    expect(tasks[0].tier).toBeNull()
    expect(needsAddOnCount(tasks[0])).toBe(true)
    expect(isTaskPriceable(tasks[0])).toBe(false)
    expect(tasks[1]).toEqual(task({ id: 't2', name: 'Wipe counters' }))
  })

  it('keeps an older dishes task’s dishwasher answer', () => {
    const [converted] = convertLegacyAddOnTasks([task({ name: 'Wash dishes', hasDishwasher: false })]).tasks
    expect(converted.addOn?.key).toBe('wash_dishes')
    expect(converted.hasDishwasher).toBe(false)
  })

  it('leaves laundry, pet, quoted and already-converted tasks alone', () => {
    const untouched = [
      task({ name: 'Wash bed sheets', laundryService: 'washDry' }),
      task({ name: 'Clean the oven', quotedPrice: 40 }),
      task({ name: 'Clean interior windows', addOn: { key: 'interior_windows', quantity: 6 } }),
    ]
    expect(convertLegacyAddOnTasks(untouched).changed).toBe(false)
  })
})

describe('sanitizeAddOnTasks (saving)', () => {
  it('drops an add-on that doesn’t match the name, keeps a count-0 one waiting', () => {
    const [cheap, waiting, ok] = sanitizeAddOnTasks([
      task({ name: 'Clean inside the fridge', addOn: { key: 'inside_drawers', quantity: 1 } }),
      task({ id: 't2', addOn: { key: 'inside_fridge', quantity: 0 } }),
      task({ id: 't3', addOn: { key: 'inside_fridge', quantity: 2 } }),
    ])
    // The wrong tag is removed, then the task is converted by its name.
    expect(cheap.addOn).toEqual({ key: 'inside_fridge', quantity: 0 })
    expect(waiting.addOn).toEqual({ key: 'inside_fridge', quantity: 0 })
    expect(ok.addOn).toEqual({ key: 'inside_fridge', quantity: 2 })
    expect(ok.completed).toBe(true)
  })
})

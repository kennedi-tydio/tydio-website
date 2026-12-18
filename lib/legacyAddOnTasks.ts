// Saving a task list (saveTasks): an add-on tag only stays when the task's
// name is that add-on, so a task can't be saved as a cheaper one than it is. A
// bad count is kept as 0: the customer is asked how many. Older tasks that are
// add-ons by name are converted.
export function sanitizeAddOnTasks(tasks: TidyTask[]): TidyTask[] {
  const checked = tasks.map((t) => {
    if (t.addOn == null) return t
    if (!isAddOnKey(t.addOn.key) || addOnKeyForTask(t) !== t.addOn.key) return { ...t, addOn: null }
    if (taskAddOn(t)) return { ...t, addOn: { key: t.addOn.key, quantity: t.addOn.quantity } }
    return { ...t, addOn: { key: t.addOn.key, quantity: 0 }, completed: false }
  })
  return convertLegacyAddOnTasks(checked).tasks
}

// Tidy Tasks saved before add-ons were priced by each Tidy Pro (2026-12-17)
// that are add-ons by name (inside the refrigerator, interior windows,
// dishes...). While unbooked they move to the new pricing, which needs how
// many: they're tagged with the add-on and a count of 0, which can't be
// priced or booked until the customer edits the task and says how many.
// Booked tasks (bookings, recurring series) are never touched: only drafts.

import { addOnKeyForTaskName, isValidAddOnQuantity, taskAddOn } from './taskAddOns'
import { addOn as addOnByKey, isAddOnKey } from './fullService'
import { isLaundryTaskName } from './laundry'
import { petTaskKindFromName } from './petTasks'
import type { TidyTask } from '@/app/dashboard/types'

// Add Task's own rule: pet and laundry tasks have their own questions.
export function addOnKeyForTask(task: Pick<TidyTask, 'name'>) {
  if (isLaundryTaskName(task.name) || petTaskKindFromName(task.name)) return null
  return addOnKeyForTaskName(task.name)
}

function needsConverting(task: TidyTask): boolean {
  if (task.addOn != null) return false
  if (task.laundryService || task.laundryLoads || task.pet || task.needsReview) return false
  // Already priced by a Tidy Pro's quote: left as quoted.
  if (typeof task.quotedPrice === 'number') return false
  return addOnKeyForTask(task) != null
}

export function convertLegacyAddOnTasks(tasks: TidyTask[]): { tasks: TidyTask[]; changed: boolean } {
  let changed = false
  const out = tasks.map((t) => {
    if (!needsConverting(t)) return t
    changed = true
    // Unpicked until it has a count, like a split task waiting for review.
    return { ...t, addOn: { key: addOnKeyForTask(t)!, quantity: 0 }, completed: false, tier: null, estimatedMinutes: null, needsQuote: null }
  })
  return { tasks: out, changed }
}

// An add-on task still waiting for the customer to say how many.
export function needsAddOnCount(task: Pick<TidyTask, 'name' | 'addOn'>): boolean {
  if (!task.addOn || taskAddOn(task) || !isAddOnKey(task.addOn.key)) return false
  return task.addOn.key === addOnKeyForTaskName(task.name) && !isValidAddOnQuantity(addOnByKey(task.addOn.key), task.addOn.quantity)
}

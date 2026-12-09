'use client'

import type { TidyTask } from './types'

// Shown above a task list while it has tasks split from one line that named
// several jobs (AddTaskModal's onSaveSplit). They show in red as Needs review
// until the customer edits each one and saves it with its own mess level and
// anything unusual; only then can it be picked and booked.
export default function SplitTasksNotice({ tasks }: { tasks: TidyTask[] }) {
  const count = tasks.filter((t) => t.needsReview).length
  if (count === 0) return null
  return (
    <div role="status" className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 mb-3">
      <p className="text-sm font-semibold text-red-800">
        We found {count} {count === 1 ? 'task' : 'tasks'}. Check that we got them right.
      </p>
      <p className="text-xs text-red-700 mt-0.5 leading-relaxed">
        Tap Edit on each one to add how messy it is and anything unusual, then save it.
      </p>
    </div>
  )
}

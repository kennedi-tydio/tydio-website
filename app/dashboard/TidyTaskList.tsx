'use client'

import { useState } from 'react'
import { isTaskPriceable } from './isTaskPriceable'
import { addOnQuantityLabel, taskAddOn } from '@/lib/taskAddOns'
import { needsAddOnCount } from '@/lib/legacyAddOnTasks'
import { QUOTE_TASK_LABEL } from '@/lib/taskQuotes'
import type { TidyTask } from './types'
import { RoomIcon } from '@/app/components/RoomIcon'
import { isLaundromatPartialCycle, laundryDetailLabel } from '@/lib/laundry'
import { formatEstimatedMinutes, isPetTask, petDetailLabel } from '@/lib/petTasks'

// The customer's Tidy Tasks grouped by room, each tappable to select it. Shared
// by the home page and the cleaning wizard's Tidy Tasks step so both look the same.

function IconChevron({ down }: { down: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round">
      {down
        ? <path d="M4 6l4 4 4-4"/>
        : <path d="M4 10l4-4 4 4"/>}
    </svg>
  )
}

function groupByRoom(tasks: TidyTask[]): Record<string, TidyTask[]> {
  return tasks.reduce<Record<string, TidyTask[]>>((acc, t) => {
    ;(acc[t.room] ??= []).push(t)
    return acc
  }, {})
}

export default function TidyTaskList({
  tasks,
  onToggle,
  onEdit,
  onRemove,
}: {
  tasks: TidyTask[]
  onToggle: (taskId: string) => void
  // A task split from one line (needsReview) can't be picked until it's
  // edited and saved with its own details; it shows Edit and Remove instead.
  onEdit?: (taskId: string) => void
  onRemove?: (taskId: string) => void
}) {
  const [collapsedRooms, setCollapsedRooms] = useState<Set<string>>(new Set())

  function toggleRoom(room: string) {
    setCollapsedRooms(prev => {
      const next = new Set(prev)
      if (next.has(room)) next.delete(room)
      else next.add(room)
      return next
    })
  }

  if (tasks.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-100 bg-white p-8 text-center shadow-sm">
        <p className="font-semibold text-slate-900 mb-1">No tasks yet</p>
        <p className="text-sm text-slate-400">What would you like to have cleaned today?</p>
      </div>
    )
  }

  const groups = groupByRoom(tasks)
  return (
    <div className="rounded-2xl border border-slate-100 bg-white shadow-sm divide-y divide-slate-100 overflow-hidden">
      {Object.keys(groups).map(room => {
        const roomTasks = groups[room]
        const selectedCount = roomTasks.filter(t => t.completed).length
        const collapsed = collapsedRooms.has(room)
        return (
          <div key={room}>
            {/* Room header */}
            <button
              type="button"
              onClick={() => toggleRoom(room)}
              aria-expanded={!collapsed}
              className="w-full flex items-center justify-between px-4 py-3"
            >
              <div className="flex items-center gap-2.5">
                <RoomIcon room={room} />
                <span className="font-semibold text-slate-900 text-sm">{room}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-medium" style={{ color: 'var(--color-brand)' }}>{selectedCount}/{roomTasks.length}</span>
                <IconChevron down={collapsed} />
              </div>
            </button>
            {/* Task rows */}
            {!collapsed && (
              <div className="pb-2">
                {roomTasks.map(task => {
                  // Split from one line, or an add-on still needing how many: edit first.
                  if ((task.needsReview || needsAddOnCount(task)) && onEdit) {
                    const label = task.name || task.room
                    return (
                      <div key={task.id} className="flex items-center gap-3 px-4 py-2.5 bg-red-50 border-l-4 border-red-400">
                        <div aria-hidden="true" className="w-5 h-5 rounded-full border-2 border-red-300 flex-shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-red-700 font-medium leading-tight truncate">{label}</p>
                          <p className="text-xs font-semibold text-red-600 mt-0.5">{task.needsReview ? 'Needs review' : 'Tap Edit to say how many'}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEdit(task.id)}
                          aria-label={`Edit ${label}`}
                          className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-semibold text-red-700 flex-shrink-0"
                        >
                          Edit
                        </button>
                        {onRemove && (
                          <button
                            type="button"
                            onClick={() => onRemove(task.id)}
                            aria-label={`Remove ${label}`}
                            className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-red-100 flex-shrink-0"
                          >
                            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                              <path d="M12 4L4 12M4 4l8 8" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round"/>
                            </svg>
                          </button>
                        )}
                      </div>
                    )
                  }
                  const dirtLabel = task.dirtLevel === 'light' ? 'Light touch-up' : task.dirtLevel === 'standard' ? 'Standard cleaning' : task.dirtLevel === 'heavy' ? 'Heavy cleaning' : null
                  const dishwasherLabel = task.hasDishwasher === true ? 'Has dishwasher' : task.hasDishwasher === false ? 'No dishwasher — hand wash' : null
                  const laundryLabel = task.laundryService
                    ? laundryDetailLabel(task)
                    : task.laundryLoads ? `${task.laundryLoads.wash} wash · ${task.laundryLoads.dry} dry · ${task.laundryLoads.fold} fold` : null
                  const petLabel = isPetTask(task)
                    ? [petDetailLabel(task), `${task.pet.photos.length} photo${task.pet.photos.length === 1 ? '' : 's'}`, task.pet.kind === 'enclosure' ? null : formatEstimatedMinutes(task.estimatedMinutes)].filter(Boolean).join(' · ')
                    : null
                  // Answered when added during a Standard / Deep Cleaning booking.
                  const differentRoomLabel = task.overlapAnswer === 'different_room' ? 'A different room from your cleaning' : null
                  // Add-on (inside the refrigerator...): how many. Priced by each Tidy Pro.
                  const addOn = taskAddOn(task)
                  const addOnLabel = addOn ? addOnQuantityLabel(addOn.addOn, addOn.quantity) : null
                  const meta = [addOnLabel, dirtLabel, dishwasherLabel, laundryLabel, petLabel, ...(task.unusual ?? []), differentRoomLabel].filter(Boolean).join(' · ')
                  const priceable = isTaskPriceable(task)
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onToggle(task.id)}
                      aria-pressed={task.completed}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${task.completed ? 'bg-[#f0fafa]' : ''}`}
                    >
                      {/* Selection circle */}
                      <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-colors ${task.completed ? 'border-brand bg-brand' : 'border-slate-300'}`}>
                        {task.completed && (
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                            <path d="M2 5l2.5 2.5L8 3" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        )}
                      </div>
                      {/* Task info */}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-800 font-medium leading-tight truncate">
                          {task.name || task.room}
                        </p>
                        {meta && (
                          <p className="text-xs text-slate-400 mt-0.5 truncate">{meta}</p>
                        )}
                        {task.notes && (
                          <p className="text-xs text-slate-400 mt-0.5 truncate italic">{task.notes}</p>
                        )}
                        {addOn && (
                          <p className="text-xs text-slate-500 mt-0.5">Price pending · set by your Tidy Pro</p>
                        )}
                        {priceable && task.needsQuote === true && (
                          <p className="text-xs font-semibold text-amber-700 mt-0.5">{QUOTE_TASK_LABEL}</p>
                        )}
                        {!priceable && !task.needsReview && (
                          <p className="text-xs text-red-600 mt-0.5">
                            {isPetTask(task) && task.pet.photos.length === 0
                              ? 'Photos expired after 7 days. Remove and re-add this task with new photos'
                              : isLaundromatPartialCycle(task)
                                ? 'Laundromat trips are full cycles only. Remove and re-add this task as Wash & dry'
                                : task.addOn != null
                                  ? 'Edit this task to say how many'
                                  : 'Price unavailable — remove and re-add this task'}
                          </p>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

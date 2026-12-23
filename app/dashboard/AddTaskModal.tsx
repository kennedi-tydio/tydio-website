'use client'

import { useEffect, useState } from 'react'
import type { TidyTask, DirtLevel } from './types'
import type { Tier } from '@/lib/pricingRules'
import ModalShell from '@/app/components/ModalShell'
import { saveCustomRoom } from './actions'
import { ENTIRE_HOME_ALLOWED_MESSAGE, ENTIRE_HOME_ROOM, entireHomeTier } from '@/lib/entireHome'
import { broadTaskMessage, combinedTaskMessage, splitCombinedTask, vagueFloorMessage } from '@/lib/taskSpecificity'
import {
  LAUNDRY_SERVICES,
  LAUNDRY_SERVICE_HINT,
  LAUNDRY_SERVICE_LABEL,
  MORE_THAN_ONE_BASKET_MIN,
  isLaundryTaskName,
  isValidBasketCount,
  isValidIronItemCount,
  isValidMachineLoadCount,
  laundryServiceFromName,
  linkableLaundryTasks,
  needsMachineLoads,
  needsWasherDryer,
  isLaundromatPartialCycle,
  LAUNDROMAT_FULL_CYCLE_ONLY_MESSAGE,
  START_ONLY_NO,
  START_ONLY_YES,
  startOnlyQuestion,
  switchedToWashDryMessage,
  washDryTaskName,
  type LaundryService,
} from '@/lib/laundry'
import {
  BasketQuantityPicker,
  IronItemsPicker,
  MachineLoadsPicker,
  basketsForChoice,
  choiceForBaskets,
  type BasketChoice,
} from './LaundryQuantityPicker'
import AddOnQuantityPicker from './AddOnQuantityPicker'
import { addOnForTaskName } from '@/lib/taskAddOns'
import { litterOptionFromName, petTaskKindFromName, type PetTaskDetails } from '@/lib/petTasks'
import { unsupportedTaskMessage } from '@/lib/unsupportedTasks'
import { AI_UNAVAILABLE_TASK_MESSAGE } from '@/lib/taskQuotes'
import { DEFAULT_TASK_ROOMS } from '@/lib/fullService'
import PetTaskStep, { discardPetDraftPhotos, newPetDraft, type PetDraft } from './PetTaskStep'

const DEFAULT_ROOMS = [ENTIRE_HOME_ROOM, ...DEFAULT_TASK_ROOMS]

const DIRT_OPTIONS: { value: DirtLevel; label: string }[] = [
  { value: 'light', label: 'Light touch-up' },
  { value: 'standard', label: 'Standard cleaning' },
  { value: 'heavy', label: 'Heavy cleaning' },
]

const UNUSUAL_OPTIONS = ['Pet mess', 'Hard water stains', 'Mold/mildew', 'Other (add to notes)']

function isDishTask(name: string) {
  return /dish/i.test(name)
}

function isMopTask(name: string) {
  return /\bmop/i.test(name)
}

function isSweepTask(name: string) {
  return /sweep/i.test(name)
}

// Shown on the first step for a sweep-only or mop-only task, every time:
// the other one is its own task.
const FLOOR_NOTES = {
  sweep: 'Sweeping floors does not include mopping floors. If you’d like the floor mopped too, add “Mop floor” as a separate task.',
  mop: 'Mopping floors does not include sweeping floors. If you’d like the floor swept first, add “Sweep floor” as a separate task.',
} as const
const NAME_REQUIRED_MESSAGE = 'Please type the task you’d like done in the task box before saving.'
const HIDE_ENTIRE_HOME_TOAST_KEY = 'tydio:hideEntireHomeToast'

function readFlag(key: string): boolean {
  try {
    return typeof window !== 'undefined' && localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

function writeFlag(key: string) {
  try {
    localStorage.setItem(key, 'true')
  } catch {
    // Storage blocked (private mode etc.) — the message just shows again next time.
  }
}

type Step = 'create' | 'dishwasher' | 'addon' | 'laundry' | 'pet' | 'dirt' | 'unusual'

type Props = {
  savedRooms: string[]
  existingRooms: string[]
  // The customer's current tasks, so a new Dry task can be linked to a Wash
  // task for the same laundry (or the other way round).
  existingTasks?: TidyTask[]
  // A new room was saved to the customer's profile.
  onRoomSaved?: (room: string) => void
  // Removes one of the customer's existing tasks (a Wash/Dry task replaced
  // by the Wash & dry task being added).
  onRemoveTask?: (taskId: string) => void
  onSave: (task: TidyTask) => void
  // Shows "Save & add another" on the last step: saves, then the caller opens
  // a fresh Add Task.
  onSaveAndAddAnother?: (task: TidyTask) => void
  // Adds the separate tasks split from one line that named several specific
  // jobs ("Wipe counters and scrub the sink"), when they tap Save on the first
  // step. Each is marked needsReview, unpriced, until the customer edits it
  // and gives its own mess level and anything unusual. Without it, such a
  // line is turned back with combinedTaskMessage.
  onSaveSplit?: (tasks: TidyTask[]) => void
  // Opens on this task to finish it (a split task needing review). Saving
  // gives back the finished task with the same id, no longer needing review.
  editTask?: TidyTask | null
  onClose: () => void
  // Shown at the top of the first step, e.g. what was just added.
  notice?: string | null
  // Opens with this room already picked (a category tapped on the Standard /
  // Deep Cleaning wizard's Tidy Tasks step). The customer can still change it.
  initialRoom?: string
}

export default function AddTaskModal({ savedRooms, existingRooms, existingTasks = [], onRoomSaved, onRemoveTask, onSave, onSaveAndAddAnother, onSaveSplit, editTask, onClose, initialRoom, notice }: Props) {
  // savedRooms = rooms persisted to the user's profile (survives task deletion)
  // existingRooms = rooms from current in-progress tasks
  const [addedRooms, setAddedRooms] = useState<string[]>([])
  const allRooms = Array.from(new Set([...DEFAULT_ROOMS, ...savedRooms, ...existingRooms, ...addedRooms]))

  const [rawStep, setStep] = useState<Step>('create')
  const [name, setName] = useState(editTask?.name ?? '')
  const [notes, setNotes] = useState(editTask?.notes ?? '')
  // "+ Add notes" was tapped: the notes box stays open across steps.
  const [showNotes, setShowNotes] = useState(false)
  const [room, setRoom] = useState(editTask?.room ?? initialRoom ?? '')
  const [newRoom, setNewRoom] = useState('')
  const [showNewRoom, setShowNewRoom] = useState(false)
  const [dirtLevel, setDirtLevel] = useState<DirtLevel | null>(editTask?.dirtLevel ?? null)
  const [unusual, setUnusual] = useState<string[]>(editTask?.unusual ?? [])
  // An edited task keeps its id, so the caller replaces it.
  const [taskId] = useState(() => editTask?.id ?? crypto.randomUUID())
  const [validating, setValidating] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)
  // Automatic pricing was down for exactly these inputs: offer to add the
  // task for the Tidy Pro to quote instead (lib/taskQuotes.ts).
  const [quoteOfferKey, setQuoteOfferKey] = useState<string | null>(null)
  const [hasDishwasher, setHasDishwasher] = useState<boolean | null>(editTask?.hasDishwasher ?? null)
  // Add-on tasks (inside the refrigerator, interior windows, dishes...): how many.
  // An older task converted to an add-on has a count of 0 until asked: start at 1.
  const [addOnQuantity, setAddOnQuantity] = useState(Math.max(1, editTask?.addOn?.quantity ?? 1))
  // The add-on whose count the customer last confirmed. Renaming the task to
  // another add-on asks again.
  const [confirmedAddOnKey, setConfirmedAddOnKey] = useState<string | null>(
    editTask?.addOn && editTask.addOn.quantity >= 1 ? editTask.addOn.key : null
  )
  // One laundry service per task, each with its own quantity. Kept in state
  // across Back so a customer going back and forth doesn't lose them.
  const [laundryService, setLaundryService] = useState<LaundryService | null>(null)
  const [basketChoice, setBasketChoice] = useState<BasketChoice | null>(null)
  const [moreBaskets, setMoreBaskets] = useState(MORE_THAN_ONE_BASKET_MIN)
  const [ironItems, setIronItems] = useState(1)
  // Wash / dry / wash & dry: separate machine loads. Null until the customer
  // sets it, so a linked Wash task's count can fill it in meanwhile.
  const [machineLoadsSet, setMachineLoadsSet] = useState<number | null>(null)
  // Whether this Wash/Dry task is the same laundry as the customer's other
  // Dry/Wash task (offered when there's one to link to).
  const [linkSameLaundry, setLinkSameLaundry] = useState(true)
  // Wash or Dry only: true once the customer confirms they only want the load
  // put in. Null until answered; No turns the task into Wash & dry.
  const [startLoadOnly, setStartLoadOnly] = useState<boolean | null>(null)
  // Set when answering No turned the task into Wash & dry: the message shown.
  const [switchedNotice, setSwitchedNotice] = useState<string | null>(null)
  // Unchecked means the Tidy Pro takes the laundry to a laundromat.
  const [hasWasherDryer, setHasWasherDryer] = useState(false)
  const [showEntireHomeToast, setShowEntireHomeToast] = useState(false)
  const [roomError, setRoomError] = useState<string | null>(null)
  // The task name was left blank.
  const [nameError, setNameError] = useState(false)
  // Pet enclosure / litter box: options and photos, kept across Back.
  const [petDraft, setPetDraft] = useState<PetDraft | null>(null)
  const [savingRoom, setSavingRoom] = useState(false)

  // A typed room only counts once it's been submitted with Add.
  const selectedRoom = showNewRoom ? '' : room
  const petKind = petTaskKindFromName(name)
  const isDish = isDishTask(name)
  const isLaundry = isLaundryTaskName(name)
  // One of the cleaning add-ons, priced by each Tidy Pro (lib/taskAddOns).
  // Pet and laundry tasks have their own questions.
  const addOnMatch = petKind || isLaundry ? null : addOnForTaskName(name)
  const addOnQuantityValid = addOnMatch != null && addOnQuantity >= 1 && addOnQuantity <= addOnMatch.maxQty
  // Renamed on the count step to a task that isn't an add-on: back to the first step.
  const step: Step = rawStep === 'addon' && !addOnMatch ? 'create' : rawStep
  // The most recent unlinked Dry task for a new Wash task, or Wash for Dry.
  const linkCandidate = linkableLaundryTasks(laundryService, existingTasks).at(-1) ?? null
  const linkedTask = linkSameLaundry ? linkCandidate : null
  // Linked to the same laundry: the other task's baskets fill in
  // anything the customer hasn't set themselves.
  const linkedBaskets = linkedTask && isValidBasketCount(linkedTask.laundryBaskets) ? linkedTask.laundryBaskets : null
  const shownBasketChoice = basketChoice ?? (linkedBaskets != null ? choiceForBaskets(linkedBaskets).choice : null)
  const shownMoreBaskets = basketChoice == null && linkedBaskets != null ? choiceForBaskets(linkedBaskets).moreBaskets : moreBaskets
  const machineLoads = machineLoadsSet ?? 1
  const laundryBaskets = basketsForChoice(shownBasketChoice, shownMoreBaskets)
  const laundryQuantityValid =
    laundryService === 'iron'
      ? isValidIronItemCount(ironItems)
      : laundryService != null &&
        isValidBasketCount(laundryBaskets) &&
        (!needsMachineLoads(laundryService) || isValidMachineLoadCount(machineLoads))
  // Without a washer and dryer the Tidy Pro goes to a laundromat, which is
  // booked as a full wash & dry cycle only.
  const laundromatPartialCycle = isLaundromatPartialCycle({ laundryService, hasWasherDryer })
  const startOnlyService = laundryService === 'wash' || laundryService === 'dry' ? laundryService : null
  const laundryStepValid =
    laundryQuantityValid && !laundromatPartialCycle && (startOnlyService == null || startLoadOnly === true)
  // A combined "sweep and mop" task already includes sweeping.
  const isMop = isMopTask(name) && !isSweepTask(name)
  const isSweep = isSweepTask(name) && !isMopTask(name)
  const floorNote = isSweep ? FLOOR_NOTES.sweep : isMop ? FLOOR_NOTES.mop : null
  const isEntireHome = selectedRoom === ENTIRE_HOME_ROOM
  // Next stays disabled until the task has a name.
  const hasName = name.trim() !== ''
  // One line naming several specific jobs ("Wipe counters and scrub the
  // sink"): the separate tasks it's split into on Save. Only when every one is
  // a plain task that passes the first step's checks on its own; dishes,
  // laundry and pet tasks have their own questions, so those still have to be
  // added one at a time.
  const splitParts = !onSaveSplit || editTask || !selectedRoom || isEntireHome ? null : splitCombinedTask(name)
  // The first split task that wouldn't pass on its own, with the reason, so
  // the customer is told which one to change instead of losing it.
  const splitProblem = (() => {
    for (const p of splitParts ?? []) {
      const message =
        unsupportedTaskMessage(p) ?? vagueFloorMessage(p, selectedRoom) ?? broadTaskMessage(p, selectedRoom) ?? combinedTaskMessage(p)
      if (message) return { part: p, message }
    }
    return null
  })()
  const splitNames = splitParts && !splitProblem ? splitParts : null

  useEffect(() => {
    if (!showEntireHomeToast) return
    const timer = setTimeout(() => setShowEntireHomeToast(false), 8000)
    return () => clearTimeout(timer)
  }, [showEntireHomeToast])

  function selectRoom(r: string) {
    setRoom(r)
    setShowNewRoom(false)
    setRoomError(null)
    if (r === ENTIRE_HOME_ROOM && !readFlag(HIDE_ENTIRE_HOME_TOAST_KEY)) setShowEntireHomeToast(true)
  }

  async function handleAddRoom() {
    const typed = newRoom.trim().replace(/\s+/g, ' ')
    if (!typed || savingRoom) return
    const existing = allRooms.find(r => r.toLowerCase() === typed.toLowerCase())
    if (existing) {
      setNewRoom('')
      selectRoom(existing)
      return
    }
    setSavingRoom(true)
    setRoomError(null)
    try {
      const result = await saveCustomRoom(typed)
      if ('error' in result) {
        setRoomError(result.error)
        return
      }
      setAddedRooms(prev => [...prev, result.room])
      onRoomSaved?.(result.room)
      setNewRoom('')
      selectRoom(result.room)
    } catch {
      setRoomError('That couldn’t be saved. Please check your connection and try again.')
    } finally {
      setSavingRoom(false)
    }
  }

  function hideEntireHomeToastForever() {
    writeFlag(HIDE_ENTIRE_HOME_TOAST_KEY)
    setShowEntireHomeToast(false)
  }

  function nextStepAfterCreate(): Step {
    if (petKind) {
      // Keep photos and picks from an earlier visit to this step when it's
      // still the same kind of task; start fresh (and drop the old uploads)
      // if the description now points to the other kind.
      if (petDraft?.kind !== petKind) {
        discardPetDraftPhotos(petDraft)
        setPetDraft(newPetDraft(petKind, petKind === 'litterBox' ? litterOptionFromName(name) : null))
      } else if (petKind === 'litterBox') {
        const fromName = litterOptionFromName(name)
        if (fromName) setPetDraft(prev => (prev ? { ...prev, litterOption: fromName } : prev))
      }
      return 'pet'
    }
    if (addOnMatch) {
      // A count from an earlier visit, kept within this add-on's limit.
      setAddOnQuantity((prev) => Math.min(Math.max(1, prev), addOnMatch.maxQty))
      return 'addon'
    }
    if (isDish) return 'dishwasher'
    if (isLaundry) {
      // Pre-pick the service the task name points to; keep an earlier pick otherwise.
      setLaundryService((prev) => laundryServiceFromName(name) ?? prev)
      return 'laundry'
    }
    return 'dirt'
  }

  function prevStep(current: Step): Step {
    switch (current) {
      case 'unusual':
        return isLaundry ? 'laundry' : 'dirt'
      case 'dirt':
        return isDish ? 'dishwasher' : addOnMatch ? 'addon' : 'create'
      // Dishes: how many sink loads, then the dishwasher.
      case 'dishwasher':
        return addOnMatch ? 'addon' : 'create'
      default:
        return 'create'
    }
  }

  // Every task needs a name; it can be cleared on any step, so each save checks.
  function requireName(): boolean {
    if (name.trim()) return true
    setNameError(true)
    return false
  }

  function handleStep1Save() {
    if (!selectedRoom) return
    if (!requireName()) return
    const unsupported = unsupportedTaskMessage(name)
    if (unsupported) {
      setRoomError(unsupported)
      return
    }
    // "Floor cleaning" doesn't say sweep or mop, in any room or Entire home.
    const vagueFloor = vagueFloorMessage(name, selectedRoom)
    if (vagueFloor) {
      setRoomError(vagueFloor)
      return
    }
    if (isEntireHome && !entireHomeTier(name)) {
      setRoomError(ENTIRE_HOME_ALLOWED_MESSAGE + ' Name the task, or pick a room instead.')
      return
    }
    // Whole-room requests ("Clean bathroom") aren't Tidy Tasks; Entire home
    // has its own fixed list above.
    const broad = isEntireHome ? null : broadTaskMessage(name, selectedRoom)
    if (broad) {
      setRoomError(broad)
      return
    }
    // "Sweep and mop floor" is two tasks. Entire home accepts sweep and mop together.
    const combined = isEntireHome ? null : combinedTaskMessage(name)
    // Several jobs in one line, one of which can't be a task as written: say
    // which, so none of them is quietly left out.
    if (splitParts && splitProblem) {
      setRoomError(`We found ${splitParts.length} tasks here, but “${splitProblem.part}” needs a change. ${splitProblem.message}`)
      return
    }
    // Several specific jobs in one line are split into separate tasks on Save.
    if (splitNames && onSaveSplit) {
      onSaveSplit(
        splitNames.map((n) => ({
          id: crypto.randomUUID(),
          name: n,
          notes,
          room: selectedRoom,
          dirtLevel: null,
          unusual: [],
          completed: false,
          hasDishwasher: null,
          laundryLoads: null,
          laundryService: null,
          laundryBaskets: null,
          ironItems: null,
          needsReview: true,
          tier: null,
          estimatedMinutes: null,
        }))
      )
      return
    }
    if (combined) {
      setRoomError(combined)
      return
    }
    setRoomError(null)
    setStep(nextStepAfterCreate())
  }

  function handleAddOnSave() {
    if (!addOnQuantityValid || !addOnMatch) return
    setConfirmedAddOnKey(addOnMatch.key)
    // Dishes also ask about a dishwasher, so the Tidy Pro knows.
    setStep(isDish ? 'dishwasher' : 'dirt')
  }

  function handleDishwasherSave() {
    if (hasDishwasher === null) return
    setStep('dirt')
  }

  function chooseLaundryService(service: LaundryService) {
    if (service !== laundryService) {
      setStartLoadOnly(null)
      setSwitchedNotice(null)
    }
    setLaundryService(service)
  }

  // Answering No to "only put a load in" means the customer wants the
  // laundry taken out: that's a Wash & dry task. The task becomes one, and
  // the Wash/Dry task it was linked to is folded into it (removed), so the
  // laundry is one task, not two. The customer then fills in its details.
  function switchToWashDry() {
    const partner = linkedTask
    // Keep the baskets shown, even when they came from the linked task.
    setBasketChoice(shownBasketChoice)
    setMoreBaskets(shownMoreBaskets)
    if (partner) onRemoveTask?.(partner.id)
    setName(washDryTaskName(name))
    setLaundryService('washDry')
    setStartLoadOnly(null)
    setMachineLoadsSet(null)
    setSwitchedNotice(
      switchedToWashDryMessage(
        partner ? { label: LAUNDRY_SERVICE_LABEL[partner.laundryService!], name: partner.name || partner.room } : null
      )
    )
  }

  function handleLaundrySave() {
    if (!laundryStepValid) return
    setStep('unusual')
  }

  function handleStep2Save() {
    if (!dirtLevel) return
    setValidationError(null)
    setStep('unusual')
  }

  // Photos that were uploaded but never saved on a task are removed.
  function handleClose() {
    discardPetDraftPhotos(petDraft)
    onClose()
  }

  // Pet tasks are priced like any other task, from the estimate made off
  // their checked photos. Mess level and "anything unusual" come from the
  // photos too, so those steps are skipped.
  // estimate is null when the photo check was down: the Tidy Pro looks at
  // the photos and quotes the task instead.
  function handlePetAdd(details: PetTaskDetails, estimate: { tier: Tier; minutes: number } | null) {
    if (!requireName()) return
    onSave({
      id: taskId,
      name: name.trim() || selectedRoom,
      notes,
      room: selectedRoom,
      dirtLevel: null,
      unusual: [],
      completed: false,
      hasDishwasher: null,
      laundryLoads: null,
      laundryService: null,
      laundryBaskets: null,
      ironItems: null,
      pet: details,
      needsQuote: estimate ? null : true,
      tier: estimate?.tier ?? null,
      estimatedMinutes: estimate?.minutes ?? null,
    })
  }

  const quoteInputsKey = JSON.stringify({ name: name.trim(), notes, room: selectedRoom, dirtLevel, unusual })
  const quoteOffered = quoteOfferKey === quoteInputsKey

  async function handleFinalSave({ forQuote = false, another = false }: { forQuote?: boolean; another?: boolean } = {}) {
    setValidationError(null)
    if (!requireName()) return
    // Dishwashing and laundry are built-in task types with fixed price tiers
    // (dishwasher availability / load type), so they skip the free-text
    // 30-minute Tidy Task check and AI tier classification entirely. So do
    // Entire home tasks, which get a fixed tier scaled by square footage.
    let tier: Tier | null = isEntireHome ? entireHomeTier(name) : null
    let estimatedMinutes: number | null = null
    // Add-ons are priced per one by each Tidy Pro, so they skip it too.
    if (addOnMatch) tier = null
    const quoteTask = forQuote && quoteOffered && !isDish && !isLaundry && !isEntireHome && !addOnMatch
    if (!isDish && !isLaundry && !isEntireHome && !addOnMatch && !quoteTask) {
      setValidating(true)
      try {
        const res = await fetch('/api/validate-task', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name.trim(), notes, room: selectedRoom, dirtLevel, unusual }),
        })
        // The estimate service itself is down (e.g. the AI provider): the
        // task can still be added, for the Tidy Pro to quote.
        if (res.status === 503) {
          setQuoteOfferKey(quoteInputsKey)
          return
        }
        if (!res.ok) throw new Error(`validate-task returned ${res.status}`)
        const data = await res.json() as { valid: boolean; reason: string; tier: Tier | null; estimated_minutes: number | null }
        if (!data.valid) {
          setValidationError(data.reason || 'This doesn\'t look like a valid Tidy Task. Please enter a specific cleaning task that takes under 30 minutes.')
          return
        }
        tier = data.tier
        estimatedMinutes = data.estimated_minutes
      } catch {
        // A network failure (offline, DNS, connection refused) or the estimate
        // service itself failing (non-OK response, e.g. the AI provider is
        // down). There's no estimate to price this task with either way, so
        // block the save rather than letting it through with tier=null.
        const offline = typeof navigator !== 'undefined' && 'onLine' in navigator && !navigator.onLine
        setValidationError(
          offline
            ? 'No internet connection. Please check your connection and try again.'
            : 'A price could not be generated right now. Please try again later.'
        )
        return
      } finally {
        setValidating(false)
      }
    }

    if (isLaundry && (!laundryService || !laundryStepValid)) {
      setStep('laundry')
      return
    }
    if (addOnMatch && (!addOnQuantityValid || confirmedAddOnKey !== addOnMatch.key)) {
      setStep('addon')
      return
    }
    if (isDish && hasDishwasher === null) {
      setStep('dishwasher')
      return
    }

    const save = another && onSaveAndAddAnother ? onSaveAndAddAnother : onSave
    save({
      id: taskId,
      name: name.trim() || selectedRoom,
      notes,
      room: selectedRoom,
      dirtLevel: isLaundry ? null : dirtLevel,
      unusual,
      completed: false,
      hasDishwasher: isDish ? hasDishwasher : null,
      laundryLoads: null,
      addOn: addOnMatch ? { key: addOnMatch.key, quantity: addOnQuantity } : null,
      laundryService: isLaundry ? laundryService : null,
      laundryBaskets: isLaundry && laundryService !== 'iron' ? laundryBaskets : null,
      machineLoads: isLaundry && needsMachineLoads(laundryService) ? machineLoads : null,
      sameLaundryAsTaskId: isLaundry && linkedTask ? linkedTask.id : null,
      ironItems: isLaundry && laundryService === 'iron' ? ironItems : null,
      hasWasherDryer: isLaundry && needsWasherDryer(laundryService) ? hasWasherDryer : null,
      ...(quoteTask ? { needsQuote: true } : {}),
      tier,
      estimatedMinutes,
    })
  }

  function toggleUnusual(item: string) {
    setUnusual(prev =>
      prev.includes(item) ? prev.filter(u => u !== item) : [...prev, item]
    )
  }

  // Shared task name + notes input block shown on all steps. Notes stay
  // behind a link until asked for (or once they have some).
  const notesOpen = showNotes || notes.length > 0
  const taskInputs = (notesLabel = 'Notes') => (
    <>
    <label htmlFor="task-name" className="block text-sm font-semibold text-slate-900">
      What is one task you need help with?<span className="text-brand">*</span>
    </label>
    {/* One task per entry, but as many tasks as they like overall. */}
    <p id="task-name-hint" className="text-xs text-slate-500 mt-1 mb-2">
      You can add more tasks separately.
    </p>
    <input
      id="task-name"
      aria-invalid={nameError || undefined}
      aria-describedby={nameError ? 'task-name-hint task-name-error' : 'task-name-hint'}
      type="text"
      placeholder="e.g. Wipe counters"
      value={name}
      onChange={e => { setName(e.target.value); setRoomError(null); setNameError(false) }}
      className={`w-full rounded-xl border px-4 py-3 text-sm text-slate-800 placeholder-slate-400 field-midnight focus:outline-none ${nameError ? 'border-red-300' : 'border-slate-200'}`}
    />
    {nameError && (
      <p id="task-name-error" role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mt-2 leading-relaxed">
        {NAME_REQUIRED_MESSAGE}
      </p>
    )}
    {notesOpen ? (
      <textarea
        aria-label={notesLabel === 'Notes' ? 'Task notes' : notesLabel}
        autoFocus={showNotes && notes.length === 0}
        placeholder={`${notesLabel} (optional)`}
        value={notes}
        onChange={e => setNotes(e.target.value)}
        rows={3}
        className="mt-3 mb-5 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-800 placeholder-slate-400 field-midnight focus:outline-none resize-none"
      />
    ) : (
      <button
        type="button"
        onClick={() => setShowNotes(true)}
        className="mt-2 mb-5 text-sm font-semibold text-brand"
      >
        + Add {notesLabel === 'Notes' ? 'notes' : notesLabel.toLowerCase()}
      </button>
    )}
    </>
  )

  return (
    <ModalShell panelClassName="w-full max-w-sm max-h-[90dvh] overflow-y-auto overscroll-contain bg-white rounded-t-3xl sm:rounded-3xl px-6 pt-6 pb-8 shadow-2xl" onClose={handleClose} labelledBy="add-task-title">

      {showEntireHomeToast && (
        <div
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-slate-900 text-white shadow-xl px-4 py-3"
        >
          <div className="flex items-start gap-3">
            <p className="flex-1 text-sm leading-relaxed">{ENTIRE_HOME_ALLOWED_MESSAGE}</p>
            <button
              onClick={() => setShowEntireHomeToast(false)}
              aria-label="Dismiss"
              className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-white/10 flex-shrink-0"
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                <path d="M12 4L4 12M4 4l8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </button>
          </div>
          <button onClick={hideEntireHomeToastForever} className="mt-2 text-xs font-semibold text-brand">
            Don&apos;t show again
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          {step !== 'create' && (
            <button
              onClick={() => setStep(prevStep(step))}
              className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100"
              aria-label="Back"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M10 12L6 8l4-4" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          )}
          <h2 id="add-task-title" className="text-xl font-bold text-slate-900">{editTask ? 'Finish Task' : 'Add One Task'}</h2>
        </div>
        <button onClick={handleClose} aria-label="Close" className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M12 4L4 12M4 4l8 8" stroke="#64748b" strokeWidth="2" strokeLinecap="round"/>
          </svg>
        </button>
      </div>

      {/* Step 1 — Create */}
      {step === 'create' && (
        <>
          {notice && (
            <p role="status" className="text-xs text-slate-700 bg-[#f0fafa] rounded-xl px-3 py-2 mb-4 leading-relaxed">
              {notice}
            </p>
          )}

          {taskInputs()}

          {/* Sweep or mop floor: the other one is a separate task. Shown right
              under the task name as they type, before they pick a room. */}
          {floorNote && (
            <p role="status" className="-mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 mb-5 leading-relaxed">
              {floorNote}
            </p>
          )}

          <p className="text-sm font-semibold text-slate-900 mb-3">
            Where<span className="text-brand">*</span>
          </p>

          <div className="flex flex-col gap-2.5 mb-6">
            {allRooms.map(r => (
              <label
                key={r}
                className="flex items-center gap-3 cursor-pointer"
                onClick={() => selectRoom(r)}
              >
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${room === r && !showNewRoom ? 'border-brand' : 'border-slate-300'}`}>
                  {room === r && !showNewRoom && <div className="w-2.5 h-2.5 rounded-full bg-brand" />}
                </div>
                <span className="text-sm text-slate-700">{r}</span>
              </label>
            ))}
            {showNewRoom ? (
              <form
                className="flex items-center gap-2 ml-8"
                onSubmit={e => { e.preventDefault(); handleAddRoom() }}
              >
                <input
                  aria-label="Room name"
                  autoFocus
                  type="text"
                  maxLength={40}
                  placeholder="Room name"
                  value={newRoom}
                  onChange={e => setNewRoom(e.target.value)}
                  className="flex-1 min-w-0 text-sm border-b border-slate-300 py-1 focus:outline-none focus:border-brand"
                />
                <button
                  type="submit"
                  disabled={!newRoom.trim() || savingRoom}
                  className="px-3 py-1.5 rounded-lg bg-brand text-xs font-semibold text-white disabled:opacity-40 transition-opacity"
                >
                  {savingRoom ? 'Adding…' : 'Add'}
                </button>
                <button
                  type="button"
                  onClick={() => { setShowNewRoom(false); setNewRoom(''); setRoomError(null) }}
                  className="px-2 py-1.5 text-xs font-semibold text-slate-500"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                onClick={() => { setShowNewRoom(true); setRoom(''); setRoomError(null) }}
                className="flex items-center gap-2 text-sm text-slate-400"
              >
                <span className="text-lg leading-none">+</span> New room
              </button>
            )}
          </div>

          {roomError && (
            <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-4 leading-relaxed">
              {roomError}
            </p>
          )}

          <div className="flex gap-3">
            <button onClick={handleClose} className="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold text-slate-600">
              Cancel
            </button>
            <button
              onClick={handleStep1Save}
              disabled={!selectedRoom || !hasName}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-white disabled:opacity-40 transition-opacity"
              style={{ backgroundColor: '#1a2332' }}
            >
              {/* Several jobs on one line are split into separate tasks here. */}
              {splitNames ? 'Save' : 'Next'}
            </button>
          </div>
        </>
      )}

      {/* Dishwashing — dishwasher availability */}
      {step === 'addon' && addOnMatch && (
        <>
          {taskInputs()}

          <AddOnQuantityPicker addOn={addOnMatch} quantity={addOnQuantity} onChange={setAddOnQuantity} />

          <div className="flex gap-3">
            <button onClick={handleClose} className="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold text-slate-600">
              Cancel
            </button>
            <button
              onClick={handleAddOnSave}
              disabled={!addOnQuantityValid || !hasName}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-white disabled:opacity-40 transition-opacity"
              style={{ backgroundColor: '#1a2332' }}
            >
              Next
            </button>
          </div>
        </>
      )}

      {step === 'dishwasher' && (
        <>
          {taskInputs()}

          <p className="text-sm font-semibold text-slate-900 mb-3">
            Do you have a dishwasher?<span className="text-brand">*</span>
          </p>

          <div className="flex flex-col gap-2.5 mb-6">
            {[{ value: true, label: 'Yes' }, { value: false, label: 'No — hand wash' }].map(opt => (
              <label
                key={String(opt.value)}
                className="flex items-center gap-3 cursor-pointer"
                onClick={() => setHasDishwasher(opt.value)}
              >
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${hasDishwasher === opt.value ? 'border-brand' : 'border-slate-300'}`}>
                  {hasDishwasher === opt.value && <div className="w-2.5 h-2.5 rounded-full bg-brand" />}
                </div>
                <span className="text-sm text-slate-700">{opt.label}</span>
              </label>
            ))}
          </div>

          <div className="flex gap-3">
            <button onClick={handleClose} className="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold text-slate-600">
              Cancel
            </button>
            <button
              onClick={handleDishwasherSave}
              disabled={hasDishwasher === null || !hasName}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-white disabled:opacity-40 transition-opacity"
              style={{ backgroundColor: '#1a2332' }}
            >
              Next
            </button>
          </div>
        </>
      )}

      {/* Laundry — one service (wash / dry / wash & dry / fold / iron) with its own quantity */}
      {step === 'laundry' && (
        <>
          {taskInputs()}

          {switchedNotice && laundryService === 'washDry' && (
            <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-3 py-3 mb-5 leading-relaxed">
              {switchedNotice}
            </p>
          )}

          <p id="laundry-service-label" className="text-sm font-semibold text-slate-900 mb-3">
            Which laundry task?<span className="text-brand">*</span>
          </p>
          <div role="radiogroup" aria-labelledby="laundry-service-label" className="flex flex-col gap-2.5 mb-6">
            {LAUNDRY_SERVICES.map(service => (
              <button
                key={service}
                type="button"
                role="radio"
                aria-checked={laundryService === service}
                className="flex items-start gap-3 cursor-pointer text-left"
                onClick={() => chooseLaundryService(service)}
              >
                <div className={`w-5 h-5 mt-px flex-shrink-0 rounded-full border-2 flex items-center justify-center ${laundryService === service ? 'border-brand' : 'border-slate-300'}`}>
                  {laundryService === service && <div className="w-2.5 h-2.5 rounded-full bg-brand" />}
                </div>
                <span className="flex flex-col">
                  <span className="text-sm text-slate-700">{LAUNDRY_SERVICE_LABEL[service]}</span>
                  {LAUNDRY_SERVICE_HINT[service] && (
                    <span className="text-xs text-slate-400 mt-0.5">{LAUNDRY_SERVICE_HINT[service]}</span>
                  )}
                </span>
              </button>
            ))}
          </div>

          {laundryService === 'iron' ? (
            <IronItemsPicker items={ironItems} onChange={setIronItems} />
          ) : laundryService ? (
            <BasketQuantityPicker
              choice={shownBasketChoice}
              moreBaskets={shownMoreBaskets}
              onChoiceChange={(c) => {
                setBasketChoice(c)
                setMoreBaskets(shownMoreBaskets)
              }}
              onMoreBasketsChange={(n) => {
                setBasketChoice(shownBasketChoice)
                setMoreBaskets(n)
              }}
            />
          ) : null}

          {linkCandidate && (
            <div className="mb-6">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={linkSameLaundry}
                  onChange={e => setLinkSameLaundry(e.target.checked)}
                  aria-describedby="same-laundry-help"
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`w-5 h-5 mt-px rounded border-2 flex items-center justify-center flex-shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 ${linkSameLaundry ? 'border-brand bg-brand' : 'border-slate-300'}`}
                >
                  {linkSameLaundry && (
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <path d="M2 5.5l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  )}
                </span>
                <span className="text-sm text-slate-700">
                  Same laundry as your {LAUNDRY_SERVICE_LABEL[linkCandidate.laundryService!]} task
                  <span className="text-slate-400"> ({linkCandidate.name || linkCandidate.room})</span>
                </span>
              </label>
              <p id="same-laundry-help" className="text-xs mt-1.5 ml-8 leading-relaxed text-slate-400">
                {linkSameLaundry
                  ? 'Your Tidy Pro moves the load from the washer to the dryer, so the visit is booked for 2 hours.'
                  : 'Treated as different laundry from that task.'}
              </p>
            </div>
          )}

          {startOnlyService && (
            <div className="mb-6">
              <p id="start-only-label" className="text-sm font-semibold text-slate-900 mb-3">
                {startOnlyQuestion(startOnlyService, linkedTask != null)}
                <span className="text-brand">*</span>
              </p>
              <div role="radiogroup" aria-labelledby="start-only-label" className="flex flex-col gap-2.5">
                {([true, false] as const).map(value => (
                  <button
                    key={String(value)}
                    type="button"
                    role="radio"
                    aria-checked={startLoadOnly === value}
                    className="flex items-center gap-3 cursor-pointer text-left"
                    onClick={() => (value ? setStartLoadOnly(true) : switchToWashDry())}
                  >
                    <div className={`w-5 h-5 flex-shrink-0 rounded-full border-2 flex items-center justify-center ${startLoadOnly === value ? 'border-brand' : 'border-slate-300'}`}>
                      {startLoadOnly === value && <div className="w-2.5 h-2.5 rounded-full bg-brand" />}
                    </div>
                    <span className="text-sm text-slate-700">{value ? START_ONLY_YES : START_ONLY_NO}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {needsMachineLoads(laundryService) && (
            <MachineLoadsPicker loads={machineLoads} onChange={setMachineLoadsSet} />
          )}

          {needsWasherDryer(laundryService) && (
            <div className="mb-6">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasWasherDryer}
                  onChange={e => setHasWasherDryer(e.target.checked)}
                  aria-describedby="washer-dryer-help"
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`w-5 h-5 mt-px rounded border-2 flex items-center justify-center flex-shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 ${hasWasherDryer ? 'border-brand bg-brand' : 'border-slate-300'}`}
                >
                  {hasWasherDryer && (
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <path d="M2 5.5l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  )}
                </span>
                <span className="text-sm text-slate-700">I have a working washer and dryer</span>
              </label>
              <p
                id="washer-dryer-help"
                className={`text-xs mt-1.5 ml-8 leading-relaxed ${hasWasherDryer ? 'text-slate-400' : 'text-amber-700'}`}
              >
                {hasWasherDryer
                  ? 'Your Tidy Pro will use your washer and dryer.'
                  : 'Not checked: your Tidy Pro will take your laundry to the nearest laundromat.'}
              </p>
              {laundromatPartialCycle && (
                <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mt-2 ml-8 leading-relaxed">
                  {LAUNDROMAT_FULL_CYCLE_ONLY_MESSAGE}
                </p>
              )}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={handleClose} className="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold text-slate-600">
              Cancel
            </button>
            <button
              onClick={handleLaundrySave}
              disabled={!laundryStepValid || !hasName}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-white disabled:opacity-40 transition-opacity"
              style={{ backgroundColor: '#1a2332' }}
            >
              Next
            </button>
          </div>
        </>
      )}

      {/* Pet enclosure / litter box — options, photos checked by AI, estimate */}
      {step === 'pet' && petDraft && (
        <PetTaskStep
          name={name}
          notes={notes}
          draft={petDraft}
          setDraft={update => setPetDraft(prev => (prev ? update(prev) : prev))}
          taskInputs={taskInputs('Cleaning instructions')}
          onCancel={handleClose}
          onAdd={handlePetAdd}
        />
      )}

      {/* Step 2 — Dirt level */}
      {step === 'dirt' && (
        <>
          {taskInputs()}

          <p className="text-sm font-semibold text-slate-900 mb-3">
            How dirty is it?<span className="text-brand">*</span>
          </p>

          <div className="flex flex-col gap-2.5 mb-6">
            {DIRT_OPTIONS.map(opt => (
              <label
                key={opt.value}
                className="flex items-center gap-3 cursor-pointer"
                onClick={() => setDirtLevel(opt.value)}
              >
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${dirtLevel === opt.value ? 'border-brand' : 'border-slate-300'}`}>
                  {dirtLevel === opt.value && <div className="w-2.5 h-2.5 rounded-full bg-brand" />}
                </div>
                <span className="text-sm text-slate-700">{opt.label}</span>
              </label>
            ))}
          </div>

          <div className="flex gap-3">
            <button onClick={handleClose} className="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold text-slate-600">
              {editTask ? 'Cancel' : 'Delete'}
            </button>
            <button
              onClick={handleStep2Save}
              disabled={!dirtLevel || !hasName}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-white disabled:opacity-40 transition-opacity"
              style={{ backgroundColor: '#1a2332' }}
            >
              Next
            </button>
          </div>
        </>
      )}

      {/* Step 3 — Unusual items (optional checkboxes) */}
      {step === 'unusual' && (
        <>
          {taskInputs()}

          <p className="text-sm font-semibold text-slate-900 mb-0.5">
            Anything unusual?
          </p>
          <p className="text-xs text-slate-400 mb-3">Optional</p>

          <div className="flex flex-col gap-2.5 mb-4">
            {UNUSUAL_OPTIONS.map(opt => (
              <label
                key={opt}
                className="relative flex items-center gap-3 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={unusual.includes(opt)}
                  onChange={() => toggleUnusual(opt)}
                  className="sr-only peer"
                />
                <span
                  aria-hidden="true"
                  className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 ${unusual.includes(opt) ? 'border-brand bg-brand' : 'border-slate-300'}`}
                >
                  {unusual.includes(opt) && (
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <path d="M2 5.5l2.5 2.5 4.5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  )}
                </span>
                <span className="text-sm text-slate-700">{opt}</span>
              </label>
            ))}
          </div>

          {validationError && (
            <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-4 leading-relaxed">
              {validationError}
            </p>
          )}

          {quoteOffered && !validationError && (
            <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 mb-4">
              <p className="text-sm font-semibold text-amber-900 mb-1">Get a quote instead</p>
              <p className="text-xs text-amber-900 leading-relaxed">{AI_UNAVAILABLE_TASK_MESSAGE}</p>
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={handleClose} className="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold text-slate-600">
              {editTask ? 'Cancel' : 'Delete'}
            </button>
            <button
              onClick={() => void handleFinalSave({ forQuote: quoteOffered })}
              disabled={validating}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition-opacity"
              style={{ backgroundColor: '#1a2332' }}
            >
              {validating ? 'Checking…' : quoteOffered ? 'Add for a quote' : 'Save'}
            </button>
          </div>
          {onSaveAndAddAnother && !editTask && (
            <button
              type="button"
              onClick={() => void handleFinalSave({ forQuote: quoteOffered, another: true })}
              disabled={validating}
              className="mt-3 w-full py-2.5 rounded-xl text-sm font-semibold text-brand disabled:opacity-60"
            >
              {quoteOffered ? 'Add for a quote & add another' : 'Save & add another'}
            </button>
          )}
        </>
      )}
    </ModalShell>
  )
}

// Tidy Tasks that are one of the Standard / Deep Cleaning add-ons (inside the
// refrigerator, interior windows, dishes...). Each Tidy Pro sets their own
// price for these (Pro pricing page, lib/fullServiceRates), so a task like
// this is charged at the chosen Tidy Pro's add-on price × how many, the same
// as when it's added to a cleaning. Until a Tidy Pro is picked there's no one
// price, so it shows as pending before the Tidy Pro search.
//
// The mess-level and additional-issue charges are added on top, as on every
// other task. Home size doesn't scale it: the count already covers that.
//
// Pure and dependency-free so client components (Add Task) can import it.

import { ADD_ONS, addOn as addOnByKey, customerPriceForTakeHome, round2, type AddOn, type AddOnKey } from './fullService'

// Checked in order: the first match wins. More specific ones come first
// ("window blinds" is blinds, "window tracks" is tracks, not windows).
const ADD_ON_PATTERNS: { key: AddOnKey; match: RegExp; unless?: RegExp }[] = [
  // Every dishes task, as Add Task has always treated them.
  { key: 'wash_dishes', match: /dish/i },
  { key: 'window_tracks', match: /\b(window|door|slider|sliding)\s+tracks?\b|\btracks?\b.*\bwindows?\b/i },
  { key: 'detailed_blinds', match: /\bblinds?\b/i },
  { key: 'inside_freezer', match: /\bfreezers?\b/i, unless: /\b(outside|exterior|front|top)\b|\bhandles?\b/i },
  { key: 'inside_fridge', match: /\b(fridges?|refrigerators?)\b/i, unless: /\b(outside|exterior|front|top|stainless)\b|\bhandles?\b/i },
  { key: 'inside_oven', match: /\bovens?\b/i, unless: /\b(outside|exterior|front|top|microwave|toaster)\b|\bhandles?\b|\bstove ?top\b/i },
  { key: 'inside_cabinets', match: /\b(inside|interior|insides)\b.*\bcabinets?\b|\bcabinets?\b.*\b(inside|interior|insides)\b|\b(clean|wipe|empty)\s+out\b.*\bcabinets?\b/i },
  { key: 'inside_drawers', match: /\b(inside|interior|insides)\b.*\bdrawers?\b|\bdrawers?\b.*\b(inside|interior|insides)\b|\b(clean|wipe|empty)\s+out\b.*\bdrawers?\b/i },
  { key: 'interior_windows', match: /\bwindows?\b/i, unless: /\b(outside|exterior|sills?|screens?|frames?)\b|\bwindowsills?\b/i },
  { key: 'change_linens', match: /\b(change|changing|strip|stripping|replace|replacing|fresh|clean|new|put on)\b.*\b(sheets|linens|bedding|bed linens?)\b|\b(sheets|linens|bedding)\b.*\b(change|changed|replace|replaced)\b/i },
  { key: 'heavy_pet_hair', match: /\b(pet|dog|cat)\s+(hair|fur)\b|\bfur\b/i },
  { key: 'detailed_baseboards', match: /\bbase ?boards?\b/i },
  { key: 'detailed_ceiling_fan', match: /\bceiling\s+fans?\b/i },
  {
    key: 'detailed_doors',
    match: /\b(doors?|door ?frames?|doorframes?)\b/i,
    unless: /\b(shower|oven|cabinet|fridge|refrigerator|freezer|microwave|dishwasher|washer|dryer|car|glass shower|garage|outside|exterior)\s+doors?\b|\bdoor ?(knobs?|handles?|mats?)\b|\bdoorknobs?\b|\b(outside|exterior|porch)\b/i,
  },
  { key: 'wall_spot_cleaning', match: /\bwalls?\b/i, unless: /\b(shower|tub|bathtub|tile|tiled|backsplash|outside|exterior)\b/i },
]

// The add-on a task name is, or null for any other task.
export function addOnKeyForTaskName(name: string): AddOnKey | null {
  const text = name.trim()
  if (!text) return null
  for (const p of ADD_ON_PATTERNS) {
    if (p.match.test(text) && !(p.unless && p.unless.test(text))) return p.key
  }
  return null
}

export function addOnForTaskName(name: string): AddOn | null {
  const key = addOnKeyForTaskName(name)
  return key ? addOnByKey(key) : null
}

export type TaskAddOnInfo = { key: AddOnKey; quantity: number }

export const ADD_ON_UNAVAILABLE_MESSAGE =
  'This Tidy Pro doesn’t offer one of your tasks anymore. Please go back and choose another Tidy Pro.'

export function isValidAddOnQuantity(addOn: AddOn, quantity: unknown): quantity is number {
  return typeof quantity === 'number' && Number.isInteger(quantity) && quantity >= 1 && quantity <= addOn.maxQty
}

// The add-on a saved task is charged as, or null. Only when the stored key is
// still the one its name points to, so a task can never be saved as a cheaper
// add-on than it is (checked again on the server each time it's priced).
export function taskAddOn(task: { name: string; addOn?: TaskAddOnInfo | null }): { addOn: AddOn; quantity: number } | null {
  const stored = task.addOn
  if (!stored) return null
  const named = addOnForTaskName(task.name)
  if (!named || named.key !== stored.key || !isValidAddOnQuantity(named, stored.quantity)) return null
  return { addOn: named, quantity: stored.quantity }
}

// A task that says it's an add-on but no longer matches (its name changed, a
// bad quantity): it can't be priced until it's edited.
export function hasBrokenAddOn(task: { name: string; addOn?: TaskAddOnInfo | null }): boolean {
  return task.addOn != null && taskAddOn(task) == null
}

// What one unit means, where it isn't obvious. Shown under "How many …?".
export const ADD_ON_UNIT_HINT: Partial<Record<AddOnKey, string>> = {
  wash_dishes:
    'One sink load is about as many dirty dishes as fit in your kitchen sink, or one full dishwasher. If yours are piled higher than the sink, count 2.',
  heavy_pet_hair: 'Count each room with heavy pet hair on floors or furniture.',
  detailed_baseboards: 'Count each room whose baseboards you want scrubbed.',
  detailed_doors: 'Count each room whose doors and doorframes you want cleaned.',
  wall_spot_cleaning: 'Count each room with walls to spot-clean.',
  detailed_blinds: 'One set is the blinds on one window.',
}

// "3 windows", "1 refrigerator".
export function addOnQuantityLabel(addOn: AddOn, quantity: number): string {
  return `${quantity} ${quantity === 1 ? addOn.unit : addOn.unitPlural}`
}

// One Tidy Pro's customer price per unit for each add-on they offer. An add-on
// they've switched off is missing.
export type AddOnPrices = Partial<Record<AddOnKey, number>>

export function addOnPricesFromRates(addOns: Record<AddOnKey, { enabled: boolean; takeHome: number }>): AddOnPrices {
  const prices: AddOnPrices = {}
  for (const a of ADD_ONS) {
    const rate = addOns[a.key]
    if (rate?.enabled) prices[a.key] = customerPriceForTakeHome(rate.takeHome)
  }
  return prices
}

// The add-ons in a task list.
export function taskAddOnKeys(tasks: { name: string; addOn?: TaskAddOnInfo | null }[]): AddOnKey[] {
  const keys = new Set<AddOnKey>()
  for (const t of tasks) {
    const a = taskAddOn(t)
    if (a) keys.add(a.addOn.key)
  }
  return [...keys]
}

export function hasAddOnTasks(tasks: { name: string; addOn?: TaskAddOnInfo | null }[]): boolean {
  return tasks.some((t) => taskAddOn(t) != null)
}

// Whether this Tidy Pro offers every add-on in the task list.
export function offersTaskAddOns(tasks: { name: string; addOn?: TaskAddOnInfo | null }[], prices: AddOnPrices): boolean {
  return taskAddOnKeys(tasks).every((key) => prices[key] != null)
}

// The add-on part of the task list with this Tidy Pro, or null when they
// don't offer one of them.
export function addOnTotalFor(tasks: { name: string; addOn?: TaskAddOnInfo | null }[], prices: AddOnPrices): number | null {
  let total = 0
  for (const t of tasks) {
    const info = taskAddOn(t)
    if (!info) continue
    const p = addOnTaskPrice(info, prices)
    if (p == null) return null
    total += p
  }
  return round2(total)
}

// The add-on part of a task's price with this Tidy Pro (before mess level and
// additional issues), or null when they don't offer it.
export function addOnTaskPrice(info: { addOn: AddOn; quantity: number }, prices: AddOnPrices): number | null {
  const unit = prices[info.addOn.key]
  return unit == null ? null : round2(unit * info.quantity)
}

// "3 windows" for an add-on task, else null. Shown with the task wherever its
// details are (the Tidy Pro's checklist, review, quotes).
export function taskAddOnDetail(task: { name: string; addOn?: TaskAddOnInfo | null }): string | null {
  const info = taskAddOn(task)
  return info ? addOnQuantityLabel(info.addOn, info.quantity) : null
}

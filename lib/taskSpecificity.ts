// A Tidy Task has to be one specific job ("Scrub the toilet"), not a whole
// room or the whole home ("Clean bathroom"). Broad requests are caught here
// before any AI estimate is made — the Add Task modal checks as soon as the
// customer moves past the first step, and /api/validate-task checks again so
// the rule can't be skipped. The AI validator's prompt carries the same rule
// for broad wordings this list doesn't cover.

import { petTaskKindFromName } from './petTasks'

// Verbs that, on their own or with only a place after them, don't say what
// the work is.
const GENERIC_VERBS = [
  'clean',
  'cleaning',
  'clean up',
  'clean out',
  'deep clean',
  'deep cleaning',
  'general clean',
  'general cleaning',
  'full clean',
  'quick clean',
  'tidy',
  'tidy up',
  'tidying',
  'straighten',
  'straighten up',
  'organize',
  'organise',
  'declutter',
  'sanitize',
  'disinfect',
  'refresh',
  'freshen up',
  'pick up',
  'do',
]

// Whole rooms, areas and the home itself.
const PLACES = [
  'bathroom',
  'bathrooms',
  'bath',
  'restroom',
  'powder room',
  'kitchen',
  'bedroom',
  'bedrooms',
  'master bedroom',
  'primary bedroom',
  'guest room',
  'guest bedroom',
  'kids room',
  'living room',
  'dining room',
  'family room',
  'den',
  'office',
  'home office',
  'playroom',
  'nursery',
  'laundry room',
  'mudroom',
  'basement',
  'garage',
  'attic',
  'closet',
  'hallway',
  'entryway',
  'upstairs',
  'downstairs',
  'house',
  'home',
  'apartment',
  'condo',
  'place',
  'room',
  'rooms',
  'everything',
]

const FILLERS = ['the', 'my', 'our', 'a', 'entire', 'whole', 'all', 'of', 'full', 'in']

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function alt(words: string[]): string {
  // Longest first so "clean up" wins over "clean".
  return [...words].sort((a, b) => b.length - a.length).map(escape).join('|')
}

const EXAMPLES: Record<string, string> = {
  bathroom: '“Scrub the toilet”, “Wipe the bathroom mirror” or “Clean the shower”',
  kitchen: '“Wipe down the counters”, “Clean the microwave” or “Scrub the sink”',
  bedroom: '“Make the bed”, “Dust the dresser” or “Vacuum the bedroom floor”',
  living: '“Dust the TV stand”, “Vacuum the couch” or “Wipe the coffee table”',
}

function examplesFor(place: string): string {
  if (/bath|restroom|powder/.test(place)) return EXAMPLES.bathroom
  if (/kitchen/.test(place)) return EXAMPLES.kitchen
  if (/bed|guest|kids|nursery/.test(place)) return EXAMPLES.bedroom
  if (/living|family|den/.test(place)) return EXAMPLES.living
  return '“Scrub the toilet”, “Wipe down the counters” or “Vacuum the rug”'
}

// The message to show when the task names a whole room or the whole home
// instead of a specific job, or null when it's specific enough to go on to
// the AI check. `room` is the room the customer picked, so a custom room
// ("Clean sunroom" in "Sunroom") is caught too.
export function broadTaskMessage(name: string, room?: string | null): string | null {
  const n = normalize(name)
  if (!n) return null

  const places = [...PLACES]
  const r = room ? normalize(room) : ''
  if (r) places.push(r)

  const verbs = alt(GENERIC_VERBS)
  const fillers = `(?:(?:${alt(FILLERS)}) )*`
  const place = `(?:${alt(places)})`

  const justVerb = new RegExp(`^(?:${verbs})$`)
  const verbPlace = new RegExp(`^(?:${verbs}) ${fillers}(${place})(?: (?:room|area))?(?: up)?$`)
  const placeVerb = new RegExp(`^${fillers}(${place}) (?:${verbs})$`)
  const justPlace = new RegExp(`^${fillers}(${place})$`)

  let matched: string | null = null
  if (justVerb.test(n)) matched = r || ''
  else {
    const m = n.match(verbPlace) ?? n.match(placeVerb) ?? n.match(justPlace)
    if (m) matched = m[1]
  }
  if (matched == null) return vagueFloorMessage(name, room)

  return `That’s too broad for a Tidy Task. Add each specific job as its own task, like ${examplesFor(matched || r)}. Or book a Standard or Deep Cleaning for specific rooms or your entire home.`
}

// Surfaces that can be cleaned more than one way, so "Clean the floor" doesn't
// say what the work is: swept, mopped or vacuumed.
const FLOORS = ['floor', 'floors', 'flooring', 'ground']
const FLOOR_MESSAGE =
  'That’s too vague for a Tidy Task. Edit the task to say how the floor should be cleaned, like “Sweep floor”, “Mop floor” or “Vacuum floor”.'

// "Floor cleaning", "Clean the kitchen floor", "Floors". A room may come
// before the floor; a specific verb ("Mop the floor") isn't vague. Checked in
// every room, Entire home too, so "Floor cleaning" there gets this message
// rather than Entire home's list of accepted tasks.
export function vagueFloorMessage(name: string, room?: string | null): string | null {
  const n = normalize(name)
  if (!n) return null
  const places = room ? [...PLACES, normalize(room)] : PLACES
  const verbs = alt(GENERIC_VERBS)
  const fillers = `(?:(?:${alt(FILLERS)}) )*`
  const floor = `(?:${fillers}(?:(?:${alt(places)}) )?(?:${alt(FLOORS)}))`
  const vague = [
    new RegExp(`^(?:${verbs}) ${floor}$`),
    new RegExp(`^${floor} (?:${verbs}|care)$`),
    new RegExp(`^${floor}$`),
  ]
  return vague.some((re) => re.test(n)) ? FLOOR_MESSAGE : null
}

// "Mop floor", "Sweep the kitchen floor", "Vacuum floors": these already say
// how the floor is cleaned, so they're never too vague. (The sweep/mop note in
// Add Task tells the customer the other one is a separate task.)
export function isSpecificFloorTask(name: string): boolean {
  const n = normalize(name)
  return /\b(?:sweep|sweeping|swept|mop|mopping|mopped|vacuum|vacuuming|vacuumed)\b/.test(n)
}

// "Fold flat sheets", "Fold towels and put them on the armchair", "Hang up
// coats": a handling verb with a named item already says what to do, so the
// AI's "too vague" is overruled for these.
const HANDLING_VERB = String.raw`(?:fold|folding|refold|iron|ironing|hang(?: up)?|put away|put|place|stack|make|change|strip|roll)`
const HANDLED_ITEM = String.raw`(?:sheets?|flat sheets?|fitted sheets?|pillow ?cases?|pillow ?covers?|duvet(?: covers?)?|comforters?|blankets?|throws?|quilts?|towels?|washcloths?|linens?|bedding|beds?|clothes|clothing|shirts?|pants|jeans|dresses|sweaters?|socks|coats?|jackets?|napkins?|tablecloths?)`
export function isSpecificHandlingTask(name: string): boolean {
  const n = normalize(name)
  return new RegExp(String.raw`^${HANDLING_VERB} (?:\w+ ){0,3}?${HANDLED_ITEM}\b`).test(n)
}

// What the AI validator says a task acts on ("shower", "dishes", "windows").
// When it names an action and one of these, the task says what to do, so the
// model's own "too vague" doesn't stand. A room, a floor (sweep, mop or vacuum
// is checked separately) or a filler word isn't a thing to work on.
const NOT_A_THING = new Set([
  'stuff', 'things', 'thing', 'everything', 'anything', 'something', 'it', 'all', 'place', 'mess', 'whatever', 'up',
  'house', 'home', 'apartment', 'room', 'rooms', 'area', 'areas', 'space', 'floor', 'floors', 'flooring', 'ground',
])
export function aiNamedSpecificThing(action: unknown, thing: unknown): boolean {
  if (typeof action !== 'string' || typeof thing !== 'string') return false
  const a = normalize(action)
  const t = normalize(thing).replace(/^(?:the|my|a|an|all|some) /, '')
  if (!a || !t) return false
  // Two things joined ("toilet and tub") is two jobs, not one.
  if (/\b(?:and|or|plus)\b|,/.test(thing) || / and /.test(t)) return false
  if (NOT_A_THING.has(t) || PLACES.includes(t)) return false
  // "entire kitchen top to bottom", "the whole guest bathroom": a whole area.
  if (/\b(?:entire|whole|every|top to bottom|throughout)\b/.test(t)) return false
  if (PLACES.some((p) => t.endsWith(` ${p}`))) return false
  // "kitchen stuff", "living room area": a place with a filler word.
  const words = t.split(' ')
  if (words.some((w) => NOT_A_THING.has(w)) && words.every((w) => NOT_A_THING.has(w) || PLACES.some((p) => p.split(' ').includes(w))))
    return false
  return true
}

// The same check read from the task as typed, for when the model leaves its
// action and thing blank to justify a rejection ("Tidy the coffee table").
// The task must start with a work verb; "make" and "declutter" are left out
// ("Make it nice", decluttering is a project Tydio doesn't take).
export function taskTextNamesOneThing(name: string): boolean {
  const n = normalize(name)
  // Longest first, so "wipe down" wins over "wipe".
  const verb = TASK_VERBS.filter((v) => v !== 'make' && v !== 'declutter')
    .sort((a, b) => b.length - a.length)
    .find((v) => n === v || n.startsWith(`${v} `))
  if (!verb) return false
  return aiNamedSpecificThing(verb, n.slice(verb.length).trim())
}

// Whether a rejection's own suggested wording is the task as typed: "Fold flat
// sheets" rejected "like “Fold flat sheets” or ...". The model contradicted
// itself, so the rejection doesn't stand.
export function reasonSuggestsTaskItself(reason: string, name: string): boolean {
  const n = normalize(name)
  if (!n) return false
  const quoted = Array.from(reason.matchAll(/[“"'‘]([^”"'’]+)[”"'’]/g), (m) => normalize(m[1]))
  return quoted.some((q) => q === n || (q.includes(' ') && n.startsWith(`${q} `)))
}

// ── More than one task in one ──────────────────────────────────────────────

// Verbs that each start a separate job. "Sweep and mop the floor" is two
// tasks: the Tidy Pro is paid, and timed, per task.
const TASK_VERBS = [
  'sweep', 'mop', 'mop up', 'vacuum', 'dust', 'wipe', 'wipe down', 'scrub', 'scour', 'wash', 'clean',
  'spot clean', 'polish', 'shine', 'disinfect', 'sanitize', 'sanitise', 'deodorize', 'steam', 'tidy',
  'tidy up', 'straighten', 'organize', 'organise', 'sort', 'declutter', 'fold', 'iron', 'launder',
  'empty', 'load', 'unload', 'make', 'change', 'strip', 'take out', 'pick up', 'put away', 'hang up',
  'rinse', 'dry', 'refill', 'replace',
]

// Steps that finish the job before them rather than starting a new one:
// "Wash and dry the dishes", "Fold and put away clothes", "Wipe and sanitize counters".
const FINISHING_VERBS = ['rinse', 'dry', 'put away', 'hang up', 'refill', 'sanitize', 'sanitise', 'disinfect']

const JOINER_WORDS = '(?:and then|and also|and|then|plus|also|as well as)'
const JOINERS = new RegExp(`\\s${JOINER_WORDS}\\s`, 'i')

// The pieces of one line, split at every separator a customer might use:
// commas, semicolons, "&", "+", "/", full stops, line breaks, list bullets
// and numbers ("1. Scrub tub 2. Wipe mirror") and joining words ("and",
// "then", "plus"). A piece never starts with a joining word, so "sink, and
// mop floor" gives "sink" and "mop floor": nothing between them is lost.
function taskSegments(name: string): string[] {
  return name
    .replace(/[’']/g, '')
    .replace(/(^|\s)(?:\d{1,2}[.)]|[-*•·])(?=\s)/g, '$1 ; ')
    .replace(/[\r\n&+/,;]|\.(?=\s|$)/g, ' ; ')
    .replace(/[^A-Za-z0-9;]+/g, ' ')
    .split(new RegExp(`;|${JOINERS.source}`, 'i'))
    .map((s) => s.trim().replace(new RegExp(`^(?:${JOINER_WORDS}(?:\\s+|$))+`, 'i'), '').trim())
    .filter(Boolean)
    .flatMap(splitAtVerbs)
}

// Words after which a task verb is part of the same job, not a new one:
// "Scrub toilet with scrub brush", "Wipe off the dust", "Clean my iron".
const NO_SPLIT_AFTER = new Set([
  'with', 'using', 'use', 'the', 'a', 'an', 'my', 'our', 'your', 'his', 'her', 'their', 'its', 'of', 'off', 'on',
  'in', 'into', 'onto', 'for', 'from', 'under', 'behind', 'around', 'near', 'by', 'to', 'at', 'out', 'up', 'down',
  'any', 'some', 'all', 'both', 'each', 'every', 'extra', 'no', 'not', 'dont', 'is', 'are', 'be', 'get', 'it',
])
// Words that make a task verb a thing: "mop bucket", "vacuum filter",
// "dust pan", "scrub brush", "iron board", "dry cleaning".
const TOOL_AFTER_VERB = new Set([
  'head', 'heads', 'bucket', 'buckets', 'bunnies', 'pan', 'cleaner', 'cleaners', 'filter', 'filters', 'bag', 'bags',
  'brush', 'brushes', 'board', 'boards', 'cloth', 'cloths', 'pad', 'pads', 'sponge', 'sponges', 'stick', 'attachment',
  'attachments', 'tank', 'cord', 'basket', 'baskets', 'machine', 'rack', 'racks', 'cleaning', 'cleaned', 'clean',
  'erase', 'eraser', 'spray', 'soap', 'water', 'dryer', 'cycle', 'setting', 'mode', 'room', 'roller', 'canister',
])
// Verbs that can follow one another with the object named once: "Sweep mop
// floor", "Dust polish table", "Wash dry fold laundry". Not "clean", "make"
// or "change", which come before a thing in "Clean vacuum filter".
// Jobs done to the floor when nothing else is named: "Mop" means "Mop floor".
const FLOOR_VERBS = new Set(['sweep', 'mop', 'vacuum'])
const CHAINABLE_VERBS = new Set(['sweep', 'mop', 'vacuum', 'dust', 'polish', 'wipe', 'wipe down', 'scrub', 'wash', 'dry', 'rinse', 'fold', 'sanitize', 'sanitise', 'disinfect'])

// A piece with no separators that names several jobs one after another:
// "Scrub toilet wipe mirror mop floor" → "Scrub toilet", "Wipe mirror", "Mop
// floor". A new job starts at a task verb only when the job before has its
// own verb and a thing to work on, the verb has something after it, and it
// isn't used as a thing ("Clean vacuum filter", "Rinse mop bucket", "Scrub
// toilet with scrub brush", "Fold clean towels" all stay one job).
function splitAtVerbs(piece: string): string[] {
  const words = piece.split(' ')
  const verbs = [...TASK_VERBS].sort((a, b) => b.split(' ').length - a.split(' ').length)
  // The verb starting at word i, and how many words it takes. "Mopping",
  // "Wiping down" count as their plain verb.
  const verbFormAt = (i: number): { verb: string; len: number } | null => {
    const v = verbs.find((v) => v.split(' ').every((w, k) => words[i + k]?.toLowerCase() === w))
    if (v) return { verb: v, len: v.split(' ').length }
    const g = GERUNDS[words[i]?.toLowerCase() ?? '']
    if (!g) return null
    const particle = words[i + 1]?.toLowerCase()
    if ((particle === 'down' || particle === 'out') && TASK_VERBS.includes(`${g} ${particle}`)) return { verb: `${g} ${particle}`, len: 2 }
    return { verb: g, len: 1 }
  }
  const verbAt = (i: number): string | null => verbFormAt(i)?.verb ?? null
  const startsWithVerb = (ws: string[]) => {
    const s = ws.join(' ').toLowerCase()
    return verbs.some((v) => s === v || s.startsWith(`${v} `)) || OTHER_VERB_START.test(s) || GERUND_START.test(s)
  }

  const pieces: string[][] = []
  let current: string[] = []
  let currentVerb: string | null = null
  let objectWords = 0
  for (let i = 0; i < words.length; i++) {
    const form = i > 0 ? verbFormAt(i) : null
    const verb = form?.verb ?? null
    const len = form?.len ?? 1
    const next = words[i + len]?.toLowerCase()
    const prev = words[i - 1]?.toLowerCase() ?? ''
    // "Wash dishes mop sweep": a floor job needs nothing after it, but only
    // after a job with its own thing or another floor job ("Rinse mop" is
    // one job: the mop is rinsed).
    const lastFloorJob =
      verb != null && next == null && FLOOR_VERBS.has(verb) && (objectWords > 0 || (currentVerb != null && FLOOR_VERBS.has(currentVerb)))
    const canStart =
      verb != null &&
      (next != null || lastFloorJob) &&
      !(next != null && TOOL_AFTER_VERB.has(next)) &&
      !NO_SPLIT_AFTER.has(prev) &&
      startsWithVerb(current) &&
      // "Scrub toilet wipe mirror", or "Sweep mop floor" for verbs that chain.
      (objectWords > 0 ||
        (currentVerb != null &&
          CHAINABLE_VERBS.has(currentVerb) &&
          CHAINABLE_VERBS.has(verb) &&
          // "Wipe dust off shelves": dust is the thing wiped.
          !(next != null && NO_SPLIT_AFTER.has(next)) &&
          // "Fold dry towels": dry describes the towels.
          (verb !== 'dry' || ['wash', 'rinse', 'wipe', 'wipe down'].includes(currentVerb))))
    if (canStart) {
      pieces.push(current)
      current = words.slice(i, i + len)
      currentVerb = verb
      objectWords = 0
      i += len - 1
      continue
    }
    if (current.length === 0) {
      const first = verbFormAt(0)
      if (first) {
        current = words.slice(0, first.len)
        currentVerb = first.verb
        i += first.len - 1
        continue
      }
    }
    current.push(words[i])
    if (!NO_SPLIT_AFTER.has(words[i].toLowerCase())) objectWords++
  }
  if (current.length) pieces.push(current)
  return pieces.map((p) => p.join(' '))
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// The message to show when one task names two or more separate jobs ("Sweep
// and mop floor", "Wipe counters, scrub the sink"), or null when it's one job.
// Entire home has its own fixed list (which includes sweeping and mopping
// together), so callers skip this for it. Pet enclosure and litter box tasks
// pick their scope from fixed options instead.
export function combinedTaskMessage(name: string): string | null {
  if (petTaskKindFromName(name)) return null
  const verbStart = new RegExp(`^(${alt(TASK_VERBS)})(?: (.*))?$`)
  const finishing = new Set(FINISHING_VERBS)

  const jobs = taskSegments(name)
    .map((s) => s.toLowerCase().match(verbStart))
    .filter((m): m is RegExpMatchArray => m != null)
    .map((m) => ({ verb: m[1], object: m[2]?.trim() ?? '' }))

  if (jobs.length < 2 || !jobs.slice(1).some((j) => !finishing.has(j.verb))) return null

  // "Sweep and mop floor": the first job takes the object named at the end.
  const sharedObject = [...jobs].reverse().find((j) => j.object)?.object ?? ''
  const examples = jobs
    .filter((j) => !finishing.has(j.verb))
    .slice(0, 3)
    .map((j) => `“${capitalize([j.verb, j.object || sharedObject].filter(Boolean).join(' '))}”`)
  const list = examples.length > 1 ? `${examples.slice(0, -1).join(', ')} and ${examples[examples.length - 1]}` : examples[0]

  return `That’s more than one task. Add each job as its own task, like ${list}.`
}

// Fixtures and appliances that are each their own job, so one action on
// several of them ("Clean the shower, sink, and toilet") is several tasks.
// Things usually done together ("pots and pans", "trash and recycling",
// "shelves and books") aren't listed, so those stay one task.
const SEPARATE_ITEM = String.raw`(?:shower(?: doors?| walls?)?|showers|(?:bath)?tubs?|baths?|sinks?|toilets?|mirrors?|vanity|vanities|faucets?|counters?|countertops?|backsplash|stove(?: ?top)?|cooktop|oven|range hood|fridge|refrigerator|freezer|microwave|dishwasher|windows?|window ?sills?|blinds|baseboards?|cabinets?|cabinet fronts|tables?|doors?|door ?knobs?|light switch(?:es)?|ceiling fans?)`
const SEPARATE_ITEM_PART = new RegExp(String.raw`^(?:(?:the|my|a|an|all|both) )?(?:[a-z]+ ){0,2}?${SEPARATE_ITEM}$`)

// Verbs, beyond TASK_VERBS, that start a job of their own when a piece of
// the line begins with one ("Vacuum the rug, water the plants"). That piece
// becomes its own task as typed rather than being read as more things for
// the job before it. The task checks then decide whether it's a Tidy Task.
const OTHER_VERBS = [
  'water', 'feed', 'put', 'set', 'bring', 'take', 'fluff', 'arrange', 'rearrange', 'restock', 'run', 'start',
  'mow', 'rake', 'weed', 'walk', 'brush', 'groom', 'hang', 'collect', 'gather', 'throw', 'toss', 'recycle',
  'remove', 'shake', 'beat', 'air', 'open', 'close', 'turn', 'unpack', 'pack', 'check', 'spray', 'treat',
  'descale', 'defrost', 'degrease', 'buff', 'bleach', 'soak', 'scrape', 'spot', 'reorganize', 'reorganise',
  'carry', 'move', 'flip', 'rotate', 'return', 'do', 'lint', 'scoop', 'bag', 'haul', 'cook', 'prep', 'help',
  'pressure wash', 'power wash', 'shampoo', 'cover', 'swap', 'store', 'label', 'fill',
  'unclog', 'plunge', 'deep clean', 'detail', 'grout', 'reseal', 'seal', 'paint', 'repair', 'fix',
]
const OTHER_VERB_START = new RegExp(`^(?:${alt(OTHER_VERBS)})\\b`, 'i')

// "Wash dishes, dry them, put them away": the step that finishes the job
// before it, written with a pronoun.
const PRONOUN_FINISH = /^(put|hang)(?: (?:them|it|those|these|everything))? (away|up)$/i

// "Cleaning", "Scrubbing": the -ing form of a task verb at the start of a job.
const GERUNDS: Record<string, string> = {
  cleaning: 'clean', wiping: 'wipe', scrubbing: 'scrub', washing: 'wash', dusting: 'dust', polishing: 'polish',
  sweeping: 'sweep', mopping: 'mop', vacuuming: 'vacuum', scouring: 'scour', sanitizing: 'sanitize',
  sanitising: 'sanitise', disinfecting: 'disinfect', shining: 'shine', emptying: 'empty', organizing: 'organize',
  organising: 'organise', folding: 'fold', ironing: 'iron', loading: 'load', unloading: 'unload', tidying: 'tidy',
}
const GERUND_START = new RegExp(String.raw`^(${Object.keys(GERUNDS).join('|')})((?: down| out)?)\b`, 'i')
// Words between the verb and the things it's done to: "Clean including the
// stove and fridge", "Cleaning of the oven", "Wipe e.g. the counters".
const LEAD_IN = /^(?:including|includes|include|incl|such as|like|especially|of|for|eg|e g)\s+/i

// "Cleaning including stove" → "clean stove": the verb in its plain form and
// any lead-in word dropped, so the things after it are read as separate jobs.
function plainJobPiece(piece: string): string {
  const m = piece.match(GERUND_START)
  if (!m) {
    // "Clean including the stove": the plain verb with a lead-in word.
    const v = piece.match(new RegExp(`^(${alt(TASK_VERBS)})\\s+(.*)$`, 'i'))
    return v && LEAD_IN.test(v[2]) ? `${v[1]} ${v[2].replace(LEAD_IN, '')}` : piece
  }
  const verb = GERUNDS[m[1].toLowerCase()] + m[2].toLowerCase()
  const rest = piece.slice(m[0].length).trim().replace(LEAD_IN, '')
  return rest ? `${verb} ${rest}` : verb
}

// "Stove and fridge cleaning" → "clean Stove and fridge", only when every
// thing before the verb is its own fixture (so "Kitchen cleaning" is left as
// typed for the broad-task check).
function verbFirst(name: string): string {
  const m = name.trim().match(new RegExp(String.raw`^(.+?)\s+(${Object.keys(GERUNDS).join('|')}|clean)$`, 'i'))
  if (!m) return name
  const things = m[1].split(/\s*(?:,|&|\+|\/|\band\b)\s*/i).map((s) => s.trim().replace(/^(?:the|my|a|an|all|both) /i, '')).filter(Boolean)
  if (things.length < 2 || !things.every((t) => SEPARATE_ITEM_PART.test(t.toLowerCase()))) return name
  const verb = GERUNDS[m[2].toLowerCase()] ?? 'clean'
  return `${verb} ${m[1].charAt(0).toLowerCase()}${m[1].slice(1)}`
}

function joinVerbs(verbs: string[]): string {
  return verbs.length <= 2 ? verbs.join(' and ') : `${verbs.slice(0, -1).join(', ')} and ${verbs[verbs.length - 1]}`
}

// The separate tasks in one line that names more than one job ("Sweep and
// mop floor" → "Sweep floor", "Mop floor"), or null when it's one job.
// Callers skip this for Entire home. Every piece of the line ends up in one
// of the tasks, so nothing the customer typed is dropped:
// - a step that finishes the job before it stays with that job ("Wash and
//   dry dishes, wipe counters" → "Wash and dry dishes", "Wipe counters");
// - a job with no object of its own takes the next one named ("Sweep and mop
//   floor");
// - another separate fixture after a job is the same action on it ("Scrub
//   the sink and the toilet" → "Scrub sink", "Scrub toilet");
// - a piece starting with some other verb is its own task ("water plants");
// - anything else is more of the thing before it ("Wash pots and pans").
export function splitCombinedTask(name: string): string[] | null {
  if (petTaskKindFromName(name)) return null
  const verbStart = new RegExp(`^(${alt(TASK_VERBS)})(?: (.*))?$`, 'i')
  const finishing = new Set(FINISHING_VERBS)
  const stripArticle = (s: string) => s.replace(/^(?:the|my|a|an|all|both) /i, '')
  const isSeparateItem = (s: string) => SEPARATE_ITEM_PART.test(s.toLowerCase())

  // A group with no verbs is a piece kept as typed (its own verb, if any, is
  // part of `object`).
  const groups: { verbs: string[]; object: string }[] = []
  for (const rawPiece of taskSegments(verbFirst(name))) {
    const piece = plainJobPiece(rawPiece)
    const last = groups[groups.length - 1]
    const pronounFinish = piece.match(PRONOUN_FINISH)
    if (pronounFinish && last && last.verbs.length) {
      last.verbs.push(`${pronounFinish[1].toLowerCase()} ${pronounFinish[2].toLowerCase()}`)
      continue
    }
    const m = piece.match(verbStart)
    if (m) {
      const verb = m[1].toLowerCase()
      // "Scrub the sink" → "Scrub sink".
      const object = stripArticle(m[2]?.trim() ?? '')
      // "dry" after "wash" finishes the wash: one task, not two.
      if (finishing.has(verb) && last && last.verbs.length && !last.object) {
        last.verbs.push(verb)
        last.object = object
      } else if (finishing.has(verb) && last && last.verbs.length && (!object || /^(?:them|it|those|these)$/i.test(object))) {
        // "Wash dishes and dry them": still the same job.
        last.verbs.push(verb)
      } else {
        groups.push({ verbs: [verb], object })
      }
      continue
    }
    const item = stripArticle(piece)
    if (last && last.verbs.length && last.object && isSeparateItem(item) && isSeparateItem(last.object)) {
      // "Clean the shower, sink, and toilet": the same action on another fixture.
      groups.push({ verbs: [...last.verbs], object: item })
    } else if (!last || OTHER_VERB_START.test(piece) || !last.object) {
      // "water the plants" → "Water plants".
      const verb = piece.match(OTHER_VERB_START)?.[0]
      const rest = verb ? piece.slice(verb.length).trim() : ''
      groups.push({ verbs: [], object: verb ? [verb, stripArticle(rest)].filter(Boolean).join(' ') : piece })
    } else {
      // "Wash pots and pans", "Take out trash and recycling": one job.
      last.object = `${last.object} and ${item}`
    }
  }
  if (groups.length < 2) return null

  return groups.map((g, i) => {
    if (!g.verbs.length) return capitalize(g.object)
    // "Wash dishes, mop, sweep" → "Mop floor", "Sweep floor": a floor job
    // takes the thing of a later floor job ("Sweep and mop the kitchen
    // floor"), or the floor, never the dishes.
    const floorJob = g.verbs.every((v) => FLOOR_VERBS.has(v))
    const object = floorJob
      ? g.object ||
        groups.slice(i + 1).find((later) => later.verbs.length && later.object && later.verbs.every((v) => FLOOR_VERBS.has(v)))?.object ||
        (groups.some((o) => o.object) ? 'floor' : '')
      : g.object || groups.slice(i + 1).find((later) => later.verbs.length && later.object)?.object || [...groups].reverse().find((o) => o.verbs.length && o.object)?.object || ''
    return capitalize([joinVerbs(g.verbs), object].filter(Boolean).join(' '))
  })
}

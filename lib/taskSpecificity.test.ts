import { describe, expect, it } from 'vitest'
import {
  aiNamedSpecificThing,
  broadTaskMessage,
  combinedTaskMessage,
  splitCombinedTask,
  isSpecificFloorTask,
  taskTextNamesOneThing,
  vagueFloorMessage,
} from './taskSpecificity'

describe('broadTaskMessage', () => {
  it.each([
    'Clean bathroom',
    'clean the bathroom',
    'Clean my kitchen',
    'Deep clean the entire house',
    'Tidy up living room',
    'Tidy the bedroom up',
    'Organize the closet',
    'Clean the whole apartment',
    'Bathroom',
    'Kitchen cleaning',
    'clean up',
    'General cleaning',
    'Sanitize bathroom!',
    'Clean the room',
  ])('rejects "%s"', (name) => {
    expect(broadTaskMessage(name, 'Bathroom')).not.toBeNull()
  })

  it.each([
    'Scrub the toilet',
    'Wipe down kitchen counters',
    'Clean the microwave inside',
    'Clean bathroom mirror',
    'Clean the shower',
    'Clean bathtub',
    'Clean the tub',
    'Vacuum the bedroom floor',
    'Do the dishes',
    'Do laundry',
    'Mop the kitchen floor',
    'Pick up toys',
    'Organize the spice rack',
    'Clean litter box',
    '',
  ])('accepts "%s"', (name) => {
    expect(broadTaskMessage(name, 'Kitchen')).toBeNull()
  })

  it('catches a custom room the customer picked', () => {
    expect(broadTaskMessage('Clean sunroom', 'Sunroom')).not.toBeNull()
    expect(broadTaskMessage('Clean sunroom', 'Kitchen')).toBeNull()
  })

  it('suggests jobs for the room named', () => {
    expect(broadTaskMessage('Clean kitchen', 'Bathroom')).toContain('microwave')
    expect(broadTaskMessage('Clean bathroom', 'Kitchen')).toContain('toilet')
  })

  it('points to a Standard or Deep Cleaning for whole rooms or the home', () => {
    expect(broadTaskMessage('Clean bathroom', 'Bathroom')).toContain(
      'Or book a Standard or Deep Cleaning for specific rooms or your entire home.'
    )
  })

  it.each(['Floor cleaning', 'Clean the floor', 'clean floors', 'Floors', 'Clean the kitchen floor', 'Floor care', 'Tidy up the floor'])(
    'asks how the floor should be cleaned for "%s"',
    (name) => {
      expect(broadTaskMessage(name, 'Kitchen')).toBe(
        'That’s too vague for a Tidy Task. Edit the task to say how the floor should be cleaned, like “Sweep floor”, “Mop floor” or “Vacuum floor”.'
      )
    }
  )

  it.each(['Floor cleaning', 'Clean the floors', 'Clean the entire home floors'])('catches "%s" in Entire home', (name) => {
    expect(vagueFloorMessage(name, 'Entire home')).toContain('Edit the task to say how the floor should be cleaned')
    expect(vagueFloorMessage('Sweep floors', 'Entire home')).toBeNull()
  })

  it.each(['Sweep the floor', 'Mop the kitchen floor', 'Vacuum floors', 'Clean the floor mat', 'Wipe up the spill on the floor'])(
    'accepts specific floor task "%s"',
    (name) => {
      expect(broadTaskMessage(name, 'Kitchen')).toBeNull()
    }
  )
})

describe('combinedTaskMessage', () => {
  it.each([
    'Sweep and mop floor',
    'Sweep & mop the kitchen floor',
    'sweep/mop floors',
    'Wipe counters, scrub the sink',
    'Dust shelves and vacuum the rug',
    'Vacuum then mop',
    'Make the bed and change the sheets',
    'Wash and fold laundry',
    'Empty the dishwasher and wipe the counters',
  ])('rejects "%s"', (name) => {
    expect(combinedTaskMessage(name)).toMatch(/^That’s more than one task/)
  })

  it('names each job, sharing the object named at the end', () => {
    expect(combinedTaskMessage('Sweep and mop floor')).toBe(
      'That’s more than one task. Add each job as its own task, like “Sweep floor” and “Mop floor”.'
    )
    expect(combinedTaskMessage('Wipe counters, scrub sink, mop floor')).toContain('“Wipe counters”, “Scrub sink” and “Mop floor”')
  })

  it.each([
    'Scrub the toilet',
    'Wash and dry the dishes',
    'Wash & dry laundry',
    'Fold and put away clothes',
    'Wipe and sanitize the counters',
    'Scrub and rinse the tub',
    'Wash pots and pans',
    'Dust the shelves and books',
    'Pick up toys and put them away',
    'Clean litter box',
    'Scoop and refill the litter box',
    'Empty and wash the litter box',
    'Take out trash and recycling',
    '',
  ])('accepts "%s"', (name) => {
    expect(combinedTaskMessage(name)).toBeNull()
  })
})

describe('isSpecificFloorTask', () => {
  it('treats sweep, mop and vacuum floor tasks as specific', () => {
    for (const n of ['Mop floor', 'Mop the kitchen floor', 'Sweep floor', 'Vacuum floors', 'Mopping floors']) {
      expect(isSpecificFloorTask(n)).toBe(true)
      expect(vagueFloorMessage(n, 'Kitchen')).toBeNull()
    }
  })
  it('does not treat a vague floor task as specific', () => {
    expect(isSpecificFloorTask('Clean the floor')).toBe(false)
    expect(isSpecificFloorTask('Floor cleaning')).toBe(false)
  })
})

describe('aiNamedSpecificThing', () => {
  it('accepts one action on one named thing', () => {
    expect(aiNamedSpecificThing('clean', 'shower')).toBe(true)
    expect(aiNamedSpecificThing('organize', 'the bookshelf')).toBe(true)
    expect(aiNamedSpecificThing('wash', 'dishes')).toBe(true)
  })
  it.each([
    ['', 'shower'],
    ['clean', ''],
    ['clean', 'bathroom'],
    ['clean', 'kitchen stuff'],
    ['clean', 'everything'],
    ['clean', 'floor'],
    ['clean', 'toilet and tub'],
    ['clean', 'toilet, tub'],
    [undefined, undefined],
  ])('rejects action %j on thing %j', (action, thing) => {
    expect(aiNamedSpecificThing(action, thing)).toBe(false)
  })
})

describe('taskTextNamesOneThing', () => {
  it.each(['Tidy the coffee table', 'Straighten the bookshelves', 'Clean the shower', 'Wipe down the stove'])(
    'reads "%s" as one job on one thing',
    (name) => expect(taskTextNamesOneThing(name)).toBe(true)
  )
  it.each([
    'Dust', 'Tidy up', 'Clean', 'Clean bathroom', 'Clean everything', 'Make it nice', 'Help me',
    'Clean the toilet and the tub', 'Clean the floor', 'Living room stuff', 'Declutter the garage',
    'Clean entire kitchen top to bottom', 'Clean the whole guest bathroom',
  ])('does not read "%s" as one job on one thing', (name) => expect(taskTextNamesOneThing(name)).toBe(false))
})

describe('splitCombinedTask', () => {
  it.each([
    ['Sweep and mop floor', ['Sweep floor', 'Mop floor']],
    ['Wipe counters, scrub the sink', ['Wipe counters', 'Scrub sink']],
    ['Wipe counters, scrub sink, mop floor', ['Wipe counters', 'Scrub sink', 'Mop floor']],
    ['Dust shelves and vacuum the rug', ['Dust shelves', 'Vacuum rug']],
    ['Vacuum then mop', ['Vacuum', 'Mop']],
    ['Wash and dry dishes, wipe counters', ['Wash and dry dishes', 'Wipe counters']],
    ['Wash dishes and dry them and wipe the stove', ['Wash and dry dishes', 'Wipe stove']],
    ['Empty the dishwasher and wipe the counters', ['Empty dishwasher', 'Wipe counters']],
    ['sweep/mop kitchen floor', ['Sweep kitchen floor', 'Mop kitchen floor']],
    ['Make bed. Vacuum floor.', ['Make bed', 'Vacuum floor']],
    ['Clean the shower, sink, and toilet', ['Clean shower', 'Clean sink', 'Clean toilet']],
    ['clean toilet, sink and tub', ['Clean toilet', 'Clean sink', 'Clean tub']],
    ['Wipe the microwave and the stovetop', ['Wipe microwave', 'Wipe stovetop']],
    ['Clean mirrors and windows', ['Clean mirrors', 'Clean windows']],
  ])('splits "%s"', (name, expected) => {
    expect(splitCombinedTask(name)).toEqual(expected)
  })

  // Tasks used to go missing: a piece after ", and", a fixture after a job
  // ("scrub the sink and the toilet"), a job starting with another verb
  // ("water the plants"), "& take out trash", lists on separate lines.
  it.each([
    ['Wipe counters, scrub sink, and mop floor', ['Wipe counters', 'Scrub sink', 'Mop floor']],
    ['Scrub toilet, and mop floor', ['Scrub toilet', 'Mop floor']],
    ['Wipe counters, scrub the sink and the toilet', ['Wipe counters', 'Scrub sink', 'Scrub toilet']],
    ['Clean the shower and toilet, wipe the mirror', ['Clean shower', 'Clean toilet', 'Wipe mirror']],
    ['Scrub the toilet, sink, and mop the floor', ['Scrub toilet', 'Scrub sink', 'Mop floor']],
    ['Vacuum the rug, water the plants and dust the shelves', ['Vacuum rug', 'Water plants', 'Dust shelves']],
    ['Clean the microwave, wipe counters, & take out trash', ['Clean microwave', 'Wipe counters', 'Take out trash']],
    ['Clean the microwave + wipe counters + take out trash', ['Clean microwave', 'Wipe counters', 'Take out trash']],
    ['Wipe counters and then scrub sink and also mop floor', ['Wipe counters', 'Scrub sink', 'Mop floor']],
    ['Wipe counters, then scrub sink, plus mop floor', ['Wipe counters', 'Scrub sink', 'Mop floor']],
    ['Mop floor, also vacuum rug', ['Mop floor', 'Vacuum rug']],
    ['Wipe down counters, clean out fridge, sweep floor', ['Wipe down counters', 'Clean out fridge', 'Sweep floor']],
    ['Clean the oven, the fridge and the microwave', ['Clean oven', 'Clean fridge', 'Clean microwave']],
    ['scrub tub; scrub toilet; scrub sink', ['Scrub tub', 'Scrub toilet', 'Scrub sink']],
    ['Scrub toilet\nwipe mirror\nmop floor', ['Scrub toilet', 'Wipe mirror', 'Mop floor']],
    ['1. scrub tub 2. wipe mirror 3. mop floor', ['Scrub tub', 'Wipe mirror', 'Mop floor']],
    ['1) scrub tub 2) wipe mirror', ['Scrub tub', 'Wipe mirror']],
    ['- scrub tub\n- wipe mirror\n- mop floor', ['Scrub tub', 'Wipe mirror', 'Mop floor']],
    ['• scrub tub • wipe mirror', ['Scrub tub', 'Wipe mirror']],
    ['Wash dishes, dry them, put them away, wipe stove', ['Wash, dry and put away dishes', 'Wipe stove']],
    ['Wipe counters, wash pots and pans', ['Wipe counters', 'Wash pots and pans']],
    ['Take out trash and recycling and wipe counters', ['Take out trash and recycling', 'Wipe counters']],
    ['Make the bed, fold towels, vacuum the floor, dust the dresser, empty the trash', ['Make bed', 'Fold towels', 'Vacuum floor', 'Dust dresser', 'Empty trash']],
    ['Clean the bathroom sink and toilet', ['Clean bathroom sink', 'Clean toilet']],
    ['Sweep, mop, and vacuum the floor', ['Sweep floor', 'Mop floor', 'Vacuum floor']],
    ['Scrub the toilet and tub, wipe the mirror and sink, mop the floor', ['Scrub toilet', 'Scrub tub', 'Wipe mirror', 'Wipe sink', 'Mop floor']],
    // No commas: a new job starts at each task verb.
    ['Scrub toilet wipe mirror mop floor', ['Scrub toilet', 'Wipe mirror', 'Mop floor']],
    ['wipe counters scrub sink mop floor', ['Wipe counters', 'Scrub sink', 'Mop floor']],
    ['Make bed change sheets vacuum rug', ['Make bed', 'Change sheets', 'Vacuum rug']],
    ['Empty trash load dishwasher wipe counters', ['Empty trash', 'Load dishwasher', 'Wipe counters']],
    ['Sweep mop floor', ['Sweep floor', 'Mop floor']],
    ['Sweep mop kitchen floor', ['Sweep kitchen floor', 'Mop kitchen floor']],
    ['Wash dry fold laundry', ['Wash and dry laundry', 'Fold laundry']],
    ['Dust polish table', ['Dust table', 'Polish table']],
    ['Vacuum couch cushions dust blinds', ['Vacuum couch cushions', 'Dust blinds']],
    ['Take out trash wipe down stove', ['Take out trash', 'Wipe down stove']],
    ['Clean the shower wipe the mirror scrub the toilet', ['Clean shower', 'Wipe mirror', 'Scrub toilet']],
    ['Scrub tub wipe mirror, mop floor and empty trash', ['Scrub tub', 'Wipe mirror', 'Mop floor', 'Empty trash']],
    ['Organize shoes sort mail', ['Organize shoes', 'Sort mail']],
    ['Clean microwave clean oven', ['Clean microwave', 'Clean oven']],
    // "Cleaning", "including", "X and Y cleaning": still separate fixtures.
    ['Cleaning including stove and refrigerator', ['Clean stove', 'Clean refrigerator']],
    ['Cleaning the stove and fridge', ['Clean stove', 'Clean fridge']],
    ['Clean including the oven and microwave', ['Clean oven', 'Clean microwave']],
    ['Cleaning of the toilet, sink and tub', ['Clean toilet', 'Clean sink', 'Clean tub']],
    ['Scrubbing the toilet and wiping the mirror', ['Scrub toilet', 'Wipe mirror']],
    ['Stove and fridge cleaning', ['Clean stove', 'Clean fridge']],
    // Floor jobs with nothing after them are the floor, never the dishes.
    ['wash dishes mopping sweeping', ['Wash dishes', 'Mop floor', 'Sweep floor']],
    ['wash dishes, mopping, sweeping', ['Wash dishes', 'Mop floor', 'Sweep floor']],
    ['wash dishes and mopping and sweeping', ['Wash dishes', 'Mop floor', 'Sweep floor']],
    ['Wash dishes mop sweep', ['Wash dishes', 'Mop floor', 'Sweep floor']],
    ['Washing dishes, vacuuming', ['Wash dishes', 'Vacuum floor']],
    ['Scrub toilet mopping', ['Scrub toilet', 'Mop floor']],
    ['Wipe counters, sweep and mop the kitchen floor', ['Wipe counters', 'Sweep kitchen floor', 'Mop kitchen floor']],
    ['Wiping down counters washing dishes', ['Wipe down counters', 'Wash dishes']],
  ])('keeps every task in "%s"', (name, expected) => {
    expect(splitCombinedTask(name)).toEqual(expected)
  })

  // Whatever is typed, every word that names work or a thing ends up in one
  // of the split tasks.
  it.each([
    'Wipe counters, scrub sink, and mop floor',
    'Vacuum the rug, water the plants, feed the cat and dust the shelves',
    'Scrub toilet, Bobs toys, mop floor',
    'Wipe the stove & clean the oven & polish the faucet & scrub the backsplash',
    'Dust blinds. Wipe baseboards. Clean windows and doors, then sweep',
    'Clean fridge, freezer, microwave, oven, stovetop and dishwasher',
    'wash dishes and wipe counters and sweep and mop and take out trash and recycling',
  ])('drops nothing from "%s"', (name) => {
    const parts = splitCombinedTask(name)
    expect(parts).not.toBeNull()
    const joined = parts!.join(' ').toLowerCase()
    const ignore = new Set(['and', 'then', 'also', 'plus', 'the', 'my', 'a', 'an', 'all', 'both'])
    for (const word of name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')) {
      if (!ignore.has(word)) expect(joined, `"${word}" missing from ${JSON.stringify(parts)}`).toContain(word)
    }
  })

  // A task verb used as a thing or a describing word isn't a new job.
  it.each([
    'Clean vacuum filter', 'Fold clean towels', 'Scrub toilet with scrub brush', 'Rinse mop bucket', 'Wipe dust off shelves',
    'Clean the steam mop head', 'Dust iron railing', 'Fold dry towels', 'Wipe counters dry', 'Change air filter',
    'Wash makeup brushes', 'Clean dust filter', 'Empty vacuum canister', 'Wash mop heads', 'Wipe down counters',
    'Put away clean dishes', 'Clean dryer lint trap', 'Scrub the tub with the scrub brush', 'Clean the iron',
    'Change the bed sheets', 'Vacuum the dust bunnies', 'Wash windows clean', 'Dry clean suit', 'Wipe the dust from the fan',
    'Scrub grout clean', 'Sweep up dust', 'Clean the mop', 'Clean out the fridge', 'Wipe fingerprints off fridge',
    'Hand wash delicates', 'Steam clean the couch', 'Polish wood table', 'Wash dishes dry them',
    'Rinse mop', 'Fold washing', 'Clean washing machine', 'Wipe cleaning supplies', 'Put away cleaning supplies',
  ])('does not split "%s" without commas', (name) => {
    expect(splitCombinedTask(name)).toBeNull()
    expect(combinedTaskMessage(name)).toBeNull()
  })

  it.each(['Scrub the toilet', 'Wash and dry the dishes', 'Fold and put away clothes', 'Take out trash and recycling', 'Wash pots and pans', 'Dust the shelves and books', 'Clean the sink and faucet area', 'Wash, dry and put away dishes', 'Wipe and sanitize counters', ''])(
    'leaves "%s" as one task',
    (name) => {
      expect(splitCombinedTask(name)).toBeNull()
    }
  )
})

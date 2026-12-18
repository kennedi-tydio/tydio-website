// Changes the late-cancellation cutoff in the Independent Contractor Agreement's Schedule A
// from 12 hours to 2 hours, matching the app (LATE_CANCEL_WINDOW_HOURS) and Amendment No. 3:
//   page 7, "Late customer cancellation": "less than 12 hours" -> "less than 2 hours"
//   page 8, "Early customer cancellation": "12 or more hours" -> "2 or more hours"
//
//   node scripts/build-ica-two-hour-cancel.mjs
//
// The PDF has no editable source (see scripts/build-ica-response-terms.mjs). Each of those
// two text lines draws "12" as the glyphs <01> ("1") and <2A> ("2") of the subset font F2,
// so dropping <01> from just those two lines leaves "2". Nothing else moves: each line is
// positioned on its own and set left-aligned.
//
// Runs once, on the agreement as scripts/build-ica-response-terms.mjs left it (checked by
// hash). Afterwards add the new file's SHA-256 to exceptDocuments for Amendments No. 2
// and No. 3 (lib/legal/amendmentRequirements.ts and lib/legal/agreementAmendments.ts).

import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'

const ICA = path.resolve('lib', 'legal', 'independent-contractor-agreement.pdf')
const EXPECTED = 'a7852ab3c737a31ac8143f378b1294bb6423c32191d4fd0d0895adf59b698539'

const EDITS = [
  { page: 6, line: '292.15 289.9 Td /F2 11 Tf[<06>3<31>', what: 'less than 12 hours' },
  { page: 7, line: '305.55 730.9 Td /F2 11 Tf[<06>3<07>', what: '12 or more hours' },
]

const bytes = readFileSync(ICA)
const hash = createHash('sha256').update(bytes).digest('hex')
if (hash !== EXPECTED) throw new Error(`Unexpected agreement file ${hash}. Already built?`)
const doc = await PDFDocument.load(bytes)

for (const edit of EDITS) {
  const xobjects = doc.getPage(edit.page).node.Resources().lookup(PDFName.of('XObject'))
  let done = 0
  for (const [, ref] of xobjects.entries()) {
    const stream = doc.context.lookup(ref)
    const lines = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1').split('\n')
    const i = lines.findIndex((l) => l.startsWith(edit.line))
    if (i < 0) continue
    if (lines[i].split('<0601>1<2A>').length !== 2) throw new Error(`"${edit.what}" not found once on page ${edit.page + 1}`)
    lines[i] = lines[i].replace('<0601>1<2A>', '<06>1<2A>')
    const next = doc.context.flateStream(lines.join('\n'))
    for (const [key, value] of stream.dict.entries()) {
      if (!['/Filter', '/Length', '/DecodeParms'].includes(key.toString())) next.dict.set(key, value)
    }
    doc.context.assign(ref, next)
    done++
  }
  if (done !== 1) throw new Error(`Expected one "${edit.what}" line on page ${edit.page + 1}, found ${done}`)
}

const out = await doc.save()
writeFileSync(ICA, out)
console.log(`Wrote ${ICA} (sha256 ${createHash('sha256').update(out).digest('hex')})`)

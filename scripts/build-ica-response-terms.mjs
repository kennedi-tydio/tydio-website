// Adds Amendment No. 2's terms (responding to booking requests) to the Independent
// Contractor Agreement itself, so Tidy Pros who sign the agreement from now on are bound
// by them without signing the amendment separately.
//
//   node scripts/build-ica-response-terms.mjs
//
// The agreement PDF (lib/legal/independent-contractor-agreement.pdf) was exported from a
// word processor and has no editable source here. Its Schedule A pages are full, so the
// new paragraph goes on a new page 9, "Schedule A (continued)", rendered from HTML by
// headless Chrome in Calibri (metrically the same as the PDF's Carlito) at the agreement's
// 11pt / 15.05pt body and 57.7pt left margin. The signature page becomes page 10: its
// footer page number is rewritten and ICA_SIGNATURE_LAYOUT points at page index 9.
//
// Runs once on the 9-page agreement; it refuses a PDF that already has 10 pages. Each
// agreement signature records the document's SHA-256, so the agreement version is kept
// (nobody re-signs) and Amendment No. 2 still applies to anyone whose signed copy is an
// earlier file: see AMENDMENT_2 in lib/legal/agreementAmendments.ts.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'

const ICA = path.resolve('lib', 'legal', 'independent-contractor-agreement.pdf')

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
]

// Same wording as the paragraph Amendment No. 2 adds to Schedule A, followed by its
// Section 4 (booking choice is unchanged).
const PARAGRAPH =
  '<strong>Responding to booking requests:</strong> Each booking request sent to Provider through the platform ' +
  'shows the time Provider has to respond. Provider must accept or decline each request within that time. ' +
  'Suggesting another time through the platform also counts as a response. Declining a request is always ' +
  'permitted and is not held against Provider. A request that expires without a response is recorded on ' +
  'Provider’s account, and Tydio will notify Provider with a warning. If the next booking request Provider ' +
  'receives also expires without a response, Tydio may review Provider’s account and may end this Agreement ' +
  'under Section 11. Responding to any request starts the count over. Tydio will not count a request that ' +
  'expired because of a platform or notification failure on Tydio’s side, and Provider may ask Tydio to review ' +
  'any recorded expiry through the review channel described in Section 7. This paragraph does not require ' +
  'Provider to accept any booking, to make themselves available at any time, or to complete any minimum number ' +
  'of bookings or hours. Provider may still choose their availability and which booking offers to accept or ' +
  'decline under Section 3, including by turning on the platform’s away setting, which stops new booking requests.'

// Positions in points from the page's top-left. TEXT_TOP puts the first baseline where
// page 8's is (PDF y 730.9); FOOTER_TOP puts the footer baseline at PDF y 38.75.
const TEXT_TOP = 50.2
const FOOTER_TOP = 741.6

const footer = (n) => `
  <div class="foot" style="left:440.7pt"><span style="font-size:9pt">Tydio Provider Agreement | </span></div>
  <div class="foot" style="left:549pt">${n}</div>`

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Schedule A (continued)</title>
<style>
  @page { size: 612pt 792pt; margin: 0; }
  html, body { margin: 0; padding: 0; }
  body { font-family: Calibri, Carlito, sans-serif; color: #000; }
  .page { position: relative; width: 612pt; height: 792pt; overflow: hidden; break-after: page; }
  .text { position: absolute; left: 57.7pt; top: ${TEXT_TOP}pt; width: 496.6pt; font-size: 11pt; line-height: 15.05pt; }
  .text p { margin: 0; }
  .foot { position: absolute; top: ${FOOTER_TOP}pt; font-size: 11pt; line-height: 13pt; white-space: pre; }
</style></head><body>
<div class="page">
  <div class="text"><p>${PARAGRAPH}</p></div>
  ${footer(9)}
</div>
<div class="page"><div class="foot" style="left:549pt">10</div></div>
</body></html>`

const doc = await PDFDocument.load(readFileSync(ICA))
if (doc.getPageCount() !== 9) throw new Error(`Expected the 9-page agreement, found ${doc.getPageCount()} pages. Already built?`)

const chrome =
  CHROME_PATHS.find((p) => {
    try {
      execFileSync(p, ['--version'], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  }) ?? CHROME_PATHS[0]
const work = mkdtempSync(path.join(tmpdir(), 'ica-response-terms-'))
const source = path.join(work, 'page.html')
const rendered = path.join(work, 'page.pdf')
writeFileSync(source, html)
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${rendered}`, pathToFileURL(source).href], {
  stdio: 'ignore',
})
const extra = await PDFDocument.load(readFileSync(rendered))
if (extra.getPageCount() !== 2) throw new Error(`Rendered ${extra.getPageCount()} pages, expected 2`)

// New page 9.
const [schedulePage] = await doc.copyPages(extra, [0])
doc.insertPage(8, schedulePage)

// Signature page, now page 10: drop its "9" from the footer and draw "10" in its place.
const signaturePage = doc.getPage(9)
const xobjects = signaturePage.node.Resources().lookup(PDFName.of('XObject'))
let rewritten = 0
for (const [, ref] of xobjects.entries()) {
  const stream = doc.context.lookup(ref)
  const content = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
  const pageNumber = /549 38\.75 Td \/F2 11 Tf<[0-9A-F]+>Tj/
  if (!pageNumber.test(content)) continue
  const next = doc.context.flateStream(content.replace(pageNumber, '549 38.75 Td /F2 11 Tf'))
  for (const [key, value] of stream.dict.entries()) {
    if (!['/Filter', '/Length', '/DecodeParms'].includes(key.toString())) next.dict.set(key, value)
  }
  doc.context.assign(ref, next)
  rewritten++
}
if (rewritten !== 1) throw new Error(`Expected to find the signature page's page number once, found ${rewritten}`)
const box = { left: 540, bottom: 30, right: 580, top: 56 }
const number = await doc.embedPage(extra.getPage(1), box)
signaturePage.drawPage(number, { x: box.left, y: box.bottom })

writeFileSync(ICA, await doc.save())
console.log(`Wrote ${ICA} (${doc.getPageCount()} pages)`)

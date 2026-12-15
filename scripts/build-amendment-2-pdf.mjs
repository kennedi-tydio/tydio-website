// Builds Amendment No. 2 to the Independent Contractor Agreement
// (lib/legal/amendment-2.pdf) by printing HTML with headless Chrome.
//
//   node scripts/build-amendment-2-pdf.mjs
//
// Unlike Amendment No. 1, this is one document for every Tidy Pro who accepted agreement
// version 2026-11-04.2. Like the agreement itself, the Provider block is left blank and
// filled in at signing (legal name, business entity, signature, date), so each signed
// copy names only its signer. AMENDMENT_2_LAYOUT in lib/legal/agreementAmendments.ts
// points at those blanks: with 72pt page margins, a row at `top: T` on the signature
// page has its text baseline at PDF y = 792 - 72 - T - 12. Move a row, update the layout.
//
// Once anyone has signed it, don't rebuild it: each signature records the document's
// SHA-256, so the file must stay byte-for-byte what they signed. A later change is a new
// amendment.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const AMENDMENT_DATE = 'December 15, 2026'
const TYDIO_SIGNATURE = '/s/ Kennedi Coats'

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
]

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Amendment No. 2</title>
<style>
  @page { size: letter; margin: 72pt; @bottom-right { content: "Tydio Provider Agreement \\2014  Amendment No. 2  |  " counter(page); font: 8pt Calibri, Carlito, Arial, sans-serif; color: #64748b; } }
  body { margin: 0; font: 10.5pt/1.45 Calibri, Carlito, Arial, sans-serif; color: #1a2332; }
  h1 { font-size: 18pt; line-height: 1.2; margin: 0 0 4pt; }
  .sub { color: #64748b; margin: 0 0 14pt; }
  h2 { font-size: 12pt; margin: 14pt 0 4pt; }
  h3 { font-size: 10.5pt; margin: 10pt 0 3pt; }
  p { margin: 0 0 6pt; }
  .quote { margin: 0 0 6pt 18pt; color: #334155; }
  .sigpage { break-before: page; position: relative; height: 640pt; }
  .abs { position: absolute; left: 0; }
  .row { position: absolute; left: 0; width: 440pt; height: 16pt; }
  .label { position: absolute; left: 0; top: 0; }
  .value { position: absolute; left: 140pt; top: 0; width: 300pt; height: 16pt; padding-left: 4pt; box-sizing: border-box; }
  .line { border-bottom: 0.75pt solid #1a2332; }
  .sig { font: italic 13pt "Times New Roman", Times, serif; }
</style></head><body>
<h1>Amendment No. 2 to the Tidy Pro Independent Contractor and Platform Agreement</h1>
<p class="sub">Responding to booking requests &nbsp;|&nbsp; Amendment date: ${AMENDMENT_DATE}</p>

<h2>1 Parties</h2>
<p>This Amendment is between Tydio LLC, a Georgia limited liability company doing business as Tydio ("Tydio"), with a business address of 3133 Maple Dr, Ste 240, Atlanta, GA 30305, and the individual or legal entity identified in the Provider signature block below ("Provider"). This Amendment applies only to Provider and amends only Provider’s Agreement.</p>

<h2>2 Background</h2>
<p>Provider accepted the Tidy Pro Independent Contractor and Platform Agreement, agreement version 2026-11-04.2, including Schedule A and any amendments Provider has accepted (the "Agreement"). Section 13 of the Agreement provides that amendments must be recorded and accepted by both parties. Capitalized terms not defined in this Amendment have the meanings given in the Agreement.</p>

<h2>3 Amendment to Schedule A</h2>
<p>Schedule A is amended by adding the following paragraph after the paragraph headed "Provider cancellation and replacements":</p>
<p class="quote">"<strong>Responding to booking requests:</strong> Each booking request sent to Provider through the platform shows the time Provider has to respond. Provider must accept or decline each request within that time. Suggesting another time through the platform also counts as a response. Declining a request is always permitted and is not held against Provider. A request that expires without a response is recorded on Provider’s account, and Tydio will notify Provider with a warning. If the next booking request Provider receives also expires without a response, Tydio may review Provider’s account and may end this Agreement under Section 11. Responding to any request starts the count over. Tydio will not count a request that expired because of a platform or notification failure on Tydio’s side, and Provider may ask Tydio to review any recorded expiry through the review channel described in Section 7."</p>

<h2>4 Booking choice is unchanged</h2>
<p>This Amendment does not require Provider to accept any booking, to make themselves available at any time, or to complete any minimum number of bookings or hours. Provider may still choose their availability and which booking offers to accept or decline under Section 3, including by turning on the platform’s away setting, which stops new booking requests.</p>

<h2>5 New booking requests until acceptance</h2>
<p>Tydio will not send Provider new booking requests until Provider has accepted this Amendment. Bookings Provider has already accepted are not affected.</p>

<h2>6 No other changes</h2>
<p>Except as stated in this Amendment, the Agreement is unchanged and remains in full force and effect. If this Amendment conflicts with the Agreement, this Amendment controls.</p>

<h2>7 Effective date</h2>
<p>This Amendment takes effect on the date Provider signs or electronically accepts it, and applies only to booking requests Provider receives on or after that date.</p>

<div class="sigpage">
  <h2 class="abs" style="top:0;margin:0">8 Signatures</h2>
  <p class="abs" style="top:22pt;width:468pt">This Amendment may be accepted electronically and signed in counterparts, each of which is an original and all of which together are one instrument. Tydio will retain a copy of this Amendment with Provider’s acceptance record and make a copy available to Provider.</p>

  <div class="abs" style="top:110pt"><strong>Tydio LLC</strong></div>
  <div class="row" style="top:134pt"><span class="label">Authorized representative:</span><span class="value">Kennedi Coats</span></div>
  <div class="row" style="top:156pt"><span class="label">Title:</span><span class="value">Founder and CEO</span></div>
  <div class="row" style="top:178pt"><span class="label">Signature:</span><span class="value line sig">${TYDIO_SIGNATURE}</span></div>
  <div class="row" style="top:200pt"><span class="label">Date:</span><span class="value line">${AMENDMENT_DATE}</span></div>

  <div class="abs" style="top:244pt"><strong>Provider</strong></div>
  <div class="row" style="top:268pt"><span class="label">Legal name:</span><span class="value line"></span></div>
  <div class="row" style="top:290pt"><span class="label">Business entity:</span><span class="value line"></span></div>
  <div class="row" style="top:312pt"><span class="label">Signature:</span><span class="value line"></span></div>
  <div class="row" style="top:334pt"><span class="label">Date:</span><span class="value line"></span></div>
</div>
</body></html>`

const chrome = CHROME_PATHS.find((p) => {
  try {
    execFileSync(p, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}) ?? CHROME_PATHS[0]

const work = mkdtempSync(path.join(tmpdir(), 'amendment-2-'))
const source = path.join(work, 'amendment-2.html')
writeFileSync(source, html)
const out = path.resolve('lib', 'legal', 'amendment-2.pdf')
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${out}`, pathToFileURL(source).href], { stdio: 'ignore' })
console.log(`Wrote ${out}`)

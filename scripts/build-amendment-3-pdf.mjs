// Builds Amendment No. 3 to the Independent Contractor Agreement
// (lib/legal/amendment-3.pdf) by printing HTML with headless Chrome.
//
//   node scripts/build-amendment-3-pdf.mjs
//
// It moves the late-cancellation cutoff from 12 hours to 2 hours for every Tidy Pro whose
// signed agreement still says 12 hours and who didn't get that change in Amendment No. 1.
// Like Amendment No. 2, it is one document for all of them, and like the agreement itself
// its Provider block is left blank and filled in at signing (legal name, business entity,
// signature, date), so each signed copy names only its signer. AMENDMENT_3_LAYOUT in
// lib/legal/agreementAmendments.ts points at those blanks: with 72pt page margins, a row at `top: T` on the signature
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

const AMENDMENT_DATE = 'December 17, 2026'
const TYDIO_SIGNATURE = '/s/ Kennedi Coats'

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
]

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Amendment No. 3</title>
<style>
  @page { size: letter; margin: 72pt; @bottom-right { content: "Tydio Provider Agreement \\2014  Amendment No. 3  |  " counter(page); font: 8pt Calibri, Carlito, Arial, sans-serif; color: #64748b; } }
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
<h1>Amendment No. 3 to the Tidy Pro Independent Contractor and Platform Agreement</h1>
<p class="sub">Late customer cancellations &nbsp;|&nbsp; Amendment date: ${AMENDMENT_DATE}</p>

<h2>1 Parties</h2>
<p>This Amendment is between Tydio LLC, a Georgia limited liability company doing business as Tydio ("Tydio"), with a business address of 3133 Maple Dr, Ste 240, Atlanta, GA 30305, and the individual or legal entity identified in the Provider signature block below ("Provider"). This Amendment applies only to Provider and amends only Provider’s Agreement.</p>

<h2>2 Background</h2>
<p>Provider accepted the Tidy Pro Independent Contractor and Platform Agreement, agreement version 2026-11-04.2, including Schedule A and any amendments Provider has accepted (the "Agreement"). Section 13 of the Agreement provides that material changes to compensation require advance disclosure and affirmative acceptance before applying prospectively, and that other amendments must be recorded and accepted by both parties. Capitalized terms not defined in this Amendment have the meanings given in the Agreement.</p>

<h2>3 Amendments to Schedule A</h2>
<h3>3.1 Late customer cancellation of an accepted booking</h3>
<p>In Schedule A, under "Late customer cancellation of an accepted booking," the first sentence is amended by replacing "less than 12 hours" with "less than 2 hours," so that it reads:</p>
<p class="quote">"If the customer cancels less than 2 hours before the scheduled start, including after the scheduled start but before Provider arrives, the cancellation amount is 50% of the Service Price."</p>

<h3>3.2 Early customer cancellation and unaccepted bookings</h3>
<p>In Schedule A, under "Early customer cancellation and unaccepted bookings," the first sentence is amended by replacing "12 or more hours" with "2 or more hours," so that it reads:</p>
<p class="quote">"A customer canceling 2 or more hours before the scheduled start receives the amount paid less the separately charged processing fee, subject to applicable law and processor rules; Provider receives no cancellation compensation."</p>

<h2>4 Effect of this change</h2>
<p>Only the cutoff between a late and an early customer cancellation changes. A customer who cancels an accepted booking at least 2 hours but less than 12 hours before the scheduled start is treated as an early cancellation, and Provider receives no cancellation compensation for it. For a late cancellation, the compensation is unchanged: Provider receives 40% of the Service Price (50% of the service earnings Provider would have received for the booking) and Tydio receives 10% of the Service Price. Provider’s 80% service earnings on completed bookings, the compensation following a valid no-access report, and the treatment of payment-processing fees are not changed.</p>

<h2>5 Booking requests before acceptance</h2>
<p>Tydio may continue to send Provider booking requests before Provider has accepted this Amendment, but Provider cannot accept or decline a booking request through the platform until Provider has accepted it. A booking request that expires before Provider has accepted this Amendment is not counted as a request that expired without a response. Bookings Provider has already accepted are not affected.</p>

<h2>6 No other changes and effective date</h2>
<p>Except as stated in this Amendment, the Agreement is unchanged and remains in full force and effect. If this Amendment conflicts with the Agreement, this Amendment controls. This Amendment takes effect on the date Provider signs or electronically accepts it, and applies prospectively to bookings Provider accepts on or after that date. It does not reduce earnings on bookings accepted before that date or alter any existing dispute.</p>

<div class="sigpage">
  <h2 class="abs" style="top:0;margin:0">7 Signatures</h2>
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

const work = mkdtempSync(path.join(tmpdir(), 'amendment-3-'))
const source = path.join(work, 'amendment-3.html')
writeFileSync(source, html)
const out = path.resolve('lib', 'legal', 'amendment-3.pdf')
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${out}`, pathToFileURL(source).href], { stdio: 'ignore' })
console.log(`Wrote ${out}`)

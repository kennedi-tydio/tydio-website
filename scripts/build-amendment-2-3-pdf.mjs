// Builds Amendments No. 2 and No. 3 to the Independent Contractor Agreement as one document
// (lib/legal/amendment-2-3.pdf) by printing HTML with headless Chrome.
//
//   node scripts/build-amendment-2-3-pdf.mjs
//
// For Tidy Pros who owe both amendments, so they sign once instead of twice. Signing it
// records a signature for each (see AMENDMENTS_2_AND_3 in lib/legal/agreementAmendments.ts).
// The wording of each amendment's changes is the same as in scripts/build-amendment-2-pdf.mjs
// and scripts/build-amendment-3-pdf.mjs. The signature page is the same as theirs, at the
// same fixed positions (AMENDMENTS_2_AND_3_LAYOUT): with 72pt page margins, a row at
// `top: T` on the signature page has its text baseline at PDF y = 792 - 72 - T - 12.
//
// Once anyone has signed it, don't rebuild it: each signature records the document's
// SHA-256, so the file must stay byte-for-byte what they signed.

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
<html><head><meta charset="utf-8"><title>Amendments No. 2 and No. 3</title>
<style>
  @page { size: letter; margin: 72pt; @bottom-right { content: "Tydio Provider Agreement \\2014  Amendments No. 2 and No. 3  |  " counter(page); font: 8pt Calibri, Carlito, Arial, sans-serif; color: #64748b; } }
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
<h1>Amendments No. 2 and No. 3 to the Tidy Pro Independent Contractor and Platform Agreement</h1>
<p class="sub">Responding to booking requests and late customer cancellations &nbsp;|&nbsp; Amendment date: ${AMENDMENT_DATE}</p>

<h2>1 Parties</h2>
<p>These Amendments are between Tydio LLC, a Georgia limited liability company doing business as Tydio ("Tydio"), with a business address of 3133 Maple Dr, Ste 240, Atlanta, GA 30305, and the individual or legal entity identified in the Provider signature block below ("Provider"). They apply only to Provider and amend only Provider’s Agreement.</p>

<h2>2 Background</h2>
<p>Provider accepted the Tidy Pro Independent Contractor and Platform Agreement, agreement version 2026-11-04.2, including Schedule A and any amendments Provider has accepted (the "Agreement"). Section 13 of the Agreement provides that material changes to compensation require advance disclosure and affirmative acceptance before applying prospectively, and that other amendments must be recorded and accepted by both parties. Capitalized terms not defined here have the meanings given in the Agreement.</p>
<p>This document contains Amendment No. 2 (Section 3) and Amendment No. 3 (Section 4) to the Agreement. By signing it once, Provider accepts both Amendments, each as if signed separately.</p>

<h2>3 Amendment No. 2: Responding to booking requests</h2>
<h3>3.1 Amendment to Schedule A</h3>
<p>Schedule A is amended by adding the following paragraph after the paragraph headed "Provider cancellation and replacements":</p>
<p class="quote">"<strong>Responding to booking requests:</strong> Each booking request sent to Provider through the platform shows the time Provider has to respond. Provider must accept or decline each request within that time. Suggesting another time through the platform also counts as a response. Declining a request is always permitted and is not held against Provider. A request that expires without a response is recorded on Provider’s account, and Tydio will notify Provider with a warning. If the next booking request Provider receives also expires without a response, Tydio may review Provider’s account and may end this Agreement under Section 11. Responding to any request starts the count over. Tydio will not count a request that expired because of a platform or notification failure on Tydio’s side, and Provider may ask Tydio to review any recorded expiry through the review channel described in Section 7."</p>
<h3>3.2 Booking choice is unchanged</h3>
<p>Amendment No. 2 does not require Provider to accept any booking, to make themselves available at any time, or to complete any minimum number of bookings or hours. Provider may still choose their availability and which booking offers to accept or decline under Section 3, including by turning on the platform’s away setting, which stops new booking requests.</p>

<h2>4 Amendment No. 3: Late customer cancellations</h2>
<h3>4.1 Late customer cancellation of an accepted booking</h3>
<p>In Schedule A, under "Late customer cancellation of an accepted booking," the first sentence is amended by replacing "less than 12 hours" with "less than 2 hours," so that it reads:</p>
<p class="quote">"If the customer cancels less than 2 hours before the scheduled start, including after the scheduled start but before Provider arrives, the cancellation amount is 50% of the Service Price."</p>
<h3>4.2 Early customer cancellation and unaccepted bookings</h3>
<p>In Schedule A, under "Early customer cancellation and unaccepted bookings," the first sentence is amended by replacing "12 or more hours" with "2 or more hours," so that it reads:</p>
<p class="quote">"A customer canceling 2 or more hours before the scheduled start receives the amount paid less the separately charged processing fee, subject to applicable law and processor rules; Provider receives no cancellation compensation."</p>
<h3>4.3 Effect of this change</h3>
<p>Only the cutoff between a late and an early customer cancellation changes. A customer who cancels an accepted booking at least 2 hours but less than 12 hours before the scheduled start is treated as an early cancellation, and Provider receives no cancellation compensation for it. For a late cancellation, the compensation is unchanged: Provider receives 40% of the Service Price (50% of the service earnings Provider would have received for the booking) and Tydio receives 10% of the Service Price. Provider’s 80% service earnings on completed bookings, the compensation following a valid no-access report, and the treatment of payment-processing fees are not changed.</p>

<h2>5 Booking requests before acceptance</h2>
<p>Tydio may continue to send Provider booking requests before Provider has accepted these Amendments, but Provider cannot accept or decline a booking request through the platform until Provider has accepted them. A booking request that expires before Provider has accepted these Amendments is not counted as a request that expired without a response. Bookings Provider has already accepted are not affected.</p>

<h2>6 No other changes and effective date</h2>
<p>Except as stated in these Amendments, the Agreement is unchanged and remains in full force and effect. If either Amendment conflicts with the Agreement, the Amendment controls. Both Amendments take effect on the date Provider signs or electronically accepts this document. Amendment No. 2 applies to booking requests Provider receives on or after that date. Amendment No. 3 applies prospectively to bookings Provider accepts on or after that date, and does not reduce earnings on bookings accepted before that date or alter any existing dispute.</p>

<div class="sigpage">
  <h2 class="abs" style="top:0;margin:0">7 Signatures</h2>
  <p class="abs" style="top:22pt;width:468pt">This document may be accepted electronically and signed in counterparts, each of which is an original and all of which together are one instrument. Tydio will retain a copy of this document with Provider’s acceptance record and make a copy available to Provider.</p>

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

const work = mkdtempSync(path.join(tmpdir(), 'amendment-2-3-'))
const source = path.join(work, 'amendment-2-3.html')
writeFileSync(source, html)
const out = path.resolve('lib', 'legal', 'amendment-2-3.pdf')
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${out}`, pathToFileURL(source).href], { stdio: 'ignore' })
console.log(`Wrote ${out}`)

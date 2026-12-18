// Per-trigger notification copy — written once here, consumed by both
// lib/sms.ts (flattens body+url into one text) and lib/push.ts (uses
// title/body directly, url goes in the push payload's `data`).

export type NotificationPayload = {
  title: string
  body: string
  url: string
}

function siteUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
  return `${base}${path}`
}

// serviceLabel: "Standard Cleaning" / "Deep Cleaning" when the booking includes one.
// respondWithin: how long they have to answer (lib/requestResponseWindow), e.g. "6 hours".
export function notifyNewBookingRequest(customerFirstName: string, bookingId: string, serviceLabel?: string | null, respondWithin?: string | null): NotificationPayload {
  const respond = respondWithin
    ? ` Respond before the timer runs out: you have ${respondWithin} to accept or decline, or the request expires.`
    : ''
  return {
    // Only a tasks-only booking is a "Tidy Task booking"; a Standard / Deep Cleaning is just a booking.
    title: 'New booking request',
    body: (serviceLabel ? `${customerFirstName} just requested a booking.` : `${customerFirstName} just requested a Tidy Task booking.`) + respond,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyBookingAccepted(cleanerFirstName: string, bookingId: string): NotificationPayload {
  return {
    title: 'Booking confirmed',
    body: `${cleanerFirstName} accepted your booking request!`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

// What the customer can do once their Tidy Pro is gone: a task booking goes to up to 3
// others at once at the same price; a Standard / Deep Cleaning to one at a time, at that
// Tidy Pro's own price (lib/replacementChain). Either way they can cancel instead. Texts
// end with the link, so this ends by pointing at it.
function replacementChoices(fullService: boolean): string {
  return fullService
    ? 'Choose another Tidy Pro (you’ll see their price first, and we’ll charge or refund the difference), or cancel your booking for a refund. Do either here:'
    : 'Choose up to 3 other Tidy Pros with no new charge, or cancel your booking for a refund. Do either here:'
}

export function notifyBookingDeclined(bookingId: string, fullService = false): NotificationPayload {
  return {
    title: 'Booking declined',
    body: `Your Tidy Pro declined your booking. ${replacementChoices(fullService)}`,
    url: siteUrl(`/dashboard/bookings/${bookingId}/replace`),
  }
}

// The Tidy Pro didn't accept or decline within their response window.
export function notifyRequestExpiredForCustomer(bookingId: string, fullService = false): NotificationPayload {
  return {
    title: 'Your Tidy Pro didn’t respond',
    body: `Your Tidy Pro didn’t respond to your booking request in time. ${replacementChoices(fullService)}`,
    url: siteUrl(`/dashboard/bookings/${bookingId}/replace`),
  }
}

// `expired`: at least one of them ran out of time to respond rather than declining.
export function notifyAllRequestsDeclined(bookingId: string, fullService = false, expired = false): NotificationPayload {
  return {
    title: expired ? 'No Tidy Pro accepted' : 'Booking declined',
    body: `The Tidy Pros you asked ${expired ? 'declined or didn’t respond in time' : 'declined your booking'}. ${replacementChoices(fullService)}`,
    url: siteUrl(`/dashboard/bookings/${bookingId}/replace`),
  }
}

// One replacement in a Standard / Deep Cleaning chain declined.
// `expired`: they didn't respond in time rather than declining.
export function notifyReplacementDeclined(bookingId: string, expired = false): NotificationPayload {
  return {
    title: expired ? 'Replacement didn’t respond' : 'Replacement declined',
    body: `The Tidy Pro you chose ${expired ? 'didn’t respond to your booking request in time' : 'declined your booking'}. ${replacementChoices(true)}`,
    url: siteUrl(`/dashboard/bookings/${bookingId}/replace`),
  }
}

// No other Tidy Pro is free to take over, so rather than ask them to choose, the booking
// is canceled (lib/replacementOffer). `why` says what happened to their Tidy Pro.
export function notifyNoReplacementAvailable(why: 'declined' | 'expired' | 'cancelled'): NotificationPayload {
  const what = { declined: 'Your Tidy Pro declined your booking', expired: 'Your Tidy Pro didn’t respond to your booking request in time', cancelled: 'Your Tidy Pro canceled your booking' }[why]
  return {
    title: 'Booking canceled',
    body: `${what}, and no other Tidy Pro is available at that time, so your booking has been canceled and your payment refunded, minus the nonrefundable booking fees. Your tasks are back on your list.`,
    url: siteUrl('/dashboard'),
  }
}

// While their request is still waiting: they can send it to another available Tidy Pro
// too (lib/askAnotherTidyPro). Texts end with the link.
export function notifyCanAskAnother(bookingId: string, cleanerFirstName: string): NotificationPayload {
  return {
    title: 'Ask another Tidy Pro',
    body: `${cleanerFirstName} hasn’t accepted your booking request yet. Other Tidy Pros are available, so you can send it to one of them too, and whoever accepts first gets it. If their price is higher, you’ll pay the difference when you send it; if it’s lower, you’ll get the difference back when they accept. Choose here:`,
    url: siteUrl(`/dashboard/bookings/${bookingId}/ask-another`),
  }
}

// A Tidy Pro asked later accepted at a lower price than what was paid.
export function notifyLowerPriceRefunded(amount: number, bookingId: string): NotificationPayload {
  return {
    title: 'Price difference refunded',
    body: `Your Tidy Pro’s price is lower, so we’ve refunded $${amount.toFixed(2)} to your card. Refunds usually reach your card within 5–10 business days.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyRequestFilled(bookingId: string): NotificationPayload {
  return {
    title: 'Request no longer available',
    body: 'Another Tidy Pro accepted this booking first.',
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyReplacementsDeclined(expired = false): NotificationPayload {
  return {
    title: 'Booking canceled',
    body: `The Tidy Pros you asked ${expired ? 'declined or didn’t respond in time' : 'declined'}, so your booking has been canceled and your payment refunded, minus the nonrefundable booking fees. Your tasks are back on your list.`,
    url: siteUrl('/dashboard'),
  }
}

export function notifyBookingCancelledConfirmation(): NotificationPayload {
  return {
    title: 'Booking canceled',
    body: 'Your booking has been canceled and your payment refunded, minus the nonrefundable booking fees. Your tasks are back on your list.',
    url: siteUrl('/dashboard'),
  }
}

// `refund` leaves out the booking fees, which are nonrefundable; null when Stripe's
// amount couldn't be read back.
export function notifyLateCancelConfirmation(refund: number | null): NotificationPayload {
  const amount = refund != null ? `$${refund.toFixed(2)} (50%, not counting the nonrefundable booking fees)` : '50% (not counting the nonrefundable booking fees)'
  return {
    title: 'Booking canceled',
    body: `Your booking has been canceled. Because it was less than 2 hours away, ${amount} has been refunded. Your tasks are back on your list.`,
    url: siteUrl('/dashboard'),
  }
}

export function notifyCleanerCancelled(cleanerFirstName: string, bookingId: string, fullService = false): NotificationPayload {
  return {
    title: 'Your Tidy Pro canceled',
    body: `${cleanerFirstName} canceled your booking. ${replacementChoices(fullService)}`,
    url: siteUrl(`/dashboard/bookings/${bookingId}/replace`),
  }
}

export function notifyCleanerCancelledRefunded(cleanerFirstName: string): NotificationPayload {
  return {
    title: 'Your Tidy Pro canceled',
    body: `${cleanerFirstName} canceled your booking less than an hour before it starts, so your payment has been refunded, minus the nonrefundable booking fees. Your tasks are back on your list.`,
    url: siteUrl('/dashboard'),
  }
}

// `refunded` is what Stripe returned, or null if it couldn't be looked up.
export function notifyAdminCancelledBooking(refund: 'full' | 'minus_fee' | 'half' | 'custom' | 'none', refunded: number | null): NotificationPayload {
  const amount = refunded != null ? `$${refunded.toFixed(2)}` : 'your payment'
  const outcome = {
    full: `${amount} has been refunded in full, including the booking fees, because you were charged twice`,
    minus_fee: `${amount} has been refunded, minus the nonrefundable booking fees`,
    half: `${amount} has been refunded, half of what you paid not counting the nonrefundable booking fees`,
    custom: `${amount} has been refunded`,
    none: 'your payment was not refunded. We’ve emailed you the reason',
  }[refund]
  return {
    title: 'Booking canceled',
    body: `The Tydio team canceled your booking, and ${outcome}. Your tasks are back on your list.`,
    url: siteUrl('/dashboard'),
  }
}

export function notifyCustomerNoAccess(): NotificationPayload {
  return {
    title: "Your Tidy Pro couldn't get in",
    body: "Your Tidy Pro arrived but couldn't get into your home, so your booking has been canceled. Our team will review it and email you about any refund. Your tasks are back on your list.",
    url: siteUrl('/dashboard'),
  }
}

// The Tidy Pro pressed "Unable to access location" (or reported "I can't enter the
// property") and the no-access countdown has started. The booking is still on.
export function notifyCustomerUnableToAccess(cleanerFirstName: string, bookingId: string): NotificationPayload {
  return {
    title: `${cleanerFirstName} can't get in`,
    body: `${cleanerFirstName} is at your home but is unable to access it. Please respond to ${cleanerFirstName} in the Tydio app right away so they can get in and start your cleaning.`,
    url: siteUrl(`/dashboard/messages/${bookingId}`),
  }
}

export function notifyNoShowReportedConfirmation(): NotificationPayload {
  return {
    title: 'No-show reported',
    body: "Sorry your Tidy Pro didn't arrive. Your booking has been canceled, and our team will contact you to review it and email you about any refund. Your tasks are back on your list.",
    url: siteUrl('/dashboard'),
  }
}

// The customer canceled saying the Tidy Pro asked them to; the refund waits on the admin.
export function notifyCleanerAskedCancelConfirmation(): NotificationPayload {
  return {
    title: 'Booking canceled',
    body: 'Your booking has been canceled. Since your Tidy Pro asked you to cancel, our team will check with them and email you about your refund. Your tasks are back on your list.',
    url: siteUrl('/dashboard'),
  }
}

export function notifyCleanerAskedCancel(customerFirstName: string, bookingId: string): NotificationPayload {
  return {
    title: 'Booking canceled',
    body: `${customerFirstName} canceled their booking and said you asked them to. Our team will review it and email you about it.`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyNoShowReported(bookingId: string): NotificationPayload {
  return {
    title: 'No-show reported',
    body: "The customer reported that you didn't arrive for their booking, so it has been canceled. Your account is under review, and our team will email you about it.",
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyBookingExpired(): NotificationPayload {
  return {
    title: 'Booking canceled',
    body: 'No Tidy Pro accepted by an hour before your booking time, so it has been canceled and your payment refunded, minus the nonrefundable booking fees. Your tasks are back on your list.',
    url: siteUrl('/dashboard'),
  }
}

// To the Tidy Pro, reminding them to answer a request. `timeLeft` e.g. "3 hours".
export function notifyRequestResponseReminder(customerFirstName: string, timeLeft: string, bookingId: string, final: boolean): NotificationPayload {
  return {
    title: final ? 'Last call: booking request' : 'Booking request waiting',
    body: final
      ? `${customerFirstName}'s booking request expires in about ${timeLeft}. Accept or decline it before the timer runs out.`
      : `${customerFirstName}'s booking request is still waiting. You have about ${timeLeft} left on the timer to accept or decline it.`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

// To the Tidy Pro, when their time to answer ran out (lib/requestResponseWindow).
export function notifyRequestResponseExpired(bookingId: string): NotificationPayload {
  return {
    title: 'Request expired',
    body: 'A booking request expired because it wasn’t accepted or declined in time. The customer can now choose another Tidy Pro.',
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

// lib/unansweredRequestPolicy: a request a Tidy Pro lets expire is a warning, sent in
// place of the plain "Request expired" notice. Two in a row go to the admin to decide on a ban.
export function notifyUnansweredRequestWarning(bookingId: string): NotificationPayload {
  return {
    title: 'Warning: unanswered booking request',
    body: 'A booking request expired because you didn’t accept or decline it in time. This is a warning: if the next request you get also expires without an answer, your Tydio account may be banned.',
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyRequestExpired(bookingId: string): NotificationPayload {
  return {
    title: 'Request expired',
    body: 'A booking request expired because it was not accepted at least an hour before its start time.',
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyCustomerCancelled(customerFirstName: string): NotificationPayload {
  return {
    title: 'Booking cancelled',
    body: `${customerFirstName} cancelled their booking request.`,
    url: siteUrl('/pro/messages'),
  }
}

export function notifyAdminCancelledRequest(bookingId: string): NotificationPayload {
  return {
    title: 'Booking cancelled',
    body: 'The Tydio team cancelled this booking.',
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyCustomerCancelledLate(customerFirstName: string, pay: number, bookingId: string): NotificationPayload {
  return {
    title: 'Booking cancelled',
    body: `${customerFirstName} cancelled less than 2 hours before the booking, so you'll still be paid $${pay.toFixed(2)} (50% of your pay).`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyOnTheWay(cleanerFirstName: string, bookingId: string): NotificationPayload {
  return {
    title: `${cleanerFirstName} is on the way`,
    body: 'Track their progress in the app.',
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyBookingDone(bookingId: string): NotificationPayload {
  return {
    title: 'All done!',
    body: 'Your Tidy Pro finished the job — leave them a review.',
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

// 10 minutes past the start and the Tidy Pro hasn't marked themselves arrived. The button
// named here is ReportNoShowButton on the customer's booking page.
export function notifyArrivalCheck(bookingId: string): NotificationPayload {
  return {
    title: 'Did your Tidy Pro arrive?',
    body: `Did your Tidy Pro arrive? If not, open your booking and tap "My Tidy Pro didn't show up". If they have arrived, ask them to open their Tydio app, mark themselves as arrived, and follow the booking instructions.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyOnTheWayReminder(bookingId: string): NotificationPayload {
  return {
    title: 'Your booking is starting',
    body: 'Your booking is starting now. Open the Tydio app to complete your booking, and follow each step until you mark it complete. These steps are required to receive your payout.',
    url: siteUrl(`/pro/bookings/${bookingId}`),
  }
}

export function notifyStartsIn30(forRole: 'USER' | 'TIDYPRO', bookingId: string): NotificationPayload {
  return forRole === 'USER'
    ? {
        title: 'Starting soon',
        body: 'Your cleaning starts in 30 minutes.',
        url: siteUrl(`/dashboard/bookings/${bookingId}`),
      }
    : {
        title: 'Starting soon',
        body: 'Your next booking starts in 30 minutes.',
        url: siteUrl(`/pro/messages/${bookingId}`),
      }
}

// Deliberately leaves out the star rating — the Tidy Pro may not be allowed to
// see this review yet (see cleanerReviewWindow).
export function notifyNewReview(bookingId: string): NotificationPayload {
  return {
    title: 'New review',
    body: 'Your customer left you a review. Open the booking to see it.',
    url: siteUrl(`/pro/bookings/${bookingId}`),
  }
}

export function notifyTipReceived(amount: number, bookingId: string): NotificationPayload {
  return {
    title: 'You received a tip!',
    body: `Your customer sent you a $${amount.toFixed(2)} tip. Keep up the great work!`,
    url: siteUrl(`/pro/bookings/${bookingId}`),
  }
}

export function notifyNewTimeProposed(cleanerFirstName: string, bookingId: string): NotificationPayload {
  return {
    title: 'New start time suggested',
    body: `${cleanerFirstName} suggested a different start time for your booking. Approve or decline it in your messages.`,
    url: siteUrl(`/dashboard/messages/${bookingId}`),
  }
}

export function notifyTimeProposalAnswered(approved: boolean, bookingId: string): NotificationPayload {
  return {
    title: approved ? 'New start time approved' : 'New start time declined',
    body: approved
      ? 'Your customer approved the start time you suggested. The booking has been updated.'
      : 'Your customer declined the start time you suggested, so the booking keeps its original time.',
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyNewMessage(forRole: 'USER' | 'TIDYPRO', bookingId: string): NotificationPayload {
  return {
    title: 'New message',
    body: 'You received a new message.',
    url: siteUrl(forRole === 'USER' ? `/dashboard/messages/${bookingId}` : `/pro/messages/${bookingId}`),
  }
}

// A direct message from a Tidy Pro's profile, not tied to a booking (lib/directMessages).
// `otherId` is the sender: the customer's id for a Tidy Pro, the Tidy Pro's for a customer.
export function notifyNewDirectMessage(forRole: 'USER' | 'TIDYPRO', otherId: string, senderFirstName: string): NotificationPayload {
  return {
    title: 'New message',
    body: `${senderFirstName} sent you a message.`,
    url: siteUrl(forRole === 'USER' ? `/dashboard/messages/chat/${otherId}` : `/pro/messages/chat/${otherId}`),
  }
}

// With no link, the provider emailed the cleaner its invitation directly.
export function notifyBackgroundCheckLinkSent(link: string | null): NotificationPayload {
  return {
    title: 'Complete your background check',
    body: link
      ? 'Your Tydio background check and ID verification are ready to complete.'
      : 'Your Tydio background check is ready. Check your email for an invitation from Checkr.',
    url: link ?? siteUrl('/pro/onboarding/setup/background-check'),
  }
}

export function notifyBackgroundCheckPassed(): NotificationPayload {
  return {
    title: "You've been approved!",
    body: 'You passed your Tydio background check. Finish your availability, profile picture, bio, and payout method to start receiving bookings.',
    url: siteUrl('/pro/onboarding'),
  }
}

export function notifyInsuranceExpiringSoon(expirationLabel: string): NotificationPayload {
  return {
    title: 'Your insurance expires soon',
    body: `Your proof of insurance expires on ${expirationLabel}. Please upload your updated insurance before then to keep your Insured Cleaner badge.`,
    url: siteUrl('/pro/profile/insurance'),
  }
}

export function notifyInsuranceExpired(): NotificationPayload {
  return {
    title: 'Your insurance has expired',
    body: 'Your proof of insurance has reached its expiration date. Please upload your updated insurance to get your Insured Cleaner badge back.',
    url: siteUrl('/pro/profile/insurance'),
  }
}

// Sent to a customer whose search found nobody, when a new Tidy Pro can take it.
// `when` is " on Fri, Nov 20 at 9:00 AM", " at 9:00 AM", or "" (searchTimePhrase).
export function notifyCleanerAvailable(cleanerFirstName: string, profileUrl: string, when: string): NotificationPayload {
  return {
    title: 'A Tidy Pro is now available near you',
    body: `Good news! ${cleanerFirstName} just joined Tydio and can take your booking${when}. Take a look at their profile.`,
    url: profileUrl,
  }
}

export function notifyInsuranceDenied(reason: string): NotificationPayload {
  return {
    title: 'Insurance document needs attention',
    body: `Your proof of insurance wasn't approved: ${reason}`,
    url: siteUrl('/pro/profile/insurance'),
  }
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

// A recurring booking's next visit was booked and sent to the Tidy Pro (see lib/recurringBookings).
// `total` is what the visit costs with its booking fees, so the customer sees each
// visit's price (which can change between visits) before or as it's charged.
export function notifyRecurringVisitRequested(cleanerName: string, dateISO: string, bookingId: string, total: number): NotificationPayload {
  return {
    title: 'Your next recurring cleaning is requested',
    body: `We sent your recurring booking for ${shortDate(dateISO)} to ${cleanerName} and charged your card $${total.toFixed(2)}. You'll hear when they accept.`,
    url: siteUrl(`/dashboard/messages/${bookingId}`),
  }
}

export function notifyRecurringVisitFailed(dateISO: string, reason: string): NotificationPayload {
  return {
    title: "We couldn't book your recurring cleaning",
    body: `Your recurring booking for ${shortDate(dateISO)} wasn't booked: ${reason} You weren't charged for it.`,
    url: siteUrl('/dashboard/bookings'),
  }
}

// ── Visits of an accepted recurring series (lib/recurringPayments) ──

// To the Tidy Pro: a visit of a series they accepted is on their schedule.
export function notifyRecurringVisitScheduled(customerFirstName: string, dateISO: string, bookingId: string): NotificationPayload {
  return {
    title: 'Recurring visit added',
    body: `${customerFirstName}'s recurring cleaning on ${shortDate(dateISO)} is on your schedule. Can't make it? You can cancel it from the booking.`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyRecurringVisitBooked(cleanerName: string, dateISO: string, bookingId: string, total: number): NotificationPayload {
  return {
    title: 'Your next recurring cleaning is booked',
    body: `${cleanerName} will be there on ${shortDate(dateISO)}. This visit is $${total.toFixed(2)}, including booking fees, and we'll charge your card 3 days before.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyRecurringVisitCharged(amount: number, dateISO: string, bookingId: string): NotificationPayload {
  return {
    title: 'Payment received',
    body: `We charged $${amount.toFixed(2)} for your recurring cleaning on ${shortDate(dateISO)}.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyRecurringPaymentFailed(dateISO: string, bookingId: string): NotificationPayload {
  return {
    title: 'Your booking needs attention',
    body: `We couldn't charge your card for your recurring cleaning on ${shortDate(dateISO)}. Pay in the app at least 24 hours before it starts to keep it.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyRecurringVisitSuspended(dateISO: string, bookingId: string): NotificationPayload {
  return {
    title: 'Your booking is on hold',
    body: `We still couldn't charge your card for ${shortDate(dateISO)}, so that cleaning is on hold. Pay and choose a new date in the app, or it will be canceled.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyRecurringVisitOnHold(customerFirstName: string, dateISO: string, bookingId: string): NotificationPayload {
  return {
    title: 'Recurring visit on hold',
    body: `${customerFirstName}'s payment for ${shortDate(dateISO)} didn't go through, so the visit is on hold. Don't go unless it's paid. We'll let you know.`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyRecurringVisitPaidConfirmation(amount: number, dateISO: string, bookingId: string): NotificationPayload {
  return {
    title: 'Payment received',
    body: `Thanks! We charged $${amount.toFixed(2)}. Your cleaning on ${shortDate(dateISO)} is confirmed.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

// To the Tidy Pro, once a visit whose payment failed is paid (dateISO is its date now).
export function notifyRecurringVisitBackOn(customerFirstName: string, dateISO: string, moved: boolean, bookingId: string): NotificationPayload {
  return {
    title: moved ? 'Recurring visit moved' : 'Recurring visit is back on',
    body: moved
      ? `${customerFirstName} paid and moved their recurring cleaning to ${shortDate(dateISO)}.`
      : `${customerFirstName} paid for their recurring cleaning on ${shortDate(dateISO)}.`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyRecurringVisitCancelledUnpaid(role: 'USER' | 'TIDYPRO', dateISO: string): NotificationPayload {
  return role === 'USER'
    ? {
        title: 'Your cleaning was canceled',
        body: `Your recurring cleaning on ${shortDate(dateISO)} was canceled because it wasn't paid. You weren't charged. Your next visits are still on.`,
        url: siteUrl('/dashboard/bookings'),
      }
    : {
        title: 'Recurring visit canceled',
        body: `The recurring visit on ${shortDate(dateISO)} was canceled because the customer didn't pay.`,
        url: siteUrl('/pro/bookings'),
      }
}

// The Tidy Pro canceled one visit of their series before it was paid, or is off that day.
export function notifyRecurringVisitCancelledByTidyPro(cleanerFirstName: string, dateISO: string): NotificationPayload {
  return {
    title: 'Your Tidy Pro canceled',
    body: `${cleanerFirstName} canceled your recurring cleaning on ${shortDate(dateISO)}. You weren't charged for it, and your other visits are still on. Need that day? Book it from Home.`,
    url: siteUrl('/dashboard'),
  }
}

// To the Tidy Pro, when the customer cancels one recurring visit not booked yet.
export function notifyRecurringVisitSkippedByCustomer(customerFirstName: string, datesISO: string[]): NotificationPayload {
  return {
    title: datesISO.length > 1 ? 'Recurring visits canceled' : 'Recurring visit canceled',
    body: `${customerFirstName} canceled their recurring cleaning on ${datesISO.map(shortDate).join(', ')}. Their other visits are still on.`,
    url: siteUrl('/pro/bookings'),
  }
}

// To the Tidy Pro, when the customer cancels the whole recurring booking.
export function notifyRecurringSeriesCancelledByCustomer(customerFirstName: string): NotificationPayload {
  return {
    title: 'Recurring booking canceled',
    body: `${customerFirstName} canceled their recurring cleaning. No more visits will be booked with you.`,
    url: siteUrl('/pro/bookings'),
  }
}

// To the customer, when their Tidy Pro cancels recurring visits not booked yet.
export function notifyRecurringVisitsSkippedByTidyPro(cleanerFirstName: string, datesISO: string[]): NotificationPayload {
  return {
    title: 'Your Tidy Pro canceled',
    body: `${cleanerFirstName} canceled your recurring cleaning on ${datesISO.map(shortDate).join(', ')}. You won't be charged for ${datesISO.length > 1 ? 'them' : 'it'}, and your other visits are still on. Need that day? Book it from Home.`,
    url: siteUrl('/dashboard'),
  }
}

// When the Tydio team cancels a whole recurring booking. Each visit already booked gets
// its own notifyAdminCancelledBooking with its refund.
export function notifyRecurringSeriesCancelledByAdmin(role: 'USER' | 'TIDYPRO'): NotificationPayload {
  return role === 'USER'
    ? {
        title: 'Recurring booking canceled',
        body: 'The Tydio team canceled your recurring cleaning. No more visits will be booked or charged.',
        url: siteUrl('/dashboard/bookings'),
      }
    : {
        title: 'Recurring booking canceled',
        body: 'The Tydio team canceled a recurring cleaning of yours. No more visits will be booked with you.',
        url: siteUrl('/pro/bookings'),
      }
}

// When the Tydio team cancels recurring visits not booked yet. Nothing was charged for them.
export function notifyRecurringVisitsSkippedByAdmin(role: 'USER' | 'TIDYPRO', datesISO: string[]): NotificationPayload {
  const dates = datesISO.map(shortDate).join(', ')
  const plural = datesISO.length > 1
  return role === 'USER'
    ? {
        title: plural ? 'Recurring visits canceled' : 'Recurring visit canceled',
        body: `The Tydio team canceled your recurring cleaning on ${dates}. You won't be charged for ${plural ? 'them' : 'it'}, and your other visits are still on.`,
        url: siteUrl('/dashboard/bookings'),
      }
    : {
        title: plural ? 'Recurring visits canceled' : 'Recurring visit canceled',
        body: `The Tydio team canceled the recurring visit${plural ? 's' : ''} on ${dates}. The other visits are still on.`,
        url: siteUrl('/pro/bookings'),
      }
}

export function notifyRecurringSeriesDroppedByTidyPro(cleanerFirstName: string, seriesId: string): NotificationPayload {
  return {
    title: 'Your recurring cleaning needs a new Tidy Pro',
    body: `${cleanerFirstName} can no longer do your recurring cleaning. Choose a new Tidy Pro to keep it going, or cancel it from Bookings.`,
    url: siteUrl(`/dashboard/bookings/recurring/${seriesId}/tidy-pro`),
  }
}

// ── Upcharges and admin edits (lib/bookingUpcharges, lib/adminBookingEdits) ──

export function notifyUpchargeRequested(amount: number, bookingId: string): NotificationPayload {
  return {
    title: 'Your booking needs attention',
    body: `The Tydio team added $${amount.toFixed(2)} to your booking. It's on hold until you pay this in the app.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyBookingSuspendedForUpcharge(bookingId: string): NotificationPayload {
  return {
    title: 'Booking on hold',
    body: "One of your bookings is on hold while the customer pays an extra charge. Please don't start or continue it until we let you know it's back on.",
    url: siteUrl(`/pro/bookings/${bookingId}`),
  }
}

export function notifyUpchargePaid(extraPay: number, bookingId: string): NotificationPayload {
  return {
    title: 'Booking back on',
    body: `The customer paid the extra charge, so your booking is back on.${extraPay > 0 ? ` You'll earn $${extraPay.toFixed(2)} more when it's complete.` : ''}`,
    url: siteUrl(`/pro/bookings/${bookingId}`),
  }
}

export function notifyUpchargePaidConfirmation(charged: number, bookingId: string): NotificationPayload {
  return {
    title: 'Payment received',
    body: `Thanks! We charged your card $${charged.toFixed(2)}, and your booking is back on.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

export function notifyUpchargeWithdrawn(forRole: 'USER' | 'TIDYPRO', bookingId: string): NotificationPayload {
  return forRole === 'USER'
    ? {
        title: 'Extra charge removed',
        body: "The Tydio team removed the extra charge from your booking. You don't need to pay anything, and your booking is back on.",
        url: siteUrl(`/dashboard/bookings/${bookingId}`),
      }
    : {
        title: 'Booking back on',
        body: "The hold on your booking has been lifted, so it's back on.",
        url: siteUrl(`/pro/bookings/${bookingId}`),
      }
}

export function notifyBookingEditedByAdmin(forRole: 'USER' | 'TIDYPRO', changes: string, bookingId: string): NotificationPayload {
  return {
    title: 'Your booking was updated',
    body: `The Tydio team updated your booking: ${changes}.`,
    url: siteUrl(forRole === 'USER' ? `/dashboard/bookings/${bookingId}` : `/pro/bookings/${bookingId}`),
  }
}

// ── Additional task(s) requests (lib/bookingTaskAdditions) ──────────────────

export function notifyTaskAdditionRequested(customerFirstName: string, taskCount: number, extraPay: number, bookingId: string): NotificationPayload {
  return {
    title: 'Additional task request',
    body: `${customerFirstName} would like to add ${taskCount === 1 ? 'a task' : `${taskCount} tasks`} to their booking. You'd earn $${extraPay.toFixed(2)} more. Accept or decline in the app.`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

export function notifyTaskAdditionAccepted(cleanerFirstName: string, bookingId: string): NotificationPayload {
  return {
    title: 'Added tasks accepted',
    body: `${cleanerFirstName} accepted your added tasks. They're now part of your booking.`,
    url: siteUrl(`/dashboard/bookings/${bookingId}`),
  }
}

// To the Tidy Pro, when the customer takes back added tasks before they answered.
export function notifyTaskAdditionWithdrawn(customerFirstName: string, bookingId: string): NotificationPayload {
  return {
    title: 'Added tasks canceled',
    body: `${customerFirstName} canceled their added tasks request. The booking stays as it was.`,
    url: siteUrl(`/pro/messages/${bookingId}`),
  }
}

// Declined, not answered in time, or taken off when the Tidy Pro backed out: refunded,
// and the tasks are back on the dashboard.
export function notifyTaskAdditionRefunded(reason: 'declined' | 'expired' | 'removed', cleanerFirstName: string, refund: number): NotificationPayload {
  const why =
    reason === 'declined'
      ? `${cleanerFirstName} couldn't take on your added tasks`
      : reason === 'expired'
        ? `${cleanerFirstName} didn't answer your added tasks before the booking started`
        : `${cleanerFirstName} can't do your booking anymore, so your added tasks were taken off it`
  return {
    title: 'Added tasks refunded',
    body: `${why}. We've refunded $${refund.toFixed(2)}, and the tasks are back on your dashboard.`,
    url: siteUrl('/dashboard'),
  }
}

// ── Quote requests (lib/quoteRequests.ts): automatic pricing was down, so the
// Tidy Pro quotes the booking before the customer pays.

export function notifyQuoteRequested(customerFirstName: string, quoteId: string): NotificationPayload {
  return {
    title: 'New quote request',
    body: `${customerFirstName} would like a quote for a Tidy Task booking. Send your quote so they can book you.`,
    url: siteUrl(`/pro/quotes/${quoteId}`),
  }
}

export function notifyQuoteSent(cleanerFirstName: string, quoteId: string): NotificationPayload {
  return {
    title: 'Your quote is ready',
    body: `${cleanerFirstName} sent you a quote. Review it, then approve and pay to send your booking request.`,
    url: siteUrl(`/dashboard/quotes/${quoteId}`),
  }
}

export function notifyQuoteDeclinedByTidyPro(cleanerFirstName: string, quoteId: string): NotificationPayload {
  return {
    title: 'Quote request declined',
    body: `${cleanerFirstName} can’t quote this booking. Your tasks are back on your dashboard, so you can book another Tidy Pro.`,
    url: siteUrl(`/dashboard/quotes/${quoteId}`),
  }
}

export function notifyQuoteDeclinedByCustomer(customerFirstName: string, quoteId: string): NotificationPayload {
  return {
    title: 'Quote declined',
    body: `${customerFirstName} declined your quote or withdrew their request.`,
    url: siteUrl(`/pro/quotes/${quoteId}`),
  }
}

export function notifyQuoteExpired(forRole: 'USER' | 'TIDYPRO', quoteId: string): NotificationPayload {
  return forRole === 'USER'
    ? {
        title: 'Quote request expired',
        body: 'Your quote request wasn’t approved in time for the booking. Your tasks are back on your dashboard.',
        url: siteUrl(`/dashboard/quotes/${quoteId}`),
      }
    : {
        title: 'Quote request expired',
        body: 'A quote request expired before it was booked.',
        url: siteUrl(`/pro/quotes/${quoteId}`),
      }
}

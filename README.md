This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Before Deploying

- [x] **Email logo** — `lib/email.ts` shows `public/email-logo.png` in the email header, loaded from `NEXT_PUBLIC_SITE_URL`. Ship the PNG with or before that change: the Gmail app hides a broken image entirely, leaving an empty header
- [ ] Set `NEXT_PUBLIC_SITE_URL` to the production domain in env vars
- [ ] Rotate `JWT_SECRET` and `ADMIN_SECRET` to strong random values
- [x] Remove the `/api/test-email` route (dev only)
- [x] Remove `/api/migrate` and `/api/clear-old-profiles`. Apply migrations from `supabase/migrations/` in the Supabase SQL editor instead
- [x] Lock down the public Supabase API (migration 038: RLS on every table, nothing granted to anon/authenticated). The app uses only the service role, so never add RLS policies or anon grants
- [x] Apply `supabase/migrations/031_booking_acceptance_guard.sql`
- [x] Apply `supabase/migrations/039_rate_limits.sql`
- [x] Apply `supabase/migrations/041_booking_incidents.sql`
- [x] Session revocation: a password reset or ban ends every other session (`lib/auth/sessionFingerprint.ts`)
- [x] Apply `supabase/migrations/043_booking_calls.sql`
- [x] Apply `supabase/migrations/041_ban_appeals.sql`, `042_identity_verification_form.sql` and `044_deleted_accounts.sql`
- [x] Apply `supabase/migrations/045_phone_unique_per_role.sql` and `046_identity_verification_link.sql`
- [x] Apply `supabase/migrations/040_account_suspension.sql`, `040_agreement_signatures.sql`, `042_bans_and_background_check_appeals.sql` and `047_single_screening_link.sql` (042_bans was missed at first; without `profiles.banned_at` every session check fails and no one can stay logged in)
- [x] Apply `supabase/migrations/048_tidypro_unit_number.sql` (cleaner unit number)
- [x] Apply `supabase/migrations/049_admin_user_notes.sql` (admin notes on /admin/users)
- [x] Apply `supabase/migrations/050_marketing_email_opt_in.sql` (marketing email opt-in at signup)
- [x] Apply `supabase/migrations/051_onboarding_reminders.sql` (3- and 7-day onboarding reminder emails; also schedules the daily job)
- [x] Apply `supabase/migrations/052_auth_identities.sql` (Google sign-in identities)
- [x] Apply `supabase/migrations/053_onboarding_complete_notified.sql` (admin email when a cleaner finishes onboarding; until it's applied the email silently doesn't send)
- [x] Apply `supabase/migrations/054_profile_city_state.sql` (city/state on profiles for the /admin/users filters). Signup writes these columns and fails without them. Backfill users who signed up before the deploy: `node --env-file=.env.local scripts/backfill-profile-city-state.mjs` (dry run), then again with `--write`. Re-run it once after deploying to catch signups made on the old code. ZIP → city data is from [GeoNames](https://www.geonames.org) (CC BY 4.0); rebuild with `scripts/build-zip-cities.mjs`
- [x] Apply `supabase/migrations/056_tidypro_time_off.sql` (Tidy Pro time-off dates). Search, the booking calendar, and checkout read `time_off` and fail without it
- [x] Apply `supabase/migrations/057_acceptance_rate.sql` (acceptance rate view + low-rate email flag). The Tidy Pro dashboard and /admin pages fail without it
- [x] Apply `supabase/migrations/058_admin_favorite_tidy_pros.sql` (admin favorites on /admin/users). Starring and the Favorites filter fail without it
- [x] Apply `supabase/migrations/059_customer_task_photos.sql` (private `customer-task-photos` bucket) and `061_tidypro_services.sql` (`tidypro_profiles.services_provided`)
- [x] Apply `supabase/migrations/060_task_photo_retention.sql` (`bookings.ended_at` / `task_photos_removed_at`, trigger, and the hourly photo-retention cron job)
- [x] Apply `supabase/migrations/062_initial_booking_groups.sql` (`booking_request_groups.primary_booking_id`)
- [x] Apply `supabase/migrations/063_customer_pets.sql` (customer pets + private `customer-pet-photos` bucket). Booking pages, Profile → Pets, and booking checkout read `customer_pets` / `profiles.has_no_pets` and fail without it.
- [x] Apply `supabase/migrations/065_customer_pet_notes_optional.sql` (pet notes optional). Until it's applied, saving a pet without notes fails
- [ ] **After deploying the pets code**, apply `supabase/migrations/066_drop_old_pets_text.sql` (drops the old free-text `profiles.pets` and `booking_drafts.pets`). Applying it before the deploy breaks checkout on the old code
- [x] Apply `supabase/migrations/067_unmet_booking_searches.sql` (saved searches nobody matched)
- [x] Apply `supabase/migrations/068_booking_schedule_ranges.sql` (date ranges and time windows on drafts and saved searches)
- [x] Apply `supabase/migrations/069_recurring_bookings.sql` (recurring bookings; hourly `tydio-recurring-bookings` job)
- [x] Apply `supabase/migrations/070_split_general_cleaning.sql` (General cleaning → Standard + Deep cleaning)
- [x] Apply `supabase/migrations/064_entry_instructions.sql` (`user_addresses` / `booking_drafts.entry_instructions`). Saving an address and loading Manage Addresses fail without it
- [x] Apply `supabase/migrations/071_tidypro_portfolio.sql` (before photos, photo locations, `tidypro_portfolio_items`, public `portfolio-photos` bucket; `booking_tasks` locked to the service role)
- [x] Apply `supabase/migrations/072_no_access_reported_at.sql` (`bookings.no_access_reported_at`). "Unable to access location" fails without it
- [x] Apply `supabase/migrations/073_cancellation_reason.sql` (`bookings.cancellation_reason` / `cancellation_note`). Every customer and Tidy Pro cancel fails without it
- [x] Apply `supabase/migrations/073_no_access_photo.sql` (`bookings.no_access_photo_url` / `no_access_photo_latitude` / `no_access_photo_longitude`). Canceling for no access fails without it
- [x] Apply `supabase/migrations/074_admin_review.sql` (`bookings.cancellation_resolved_at` / `cancellation_admin_note` for /admin/cancellations)
- [x] Apply `supabase/migrations/075_booking_upcharges.sql` (`booking_upcharges`, `bookings.suspended_for_upcharge_at`). Booking pages, Tidy Pro progress buttons, cancellations and payouts all fail without it
- [x] Apply `supabase/migrations/076_portfolio_uploads.sql` (`tidypro_portfolio_items.before_photo_path` nullable). Work photo uploads without a before photo fail without it
- [x] Apply `supabase/migrations/077_recurring_visit_payments.sql` (`recurring_bookings.tidy_pro_accepted_at`; `bookings.amount_due`, `payment_due_at`, `payment_attempted_at`, `payment_failed_at`, `payment_error`, `suspended_for_payment_at`, `auto_accepted`; `incident_refund_level` allows `minus_fee`; acceptance-rate view skips auto-accepted visits). Recurring bookings, booking pages, the Tidy Pro thread and no-show reports fail without it
- [x] Apply `supabase/migrations/078_booking_task_additions.sql` (`booking_task_additions`). Customers adding tasks to an accepted booking fails without it
- [x] Apply `supabase/migrations/079_tip_seen_by_pro.sql` (`bookings.tip_seen_by_pro_at`). Saving a tip fails without it (the customer is charged but the tip is not recorded)
- [x] Apply `supabase/migrations/081_pricing_quotes.sql` (`pricing_quotes` table and the 15-minute `tydio-abandoned-quotes` cron job). Abandoned-cart tracking and the admin Abandoned Carts page fail without it
- [x] Apply `supabase/migrations/081_incident_cleaner_asked_cancel.sql` (widens `bookings.incident_type`). A customer canceling with "The cleaner asked me to cancel" fails without it
- [x] Apply `supabase/migrations/082_customer_arrival_check.sql` (`bookings.customer_arrival_check_sent_at`). Rescheduling a booking (admin edits, recurring visits) and the customer arrival check fail without it
- [x] Apply `supabase/migrations/083_customer_sms_phone.sql` (`profiles.sms_phone`). The customer dashboard, Notifications page, admin Users and Bookings tabs, and customer texts fail without it
- [x] Apply `supabase/migrations/084_promo_codes.sql` (promo code discount columns, `promo_code_recipients`, `promo_code_failures`, `bookings.promo_code_id` / `promo_discount`). Booking checkout fails for every customer without it (the charge inserts `promo_code_id`), as do admin Promo Codes and applying a code
- [x] Apply `supabase/migrations/087_booking_quote_requests.sql` (`booking_quote_requests` table: the Tidy Pro quote fallback when OpenAI is down). Without it, "Send for a quote" fails and the task-photo-retention cron stops before deleting anything
- [x] Apply `supabase/migrations/088_booking_declines.sql` (`booking_declines` table). Declines still go through without it, but the reason isn't saved and admin Bookings shows an error in Declined requests
- [x] Apply `supabase/migrations/086_promo_uses_per_customer.sql` (`promo_codes.max_uses_per_customer`). Applying a promo code, checkout with a code, and admin Promo Codes fail without it
- [x] Apply `supabase/migrations/085_full_service_cleaning.sql` (`tidypro_full_service_rates`; `full_service` on `booking_drafts`, `bookings`, `recurring_bookings`; `booking_tasks.kind` / `service_price`). Tidy Pros can't save Standard & Deep Cleaning prices without it, and full-service bookings fail
- [x] Apply `supabase/migrations/089_cleaning_photos.sql` (`booking_cleaning_photos`). Tidy Pros can't add photos of a Standard / Deep Cleaning without it
- [x] Apply `supabase/migrations/091_user_archived_threads.sql` (`bookings.user_archived_at`). The customer Messages page errors without it
- [x] Apply `supabase/migrations/094_entire_home_task_photos.sql` (`booking_task_photos` table). Tidy Pros can't add photos to Entire home tasks without it
- [x] Apply `supabase/migrations/093_admin_tidy_pro_notes.sql` (`admin_tidy_pro_notes` table). The admin Tidy Pros page shows "Couldn't load notes" without it
- [x] Apply `supabase/migrations/080_recurring_skipped_dates.sql` (`recurring_bookings.skipped_dates`). The Bookings tab, Jobs tab and the recurring-visit job fail without it
- [x] Apply `supabase/migrations/090_payout_hold.sql` (`bookings.payout_adjusted_at`, `stripe_transfer_reversal_id`). Completing a booking, Tidy Pro payouts and admin refunds fail without it
- [x] Apply `supabase/migrations/096_manual_payout_hold.sql` (`bookings.payout_held_at`, `payout_hold_note`). Completing a booking, Tidy Pro payouts and the admin Bookings page fail without it
- [x] Apply `supabase/migrations/092_user_blocks.sql` (`user_blocks` table). Blocking from the report sheet fails without it
- [x] Apply `supabase/migrations/095_customer_bio_preferences.sql` (`profiles.bio`, `cleaning_preferences`). Customer Profile → Edit and the customer profile Tidy Pros see fail without it
- [x] Apply `supabase/migrations/098_portfolio_pair_sources.sql` (`tidypro_portfolio_items.source_key`). Adding before/after pairs to a Tidy Pro's profile fails without it
- [x] Apply `supabase/migrations/099_replacement_chain.sql` (`booking_request_groups.chain`, `bookings.charged_price`, `booking_upcharges.replacement_difference`). Placing any booking fails without it
- [x] Apply `supabase/migrations/100_travel_radius_25.sql` (raises the `travel_radius_miles` check to 1–25). Tidy Pros saving a travel distance over 20 miles fail without it
- [x] Apply `supabase/migrations/101_pricing_quote_details.sql` (`pricing_quotes.details`: the full booking on each abandoned cart). Without it no new abandoned carts are recorded
- [x] Apply `supabase/migrations/102_message_photos.sql` (`booking_messages.photo_path` and the private `message-photos` bucket: photos in messages). Both message thread pages fail without it
- [x] Apply `supabase/migrations/103_flexible_recurrence.sql` (CHECKs on `booking_drafts.recurrence_frequency` and `recurring_bookings.frequency` accept the new `w<N>:<days>` / `d<N>` rules). Saving a flexible recurring booking fails without it
- [x] Apply `supabase/migrations/104_legal_acceptances.sql` (`legal_acceptances`: log of Terms & Privacy acceptances with version, IP and browser, backfilled from `profiles`). The admin Terms Acceptances page errors without it; signups still work but aren't logged
- [x] Apply `supabase/migrations/105_legal_acceptance_methods.sql` (`legal_acceptances.method` also allows `reaccept` and `pro_onboarding`: accepting Version 1.0 on `/legal/accept` and at Tidy Pro onboarding). Without it nobody can get past the re-accept page
- [x] Apply `supabase/migrations/106_booking_recovery.sql` (`booking_recovery_sequences` and `booking_recovery_messages`: abandoned booking reminders, plus the `tydio-booking-recovery` cron every 5 minutes). Applied and verified 2026-12-01. The admin Abandoned Carts page shows an error in its reminders section without it
- [x] Apply `supabase/migrations/107_onboarding_text_reminders.sql` (`tidypro_profiles.onboarding_text_sent_at`, `onboarding_final_text_sent_at`: onboarding reminder texts, sent once each). Applied and verified 2026-12-03. The daily onboarding reminders fail entirely without it
- [x] Apply `supabase/migrations/108_recovery_email_opens.sql` (`booking_recovery_messages.brevo_message_id`, `first_opened_at`: who opened each abandoned booking reminder email, synced from Brevo). Applied and verified 2026-12-03. Without it the booking recovery cron and the admin Abandoned Carts reminders section fail
- [x] Apply `supabase/migrations/110_promo_code_delete.sql` (`promo_codes.deleted_at`, and the unique code-name index now skips deleted codes: deleting promo codes on /admin/promo-codes and reusing their names). Applied and verified 2026-12-04. Without it, applying any promo code at checkout fails and the admin Promo codes page errors
- [x] Apply `supabase/migrations/111_admin_review_reminders.sql` (`admin_review_reminders`: the admin Abandoned Carts "Message versions" card turns red 30 days after the last "Mark reviewed"). Without it the card never turns red and has no Mark reviewed button; nothing else breaks. Applied and verified 2026-12-04.
- [x] Apply `supabase/migrations/109_repeat_viewer_alerts.sql` (`pricing_quotes.repeat_viewer_notified_at`: emails the admin once when a customer has viewed an abandoned cart more than 3 times, suggesting a 15% discount). Without it the abandoned-quotes cron fails after marking carts abandoned. Applied and verified 2026-12-04.
- [x] Apply `supabase/migrations/112_request_response_windows.sql` (`bookings.response_reminder_sent_at`, `response_final_reminder_sent_at`, `response_window_started_at`; `customer_text_queue`; the `tydio-request-response-windows` cron every minute: booking requests expire when the Tidy Pro doesn't answer in time, and replacement texts wait out quiet hours). Apply BEFORE deploying: the Tidy Pro and customer message threads select the new columns and fail without them. Apply it shortly before the deploy: requests already waiting get their full time counted from when it's applied. Applied and verified 2026-12-10.
- [x] Apply `supabase/migrations/113_unanswered_request_reports.sql` (a unique index so each expired, unanswered request files only one `request_unanswered` report: the first warns the Tidy Pro, a second in a row emails the admin to decide on a ban). Without it everything works, but two expiry jobs racing on the same request could file it twice. Applied and verified 2026-12-15.
- [x] Apply `supabase/migrations/114_scheduled_promo_sends.sql` (`promo_code_scheduled_sends` and the `tydio-promo-sends` cron every minute: promo code emails scheduled for a date and time on /admin/promo-codes). Without it the admin Promo codes page fails to load its scheduled emails and scheduling errors. Applied and verified 2026-12-15.
- [x] Apply `supabase/migrations/115_scheduled_admin_pushes.sql` (`admin_push_scheduled_sends` and the `tydio-push-sends` cron every minute: push notifications scheduled for a date and time on /admin/push-notifications). Without it the admin Push Notifications page shows no scheduled list and scheduling errors; sending now still works. Applied and verified 2026-12-15.
- [x] Apply `supabase/migrations/117_direct_messages.sql` (`direct_threads` and `direct_messages`, RLS on with no policies: customers messaging a Tidy Pro from their profile with no booking). Without it both Messages pages fail to load. Applied and verified 2026-12-17.
- [x] Apply `supabase/migrations/118_home_access_instructions.sql` (`entry_methods`, `entry_method_details` and `occupancy` on drafts, bookings, recurring series and quote requests; methods and details on saved addresses: the Home Access Instructions section of the booking review step). Without it the review page, Manage Addresses and Tidy Pro booking pages fail to load. Applied and verified 2026-12-17.
- [x] Apply `supabase/migrations/116_response_stats.sql` (`bookings.responded_at`, backfilled from decline reasons and suggested times, and the `tidypro_response_stats` view: Tidy Pros' average response time and response rate on profiles and in admin, and the search order). Without it Tidy Pro profiles fail to load and accepting, declining or suggesting a time can't record its timing (search still works, nearest first). Applied and verified 2026-12-15.
- [x] Apply `supabase/migrations/117_backfill_accept_times.sql` (fills in bookings.responded_at for the 3 accepts made before 116 — Charonda, LaShauna, Kennedi (Test) — from the customer's "Booking confirmed" email/text times, so they count in the average response time). Data only. Applied and verified 2026-12-17.
- [x] Apply `supabase/migrations/119_insurance_step_skipped.sql` (`tidypro_profiles.insurance_step_skipped_at`: skipping the optional insurance item on the Tidy Pro dashboard's onboarding card). Without it the Tidy Pro dashboard fails to load. Applied and verified 2026-12-28.
- [x] Apply `supabase/migrations/120_onboarding_complete_seen.sql` (`tidypro_profiles.onboarding_complete_seen_at`: the dashboard onboarding card shows 100% once when a Tidy Pro finishes, then hides; Tidy Pros who already finished are marked as seen). Without it the Tidy Pro dashboard fails to load. Applied and verified 2026-12-28 (5 of 5 already-finished Tidy Pros marked as seen).
- [x] Apply `supabase/migrations/121_push_device_shared_by_accounts.sql` (`push_subscriptions` unique per device and account instead of per device: customer and Tidy Pro accounts on one phone both get push). Applied and verified 2027-01-01.
- [x] Apply `supabase/migrations/122_push_missed_people.sql` (`admin_push_scheduled_sends.missed`: who a scheduled push did not reach and why). Without it the scheduled list on /admin/push-notifications is empty and scheduled pushes are not marked as sent. Applied and verified 2027-01-01.
- [ ] Masked calling: in the Twilio console, make sure `TWILIO_PHONE_NUMBER` has Voice enabled and set its **Voice → A call comes in** webhook to `https://<domain>/api/webhooks/twilio/voice` (HTTP POST). Calls need `NEXT_PUBLIC_SITE_URL` set, since Twilio calls back on it and signs requests with it

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

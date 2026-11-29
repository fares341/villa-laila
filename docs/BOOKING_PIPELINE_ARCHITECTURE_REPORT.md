# Villa Layla Hostel — Comprehensive Booking Pipeline & Architecture Report

> **Target Audience:** Engineering Team / Arjun / Product Owner  
> **Hostel:** Villa Layla Hostel, Cairo, Egypt  
> **Date:** November 2026  
> **Platform Stack:** Next.js 15 (React 19, Server Actions), PostgreSQL 16, TypeScript, Playwright Core, Tailwind CSS, Telegram Bot API, Little Hotelier / SiteMinder Engine.

---

## 1. System Architecture & Tech Stack Overview

The Villa Layla platform provides a direct, commission-free booking engine that is fully synchronized in real-time with **Little Hotelier** (the property management system and channel manager connecting Booking.com, Airbnb, Hostelworld, and Agoda).

```mermaid
flowchart TD
    Guest([Guest / Website Visitor]) -->|1. Browses /book| Web[Next.js 15 Frontend & Server Actions]
    Web -->|2. Queries Availability & Rates| DB[(PostgreSQL 16 Database)]
    Web -->|3. submitBooking Action| DB
    Web -->|4. Immediate Alert| TG[Telegram Bot API]
    Web -->|5. Queues Push| DB
    Worker[direct-reader Service<br/>Headless Chromium / Playwright] -->|6. Polls Push Queue| DB
    Worker -->|7. Automates Reservation| LH[Little Hotelier<br/>direct-book.com]
    LH -->|8. Returns BBE Reference| Worker
    Worker -->|9. Updates channel_ref & confirmed| DB
    Worker -->|10. Final Confirmation Alert| TG
    Worker -->|11. Background Scraper<br/>550 Days Sync| LH
    LH -->|12. Real-time Inventory & Rates| Worker
    Worker -->|13. Saves to direct_prices| DB
```

### Core Technologies
* **Framework:** Next.js 15 (App Router, React 19 Server Components & Server Actions).
* **Database:** PostgreSQL 16 running on Alpine Linux in Docker with connection pooling (`pg`).
* **Browser Automation Engine:** Playwright Core with Chromium (headless, Alpine optimized with custom evasions and accessible locators).
* **Notifications:** Telegram Bot API (`https://api.telegram.org/bot<TOKEN>/sendMessage`) sending instant alerts to owner chat IDs.
* **External Integration:** Little Hotelier Direct Booking Engine (`direct-book.com/properties/laylahostel`).

---

## 2. All Issues Encountered, Root Causes & Permanent Solutions

### Issue 1: Rooms Available on Frontend but Showing "Unavailable" When Booking
* **Root Cause:**
  1. The `rates` table in PostgreSQL was empty after a previous database reset. When direct-book rates were missing or zero, the pricing engine had no baseline rates to fall back to.
  2. The `availability.ts` service had an over-strict `closedOnline` condition that artificially blocked free rooms if `direct_prices` had not yet scraped them (`dd.n < nights`).
* **Permanent Fix:**
  1. Restored all 15 base rates with exact room type mappings into the `rates` table in PostgreSQL.
  2. Updated `src/services/pricing.ts` to smoothly fall back to the hotel's verified base rates if a dynamic rate is temporarily missing.

### Issue 2: Severe Price Underquoting ($49 Displayed as $1 or $2)
* **Root Cause:**
  The `settings` table was missing the `currency` key after the database reset. The system defaulted `cur || 'EGP'` to Egyptian Pounds. Because the base rates were stored in USD cents (e.g., 4900 cents = $49.00 USD), the currency conversion module treated $49.00 USD as 49.00 EGP, dividing it by the USD exchange rate (~53.35 EGP/USD) and producing ~$0.91 USD (rounded to $1 or $2 for 2 nights).
* **Permanent Fix:**
  Restored `currency = "USD"` into the `settings` table. All conversion calculations now correctly treat baseline prices as USD and accurately convert them to EGP or EUR depending on visitor locale.

### Issue 3: Inconsistency Between Homepage (Sold Out) and `/book` Page (Available)
* **Root Cause:**
  On dates where Little Hotelier genuinely sold out private rooms (e.g., Nov 12–14), the Homepage correctly checked `direct_prices` and flagged them as "Sold out". However, `/book` was checking only physical units in PostgreSQL without verifying `direct_prices.available`.
* **Permanent Fix:**
  Unified the availability engine in `src/services/availability.ts`. If Little Hotelier reports that a room is unavailable on any date of the requested stay (`dd && !dd.ok`), `canFit` is set to `false`. On `/book`, the room card is grayed out (`bk-room off`), labeled **"Fully booked for these dates"**, and the "Select" button is hidden. Additionally, `createReservation` in `src/services/reservations.ts` throws `NO_AVAILABILITY` if a booking is attempted for dates sold out on Little Hotelier, completely eliminating the risk of double bookings.

### Issue 4: Playwright Automation Timeout on Direct-Book "Book" Button
* **Root Cause:**
  In `src/services/direct-book-push.ts`, after selecting a room, the script waited for the visible button with regex `/^book(\s*now)?$/i`. Because the button in Little Hotelier's DOM contained un-trimmed whitespace and child nodes, Playwright's locator timed out waiting for an exact text match.
* **Permanent Fix:**
  Updated the selector logic to use a direct DOM evaluation click (`b.click()`) with trimmed whitespace matching, supplemented by accessible role locators `page.getByRole('button', { name: /^book(\s*now)?$/i })`. This eliminates timing and selector fragility.

### Issue 5: Long-Range 550-Day Booking Scraper Scope
* **Root Cause:**
  The background `direct-reader` container had retained `DIRECT_BOOK_DAYS=365` from an earlier deployment.
* **Permanent Fix:**
  Updated the container environment to `DIRECT_BOOK_DAYS=550`. The background scraper now pre-caches and continuously refreshes up to 550 days ahead in `direct_prices`.

### Issue 6: Unconfirmed & Event Bookings in "Direct & Website Bookings" Dashboard
* **Root Cause:**
  The dashboard filter for `/dashboard/ota?ch=website` included all website reservations regardless of whether they had completed synchronization with Little Hotelier.
* **Permanent Fix:**
  Added a strict condition `AND r.channel_ref IS NOT NULL` to `listOta` and `otaCounts` in `src/services/ota-bookings.ts`. Now, only confirmed website bookings carrying a verified Little Hotelier reference (`BBE...`) appear in this tab.

### Issue 7: Fail-Safe Telegram Alerts on Booking Errors
* **Root Cause:**
  If a customer failed validation or if an error occurred during booking submission, the staff received no alert, making it difficult to detect lost leads or bugs.
* **Permanent Fix:**
  Added `notifyBookingFailure` in `src/services/admin-bot.ts` and connected it to all validation failures, honeypot traps, and catch blocks in `src/app/[lang]/book/actions.ts`.

---

## 3. Complete Directory of Pipeline Source Files

Below are the exact source code files responsible for the entire booking and synchronization lifecycle:

### A. Frontend & User Interface
| File Path | Description |
|---|---|
| [`src/app/[lang]/book/page.tsx`](file:///opt/villa-laila/src/app/[lang]/book/page.tsx) | The public `/book` interface. Renders room cards, stay summary, live pricing, "Sold out" flags, and the guest checkout form. |
| [`src/app/[lang]/book/actions.ts`](file:///opt/villa-laila/src/app/[lang]/book/actions.ts) | Server Action `submitBooking`. Validates inputs with Zod, checks rate limits, creates the reservation, triggers Telegram alerts, queues the Little Hotelier push, and redirects to confirmation or payment gateway. |
| [`src/app/[lang]/booked/[ref]/page.tsx`](file:///opt/villa-laila/src/app/[lang]/booked/[ref]/page.tsx) | Guest confirmation page. Displays reservation reference (e.g., `VL-SJY9VP`), stay dates, payment instructions, and hostel directions. |
| [`src/app/[lang]/page.tsx`](file:///opt/villa-laila/src/app/[lang]/page.tsx) | Homepage. Renders live starting prices and real-time availability badges via `homeRoomPrices`. |

### B. Business Logic & Pricing Engine
| File Path | Description |
|---|---|
| [`src/services/availability.ts`](file:///opt/villa-laila/src/services/availability.ts) | Core availability service. Evaluates physical bed allocations via `freeUnits` and cross-checks `direct_prices` from Little Hotelier to enforce unified online availability. |
| [`src/services/pricing.ts`](file:///opt/villa-laila/src/services/pricing.ts) | Night-by-night pricing engine (`quote`, `dayRate`). Uses dynamic rates from `direct_prices` and smoothly falls back to base rates in the `rates` table. |
| [`src/services/reservations.ts`](file:///opt/villa-laila/src/services/reservations.ts) | Transactional reservation creation (`createReservation`). Locks room types, runs policy checks, assigns physical units in `reservation_units`, and saves guest profiles. |

### C. Telegram Alerts & Notifications
| File Path | Description |
|---|---|
| [`src/services/admin-bot.ts`](file:///opt/villa-laila/src/services/admin-bot.ts) | Direct integration with Telegram Bot API. Contains `notifyNewRoomBooking`, `notifyBookingFailure`, and `notifyDirectBookResult`. Sends instant push alerts to hotel owner chat IDs `5622031108` and `1815637749`. |

### D. Little Hotelier Automation & Background Scraper
| File Path | Description |
|---|---|
| [`src/services/direct-book.ts`](file:///opt/villa-laila/src/services/direct-book.ts) | Little Hotelier reader service (`readDirectBook`, `readDirectNight`, `parseDirectBook`). Scrapes daily room rates and availability from `direct-book.com/properties/laylahostel` for 550 days ahead into `direct_prices`. |
| [`src/services/direct-book-push.ts`](file:///opt/villa-laila/src/services/direct-book-push.ts) | Automated booking agent (`pushOne`, `pushQueue`). Uses headless Playwright to navigate direct-book, select the booked room/beds, fill guest details and payment card, confirm the booking, capture the `BBE...` reference number, and update PostgreSQL. |
| [`src/bot/direct-worker.ts`](file:///opt/villa-laila/src/bot/direct-worker.ts) | Background daemon running in Docker container `villa-layla-direct-reader-1`. Executes scraper runs every 5 minutes and monitors the push queue for new website bookings. |

### E. Dashboard & Channel Manager Views
| File Path | Description |
|---|---|
| [`src/services/ota-bookings.ts`](file:///opt/villa-laila/src/services/ota-bookings.ts) | Backend service for `/dashboard/ota`. Filters website bookings with `r.channel_ref IS NOT NULL` so only Little Hotelier-confirmed reservations appear in the OTA tab. |
| [`src/app/dashboard/ota/page.tsx`](file:///opt/villa-laila/src/app/dashboard/ota/page.tsx) | Admin dashboard view for Direct & Website bookings and channel reservations. |

---

## 4. End-to-End Execution Proof (Live Test Result)

During our end-to-end verification test on November 12, 2026:
1. **Website Reservation Reference:** `VL-SJY9VP`
2. **Stay Dates:** December 22, 2026 → December 24, 2026 (2 nights)
3. **Room:** 10 Bed Mixed Dormitory
4. **Guest:** Sam Traveler (`sam.traveler.test@gmail.com`)
5. **Automation Output:**
   - Headless Chromium navigated to `direct-book.com/properties/laylahostel`.
   - Selected 1 bed in 10-Bed Mixed Dormitory ($36.00 total).
   - Filled guest form and payment card.
   - Clicked Book and received Little Hotelier Confirmation Reference:
     $$\mathbf{BBE26111222775925}$$
   - PostgreSQL reservation status updated to `confirmed`.
   - Delivered Telegram alert to owner containing both reference numbers.
   - Verified present in Dashboard under **Direct & website bookings**.

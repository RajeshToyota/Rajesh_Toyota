# 04 — CTDMS sync centre

**Users:** Head Customer Relations and back office (OH and above), stock team.
**Goal:** our CRM and Toyota's CTDMS agree, every day, on enquiries, bookings (orders) and which car
is blocked for which order — with a short, clear to-do list for whatever a human must type into CTDMS.

## How it works today

All inputs are files exported from CTDMS and uploaded in the browser (parsed client-side):

1. **Enquiry Survey Report** (daily .xls; header row found by "ENQUIRY NUMBER") on **CTDMS Sync**
   (`/crm-sync`). Rows matched on mobile to our open enquiries:
   - *Matched* → CTDMS number written on our enquiry, status Verified.
   - *In our CRM, not in CTDMS* → "To enter in Toyota CRM" queue: shows the fields to type into
     CTDMS; **Done** button (optional CTDMS no.); next day's upload verifies it or flags Mismatch.
   - *In CTDMS, not in our CRM* → "Missing in our CRM" queue: one click (or bulk) creates the enquiry;
     consultant resolved from the CTDMS sales-officer name.
2. **PO Order Listing** (bookings): our bookings without a CTDMS order no. → "To book in CTDMS" queue
   with Done (order no. required).
3. **CTDMS Enquiry Queue** (`/reception/ctdms-queue`): each walk-in that became an enquiry waits for its
   CTDMS enquiry number (typed or auto-matched); closure requests with reasons (not interested, bought
   elsewhere, price, unreachable, duplicate, other).
4. **Stock Statement** (Transit / Physical PDFs) on **Import Stock** (`/stock/import`): upsert cars on
   VIN; unmapped suffix / colour codes go to a "Fix mapping" list.
5. **CTDMS To-do** (`/stock/ctdms`): after each allot / swap / release in our CRM a "Block / Unblock in
   CTDMS" task with Done; after each stock upload a **Mismatch** list (blocked in CTDMS but free with us,
   blocked for another order); CTDMS colour names still to map.
- Pipeline home warns when today's report isn't uploaded.

## Problems

- Five screens across three menu groups for one daily routine.
- Hard to see "am I done for today?"
- Upload results (matched / new / mismatched counts) disappear after the upload.

## What to design

1. **CTDMS centre** with a daily checklist header: ☐ Enquiry report uploaded today · ☐ Order listing ·
   ☐ Stock statement (transit) · ☐ Stock statement (physical) — each with last upload time, by whom,
   and the result counts.
2. **Upload flow**: drop file → preview (rows found, matched, new, problems) → confirm → result summary
   with links into the queues it filled.
3. **"Type into CTDMS" queue** — one combined list of everything a human must do in CTDMS (enter
   enquiry, enter booking, block car, unblock car, enter enquiry number), grouped by type, each row with
   the exact values to copy (copy buttons) and Done; bulk Done.
4. **"Fix in our CRM" queue** — CTDMS enquiries missing here (bulk create), mismatches, unmapped codes.
5. History: past uploads with their counts, downloadable.

## Rules

- Back-office line: Head Customer Relations (rank 3) and above.
- Order numbers repeat per dealer code, so matching is within the car's own branch.
- Only Booked / Accepted CTDMS orders are imported as open bookings.

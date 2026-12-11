# 03 — Enquiry follow-up, test drives and tasks

**Users:** Sales Consultant (mostly on the phone), Team Leader, Head Customer Relations.
**Goal:** no open enquiry is forgotten; every customer is called on Day 1, Day 4 and Day 7; hot
enquiries get a test drive and a quote.

## How it works today

- **Enquiries** (`/enquiries`): list filtered by branch, consultant, stage (open / quoted / booked /
  lost — lost needs a reason), CTDMS sync status (Not yet in CTDMS / Entered unverified / Verified /
  Missing in CTDMS). Row actions: reassign (TL+), mark lost, open. ~960 enquiries live.
- **CRM Follow-ups** (`/followups`): cadence — every open enquiry is followed up on **Day 1, Day 4 and
  Day 7** after the enquiry date. The Nth contact logged fills the Nth slot; each slot shows ✓ + date,
  or its due date (red when missed, bold when today). Logging a call: outcome, temperature, remark,
  next date (defaults to the next cadence day 11:00, or tomorrow after Day 7).
- **Tasks** (`/tasks`): to-dos for me and my team (open / done / cancelled), due date.
- **Test Drives** (`/test-drives`): the demo fleet per branch, the day's drives per car, licence check,
  status scheduled → out → completed / cancelled / no-show, start/end km, customer feedback.
- Reports elsewhere: Follow-up Compliance, Walk-in Conversion (brief 14).
- Mobile: My Enquiries, My Follow-ups, Tasks, Test Drives exist as separate list screens.

## Problems

- Enquiry list, follow-up list, tasks and test drives are four screens about the same customer.
- No single "customer card" showing the whole conversation history.
- The consultant's day isn't planned in one place.

## What to design

1. **"My day" list** (phone-first, also web): calls due now / overdue / later today, test drives today,
   tasks — one list, sorted by time, swipe or one-tap actions: Call (tel:), WhatsApp, Log outcome,
   Reschedule, Mark lost.
2. **Enquiry page** (one page per enquiry): customer header (name, mobile, branch, consultant,
   temperature, age), a horizontal **cadence strip** D1 · D4 · D7, a timeline of every touch
   (walk-in, calls, test drive, website price seen, quotes, CTDMS status), and the next-step buttons:
   Book test drive · Make quote · Mark lost.
3. **Log-call sheet**: outcome chips (Interested / Call back / Not reachable / Visited / Booked
   elsewhere / Not interested), temperature, remark, next date (smart default).
4. **Team board for TLs**: consultants × (due, overdue, done today, compliance %), unassigned
   enquiries, bulk reassign.
5. **Test-drive desk**: demo cars as columns, time as rows (calendar style); start drive (licence photo
   check, start km), end drive (end km, feedback).

## Rules

- Stage values: open, quoted, booked, lost (lost requires a reason; lost date is recorded).
- Visibility: SC own, TL team, OH branch, BH all.
- Temperature codes HOT / WRM / CLD (CTDMS's).

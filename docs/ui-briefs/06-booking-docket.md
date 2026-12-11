# 06 — Booking, Welcome Docket, booking documents and the Booking page (360)

**Users:** Sales Consultant (creates, on mobile), Relationship Manager (owns it until delivery),
back office. **Goal:** one Booking page that everyone uses, showing exactly where the booking is and
what's missing — instead of 10+ screens each showing a slice.

## How it works today

- **Create booking** (mobile): from a final quote ("Proceed to booking", re-priced) or directly.
  Order Booking Form: customer KYC (PAN, DOB, nominee, mother's maiden name), company purchase / GST,
  payment instrument, booking amount receipt, consent, customer + consultant **signatures**.
- **Welcome Docket** (mobile, PDF): registration & delivery details (father's/husband's name,
  registration address, hypothecation, insurance in-house or own, permanent/temporary, private /
  commercial, permit, special number, likely delivery date/time/place), accessories order form,
  document checklist with photo uploads, RTO acknowledgement, EW / T-Connect opt-ins, referral form.
  Branded PDF shared on WhatsApp. A complete docket is required before billing.
- **Booking Docs** (`/booking-docs`): every document a booking needs, in groups whose rules follow the
  deal: PAN + any 2 address proofs; GST for company purchase; exchange RC + insurance; finance file by
  occupation (own finance = DO only); BH registration set; scheme proofs (corporate, loyalty, scrappage,
  MSME); RTO forms once invoiced (Form 20/21/22, CNG form, Form 60…). Each doc pending / approved /
  rejected (reason). Staff uploads with the right are auto-approved.
- **Booking file** (`/reports/bookings/:id`) tabs: Docket · Payments · Insurance & RTO · Delivery ·
  Hold / Cancel.
- **RM Console** (`/rm`): bookings by bucket (awaiting docs, finance pending, allotted, billing, PDI,
  delivery due), assign RM; **Booking 360** (`/rm/booking/:id`): notes, tasks, customer requests.
- Booking statuses in data: booked, allocated, ready_to_invoice, delivered, cancelled (+ hold as a
  side state). ~230 bookings live, most imported from CTDMS orders (no receipts in our CRM).

## Problems

- Booking 360, booking file, Booking Docs, Allotted, Ops Billing all show the same booking differently.
- No single "what's blocking this delivery" answer.

## What to design

1. **Booking page** (the one page): header (customer, car variant/colour, chassis if allotted, branch,
   consultant, RM, booking date, CTDMS order no., deal value, paid, outstanding) + a **journey stepper**:
   Booked → Docs → Finance → Car allotted → Billed → Accounts → Insurance → RTO → Accessories → PDI →
   Slot → Gate pass → Delivered, each step showing done / pending (who it's waiting on) / not needed.
   Tabs below: Overview (next actions) · Documents · Payments · Finance · Car · Delivery · Activity
   (notes, calls, customer requests, every status change).
2. **Documents tab**: required groups as a checklist with "2 of 2 address proofs ✓", upload (camera on
   mobile, multi-image → PDF), approve / reject with reason.
3. **RM board**: my bookings as cards in columns by journey stage, with days in stage and a red flag
   when stuck beyond its SLA.
4. **Mobile booking + docket wizard**: steps with progress, save-and-resume, signature pad, offline
   upload queue.

## Rules

- Allotted → sent for billing requires a complete Welcome Docket.
- Every status change writes a booking event (from, to, reason, who, when) — show them in Activity.

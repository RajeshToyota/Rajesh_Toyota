# 02 — Lead capture: reception, kiosk, website leads, new enquiry

**Users:** Receptionist, Sales Consultant, Team Leader. **Goal:** every person who walks in, calls, or
fills the website form becomes an enquiry assigned to a consultant within minutes, with no duplicates.

## How it works today

- **Reception** (`/reception`): the front desk logs each walk-in (name, mobile, model of interest,
  purpose) and hands it to a consultant; the consultant meets them and converts the visit into an
  enquiry (or records why not).
- **Reception Kiosk** (`/kiosk`): full-screen tablet flow the customer taps through:
  Welcome → mobile + name → *returning customer?* (visit count, last consultant, model pre-filled) →
  model → fuel → exchange car? → consultant (by branch) → finance needed? → which bank → **token**
  ("T" + 3 digits, per branch per day). Resets itself after showing the token. An exchange answer
  auto-creates a used-car evaluation request.
- **Website Leads** (`/website-leads`): requests from rajeshmotors.in (test drive, price, service,
  finance, exchange, contact, online booking). Shows the last on-road price the customer saw. Staff call,
  then mark new → contacted → converted / closed.
- **New Enquiry** (`/enquiries/new`, also on mobile): customer mobile (10 digits, de-duplicated —
  existing customer is reused), name, email, branch, assigned consultant (only TL and above may assign
  to someone else), purpose (new purchase / test drive / exchange / price / finance / other), model,
  fuel, optional variant + colour, **mode** (Walk-in, Dealer CAC Call-In/Out, TKM Digital, Dealer
  Digital, Cold Call, UIO Lead, Other) and **source** (Referral existing customer, Referral friends,
  Print ad, TKM aggregator, Dealer website, Mailers/SMS, Other) — wording copied from CTDMS on purpose,
  temperature HOT / WRM / CLD.
- Every new enquiry then waits in the **CTDMS Enquiry Queue** until its CTDMS enquiry number is entered
  (see brief 04).

## Problems

- Four separate entry points with different forms for the same thing (a person showing interest).
- Receptionist can't see if the consultant actually met the customer; no SLA timer.
- Website leads are not converted into enquiries in one click.

## What to design

1. **One "Leads inbox"** for the branch: walk-ins (with token and wait time), website leads, calls —
   each row with source badge, age, assigned consultant, and one action (Assign / Call / Convert to
   enquiry / Close with reason).
2. **Reception desk screen** for a receptionist on a desktop: today's visitors, who is waiting and
   for how long, which consultants are free, one-click hand-over; returning-customer warning.
3. **Kiosk** (tablet, customer-facing, big touch targets, English + simple Hindi labels optional): the
   step flow above, with a friendly token screen.
4. **Quick enquiry form** (≤ 30 seconds): mobile first → auto-fill if known (show past enquiries /
   bookings) → model → mode/source → assign. Everything else optional, editable later.
5. Duplicate handling: "This mobile already has an open enquiry with Ravi (Tonk Road, 3 days ago) —
   open it / log a new visit on it / create anyway (reason)".

## Rules

- Mobile number is the customer key (normalised to 10 digits).
- Only TL and above may assign to someone else; consultants create for themselves.
- Mode/source lists must stay CTDMS-compatible (the daily CTDMS sync matches on them).

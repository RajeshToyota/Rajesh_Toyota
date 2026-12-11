# 09 — Billing and the post-billing desks ("Ops Billing")

**Users:** Accounts, CRM billing clerk, Insurance Executive, RTO Executive, Accessories / VAS team,
Scheme claims, Scrap desk; OH approves reversals. **Goal:** once a car is allotted and sent for
billing, each desk sees only the cars waiting on it, does its step, and the car flows to PDI and delivery.

## How it works today

- **Stages per booking** (each: pending / done / not needed / blocked, with who and when):
  **Billing** (invoice no., date, amount, PDF; VIN forced to the allotted car) → **Accounts** (deal
  breakdown, receipts by mode, DO amount, exchange value, round-off; "how is the balance covered?") →
  **Insurance** (policy no.; rework self / add-ons; revised amount changes what's due) → **RTO** (type
  Normal / BH / Transfer, TR / permanent no., special number, receipt upload, RTO register
  reconciliation) → **Accessories** (per-item fitment checklist; reduce / add-ons; counter sales) →
  **Scheme** (claim proof per scheme line, MSME certificate) → **Scrap** (COD no., scrap date/price,
  certificate discount) → **PDI** → **Gate pass**.
- Screens: **Stage Status** board (`/ops-billing`: all cars × stage chips, tab per stage with counts),
  plus one screen per desk: CRM Billing (+ Invoice queue tab; CTDMS order-update tracker), Accounts,
  Insurance, RTO, Accessories, Schemes, Scrap, Payment Receipts (+ Clearance & dues tab).
- **Payment receipts**: receipt no. per branch per FY; modes cash / cheque / DD / UPI / NEFT / finance
  disbursement / exchange value / scrap value; clearance pending → cleared / bounced / cancelled;
  transfer between bookings; public QR verify page for a printed receipt. Outstanding = final deal
  amount − cleared receipts.
- **Reopen a stage**: request with reason → approval; reopening billing = invoice cancellation.

## Problems

- 10 menu entries named "Ops Billing: …". Desks don't know what's coming next to them.

## What to design

1. **Delivery pipeline board** (manager view): rows = cars sent for billing, columns = stages, cells =
   ✓ / – / waiting (days) / blocked; filters by branch and stage; click a row → Booking page.
2. **Desk view** (one template reused for every desk): "Waiting on me" (oldest first) and "Coming to me
   soon"; each row expands into the desk's small form (invoice fields, policy no., RTO no., fitment
   checklist, claim proofs…) with Done / Not needed.
3. **Receipts**: enter a receipt fast (booking search, mode, amount, instrument), clearance queue for
   Accounts with bulk clear / bounce, printable receipt with QR.
4. **Outstanding card** reused on Booking page and desks: deal value, received (cleared / pending),
   DO, exchange, outstanding — and what blocks the gate pass.
5. **Reopen request** flow with approval.

## Rules

- Gate pass only when every earlier stage is done or not needed (rule can be switched on per go-live).
- Nothing reopens after the car leaves the gate (except "revert delivered" with reason).

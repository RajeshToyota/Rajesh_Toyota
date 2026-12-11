# 13 — Yard, transfers and stock planning

**Users:** stock / yard team, OH, BH. **Goal:** know where every car physically is, move cars between
branches and dealers with approval, and order the right cars from TKM.

## How it works today

- **Yard & Location** (`/stock/yard`) tabs: Overview (cars per yard vs capacity, cars with no yard) ·
  Transit (dispatch details: TKM invoice, trailer, transporter, ETA; "receive into yard") · No location
  · Battery change (allotted unbilled cars ≥ 90 days since TKM invoice need TKM approval: pending →
  mail sent → approval received) · Job cards · Form 22 / CNG form per car · All moves (inward /
  relocate / outward / delivered, driver, paper check).
- **Stock Transfers** (`/stock/transfers`): between our branches, approved by the sending branch, owned
  by the new branch on arrival.
- **Dealer Transfers** (`/stock/dealer-transfers`): with other Toyota dealers. Outward leaves free stock
  on request; inward creates the car on receipt and allots it to the customer it was bought for.
  requested → approved → dispatched / received → CTDMS done.
- **Other Dealers** (`/stock/other-dealers`): upload other dealers' stock; see which waiting customers
  (VNA) it could serve, incl. other colour / nearby suffix.
- **Chassis Monitor** (`/stock/monitor`): ready-for-billing / billed counts, mismatches,
  ADD/DEDUCT counts.
- **Stock Planning** (`/stock/planning`) per variant + colour: weighted 90-day sales (0.5/0.3/0.2),
  VNA, free, open orders → ORDER NOW / MONITOR / COVERED, excess.

## What to design

1. **Yard map / list**: yards as cards with fill bars; car chips; move a car (scan VIN on phone).
2. **Transfers**: one list for branch and dealer transfers with a stepper per transfer and approval.
3. **Ordering assistant**: variant × colour table sorted by "order now", with the reasoning visible
   and an export for the TKM order.
4. **Exceptions inbox**: battery approvals due, Form 22 missing, cars without location, monitor
   mismatches.

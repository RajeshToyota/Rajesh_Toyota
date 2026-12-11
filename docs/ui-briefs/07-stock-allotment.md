# 07 — Stock and allotment

**Users:** stock / allotment team, Outlet Heads, Business Head; consultants look up free stock.
**Goal:** the right car goes to the right customer fairly (FIFO), old stock moves first, and everyone
can see who is next for which car.

## How it works today (~200 cars, ~50 allotments)

- Cars come from CTDMS stock statements (brief 04): VIN, engine no., variant (TKM suffix code), colour,
  source transit / physical, TKM invoice date, days since invoice (ageing → interest cost), yard,
  CTDMS block status / order no. Car status: available / allotted / billed.
- **Free Stock** (`/stock`): unallotted cars, one row per chassis, chips for model, fuel, yard/transit,
  oldest first.
- **Match & Allot** (`/stock/match`): system proposes FIFO allotments (free car ↔ un-allotted booking of
  the same variant + colour, by booking / CTDMS order date); user ticks and confirms; cross-colour only
  with an override reason; remaining demand listed.
- **Allotment Pool** (`/stock/pool`, can be switched on/off by BH; settings `/stock/pool/config`):
  one queue per variant + colour shared by all branches; pool size = base + increment × (free − 1);
  members FIFO by CTDMS order date; **first to complete wins the oldest car** (financed: DO received;
  cash: 70% cleared); OH can fast-track; self-healing when DO is rejected, cheque bounces, hold/cancel.
  Pool detail per variant + colour; Audit log.
- **Next in Line & Pairs** (`/stock/pool/next-in-line`): for variants with no free car, the next N
  customers; cross-match pairs (upgrade/downgrade to a paired variant with a ± adjustment); average join
  → car time; reverts.
- **Finance Queue** (`/stock/finance-queue`): pool members waiting — DO stage or cash % vs 70%, WhatsApp
  nudge, hold; "Not in pool" bookings to fast-track.
- **VNA Demand** (`/stock/vna`): customers deeper in the queue than there are cars; waiting 30/60+
  days; other free colours / nearby variants to offer; WhatsApp offer.
- **Allotted** (`/stock/allotted`): allotted, not yet sent for billing; change car / swap customer
  (the other customer then needs a car); send for billing.
- **Price Difference** (`/stock/price-diff`): a booking priced before a price rise can't win a car until
  the difference is collected (Accounts) or waived (OH). Rule currently switched off.
- **Stock Control** (`/stock/control`): ADD / DEDUCT ledger with reason (demo, damage, management hold,
  cancelled billing…) and end dates.
- **Car page** (`/stock/vehicle/:id`) and **Search Console** (`/search`): one box for VIN / engine /
  mobile / order no. / name, with the car's full timeline.

## Problems

- 11 screens for one decision: "which customer gets this car?"
- Pool logic is invisible — staff can't explain to a customer why someone else got the car.

## What to design

1. **Stock overview**: matrix of model → variant × colour with counts (free / allotted / in transit /
   waiting customers) and an ageing heat (0–30, 31–60, 61–90, 90+ days); click a cell → the queue.
2. **Variant + colour queue page** (the heart): left = cars (oldest first, yard/transit, age); right =
   customers in order with their readiness (DO / % paid / docs), badges (fast-tracked, on hold, price
   difference), and "why this order" explanation; actions: allot, swap, hold, fast-track, offer another
   colour (WhatsApp).
3. **Allotment inbox**: proposals to confirm (bulk), allotted cars waiting to be sent for billing,
   CTDMS block to-dos.
4. **Car page**: specs, status timeline (arrived, yard moves, allotted to, released, billed), and who
   could take it.
5. Consultant's view (mobile): free stock by model/colour, "my customers waiting and their position".

## Rules

- One active allotment per car; nothing is taken back once sent for billing.
- Held / cancelled bookings drop out; a resumed booking keeps its date.
- CTDMS-blocked cars stay out of the pool and go through Match & Allot.

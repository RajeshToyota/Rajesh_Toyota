# 05 — Quotation and discount approvals

**Users:** Sales Consultant (builds, mostly on mobile), Team Leader, Outlet Head, Business Head
(approve). **Goal:** a consultant prices a car in front of the customer in under 2 minutes, shares a
PDF / WhatsApp, and gets discount approval fast — today staff barely use quotes (2 in the database),
so this flow must become *easier than not using it*.

## How it works today

- **Staged quote** — 4 stages, each a saved version (snapshot, total, dealer margin):
  1. **Basic**: ex-showroom, TCS, RTO (road tax + registration), insurance (Advance / Premium /
     Premium 3+3 or insurer comparison — cheapest first, zero-dep + consumables always included),
     FASTag, accessories (by variant; "Top" picks and packs), extended warranty (T-Secure), TGLOSS /
     ceramic coating, VAS. Price list type: Private / Commercial / CSD. Registration: Normal / BH /
     Scrap / Transfer.
  2. **+ Company schemes**: pick eligible TKM scheme lines (consumer offer, exchange OR scrappage
     never together, one corporate and one loyalty per deal, TFS subvention only with Toyota finance,
     free-of-cost kits shown at value then given back as FOC) → **Team Leader approves**.
  3. **+ Dealer discount** (coupon, capped per variant by "Variant Coupon Cap"; pre-approved MR
     discount) → **Outlet Head approves** up to a threshold, **Business Head** above it; a margin below
     the floor always goes to the BH.
  4. **Final**: selections locked → "Proceed to booking".
- Extras: fleet quantity, preferred financier, exchange interest, source (mobile / web).
- **Quotes** (`/quotes`) tabs: In progress / Approve / Proceed / Bookings; **Quote detail**
  (`/quotes/:id`): price, stage, history, next step, bookings. Web **Quote builder** priced live by
  the database. PDF per stage; WhatsApp message.
- **Approvals** (`/reports/approvals`): pending approvals list with approve / reject.
- Mobile: New Quotation wizard, My Quotes, Pending Approvals.
- Locked once its car is invoiced (Admin only after).

## Problems

- 4 stages feel like bureaucracy; consultant must come back 3 times.
- Approver sees a list, not the deal (margin, customer, competitor offer).
- Price breakdown is long and hard to explain to a customer.

## What to design

1. **Quote builder (one screen)**: left = choices (model → variant → colour → interior, list type,
   registration, insurance option, accessories with search + "Top picks", warranty/coating, schemes as
   toggles with eligibility explanations, discount field); right = live **price card** (on-road total
   big, collapsible breakdown, "customer saves ₹X", margin visible only to managers). Approval needs
   shown inline: "This discount needs Outlet Head approval — Request now".
2. **Approval request card** (for TL / OH / BH, in their "My work" and as a push/WhatsApp link): customer,
   car, asked discount vs cap, margin after discount, schemes chosen, consultant's note → Approve /
   Reject (reason) / Counter (amount). Designed for a phone.
3. **Customer-facing quote** (PDF + WhatsApp + share link): clean, branded, the car in the chosen colour,
   on-road price, offers, EMI estimate, validity date.
4. **Quotes list**: by stage with "waiting on whom" and age; convert to booking.

## Rules

- Server re-prices; UI shows the server total and margin.
- Stage N+1 only after stage N approval is approved; final locks selections.
- Approval stages in data: `with_schemes`, `with_dealer_discount`; statuses pending / approved / rejected.

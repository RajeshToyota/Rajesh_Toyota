# 00 — Shared context (paste this first, in every Claude chat)

> Paste this whole file at the start of a new Claude conversation, then paste ONE process brief
> (01–17) after it. Each brief is written so Claude can design that process without seeing the code.

## The business

Rajesh Toyota is a Toyota car dealership group in Rajasthan, India, with 7 branches (in this order):
Tonk Road, Agra Road, Jhunjhunu, Dausa, Kotputli, Chomu, Shahpura (all "Rajesh Toyota – <name>").
Toyota (TKM) runs its own dealer system, **CTDMS**; staff must also keep CTDMS up to date, so our CRM
reconciles with it every day through file uploads (Excel / PDF reports exported from CTDMS).

Our CRM covers the whole life of a new-car sale, plus exchange cars, the back office and HR:

```
LEAD ─► ENQUIRY ─► FOLLOW-UP / TEST DRIVE ─► QUOTE (Basic → +Company schemes → +Dealer discount → Final)
                                                                                     │
   lost ◄──────────────────────────────────────────────────────────────────────────┤
                                                                                     ▼
BOOKING + Welcome Docket ─► FINANCE (if loan) ─► CAR ALLOTTED (chassis) ─► BILLING (invoice)
  ─► ACCOUNTS (money cleared) ─► INSURANCE ─► RTO ─► ACCESSORIES ─► SCHEME CLAIM ─► SCRAP
  ─► PDI (inspection) ─► DELIVERY SLOT ─► GATE PASS ─► DELIVERED
Side tracks after booking: ON HOLD (resumable) · CANCELLED (refund) · EXCHANGE of the customer's old car
```

## Who uses it (roles, highest first)

| Role | What they do day to day |
|---|---|
| Admin, Business Head (BH) | Everything; approve big discounts; set rules and masters |
| Outlet Head (OH) | Runs one branch; approves discounts up to a limit, cancellations, refunds |
| Head Customer Relations | CTDMS sync, reports, follow-up compliance |
| Team Leader (TL) | Leads a team of consultants; assigns enquiries; approves company-scheme quotes |
| Sales Consultant (SC / "CA") | Enquiries, follow-ups, test drives, quotes, bookings — mostly on the **mobile app** |
| Relationship Manager (RM) | Owns a customer from booking to delivery |
| Receptionist | Logs walk-ins, runs the tablet kiosk, assigns to a consultant |
| Accounts | Receipts, clearance, invoices, price difference |
| Finance Executive | Loan cases with banks (login → sanction → DO → disbursement) |
| Insurance Executive, RTO Executive | Policy and registration for each sold car |
| PDI Technician | Pre-delivery inspection checklist |
| Gate Security | Lets the car out with a gate pass |
| Used Car Evaluator | Inspects and values exchange cars |
| HR | Employees, logins, onboarding / offboarding, payroll |

Access is per **module** with rights view / create / edit / approve / delete, per role, with personal
grants/revokes. Data visibility follows the hierarchy: a consultant sees their own records, a TL their
team, an OH their branch, the BH everything. **Every screen must look sensible with less access**
(hide actions the user can't do; never show an empty shell).

## Hard rules the database enforces (UI must explain them, not fight them)

- A quote moves to the next stage only when the previous stage's approval is approved
  (Basic needs none; company schemes → TL; dealer discount → OH up to a threshold, BH above it;
  a margin below the floor goes to the BH).
- Price is never trusted from the screen: it is recomputed by the server (`calculate_price`) at quote
  creation, at booking, and before delivery. The UI shows the server's number.
- A car can be allotted only to a booking that is not on hold/cancelled, and only a free car of the
  same variant + colour (cross-colour needs an override reason).
- Allotment pool (when switched on): one queue per variant + colour, ordered by CTDMS order date;
  whoever "completes" first wins the oldest car — financed = DO received, cash = 70% paid.
- Delivery needs: outstanding = 0 (or a BH override with reason), insurance policy no., RTO number,
  PDI passed, accessories fitted, and every Ops stage done before the gate pass.
- Going back a stage (reopen) needs an approval request with a reason.

## Real usage today (design for this, not for an empty demo)

Live database, Dec 2026: ~960 enquiries, ~910 customers, ~230 bookings (mostly imported from CTDMS),
~200 cars in stock, ~50 allotments, ~130 employees, ~460 accessories, ~100 variants, 12 models,
~310,000 RTO registration records (for lost-sales analysis). **Quotes (2), payment receipts (1) and
finance cases are barely used yet** — those flows exist but staff have not adopted them, so their UI
must be much simpler and faster than today.

## Today's UI and its problems (why we are redesigning)

- Web app (`rajeshmotors.in/admin`): React 19 + Vite + Tailwind CSS v4 + react-router 7, Supabase
  (Postgres) backend called directly from the browser. Plain slate/white look, small text, dense tables.
- Navigation is a top bar of **9 dropdown groups with ~90 entries** (Sales, CRM, Stock 25 items,
  Ops & Delivery 13 items, Used Cars, People, Reporting 13 items, Masters, Admin). Many entries are one
  step of the same process (e.g. "Ops Billing: Accounts", "Ops Billing: Insurance", … 10 separate
  entries), so staff don't know where to go next.
- Screens were ported 1:1 from another dealer's system ("Techwheels") and from an older dashboard, so
  the same booking appears on 10+ screens, each with a different slice.
- Mobile app (Expo / React Native, NativeWind) for consultants: home is a list of 20 links.

## What I want from you, for every process brief

1. **Critique** the current flow in 5–8 bullets: where people get lost, duplicate screens, extra clicks.
2. **The process as the user lives it**: the steps, who does each, what triggers the next step.
3. **Screen plan**: the minimum set of screens / panels / tabs, and which current screens each replaces.
4. **A clickable mockup** as a single self-contained HTML (or React + Tailwind) file with realistic
   Indian dealership sample data (₹ in Indian grouping: ₹12,34,567; dates as 11 Dec 2026; IST; Toyota
   models: Glanza, Taisor, Rumion, Urban Cruiser Hyryder, Innova Crysta, Innova Hycross, Fortuner,
   Legender, Hilux, Camry, Vellfire, Land Cruiser).
5. **States**: empty, loading, error, "no permission", and what a lower role sees.
6. **Mobile**: what part of this process belongs on the consultant's phone, and how it looks there.

Design principles I care about:
- **Work queues first**: each person opens a screen and sees *what is waiting for them*, oldest/most
  urgent first, with the one action they need on the row.
- **One record, one page**: a customer / booking / car has a single detail page with a clear
  status timeline; other screens link to it instead of re-showing it.
- **Status always visible**: a stepper or chips showing where the record is in the process and what
  blocks the next step ("Waiting on: DO from HDFC", "Blocked: ₹45,000 outstanding").
- Fast for heavy users (keyboard, filters that stick, bulk actions) and clear for occasional ones.
- Branch picker and date-period picker in a consistent place.
- Indian-English labels staff already use: Enquiry, Booking, Allotment, DO, HPN, PDI, RTO, TR, HSRP,
  Gate pass, VNA, Free stock, CTDMS.

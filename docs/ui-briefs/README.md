# UI process briefs — redesign Rajesh Toyota CRM one process at a time

These files describe everything the CRM does, split into the real business processes, so each one can
be handed to Claude (claude.ai) for UI ideas and a clickable mockup **one process at a time**.

## How to use

1. Open a new Claude chat.
2. Paste **`00-shared-context.md`** (the business, roles, rules, design principles, what to deliver).
3. Paste **one** brief below. Ask: *"Design this process. Follow the deliverables in the shared context."*
4. Iterate in that chat. When happy, bring the mockup back here to be built.
5. Next process → new chat, same two steps.

Start with **01 App shell** (it fixes navigation for everything else), then follow the order below —
it is ordered by how much staff use each process today and how much it hurts.

| # | Brief | Who | Replaces today (menu entries) |
|---|---|---|---|
| 01 | [App shell, navigation and "My work" home](01-app-shell-and-home.md) **— built** (`web/src/pages/AdminPanel.tsx`, `web/src/lib/workspaces.ts`, `web/src/pages/home/MyWork.tsx`) | everyone | Top bar of 9 groups / ~90 links, Pipeline home |
| 02 | [Lead capture: reception, kiosk, website, new enquiry](02-lead-capture.md) — built | Reception, SC | Reception, Reception Kiosk, Website Leads, New Enquiry |
| 03 | [Enquiry follow-up, test drives and tasks](03-enquiry-followup.md) — built | SC, TL | Enquiries, CRM Follow-ups, Tasks, Test Drives |
| 04 | [CTDMS sync centre](04-ctdms-sync.md) — built (`web/src/pages/ctdms/`) | Head CR, back office | CTDMS Sync, CTDMS Enquiry Queue, CTDMS To-do, Import Stock |
| 05 | [Quotation and discount approvals](05-quotation-approvals.md) | SC, TL, OH, BH | Quotes, Approvals report, Variant Coupon Cap — built (`web/src/pages/quotes/`, `web/src/site/quote.tsx`) |
| 06 | [Booking, Welcome Docket and booking documents](06-booking-docket.md) | SC, RM | Booking Docs, Bookings report + booking file, RM Console, Booking 360 — built (`web/src/pages/bookings/`, mobile docket resume + offline photos) |
| 07 | [Stock and allotment](07-stock-allotment.md) | Stock team, OH | Free Stock, Allotment Pool, Next in Line, Finance Queue, VNA, Match & Allot, Allotted, Price Difference, Stock Control, Search — built (`web/src/pages/stock/`, mobile Stock: my customers waiting + by colour) |
| 08 | [Car finance (loans)](08-finance.md) | Finance Exec | Finance Cases, Finance Desk, Banks, Claims & Payouts — built (`web/src/pages/finance/`: board, case page, EMI calculator, month close) |
| 09 | [Billing and the post-billing desks](09-billing-ops-desks.md) | Accounts, Insurance, RTO, Accessories | Ops Billing: Stage Status / CRM Billing / Accounts / Insurance / RTO / Accessories / Schemes / Scrap / Payment Receipts — built (`web/src/pages/ops/`: Pipeline, Desk, receipts, money) |
| 10 | [PDI, delivery day and gate pass](10-pdi-delivery-gate.md) | PDI, RM, Security | PDI Board, Delivery Scheduler, Gate Pass — built (`web/src/pages/ops/`: PdiBoard, DayBoard, readiness, Handover, GatePass) |
| 11 | [Hold, cancellation and refunds](11-hold-cancel-refund.md) | OH, Accounts | Hold Customers, Cancellation Approvals, Cancelled Customers, Booking Refunds — built (`web/src/pages/bookings/hold-cancel/`: Queues, Sheet, shared) |
| 12 | [Exchange and used cars](12-exchange-used-cars.md) | Evaluator, Used-car team | Exchange, Used Car Stock, Exchange Summary — built (board, phone inspection, deal panel, stock car page) |
| 13 | [Yard, transfers and stock planning](13-yard-transfers-planning.md) | Stock team | Yard & Location, Stock Transfers, Dealer Transfers, Other Dealers, Chassis Monitor, Stock Planning — built (yard map with VIN scan, transfers with steps, ordering assistant, exceptions inbox) |
| 14 | [Reports and insights](14-reports-insights.md) | Managers | Pipeline, 13 Reporting entries incl. Lost to Competition, RTO Lost Sales, RTO Pincode Sales — built (Insights home, report template with saved views and export, sales funnel, lost sales, market share, operations) |
| 15 | [People: HR, targets, incentives, payroll](15-people-hr-payroll.md) | HR, Accounts, SC | Employees, Add Employee, Targets, Incentive Runs, Incentive Schemes, Bank Payouts, My Incentive, Payroll — built (People directory and org chart, employee page with tabs, offboarding wizard, payroll month-end stepper, My incentive for the phone) |
| 16 | [Masters, pricing rules and access control](16-masters-and-access.md) | Admin, BH | Masters (Cars & Variants, Insurance, RTO, Schemes, Coupon Cap, price list import), Access Studio, Departments, Reporting Hierarchy — built (Settings home with last change per setting, price list upload → diff → publish with per-variant history, monthly scheme grid with sample quote, Access Studio all-roles matrix and role compare with a readable log, master table editor with search, inline edit, deactivate and change history) |
| 17 | [Public website and the consultant mobile app](17-website-and-mobile.md) | Customers, SC | rajeshmotors.in, Expo staff app — built (site: home with a price check in the hero, body-type filter and phone action bar, price page progress steps, booking confirmation with next steps, per-request thank-you; app: tab bar Today · Customers · Sell · Stock · Me, my day list, customer page with inline contact log, incentive card) |

## Proposed navigation (what 01 should start from)

Today: 9 dropdowns, ~90 links. Proposed: a left sidebar with **11 workspaces**, each opening on its
work queue, with the steps of the process as tabs inside it.

| Workspace | Contains (briefs) |
|---|---|
| **My work** (home) | Everything waiting on me today, by role (01) |
| **Leads** | Reception, kiosk, website leads, enquiries, follow-ups, test drives, tasks (02, 03) |
| **Deals** | Quotes, approvals, bookings → one Booking page (05, 06) |
| **Finance** | Loan cases, banks, claims (08) |
| **Stock** | Inventory, allotment, yard, transfers, planning (07, 13) |
| **Delivery** | Billing desks → PDI → slots → gate (09, 10) |
| **Hold & cancel** | Holds, cancellations, refunds (11) — or a tab inside Deals |
| **Exchange** | Evaluations, deals, used-car stock (12) |
| **CTDMS** | Daily uploads and every "do this in CTDMS" list (04) |
| **Insights** | Reports (14) |
| **People** / **Settings** | HR, incentives, payroll (15) / masters, access (16) |

Plus a global search box (VIN, mobile, name, order no., enquiry no.) that opens the one detail page
for that customer / booking / car.

## Source of truth for the briefs

Written from the code and the live database (Dec 2026): `web/src/App.tsx`, `web/src/routes.tsx`,
`web/src/lib/tabbed-screens.tsx`, the menu in `app_modules`, the status checks in
`supabase/migrations/`, and the mobile app in `mobile/app/`. When a screen is rebuilt from a brief,
update the brief if the process changed.

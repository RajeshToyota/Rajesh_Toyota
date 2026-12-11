# 01 — App shell, navigation and the "My work" home

**Users:** everyone who signs in to `rajeshmotors.in/admin` (16 roles, ~130 staff, 7 branches).
**Goal:** a person opens the app and immediately sees what is waiting on them, and can reach any
process in two clicks without knowing the old menu.

## Today

- Header: signed-in employee + a top bar of 9 dropdown groups (Sales, CRM, Stock, Ops & Delivery,
  Used Cars, People, Reporting, Masters with a second-level flyout, Admin). ~90 links, filtered by the
  person's view rights. Labels like "Ops Billing: Accounts", "Next in Line & Pairs", "CTDMS To-do".
- Home (`/`) is the **Pipeline** dashboard: headline counts for a period (enquiries, test drives,
  bookings, billed, delivered, cancelled, lost, open bookings), "this period step by step", "open right
  now" (each open booking counted once at its stage: awaiting car, allotted, with Accounts, billed not
  delivered, on hold, cancellation asked), a by-branch table, and "Needs attention" (CTDMS entries to
  do, today's CTDMS report not uploaded, money to collect on allotted cars, cheques to clear, overdue
  refunds, pending cancellations, cars > 90 days, finance cases in progress, quotes awaiting approval).
- The menu is stored in the database (`menu_groups`, `app_modules`: key, label, path, group, order,
  in_menu); the Access Studio switches modules on/off per role.

## What to design

1. **Shell**: left sidebar with ~11 workspaces (see README "Proposed navigation"), collapsible; each
   workspace has tabs for its process steps. Breadcrumb + page title + branch picker + period picker in
   one consistent header. Global search (VIN, engine no., mobile, name, CTDMS order / enquiry no.) with
   grouped results: Customers, Bookings, Cars, Enquiries. Profile menu (role, branch, sign out).
2. **"My work" home, by role** — a list of queues with counts and the oldest item's age, each opening
   the right screen pre-filtered. Examples:
   - Sales Consultant: follow-ups due/overdue today, test drives today, quotes waiting on me, my
     bookings missing documents, my customers whose car got allotted (call them).
   - Team Leader: + approvals waiting on me, unassigned enquiries, team follow-up compliance.
   - Outlet Head: + discount approvals, cancellations to approve, refunds to approve, cars > 90 days.
   - Accounts: receipts to clear, invoices to enter, price differences to collect.
   - Finance Exec: cases by stage, DOs expected this week.
   - Back office: CTDMS uploads not done today, CTDMS to-dos.
   - PDI / Security / Insurance / RTO: their desk's queue.
   - BH / Admin: branch scoreboard + the escalations.
3. **Manager snapshot** (BH/OH): the current Pipeline content, redesigned as a compact funnel +
   "open now" stage bar + branch table, linking into the queues.
4. **Lower-access behaviour**: workspaces with no visible screens disappear; a queue with no right is
   not shown; a deep link without the right shows a friendly "You don't have access to X — ask your
   Outlet Head" page.

## Constraints

- Menu entries and rights come from the database; the shell must render from a list of
  `{workspace, label, path, moduleKey, order}` and a set of the user's rights.
- Old URLs must keep working (redirects).
- Desktop first (1366×768 office PCs are common), usable on a tablet.

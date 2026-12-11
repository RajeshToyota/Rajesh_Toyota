# 08 — Car finance (loans)

**Users:** Finance Executive (per branch), Outlet Head, Accounts; consultant uploads documents.
**Goal:** every financed booking has a live loan case that moves to DO and disbursement quickly
(a DO is what wins the customer a car in the pool), and the dealership collects its payout from banks.

## How it works today (barely used yet)

- **Finance case** per booking per bank (a booking can be logged with several banks; the first DO is
  the final "HPN" bank ★). Statuses: docs_pending → logged_in → credit_review → sanctioned →
  do_received → disbursed; side: rejected, on_hold. Forward moves are gated (documents before login,
  amounts before sanction, DO no./amount before DO received); backward / on-hold need a note.
  Fields: loan amount, tenure, ROI, EMI, advance EMI, processing fee, DO no. & amount, disbursement
  amount / month, net disbursement, loan account no. Documents checklist by occupation (salaried /
  self-employed / company).
- **Finance Cases** (`/finance`) tabs: Pipeline (open cases by stage) · All banks & verification
  (filters month / branch / executive / bank / verified; **bulk verify** the month's disbursements —
  verified cases are locked).
- **Banks** (`/finance/banks`): contacts, payout rates (bank / CA / add-on; % of DO or per file),
  target, GST, per-branch invoicing, claim-letter format, branches, EMI terms, CIBIL rate bands,
  EMI comparison, round-robin assignment of cases to executives.
- **Claims & Payouts** (`/finance/claims-payouts`): per month × bank × branch: verified disbursed
  cases → payout (add-on only if the month's DO total ≥ target) → claim letter → invoice → bank UTR →
  CA UTR; consultant payout 0.5% of DO released after the bank pays.
- Mobile: consultant uploads finance documents on the booking.

## What to design

1. **Finance board**: cases as cards in columns by status, colour by age in stage, filters (bank,
   executive, branch); card shows customer, car, bank, loan amount, days in stage, what's missing.
2. **Case page**: stepper of statuses with the gate for the next step ("Add DO number and amount to
   move to DO received"), documents checklist, terms form, multiple banks side by side for the same
   booking with ★ final, activity log.
3. **EMI comparison** a consultant can show the customer (bank × tenure → EMI, ROI by CIBIL band).
4. **Month close**: verify disbursements in bulk → claims per bank → track invoice / UTRs.

## Rules

- At most one case per booking + bank; DO received sets the final financier.
- Verified case fields are frozen; unverify needs approve right (logged).

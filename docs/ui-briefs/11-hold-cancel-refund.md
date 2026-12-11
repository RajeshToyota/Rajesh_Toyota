# 11 — Hold, cancellation and refunds

**Users:** consultant / RM (request), Outlet Head (approve), Accounts (pay refunds).
**Goal:** pausing or cancelling a booking is quick, controlled and fully traceable, and refunds are paid
on time to the right account.

## How it works today

- **Hold** (booking → Hold / Cancel tab, and **Hold Customers** `/hold-customers`): reason, expected
  resume date, remark history; the car is released and the booking leaves the allotment queue; the list
  shows free cars of the same variant + colour (and other colours) so staff can win the customer back;
  bulk hold from a file; resume keeps the original booking date.
- **Cancel**: reason (from the docket's cancellation details) + written request upload → **Cancellation
  Approvals** (`/cancellations`) by OH → car released, refund raised automatically.
- **Cancelled Customers** (`/cancelled-customers`): New / Done (done after CTDMS cancelled and refund
  settled); **Revive** back to booked or hold (refused once a refund is paid; restores finance cases).
- **Booking Refunds** (`/refunds`) tabs Cancellation | Excess: customer bank details (holder, account
  6–20 digits, IFSC format, cancelled-cheque upload; hidden from consultants), mode NEFT / RTGS / IMPS
  / UPI / cheque, UTR, amount correction or "no refund" by OH; money from a bank loan goes back to the
  financier; customer refund within 7 working days; excess-payment refunds. Status pending / paid /
  void / waived.

## What to design

1. **One "Hold & cancel" workspace** with tabs: On hold · Cancellation requests · Refunds to pay ·
   Closed — each a queue with age and SLA (7 working days for refunds, red when late).
2. **Hold / Cancel action sheet** on the Booking page: choose hold or cancel, reason, date, upload,
   preview of consequences ("Car MBJ… will be released; ₹51,000 refund will be raised: ₹11,000 to
   customer, ₹40,000 to HDFC").
3. **Approval card** for OH (phone-friendly).
4. **Refund payment form** for Accounts with bank-detail validation and proof.
5. **Win-back panel** on held bookings: free cars that match, WhatsApp offer.

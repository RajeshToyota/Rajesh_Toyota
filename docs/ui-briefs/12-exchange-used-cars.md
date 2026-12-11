# 12 — Exchange and used cars (Toyota U Trust)

**Users:** consultant (raises request), Used Car Evaluator, used-car office, OH / BH approve.
**Goal:** when a customer wants to exchange their old car, it is inspected and valued fast, the offer
helps close the new-car deal, and bought-in cars are refurbished and resold at a profit.

## How it works today

- Requests come from an enquiry, walk-in (kiosk "exchange? yes"), quote, booking, or outside leads.
- **Evaluation** status: requested → evaluated → negotiating → accepted → procured / rejected /
  cancelled. Deal status (separate): pending → offered → negotiating → deal_done / no_deal (reason).
  Offer and asking price; refurbishment (required, estimate, work done) set by the office.
- **Structured inspection**: 18-point checklist (none / suspected / confirmed), interior 1–4, damage
  1–8 photos, 8 red flags; accidental if any finding or flag unless overridden with reason; drafts.
- Buy-in posts the value as an **exchange receipt** on the new-car booking.
- **Used Car Stock** (`/used-cars/stock`): stock in (only after deal done), 9 document slots (Form
  29/30/35, NOC, RTO mail, challan, Aadhaar, PAN; some N/A), listed, sold (B2B / B2C, buyer, amount);
  profit = sale − purchase − refurbishment.
- **Outside-car procurement** leads: not evaluated → evaluated → under negotiation → purchase approved
  → purchased / lost.
- **Exchange** screen (`/used-cars/exchange`) tabs: Evaluations · Deals, inspection & outside cars;
  **Exchange Summary** report.

## What to design

1. **Exchange board**: cards by status (Requested → Inspected → Offered → Deal → Bought in → In stock
   → Sold), with source badge, the linked new-car booking, age.
2. **Evaluator inspection (phone)**: guided photo capture per checkpoint, finding buttons, red-flag
   toggles, RC details, suggested value.
3. **Deal panel**: offer vs asking vs market, negotiation log, approve purchase.
4. **Used-car stock list and car page**: documents, refurbishment, listing, sale, profit.

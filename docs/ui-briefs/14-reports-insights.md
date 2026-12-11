# 14 — Reports and insights

**Users:** BH, OH, TL, Head Customer Relations; consultants see their own numbers.
**Goal:** a few clear reports that answer management's real questions, all respecting the hierarchy
(SC own, TL team, OH branch, BH all), with period + branch filters and Excel export.

## Reports today (`/reports/*`)

- **Pipeline** (home): funnel and open-now (see brief 01).
- **Consultants**: per person: enquiries, test drives, quotes, bookings, billed, delivered, cancelled,
  lost, conversion, open enquiries/bookings.
- **Sources & Reasons**: enquiry modes and how many booked; bookings by model; lost reasons;
  cancellation reasons.
- **Stock Ageing**: unbilled cars by branch × age band (0–30, 31–60, 61–90, 90+), free vs allotted,
  interest cost.
- **Quote Report**, **Bookings** (list → booking file), **Approvals**, **Margin Summary**.
- **Walk-in Conversion** (walk-in → enquiry → booking by TL → consultant → model) and **Follow-up
  Compliance** (Day 1/4/7 done on time).
- **Lost to Competition** (`/reports/lost-sales`): upload RTO registration dumps + CTDMS enquiry dumps;
  customers who enquired with us but registered a car bought elsewhere; enquired model → what they
  bought; per sales officer.
- **RTO Lost Sales** (`/reports/rto-lost-sales`): for a registration year/month, cars sold by other
  dealers/brands whose owner had touched us in the 12 months before (CTDMS enquiry, CRM enquiry,
  walk-in, test drive, quote, website, booking); sales-person and model wise; "where they went";
  each customer's journey slide-over. Our own sales excluded.
- **RTO Pincode Sales** (`/reports/rto-pincode-sales`): registrations per pin code / district / dealer /
  model with drill-downs; taxi = T-series plate. ~310k RTO rows.
- **Exchange Summary** (brief 12).

## What to design

1. **Insights home**: a small set of KPI tiles (enquiries, conversion %, bookings, retail/delivered,
   lost to competition %, stock > 90 days, outstanding ₹) with trend vs last period; each opens its report.
2. **A shared report template**: filter bar (period, branch, team, consultant, model), summary tiles,
   one main chart, one drill-down table, export; saved views.
3. **Sales funnel & conversion** (merge Pipeline, Consultants, Sources, Walk-in Conversion).
4. **Lost sales explorer** (merge the three RTO/lost reports): who we lost, to whom, why, by
   consultant and model, with the customer journey.
5. **Market share by pin code** map/table.
6. **Operational**: stock ageing, follow-up compliance, approvals turnaround, margin.

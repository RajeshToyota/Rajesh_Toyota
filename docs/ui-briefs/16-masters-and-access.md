# 16 — Masters, pricing rules and access control

**Users:** Admin, Business Head, a pricing/back-office person. **Goal:** keeping prices, schemes and
rights correct is safe and quick, and every change is dated and traceable.

## Today

- **Cars & Variants** (`/masters/catalog`) tabs: Cars (12 models) · Variants (~100; TKM suffix code,
  tax data) · Colours · Variant colours (~570; dual-tone extra cost) · Colour photos · Variant content
  (features + images) · Accessories (~460; category, part no., MRP, Top / Pack, universal / excluded) ·
  Accessories by variant · Extended warranty (T-Secure matrix) · TGLOSS / ceramic coating.
- **Price list import** (`/admin/price-list/import`): TKM price list (Private / Commercial / CSD per
  suffix: ex-showroom, TCS, road tax & registration, insurance options, FASTag, on-road, warranty,
  TGLOSS); price list is a dated history (new price closes the previous one).
- **Insurance Rates** (`/masters/insurance`): compare insurers, per-variant rates, OD discounts, add-on
  rates (% of IDV), other charges, TP type, insurers, add-ons.
- **RTO Settings** (`/masters/rto`): calculator, fixed charges, RTO price table, rates & caps (Normal,
  BH, Scrap, Transfer formulas).
- **Schemes** (`/masters/schemes`): revisions entered by start date (closes the previous), lines with
  TKM / dealer share, previous-model-year amounts, customer-facing flag, FOC items, suffix scope;
  bulk CSV entry; categories; conditions. Monthly TKM scheme letters.
- **Variant Coupon Cap** (`/masters/discount-rules`): max coupon per variant, pre-approved MR discount;
  margin floor.
- Plus ~40 raw master tables reachable from a Masters flyout (outlets, roles, approval rules, financiers,
  document types, PDI checklist, yards, …).
- **Access Studio** (`/admin/access`): rights per role per module (view / create / edit / approve /
  delete / all), personal grants & revokes, modules on/off, extra roles per branch, financier scope,
  visibility (own only / limited departments), **preview as employee**. **Departments**, **Reporting
  Hierarchy** (moves with reason, history, monthly freeze).

## What to design

1. **Settings home** grouped: Cars & prices · Offers & discounts · Insurance & RTO · Documents &
   checklists · Branches & yards · People & access — each with "last changed by/when".
2. **Price list update flow**: upload → diff vs current (up/down per variant, new / dropped suffixes) →
   effective date → publish; history per variant.
3. **Monthly scheme entry**: a grid model × suffix × scheme line with amounts, effective dates, a preview
   of a sample quote, copy-from-last-month.
4. **Access Studio**: role × module matrix with right toggles, search, "compare two roles", preview as
   a person, change log.
5. **Generic master table editor** for the long tail: search, inline edit, add, deactivate (never hard
   delete), audit.

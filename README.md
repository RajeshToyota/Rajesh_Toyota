# Rajesh Toyota CRM

Multi-outlet automobile dealership CRM: Expo mobile app (Sales Consultants), React + Vite staff
web app and public website, and a Supabase (Postgres + Auth + RLS) backend that is the single source
of truth for both. See `supabase/migrations/` for the schema, RLS policies, and seed data (Phase 0).

Supabase project ref: `zayuhrajnaenwuiutcpq` (`ap-south-1`, Mumbai), since 2026-11-18. The web app is a
static Vite build whose browsers query Supabase directly, so the database sits next to the staff in
India. The previous project, `dvcjynxvqpcydcphdcst` (`us-east-1`), was kept unchanged as a fallback;
it dated from the Next.js dashboard, whose server code ran in Vercel's `iad1`. An earlier
`ap-southeast-1` project (`qmfuooozyjuwqwzehtns`) predates both.

## Layout

- `supabase/migrations/` — versioned SQL migrations (schema, RLS, seed data)
- `supabase/functions/` — Edge Functions (added in Phase 1: `price-quote`)
- `web/` — React + Vite staff web app and public website (rajeshmotors.in)
- `docs/ui-briefs/` — every business process written up for UI redesign, one brief per process
  (start with `docs/ui-briefs/README.md`)
- `scripts/seed/` — generators for master data (price lists, accessories, EW, TKM codes) and for
  importing open CTDMS orders; `scripts/localdb/` — apply all migrations to a local Postgres
- `supabase/tests/` — SQL checks run against a scratch database; `scripts/localdb/test.sh` rebuilds it and runs them all
- `mobile/` — Expo mobile app (added in Phase 3+)

## Web app (`web/`)

```
cd web && cp .env.example .env.local   # fill in the anon key
npm install && npm run dev
```

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`: the project URL and publishable key.
- `VITE_SITE_URL` (optional): the public address used in login-invite emails; defaults to the
  address the app is opened at.
- HR login invites and blocking a leaver's login run in the `employee-login` edge function
  (`supabase/functions/employee-login`), which needs no extra setup beyond deploying it: Supabase
  gives edge functions the service-role key.
- Hosting: Vercel, static build (`npm run build` → `dist/`), single-page rewrite in `web/vercel.json`.
- The older pages came from a retired Next.js dashboard (removed; see git history) and run through a
  small Next.js compatibility layer (`web/src/compat/README.md`). New pages are plain React.

## Staff mobile app (`mobile/`) on Expo Go

Expo SDK 57, expo-router, NativeWind. Staff sign in with their CRM login. A bottom tab bar
(`app/(app)/(tabs)/`): **Today** (my day: overdue and due calls with Call / WhatsApp / Log, today's test
drives, tasks, walk-ins waiting for me, new website requests), **Customers** (search and stage filter, each
opens `customers/[id]` with the timeline, follow-up cadence, inline log and Quote / Book), **Sell**
(approvals waiting, new enquiry / quote / booking, quotes and bookings in progress), **Stock** (one search
box, free stock, yard) and **Me** (incentive this month, pipeline, links, sign out). The newer screens show only to staff with that module's right (`my_rights`, the same
keys as the web menu), and call the same database functions as the web page they mirror.

```
cd mobile && cp .env.example .env   # fill in the anon key
npm install && npx expo start       # scan the QR with Expo Go on the same Wi-Fi
```

Published through EAS Update to the Expo account `rajeshmotorss-team`, project `rajesh-toyota-crm`
(runtime `exposdk:57.0.0`, so it opens in Expo Go for SDK 57). To publish a new version:

```
cd mobile && npx eas-cli update --branch preview --environment preview --message "what changed"
```

Open it from the update's page on expo.dev (Preview → QR code), or `exp://u.expo.dev/5775903e-a961-4704-8d57-c579b8562419/group/<update group id>`.
`mobile/.npmrc` sets `legacy-peer-deps`: Expo's optional `react-dom` peer otherwise resolves to a version
needing a newer `react` than SDK 57 pins.

## Domain: rajeshmotors.in (public site + staff app)

One build serves both, as on techwheels.in (`web/src/main.tsx` picks by path):

- `rajeshmotors.in/` — the customer-facing website (`web/src/site/`): models, test drive, on-road price,
  service, finance (EMI calculator), exchange, showrooms, contact. Contact numbers live in
  `web/src/site/config.ts`; showrooms come from the outlets master through `public_outlets()`.
  Every form calls `submit_website_lead()` (anon, validated, de-duplicated), migration
  `20261207000002_website_leads.sql`.
- `rajeshmotors.in/admin/…` — the staff app. Its routes are written without `/admin` (router
  `basename`), so `/admin/enquiries` is the old `/enquiries`, and masters are at `/admin/admin/<entity>`.
  Old addresses `/login`, `/auth/set-password` and `/verify/receipt` redirect to `/admin/…`.
- Staff work website requests on CRM → Website Leads (`/admin/website-leads`).
- On-road price and online booking (as on techwheels.in), migration `20261208000001_website_price_booking.sql`:
  - `/price` and `/cars/<model>/price` (`web/src/site/price.tsx`). The customer gives a name and mobile
    number first (`website_price_start`, no OTP); that is a `price` lead and a 7-day session token.
  - `website_price_catalogue` (variants, colours, insurance options, current offers) and
    `website_price_quote` need the token. The quote is `calculate_price` with no dealer discount, coupon
    or MR; offers are customer-facing scheme lines chosen by the server from the customer's ticks
    (exchange, corporate, existing Toyota, scrap registration). Margins never leave the database. The
    last quote is kept on the lead and shown on Website Leads.
  - Offers need a scheme category in Masters → Schemes: a line with no category and an exclusive group is
    kept off the website. Accessories appear only when marked Top or Pack in Masters → Accessories.
  - Booking: the `website-booking` edge function (`verify_jwt = false`) prices again, opens a Razorpay
    order for the booking amount by ex-showroom (colour extra included): up to ₹25 lakh ₹5,100, up to ₹50 lakh
    ₹11,000, above ₹1,00,000 (`pricing_config` `website_booking_slab*` rows, migration `20261208000002`), checks Checkout's signature,
    captures and marks it paid; a paid booking is a new `booking` lead with the payment. Secrets:
    `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` for the webhook (Razorpay →
    Webhooks → `https://<project>.supabase.co/functions/v1/website-booking`, events `payment.captured`
    and `order.paid`). Without the key pair the site takes a call-back request instead.
  - Booking terms page: `/booking-terms` (review the cancellation and refund wording).
- Car photos, colours and brochures: `web/src/site/media.ts`, generated by
  `python3 scripts/site/fetch_toyota_media.py` from the pages rajeshtoyota.com uses (Toyota India's model
  and colour pictures, brochure and accessories-brochure PDFs). The pictures are hosted with the site in
  `web/public/cars/<model>/` (run with `--download`; pictures already copied are kept, so delete one to
  refresh it); the brochure PDFs are linked from Toyota's site, except the Vellfire's, which Toyota does not
  publish and is hosted at `web/public/brochures/e-brochure-vellfire.pdf`. Without `--download`, `media.ts` points at
  Toyota's servers, which fail often.
  `web/src/site/photos.ts` matches a database colour name to its picture (e.g. "Attitude Black Mc" →
  "Attitude Black Mica"); `CarPhoto` retries a picture that fails, then shows the model's brochure picture,
  then a drawn outline. Used on model cards, the car page (colour gallery, brochure downloads) and the price
  page (the car in the chosen colour, EMI estimate, WhatsApp share, a price bar on phones).
- Supabase → Authentication → URL Configuration must allow `https://rajeshmotors.in/admin/auth/set-password`.

## RTO reports (ported from Techwheels)

Both read `all_rto_data` (every RTO registration dump, cars only, uploaded on Reporting → Lost to Competition).
Pages: `web/src/pages/crm/rto/`, copied from Techwheels' `RtoLostSalesPage.jsx` / `RtoPincodeSalesPage.jsx`
and adapted; exports use `web/src/lib/xlsx-write.ts` (the slice of the SheetJS API those pages use).

- **RTO Lost Sales** (`/reports/rto-lost-sales`, module `rpt_rto_lost_sales`, every role), migration
  `20261209000001`: cars registered in a year / month by another Toyota dealer or another brand whose
  owner had reached Rajesh Toyota in the 12 months before (CTDMS enquiry dump, CRM enquiry, walk-in, test
  drive, quote, website lead, booking), sales-person and model wise, with "where they went", a paged vehicle
  list and each customer's journey. Our own registrations (a Toyota sold by a "Rajesh Motors / Rajesh
  Toyota" dealer, `rto_is_own_sale`, or whose chassis is one of our `vehicles`) are never shown. CTDMS enquiries in the dump have no date, so they
  count for every registration and in every period's "Enquiries" column.
- **RTO Pincode Sales** (`/reports/rto-pincode-sales`, module `rpt_rto_pincode`), migrations
  `20261209000002`–`4`: cars registered per pin code / district / dealer / model, with drill-downs. The pin
  code is the last 6-digit number in the owner's address (`all_rto_data.pin_code`); city, district and
  area come from `pincode_directory` (India Post directory, copied from Techwheels). Taxi = a T-series plate.
- Data helpers are unit-tested: `cd web && node --test src/pages/crm/rto/rtoLostSalesData.test.js`.

## Core design principle

Selections (what the customer chose) are permanent. Price is never authoritative from storage —
it is recomputed server-side from live master data at each of three checkpoints: quote creation,
proceed-to-booking, and (a later phase, not yet built) finalize-for-delivery. See the pricing
engine in `supabase/migrations/` (Phase 1) for the shared `calculate_price` implementation.

## Master data and CTDMS imports (Phase 6a)

- `supabase/migrations/20261024000002_master_data_seed.sql` is **generated** by
  `scripts/seed/build_master_seed.py` from the TKM price-list PDFs, the TGA accessory order forms and
  the T-Secure EW list. When TKM revises a list, update the file/config in the script, regenerate,
  and add the output as a new migration. The script reconciles every row against the list's own
  "On Road" figure and prints anything that doesn't add up.
- Open CTDMS orders (PO Order Listing, status Booked/Accepted) and the Sales Officers / Team Leaders
  they name are loaded with `scripts/seed/build_ctdms_orders_seed.py`. Its output contains customer
  and staff names, so it goes to `data/private/` (git-ignored) and is applied straight to the
  database — never committed.
- Local check: `PGHOST=/tmp PGPORT=54329 PGUSER=postgres scripts/localdb/apply.sh` then
  `psql -d rt_crm_test -f supabase/tests/price_list_pricing.sql` (and `enquiries.sql`, `ctdms_sync.sql`, `staged_quotes.sql`, `welcome_dockets.sql`, `stock_allotment.sql`, `finance_cases.sql`, `payments_delivery.sql`, `hold_cancel.sql`, `employee_management.sql`, `pipeline_reports.sql`, `stock_allotment_pool.sql`, `access_studio_depth.sql`, `catalog_pricing_masters.sql`, `quotes_workbench.sql`, `booking_docs_refunds.sql`, `stock_yard_form22.sql`, `pool_extras.sql`, `finance_claims.sql`, `ops_billing_screens.sql`, `pdi_delivery_flow.sql`, `payroll.sql`, `used_cars_reception.sql`, `lost_sales.sql`, `website_price_booking.sql`). `scripts/localdb/test.sh` runs every file.
- The live project was migrated with `apply_migration`, which stamps its own version numbers, so
  live version numbers differ from these filenames. `20260918000002`–`000004` are live as
  `20260918101317`, `20260918101353` and `20260918101905`.
- Phase 6a/6 on live (25 Oct 2026):
  - `20261024000001` → `20261024180708` branches_codes_pricelist
  - `20261024000002` was too large for one call, so it went live in sections, each self-contained:
    - `20261024181155` master_data_seed_1_catalog
    - variant colours: run by hand in the SQL editor, because its `delete` needs confirmation
    - `20261025180959` / `20261025181929` master_data_seed_3a/3b_prices
    - `20261025182327` master_data_seed_4_accessories
    - `20261025182457` master_data_seed_5_tgloss
    - `20261025182610` master_data_seed_6_ew
  - `20261024000003` → `20261025182740` pricing_engine_price_list
  - `20261025000001` → `20261025183418` customers_enquiries
  - `20261025000002` → `20261025190553` enquiries_hardening
  - `20261026000001` → `20261025192303` ctdms_sync (Phase 7)
  - `20261027000001` → `20261026041848` staged_quotes (Phase 8)
  - `20261028000001` → `20261026043750` welcome_dockets (Phase 9)
  - `20261029000001` → `20261026052321` stock_allotment (Phase 10)
  - `20261030000001` → `20261026053217` finance_cases (Phase 11)
  - `20261031000001` → `20261026074654` payments_delivery (Phase 12)
  - `20261101000001` → `20261026075429` hold_cancel (Phase 13)
  - `20261102000001` → `20261026081013` employee_management (Phase 14)
  - `20261103000001` → `20261026091801` pipeline_reports (Phase 15)
  - `20261113000001` → `20261112135745` stock_allotment_pool (Phase 16; applied with comments stripped, pool switched off)
  - `20261118000001` → `20261118070111` permissions_menu (Phase 17b)
  - `20261118000002` → `20261118070716` ops_billing_pdi_delivery (Phase 18; comments stripped; gate-pass rule off)
  - `20261118000003` → `20261118071007` rm_leads_reception_test_drive (Phase 19; comments stripped)
  - `20261118000004` → `20261118071211` targets_incentives (Phase 20; comments stripped)
  - `20261118000005` → `20261118071354` stock_extras (Phase 21; comments stripped; price-difference rule off)
  - `20261118000006` → `20261118071925` exchange_used_cars (Phase 22; comments stripped)
  - `20261118000007` → `20261118072135` search_path_hardening
  - `20261118000008` → `20261118075219` employee_salary (salary type, monthly salary, ESI, PF)
  - The CTDMS staff (36) and open orders (265) were loaded with `execute_sql` and are not recorded as
    migrations.
- Mumbai (`zayuhrajnaenwuiutcpq`), 19 Nov 2026 — Phases 23–33, applied in order through the Management API
  migrations endpoint (comments stripped) after a rolled-back dry run of all eleven on live data:
  - `20261118000009` → `20261118114503` rto_formula_single_price_row; `20261119000001` → `20261119061142` glanza_cng_variant_names
  - `20261119010001` → `20261119061424` access_studio_depth (Phase 23)
  - `20261119010002` → `20261119061429` catalog_pricing_masters (Phase 24; BH / Scrap / Transfer RTO on the single-row price list)
  - `20261119010003` → `20261119061432` quotes_workbench (Phase 25)
  - `20261119010004` → `20261119061436` booking_docs_refunds (Phase 26)
  - `20261119010005` → `20261119061440` stock_yard_form22 (Phase 27)
  - `20261119010006` → `20261119061444` pool_extras (Phase 28)
  - `20261119010007` → `20261119061449` finance_claims (Phase 29)
  - `20261119010008` → `20261119061453` ops_billing_screens (Phase 30)
  - `20261119010009` → `20261119061456` pdi_delivery_flow (Phase 31)
  - `20261119010010` → `20261119061500` payroll (Phase 32)
  - `20261119010011` → `20261119061504` used_cars_reception (Phase 33)
  - `20261119020001` → `20261119063109` masters_menu_dedupe (Phase 24 pages off the flat menu)
  - `20261119020002` → `20261119063537` menu_merges (one menu entry per job)
  - `20261119050001` → `20261119091522` moved_screens_paths; `20261119060001` → `20261119113403` tab_paths (each tab its own address)
  - `20261119070001` → `20261119121117` scheme_revision_edit (edit / delete a revision on the Schemes tab)
  - `20261119080001` → `20261119180726` lost_to_competition (Reporting → Lost to Competition: RTO dump matched to enquiries)
  - `20261120000001` → `20261120103858` lost_sales_saved_dumps (uploaded RTO / enquiry dumps are saved; comments stripped)
  - `20261120020001` → `20261120110120` lost_sales_officer_enquiries (total enquiries per sales officer)
  - `20261208000001` → `20261207094625` website_price_booking (on-road price and online booking on the website); edge function `website-booking` deployed with verify_jwt off
  - `20261208000002` → `20261207095158` website_booking_slabs (booking amount by ex-showroom slab)
  - `20261208000003` → `20261207102715` schemes_dec_2026 (TKM North 2 December 2026 scheme letter: Hyryder, Taisor, Rumion, Camry, Vellfire, LC ZX; 1–31 Dec)
  - `20261208000004` → `20261207103334` scheme_foc_items (FOC kits / accessories: charged at value, then given back as FOC; December's TGA, LE kit, Camry edition kits and Vellfire floor mat marked FOC)
  - `20261211000001` crm_followups_cadence (CRM → CRM Follow-ups: Day 1 / Day 4 / Day 7 cadence from the enquiry date; applied 11 Dec 2026 with comments stripped)
  - `20261212000001` → `20261211121856` lookup_customer_by_mobile (Leads inbox / quick enquiry: who already has this customer, before anyone saves; test `supabase/tests/lookup_customer.sql`)
  - `20261212000002` → `20261211123210` enquiry_page (enquiry_detail for the enquiry page; crm_followups also returns the owner's id; test `supabase/tests/enquiry_detail.sql`)
  - `20261212000003` → `20261211135913` quote_approvals_flow (quote builder, approval inbox, counter-offers, discount stage chained after schemes approval, quote_list "waiting on", shared_quote for the customer link /my-quote/<token>)
  - `20261212000004` → `20261211140153` quote_approval_preview (who must approve, shown in the builder before saving)
  - `20261212000005` → `20261211153910` booking_journey + `20261211154009` booking_journey_fix + `20261211171848` rm_board_outlet_id + `20261211172103` rm_board_label (one Booking page and the RM board: booking_journey, booking_page, booking_activity, rm_board)
  - `20261212000006` → `20261211174420` stock_queue + `20261211174448` stock_queue_wording + `20261211174525` stock_queue_positions + `20261211175123` stock_queue_labels (stock overview and queues: vehicle_age_days, stock_matrix, stock_queue_rows, stock_queue, my_waiting_customers; menu labels)
  - `20261212000007` → `20261211180356` finance_board + `20261211180527` finance_board_scope_emi (finance board and case page: finance_stage_target, finance_next_status, finance_board, finance_case_page; EMI Calculator module; Claims & Payouts renamed Month Close)
  - `20261212000008` → `20261211181816` ops_desks (delivery pipeline and billing desks: ops_pipeline, booking_money, receipt_clearance_queue; desk modules out of the menu, renamed)
  - `20261212000009` → `20261212055953` delivery_day + `20261212060217` delivery_readiness_null_bay (PDI, delivery day and the gate: delivery_readiness, delivery_day_cards, delivery_unscheduled, my_handovers, gate_stops, gate_lookup, gate_stop, gate_expected; menu labels PDI / Delivery Day / Gate)
  - `20261212000010` → `20261212061931` hold_cancel (Hold & cancel workspace: hold_cancel_preview, cancellation_requests, refunds_to_pay, hold_winback; refund proof on pay_refund / pay_excess_refund; the four modules become tabs of /hold-cancel)
  - `20261212000011` → `20261212063532` exchange_board (Exchange board: exchange_board stages, exchange_market guide, exchange_card, used_car_page; refurbishment line items with add_used_car_refurbishment; used_car_stock_list gains papers and estimate) and `20261212063740` exchange_market_null_guide (no guide when there are no similar cars)
  - `20261212000012` → `20261212070040` yard_transfers (Yard & stock: transfers_board merges branch and dealer transfers with steps and what you can do; stock_exceptions lists battery approvals, missing Form 22 / CNG forms, cars with no yard, old job cards, late transit and outward cars still in the report; yard modules move under /yard)
  - `20261212000013` → `20261212071302` insights (Insights: sales_insights gives day × branch × person × model × source sales counts under row-level security; approvals_turnaround; report modules move under /insights) and `20261212071724` insights_rto_latest (rto_latest_date for the lost-to-competition tile)
  - `20261212000014` → `20261212073439` people (my_incentive_now: this month's units, target, projected incentive, next slab, pipeline and gates for the signed-in person; HR moves under /people, pay and incentives under /payroll)
  - `20261212000015` → `20261212114454` settings + `20261212115048` settings_master_write (master_change_log with a trigger on every pricing, scheme, insurance, RTO, document, branch and role table; settings_last_changes and master_changes for the Settings home and history drawers; publish_price_list publishes a TKM list in one transaction; save_scheme_month saves a month's scheme letter; master-admin write on yards and the PDI checklist)
  - The us-east-1 fallback (`dvcjynxvqpcydcphdcst`) does not have these.

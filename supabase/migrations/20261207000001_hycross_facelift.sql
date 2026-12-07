-- Innova Hycross facelift, from TKM's private price list effective 27 Nov 2026 (Rajasthan).
--
-- New suffixes (all Hybrid, e-CVT, stored as CVT like the other Hycross hybrids):
--   INNCA ZX           INNCB VX 7S       INNCC VX 8S
--   INNCD GX 7S        INNCE GX 8S       INNCF G Limo 7S    INNCG G Limo 8S
-- The same list re-prices the GX petrol (INNYI 7S, INNYJ 8S): ex-showroom unchanged, new RTO and
-- insurance. Their earlier private rows end on 26 Nov; the commercial rows are untouched (the list
-- is private only).
--
-- Per price-list row (one row per variant; Pearl White is an extra cost on the colour):
--   * Pearl White: hybrid +20,000 over the standard paint, petrol +15,000 (unchanged).
--   * RTO: the printed figures are reproduced by the Normal formula with no Hycross fitness charge
--     (extra 0) and green tax 2,500 on 7-seaters / 7,500 on 8-seaters (ZX counted with the 7S).
--     INNCF's printed standard-paint figure (2,31,538) is 50 below the formula, so that row keeps the
--     printed figure, as the rto_formula migration does for any row the formula does not reproduce.
--   * Blank on the list: 5th-year True Warranty and TGLOSS package. They are carried over from the
--     model's current rows (hybrid 45,823 / petrol 31,025; TGLOSS 47,453) so quotes keep offering them.
--   * TGA combo 96,999 on the petrol rows only, as printed; FASTag 500.
-- Older Hycross suffixes stay active (stock and open bookings point at them).

-- ===== Variants =====
create temp table hx_variants (code text primary key, name text, seats int) on commit drop;
insert into hx_variants values
  ('INNCA', 'Innova Hycross ZX Hybrid (CA)', 7),
  ('INNCB', 'Innova Hycross VX Hybrid 7S (CB)', 7),
  ('INNCC', 'Innova Hycross VX Hybrid 8S (CC)', 8),
  ('INNCD', 'Innova Hycross GX Hybrid 7S (CD)', 7),
  ('INNCE', 'Innova Hycross GX Hybrid 8S (CE)', 8),
  ('INNCF', 'Innova Hycross G Limo Hybrid 7S (CF)', 7),
  ('INNCG', 'Innova Hycross G Limo Hybrid 8S (CG)', 8);

insert into variants (id, model_id, fuel_type_id, transmission_id, suffix, name, tkm_suffix_code)
select md5('variant|' || h.code)::uuid, m.id, f.id, t.id, h.code, h.name, h.code
from hx_variants h
join models m on m.tkm_model_code = 'INN'
join fuel_types f on f.name = 'Hybrid'
join transmissions t on t.name = 'CVT'
where not exists (select 1 from variants x where x.tkm_suffix_code = h.code);

-- ===== Colours: the model's current hybrid palette (from INNYB), Pearl White +20,000 =====
insert into variant_colors (variant_id, color_id, extra_cost)
select v.id, vc.color_id, case when c.paint_category = 'pearl_white' then 20000 else vc.extra_cost end
from hx_variants h
join variants v on v.tkm_suffix_code = h.code
join variants src on src.tkm_suffix_code = 'INNYB'
join variant_colors vc on vc.variant_id = src.id
join colors c on c.id = vc.color_id
on conflict (variant_id, color_id) do nothing;

-- ===== Price list (private, Rajasthan, wef 27 Nov 2026) =====
create temp table hx_prices (code text primary key, ex numeric, tcs numeric, rto numeric, ins jsonb,
  ew5 numeric, tga numeric, onroad numeric, green numeric) on commit drop;
insert into hx_prices values
  ('INNCA', 3199000, 31990, 366588, '{"advance": 74595, "premium": 85530, "premium_3plus3": 172241}', 45823, null, 3683608, 2500),
  ('INNCB', 2879000, 28790, 330588, '{"advance": 70226, "premium": 80262, "premium_3plus3": 158203}', 45823, null, 3319140, 2500),
  ('INNCC', 2884000, 28840, 336150, '{"advance": 70645, "premium": 80876, "premium_3plus3": 158775}', 45823, null, 3330366, 7500),
  ('INNCD', 2399000, 23990, 276588, '{"advance": 63938, "premium": 72360, "premium_3plus3": 137143}', 45823, null, 2772438, 2500),
  ('INNCE', 2404000, 24040, 282150, '{"advance": 66534, "premium": 75150, "premium_3plus3": 139893}', 45823, null, 2785840, 7500),
  ('INNCF', 1999000, 19990, 231538, '{"advance": 61052, "premium": 67951, "premium_3plus3": 121770}', 45823, null, 2318979, 2500),
  ('INNCG', 1999000, 19990, 236588, '{"advance": 59229, "premium": 66305, "premium_3plus3": 119947}', 45823, null, 2322383, 7500),
  ('INNYI', 1953000, 19530, 226413, '{"advance": 60273, "premium": 67194, "premium_3plus3": 119753}', 31025, 96999, 2363636, 2500),
  ('INNYJ', 1958000, 19580, 231975, '{"advance": 60869, "premium": 67807, "premium_3plus3": 120325}', 31025, 96999, 2374861, 7500);

update price_list p set effective_to = date '2026-11-26'
from hx_prices s join variants v on v.tkm_suffix_code = s.code
where p.variant_id = v.id and p.list_type = 'private' and p.state = 'Rajasthan'
  and p.effective_from < date '2026-11-27' and p.effective_to is null;

insert into price_list (id, variant_id, color_id, state, list_type, paint_category, ex_showroom_price, tcs_amount,
  road_tax_registration, insurance_options, fastag_amount, ew_5th_year_amount, tgloss_package_amount, tga_combo_amount,
  essential_kit_amount, smile_package_amount, on_road_listed, effective_from, source_file,
  mv_tax_rate, green_tax, extra_rto_charges)
select md5('price|' || s.code || '|private|standard|2026-11-27')::uuid, v.id, null, 'Rajasthan', 'private', 'standard',
  s.ex, s.tcs, s.rto, s.ins, 500, s.ew5, 47453, s.tga, null, null, s.onroad, date '2026-11-27',
  'HYCROSS PRIVATE NEW 27 NOV 2026', 10, s.green, 0
from hx_prices s join variants v on v.tkm_suffix_code = s.code
on conflict (id) do update set ex_showroom_price = excluded.ex_showroom_price, tcs_amount = excluded.tcs_amount,
  road_tax_registration = excluded.road_tax_registration, insurance_options = excluded.insurance_options,
  fastag_amount = excluded.fastag_amount, ew_5th_year_amount = excluded.ew_5th_year_amount,
  tgloss_package_amount = excluded.tgloss_package_amount, tga_combo_amount = excluded.tga_combo_amount,
  on_road_listed = excluded.on_road_listed, mv_tax_rate = excluded.mv_tax_rate,
  green_tax = excluded.green_tax, extra_rto_charges = excluded.extra_rto_charges;

-- Any row the formula does not reproduce to the rupee keeps the printed figure (INNCF).
update price_list p set mv_tax_rate = null
from hx_prices s join variants v on v.tkm_suffix_code = s.code
where p.variant_id = v.id and p.effective_from = date '2026-11-27' and p.list_type = 'private'
  and abs(p.rto_amount - p.road_tax_registration) > 1;

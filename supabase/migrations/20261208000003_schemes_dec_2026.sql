-- TKM December 2026 schemes, North 2 R-SBU (Rajasthan), from the scheme communication dated
-- 01 Dec 2026. Every revision runs 01 Dec to 31 Dec 2026; January's letter is entered as new
-- revisions of the same scheme names.
--
-- How the letter maps to scheme lines:
--   * "Sales Discount", Camry "TFS subvention or Non-Target Linked": consumer (upfront) lines.
--   * "Exchange [any make] OR Scrappage Offer" is two lines with the printed amounts, exchange
--     (needs an exchange) and scrappage (needs a scrap certificate). The letter caps scrappage at
--     1.5% of ex-showroom or 20,000, whichever is lower; a line holds a fixed amount, so on a car
--     where 1.5% is below the printed figure the line has to be reduced on the quote by hand.
--   * "Loyalty Exchange Bonus" (Toyota to Hyryder / Taisor) is a loyalty line that needs an
--     exchange. The letter says exchange OR loyalty exchange bonus, so exchange, scrappage and the
--     loyalty exchange bonus share one exclusive group: one of the three per deal.
--   * Taisor "Corporate / Govt. employee / Rural": one corporate line (either one, never both).
--   * Rumion "Loyalty Bonus": loyalty line, combinable with exchange (the advertised 24,000 adds it).
--   * TFS low-interest subvention (Hyryder): a customer line with no category and its own exclusive
--     group, so staff tick it on a TFS-financed quote and the website never applies it.
--   * TGA, LE kit, edition kits, Vellfire floor mat and extended warranty: "additional" lines, at
--     the letter's TKM + dealer values (they make up the advertised "benefits up to" figures).
--   * Non-target-linked Dealer / Business Head incentives (Camry CM / CS, Vellfire, LC ZX) are paid
--     on every car from the first, so they are dealer-only lines (never shown to the customer).
-- Left out, because a scheme line applies to every deal of its suffixes and these do not:
--   * Bulk deal scheme (5+ cars to one company): slabs 5-9 8,000+4,000; 10-14 12,000+8,000;
--     15-25 16,000+12,000; >25 20,000+16,000 (TKM + dealer), Glanza, Hyryder, Rumion and Crysta.
--   * Target-linked Dealer / Business Head schemes: Camry 35,000/car at 100% DSR (+25,000 on CS),
--     Vellfire 1,50,000/car at 100% DSR, LC ZX 2,50,000/car at 100% DSR.

create temp table dec26 (
  seq int primary key,
  model_code text not null,
  scheme text not null,
  suffixes text[],
  label text not null,
  code text,
  tkm numeric not null,
  dealer numeric not null,
  customer boolean not null default true,
  grp text,
  req_exchange boolean not null default false,
  req_scrap boolean not null default false
) on commit drop;

insert into dec26 values
  -- 1a. Hyryder, all hybrid grades
  (101, 'D22', 'Customer promotion - Hybrid', '{D22U4,D22U5,D22U6}', 'Sales discount', 'consumer', 34000, 34000, true, null, false, false),
  (102, 'D22', 'Customer promotion - Hybrid', '{D22U4,D22U5,D22U6}', 'TFS low-interest subvention (5.99%)', null, 12500, 0, true, 'tfs_subvention', false, false),
  (103, 'D22', 'Customer promotion - Hybrid', '{D22U4,D22U5,D22U6}', 'Exchange bonus (any make / model)', 'exchange', 10000, 10000, true, 'exchange_scrappage_loyalty', true, false),
  (104, 'D22', 'Customer promotion - Hybrid', '{D22U4,D22U5,D22U6}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 10000, 10000, true, 'exchange_scrappage_loyalty', false, true),
  (105, 'D22', 'Customer promotion - Hybrid', '{D22U4,D22U5,D22U6}', 'TGA', 'additional', 10000, 0, true, null, false, false),
  (106, 'D22', 'Customer promotion - Hybrid', '{D22U4,D22U5,D22U6}', 'Loyalty exchange bonus (Toyota to Hyryder)', 'loyalty', 20000, 0, true, 'exchange_scrappage_loyalty', true, false),
  -- 1b. Hyryder G and V Neo Drive (G(O) and V suffixes)
  (111, 'D22', 'Customer promotion - G & V Neo Drive', '{D22BA,D22BB,D22BC,D22BD,D22BE}', 'Sales discount', 'consumer', 7500, 7500, true, null, false, false),
  (112, 'D22', 'Customer promotion - G & V Neo Drive', '{D22BA,D22BB,D22BC,D22BD,D22BE}', 'Exchange bonus (any make / model)', 'exchange', 10000, 10000, true, 'exchange_scrappage_loyalty', true, false),
  (113, 'D22', 'Customer promotion - G & V Neo Drive', '{D22BA,D22BB,D22BC,D22BD,D22BE}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 10000, 10000, true, 'exchange_scrappage_loyalty', false, true),
  (114, 'D22', 'Customer promotion - G & V Neo Drive', '{D22BA,D22BB,D22BC,D22BD,D22BE}', 'TFS low-interest subvention (7.65%)', null, 2000, 0, true, 'tfs_subvention', false, false),
  -- 1c. Hyryder S Neo Drive
  (121, 'D22', 'Customer promotion - S Neo Drive', '{D22BF,D22BG}', 'Sales discount', 'consumer', 10000, 10000, true, null, false, false),
  (122, 'D22', 'Customer promotion - S Neo Drive', '{D22BF,D22BG}', 'Exchange bonus (any make / model)', 'exchange', 10000, 10000, true, 'exchange_scrappage_loyalty', true, false),
  (123, 'D22', 'Customer promotion - S Neo Drive', '{D22BF,D22BG}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 10000, 10000, true, 'exchange_scrappage_loyalty', false, true),
  (124, 'D22', 'Customer promotion - S Neo Drive', '{D22BF,D22BG}', 'TFS low-interest subvention (7.65%)', null, 2000, 0, true, 'tfs_subvention', false, false),
  -- 1d. Hyryder E Neo Drive
  (131, 'D22', 'Customer promotion - E Neo Drive', '{D22BH}', 'Sales discount', 'consumer', 4000, 4000, true, null, false, false),
  (132, 'D22', 'Customer promotion - E Neo Drive', '{D22BH}', 'Exchange bonus (any make / model)', 'exchange', 17500, 2500, true, 'exchange_scrappage_loyalty', true, false),
  (133, 'D22', 'Customer promotion - E Neo Drive', '{D22BH}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 17500, 2500, true, 'exchange_scrappage_loyalty', false, true),
  (134, 'D22', 'Customer promotion - E Neo Drive', '{D22BH}', 'TFS low-interest subvention (7.65%)', null, 2000, 0, true, 'tfs_subvention', false, false),
  -- 1e. Hyryder CNG
  (141, 'D22', 'Customer promotion - CNG', '{D22C7,D22C8}', 'Sales discount', 'consumer', 7500, 7500, true, null, false, false),
  (142, 'D22', 'Customer promotion - CNG', '{D22C7,D22C8}', 'Exchange bonus (any make / model)', 'exchange', 10000, 10000, true, 'exchange_scrappage_loyalty', true, false),
  (143, 'D22', 'Customer promotion - CNG', '{D22C7,D22C8}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 10000, 10000, true, 'exchange_scrappage_loyalty', false, true),
  (144, 'D22', 'Customer promotion - CNG', '{D22C7,D22C8}', 'TFS low-interest subvention (7.65%)', null, 2000, 0, true, 'tfs_subvention', false, false),
  -- 2a. Taisor Turbo
  (201, 'D27', 'Customer promotion - Turbo', '{D27QA,D27QB,D27QC,D27QD}', 'Sales discount', 'consumer', 17500, 12500, true, null, false, false),
  (202, 'D27', 'Customer promotion - Turbo', '{D27QA,D27QB,D27QC,D27QD}', 'Exchange bonus (any make / model)', 'exchange', 7500, 7500, true, 'exchange_scrappage_loyalty', true, false),
  (203, 'D27', 'Customer promotion - Turbo', '{D27QA,D27QB,D27QC,D27QD}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 7500, 7500, true, 'exchange_scrappage_loyalty', false, true),
  (204, 'D27', 'Customer promotion - Turbo', '{D27QA,D27QB,D27QC,D27QD}', 'Corporate / Govt. employee / Rural', 'corporate', 2500, 2500, true, null, false, false),
  (205, 'D27', 'Customer promotion - Turbo', '{D27QA,D27QB,D27QC,D27QD}', 'LE kit', 'additional', 5000, 5000, true, null, false, false),
  (206, 'D27', 'Customer promotion - Turbo', '{D27QA,D27QB,D27QC,D27QD}', 'Loyalty exchange bonus (Toyota to Taisor)', 'loyalty', 30000, 0, true, 'exchange_scrappage_loyalty', true, false),
  -- 2b. Taisor CNG
  (211, 'D27', 'Customer promotion - CNG', '{D27Q0}', 'Sales discount', 'consumer', 5000, 5000, true, null, false, false),
  (212, 'D27', 'Customer promotion - CNG', '{D27Q0}', 'Exchange bonus (any make / model)', 'exchange', 5000, 5000, true, 'exchange_scrappage_loyalty', true, false),
  (213, 'D27', 'Customer promotion - CNG', '{D27Q0}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 5000, 5000, true, 'exchange_scrappage_loyalty', false, true),
  (214, 'D27', 'Customer promotion - CNG', '{D27Q0}', 'Corporate / Govt. employee / Rural', 'corporate', 2500, 2500, true, null, false, false),
  (215, 'D27', 'Customer promotion - CNG', '{D27Q0}', 'LE kit', 'additional', 5000, 5000, true, null, false, false),
  (216, 'D27', 'Customer promotion - CNG', '{D27Q0}', 'Loyalty exchange bonus (Toyota to Taisor)', 'loyalty', 30000, 0, true, 'exchange_scrappage_loyalty', true, false),
  -- 2c. Taisor non-turbo, excluding CNG
  (221, 'D27', 'Customer promotion - Non-turbo', '{D27QE,D27QF,D27QG,D27QH,D27QI}', 'Sales discount', 'consumer', 10000, 10000, true, null, false, false),
  (222, 'D27', 'Customer promotion - Non-turbo', '{D27QE,D27QF,D27QG,D27QH,D27QI}', 'Exchange bonus (any make / model)', 'exchange', 5000, 5000, true, 'exchange_scrappage_loyalty', true, false),
  (223, 'D27', 'Customer promotion - Non-turbo', '{D27QE,D27QF,D27QG,D27QH,D27QI}', 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 5000, 5000, true, 'exchange_scrappage_loyalty', false, true),
  (224, 'D27', 'Customer promotion - Non-turbo', '{D27QE,D27QF,D27QG,D27QH,D27QI}', 'Corporate / Govt. employee / Rural', 'corporate', 2500, 2500, true, null, false, false),
  (225, 'D27', 'Customer promotion - Non-turbo', '{D27QE,D27QF,D27QG,D27QH,D27QI}', 'LE kit', 'additional', 5000, 5000, true, null, false, false),
  (226, 'D27', 'Customer promotion - Non-turbo', '{D27QE,D27QF,D27QG,D27QH,D27QI}', 'Loyalty exchange bonus (Toyota to Taisor)', 'loyalty', 30000, 0, true, 'exchange_scrappage_loyalty', true, false),
  -- 3. Rumion, all grades including CNG
  (301, 'A15', 'Customer promotion', null, 'Sales discount', 'consumer', 5000, 5000, true, null, false, false),
  (302, 'A15', 'Customer promotion', null, 'Exchange bonus (any make / model)', 'exchange', 5000, 5000, true, 'exchange_scrappage_loyalty', true, false),
  (303, 'A15', 'Customer promotion', null, 'Scrappage offer (1.5% of ex-showroom, max 20,000)', 'scrappage', 5000, 5000, true, 'exchange_scrappage_loyalty', false, true),
  (304, 'A15', 'Customer promotion', null, 'Loyalty bonus', 'loyalty', 2000, 2000, true, null, false, false),
  -- 5a / 5b. Camry CM (2026 VINs)
  (501, 'CMR', 'Customer promotion - CM', '{CMRCM}', 'TFS subvention (6.99%) or cash benefit', 'consumer', 100000, 50000, true, null, false, false),
  (502, 'CMR', 'Customer promotion - CM', '{CMRCM}', 'Elegant Edition kit', 'additional', 22845, 22845, true, null, false, false),
  (511, 'CMR', 'Dealer / BH incentive (non-target) - CM', '{CMRCM}', 'Dealer / BH incentive, non-target linked', null, 110000, 0, false, null, false, false),
  -- 5c / 5d. Camry CS (2026 VINs)
  (521, 'CMR', 'Customer promotion - CS', '{CMRCS}', 'TFS subvention (6.99%) or cash benefit', 'consumer', 100000, 50000, true, null, false, false),
  (522, 'CMR', 'Customer promotion - CS', '{CMRCS}', 'Sprint Edition kit', 'additional', 59161, 59161, true, null, false, false),
  (531, 'CMR', 'Dealer / BH incentive (non-target) - CS', '{CMRCS}', 'Dealer / BH incentive, non-target linked', null, 150000, 0, false, null, false, false),
  -- 6a / 6b. Vellfire, all suffixes
  (601, 'VEL', 'Customer promotion', null, 'Floor mat TGA (100% fitment)', 'additional', 22436, 7479, true, null, false, false),
  (602, 'VEL', 'Customer promotion', null, 'Extended warranty', 'additional', 144574, 144574, true, null, false, false),
  (611, 'VEL', 'Dealer / BH incentive (non-target)', null, 'Dealer / BH incentive, non-target linked', null, 50000, 0, false, null, false, false),
  -- 7a / 7b. Land Cruiser 300 ZX
  (701, 'LCR', 'Customer promotion - ZX', '{LCRLY,LCRLZ}', 'Extended warranty', 'additional', 268500, 268500, true, null, false, false),
  (711, 'LCR', 'Dealer / BH incentive (non-target) - ZX', '{LCRLY,LCRLZ}', 'Dealer / BH incentive, non-target linked', null, 100000, 0, false, null, false, false);

do $$
declare
  r record;
  l record;
  v_model uuid;
  v_scheme uuid;
  v_line uuid;
begin
  for r in select distinct model_code, scheme, suffixes from dec26 order by model_code, scheme loop
    select id into v_model from models where tkm_model_code = r.model_code;
    if v_model is null then
      raise exception 'No model with TKM code %', r.model_code;
    end if;
    if exists (select 1 from unnest(coalesce(r.suffixes, '{}')) s
               where not exists (select 1 from variants v where v.model_id = v_model and v.suffix = s)) then
      raise exception 'Unknown suffix in % / %', r.model_code, r.scheme;
    end if;
    -- Re-running replaces December's revision of the scheme (its lines and conditions go with it).
    delete from schemes where model_id = v_model and name = r.scheme
      and suffix_scope_list is not distinct from r.suffixes and valid_from = date '2026-12-01';
    if exists (select 1 from schemes where model_id = v_model and name = r.scheme
               and suffix_scope_list is not distinct from r.suffixes
               and valid_from <= date '2026-12-31' and valid_to >= date '2026-12-01') then
      raise exception 'Another revision of % / % overlaps December 2026', r.model_code, r.scheme;
    end if;
    insert into schemes (model_id, name, suffix_scope_list, valid_from, valid_to)
    values (v_model, r.scheme, r.suffixes, date '2026-12-01', date '2026-12-31')
    returning id into v_scheme;

    for l in select * from dec26 d where d.model_code = r.model_code and d.scheme = r.scheme order by seq loop
      insert into scheme_line_items (scheme_id, line_type, scheme_master_code, tkm_share, dealer_share, is_customer_facing)
      values (v_scheme, l.label, l.code, l.tkm, l.dealer, l.customer)
      returning id into v_line;
      if l.grp is not null or l.req_exchange or l.req_scrap then
        insert into scheme_conditions (scheme_line_item_id, mutually_exclusive_group, requires_exchange, requires_scrap)
        values (v_line, l.grp, l.req_exchange, l.req_scrap);
      end if;
    end loop;
  end loop;
end;
$$;

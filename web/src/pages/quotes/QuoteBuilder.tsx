import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { ErrorBox, inr, rpc, rpcRows } from "@/ui";
import { PriceCard, type Priced } from "./shared";

export type { Priced } from "./shared";

// The quote builder on one screen (docs/ui-briefs/05): choices on the left, the live price on the right.
// The database prices every change (preview_quote_price), schemes and dealer discount included, and
// says who will have to approve them (quote_approval_preview). Saving creates the quote and, when
// schemes or a discount are chosen, asks for approval in one go (request_quote_approval): the schemes
// go to the Team Leader and the discount follows to the Outlet Head / Business Head on its own.

type Named = { id: string; name: string };
type Variant = { id: string; name: string; model_id: string; tkm_suffix_code: string | null; models: { name: string } | null };
export type Scheme = { id: string; label: string; category: string; amount: number; mutually_exclusive_group: string | null; requires_exchange: boolean; requires_scrap: boolean; is_foc: boolean };
type Accessory = { id: string; name: string; price: number; is_top: boolean; image_url: string | null };

const LIST_TYPES = [
  { id: "private", name: "Private" },
  { id: "commercial", name: "Commercial" },
  { id: "csd", name: "CSD" },
];
const RTO_TYPES = [
  { id: "NORMAL", name: "Normal" },
  { id: "BH", name: "BH series" },
  { id: "SCRAP", name: "Against scrap" },
  { id: "TRANSFER", name: "Transfer" },
  { id: "TRC", name: "TRC" },
];
const field = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm";
const label = "mb-1 block text-xs font-medium text-slate-600";

function Section({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {note && <span className="text-xs text-slate-500">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Pills<T extends string>({ value, options, onChange }: { value: T; options: { id: T; name: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`rounded-full border px-3 py-1 text-xs font-medium ${value === o.id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700 hover:border-slate-400"}`}
        >
          {o.name}
        </button>
      ))}
    </div>
  );
}

// Why a scheme cannot be picked with the current choices, or null when it can.
export function blockedBy(s: Scheme, picked: Scheme[], exchange: boolean, scrap: boolean): string | null {
  if (picked.some((p) => p.id === s.id)) return null;
  if ((s.requires_exchange || s.category === "exchange") && !exchange) return "Needs a car in exchange";
  if ((s.requires_scrap || s.category === "scrappage") && !scrap) return "Needs a scrap certificate (registration: against scrap)";
  if (s.mutually_exclusive_group && picked.some((p) => p.mutually_exclusive_group === s.mutually_exclusive_group)) return "Only one of exchange, scrappage and loyalty";
  if (s.category === "corporate" && picked.some((p) => p.category === "corporate")) return "One corporate offer per deal";
  if (s.category === "loyalty" && picked.some((p) => p.category === "loyalty")) return "One loyalty offer per deal";
  if (s.category === "exchange" && picked.some((p) => p.category === "scrappage")) return "Not with a scrappage offer";
  if (s.category === "scrappage" && picked.some((p) => p.category === "exchange")) return "Not with an exchange offer";
  return null;
}

export default function QuoteBuilder({ onSaved, enquiryId }: { onSaved: () => void; enquiryId?: string | null }) {
  const me = useCurrentEmployee();
  const navigate = useNavigate();
  const isManager = (me?.roleRank ?? 99) <= 4;
  const masters = useQuery(async () => {
    const [outlets, variants, colors, rto, financiers] = await Promise.all([
      supabase.from("outlets").select("id, name").eq("is_active", true).order("sort_order").order("name"),
      // TKM stock codes (FRNBK…) are reached through their sales variant + interior.
      supabase.from("variants").select("id, name, model_id, tkm_suffix_code, models(name)").eq("is_active", true).is("sales_variant_id", null).order("name"),
      supabase.from("colors").select("id, name").order("name"),
      supabase.from("rto_categories").select("id, name").order("name"),
      supabase.from("financiers").select("id, name").eq("is_active", true).order("name"),
    ]);
    return {
      outlets: must(outlets) as Named[],
      variants: must(variants) as unknown as Variant[],
      colors: must(colors) as Named[],
      rto: must(rto) as Named[],
      financiers: must(financiers) as Named[],
    };
  }, []);

  const [f, setF] = useState({
    customer_name: "",
    customer_mobile: "",
    outlet_id: "",
    model_id: "",
    variant_id: "",
    color_id: "",
    interior_color_id: "",
    price_list_type: "private",
    rto_category_id: "00000000-0000-0000-000b-000000000001",
    rto_type: "NORMAL",
    trc_amount: 0,
    insurance: "",
    include_extended_warranty: false,
    quantity: 1,
    preferred_financier_id: "",
    exchange_interest: false,
    model_year: "current",
    ceramic_coating_id: "",
    coupon_amount: 0,
    apply_mr_discount: false,
    dealer_discount: 0,
    note: "",
  });
  const [accessoryIds, setAccessoryIds] = useState<string[]>([]);
  const [vasIds, setVasIds] = useState<string[]>([]);
  const [schemeIds, setSchemeIds] = useState<string[]>([]);
  const [accSearch, setAccSearch] = useState("");
  const [allAcc, setAllAcc] = useState(false);
  const [more, setMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  useEffect(() => {
    if (!f.outlet_id && me?.outletId && !enquiryId) set({ outlet_id: me.outletId });
  }, [me?.outletId, f.outlet_id, enquiryId]);
  const enquiry = useQuery(
    async () =>
      enquiryId
        ? rpc<{ enquiry: { outlet_id: string; model: string | null }; customer: { name: string; mobile: string } }>("enquiry_detail", { p_enquiry_id: enquiryId }, { refresh: false })
        : null,
    [enquiryId],
  );
  useEffect(() => {
    const d = enquiry.data;
    if (!d) return;
    const model = masters.data?.variants.find((v) => v.models?.name && v.models.name === d.enquiry.model)?.model_id ?? "";
    set({ customer_name: d.customer.name, customer_mobile: d.customer.mobile, outlet_id: d.enquiry.outlet_id, ...(model && !f.model_id ? { model_id: model } : {}) });
  }, [enquiry.data, masters.data]);

  const models = useMemo(() => {
    const m = new Map<string, string>();
    for (const v of masters.data?.variants ?? []) if (v.models?.name) m.set(v.model_id, v.models.name);
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [masters.data]);
  const variant = masters.data?.variants.find((v) => v.id === f.variant_id);

  const options = useQuery(async () => {
    if (!variant) return null;
    const [acc, vas, ceramic, insurers, list, colours, interiors, schemes] = await Promise.all([
      rpcRows<Accessory>("accessories_for_variant", { p_variant_id: variant.id }),
      supabase.from("vas_products").select("id, name, price, model_id").eq("is_active", true).order("name"),
      supabase.from("ceramic_coating_prices").select("id, name, price").eq("model_id", variant.model_id).eq("is_active", true),
      rpcRows<{ provider_id: string; provider: string; premium: number; is_cheapest: boolean }>("insurance_quotes", { p_variant_id: variant.id }),
      supabase.from("price_list").select("insurance_options").eq("variant_id", variant.id).eq("list_type", f.price_list_type).order("effective_from", { ascending: false }).limit(1),
      supabase.from("variant_colors").select("color_id").eq("variant_id", variant.id),
      supabase.from("variant_interior_colors").select("interior_colors(id, name, is_active)").eq("variant_id", variant.id),
      rpcRows<Scheme>("quote_scheme_options", { p_variant_id: variant.id }),
    ]);
    const vasRows = (must(vas) as { id: string; name: string; price: number; model_id: string | null }[]).filter((v) => !v.model_id || v.model_id === variant.model_id);
    const listOpts = Object.keys(((must(list) as { insurance_options: Record<string, number> | null }[])[0]?.insurance_options ?? {}) as object);
    return {
      accessories: acc.sort((a, b) => Number(b.is_top) - Number(a.is_top) || a.name.localeCompare(b.name)),
      vas: vasRows,
      ceramic: must(ceramic) as { id: string; name: string; price: number }[],
      insurers,
      listOptions: listOpts,
      colourIds: new Set((must(colours) as { color_id: string }[]).map((c) => c.color_id)),
      interiors: (must(interiors) as unknown as { interior_colors: (Named & { is_active: boolean }) | (Named & { is_active: boolean })[] | null }[])
        .map((r) => (Array.isArray(r.interior_colors) ? r.interior_colors[0] : r.interior_colors))
        .filter((c): c is Named & { is_active: boolean } => !!c && c.is_active)
        .map((c) => ({ id: c.id, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      schemes,
    };
  }, [variant?.id, f.price_list_type]);

  // Insurance: the price list's own option by default (Premium when offered).
  useEffect(() => {
    const opts = options.data?.listOptions ?? [];
    if (!f.insurance && opts.length) set({ insurance: `list:${opts.includes("premium") ? "premium" : opts[0]}` });
  }, [options.data]);

  const scrap = f.rto_type === "SCRAP";
  const schemes = options.data?.schemes ?? [];
  const picked = schemes.filter((s) => schemeIds.includes(s.id));
  // Drop schemes that the latest choices make ineligible.
  useEffect(() => {
    const keep = picked.filter((s) => blockedBy(s, picked.filter((p) => p.id !== s.id), f.exchange_interest, scrap) === null).map((s) => s.id);
    if (keep.length !== schemeIds.length) setSchemeIds(keep);
  }, [f.exchange_interest, scrap, schemes.length]);

  const interiors = options.data?.interiors ?? [];
  const interiorId = interiors.length === 1 ? interiors[0].id : f.interior_color_id;
  const extras = useMemo(() => {
    const providerId = f.insurance.startsWith("insurer:") ? f.insurance.slice(8) : null;
    return {
      model_year: f.model_year,
      rto_type: f.rto_type,
      ...(f.rto_type === "TRC" ? { trc_amount: f.trc_amount } : {}),
      has_exchange: f.exchange_interest,
      has_scrap: scrap,
      ...(providerId ? { insurance_provider_id: providerId } : {}),
      ...(f.ceramic_coating_id ? { ceramic_coating_id: f.ceramic_coating_id } : {}),
      ...(f.coupon_amount > 0 ? { coupon_amount: f.coupon_amount } : {}),
      ...(f.apply_mr_discount ? { apply_mr_discount: true } : {}),
    };
  }, [f, scrap]);
  const insuranceOption = f.insurance.startsWith("list:") ? f.insurance.slice(5) : null;
  const base = {
    variant_id: f.variant_id,
    color_id: f.color_id,
    outlet_id: f.outlet_id,
    rto_category_id: f.rto_category_id,
    price_list_type: f.price_list_type,
    insurance_option: insuranceOption,
    include_extended_warranty: f.include_extended_warranty,
    accessory_ids: accessoryIds,
    vas_product_ids: vasIds,
    pricing_extras: extras,
  };
  const ready = !!(f.variant_id && f.color_id && f.outlet_id && (interiors.length === 0 || interiorId) && (f.rto_type !== "TRC" || f.trc_amount > 0));
  const payload = { ...base, selected_scheme_line_item_ids: schemeIds, dealer_discount: f.dealer_discount };
  const price = useQuery(() => (ready ? rpc<Priced>("preview_quote_price", { p: payload }, { refresh: false }) : Promise.resolve(null)), [ready, JSON.stringify(payload)]);
  const schemeAmount = Number(price.data?.scheme_discount_customer_facing ?? 0) + (picked.some((s) => s.is_foc) ? Number(price.data?.foc_amount ?? 0) : 0);
  const needs = useQuery(
    () =>
      ready && price.data && (schemeIds.length || f.dealer_discount > 0)
        ? rpc<{ schemes: string | null; dealer_discount: string | null }>(
            "quote_approval_preview",
            { p_outlet_id: f.outlet_id, p_scheme_amount: schemeIds.length ? Math.max(schemeAmount, 1) : 0, p_dealer_discount: f.dealer_discount, p_margin_floor_breached: price.data.margin_floor_breached },
            { refresh: false },
          )
        : Promise.resolve(null),
    [ready, schemeIds.join(), f.dealer_discount, f.outlet_id, price.data?.margin_floor_breached, schemeAmount],
  );

  if (!masters.data) return <p className="text-sm text-slate-400">Loading…</p>;
  const m = masters.data;
  const toggle = (list: string[], id: string, setList: (x: string[]) => void) => setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const colourOptions = options.data?.colourIds.size ? m.colors.filter((c) => options.data!.colourIds.has(c.id)) : m.colors;
  const variantsOfModel = m.variants.filter((v) => v.model_id === f.model_id);
  const accessories = (options.data?.accessories ?? []).filter((a) => !accSearch || a.name.toLowerCase().includes(accSearch.toLowerCase()));
  const shownAcc = allAcc || accSearch ? accessories : accessories.filter((a) => a.is_top || accessoryIds.includes(a.id)).slice(0, 12);
  const approvers = [needs.data?.schemes && `${needs.data.schemes} (schemes)`, needs.data?.dealer_discount && `${needs.data.dealer_discount} (discount)`].filter(Boolean) as string[];
  const askWho = needs.data?.schemes ?? needs.data?.dealer_discount ?? null;
  const canSave = ready && !!price.data && !!f.customer_name.trim() && !!me && !saving;

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const { data, error } = await supabase
        .from("quotes")
        .insert({
          outlet_id: f.outlet_id,
          employee_id: me!.id,
          customer_name: f.customer_name.trim(),
          customer_mobile: f.customer_mobile.trim() || null,
          variant_id: f.variant_id,
          color_id: f.color_id,
          interior_color_id: interiorId || null,
          rto_category_id: f.rto_category_id,
          price_list_type: f.price_list_type,
          insurance_option: insuranceOption,
          include_extended_warranty: f.include_extended_warranty,
          accessory_ids: accessoryIds,
          vas_product_ids: vasIds,
          pricing_extras: extras,
          quantity: f.quantity,
          source: "web",
          preferred_financier_id: f.preferred_financier_id || null,
          exchange_interest: f.exchange_interest,
          ...(enquiryId ? { enquiry_id: enquiryId } : {}),
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      if (schemeIds.length || f.dealer_discount > 0) {
        try {
          await rpc("request_quote_approval", { p_quote_id: data.id, p_scheme_line_item_ids: schemeIds, p_dealer_discount: f.dealer_discount || null, p_note: f.note || null });
        } catch (e) {
          // The quote is saved; the approval can be asked again from its page.
          navigate(`/quotes/${data.id}?ask_error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`);
          return;
        }
      }
      onSaved();
      navigate(`/quotes/${data.id}`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const saveButton = (
    <div className="space-y-2">
      {approvers.length > 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Needs approval: <b>{approvers.join(", then ")}</b>. Saving asks for it; you get the answer in My work.
        </p>
      )}
      {approvers.length > 0 && (
        <textarea value={f.note} onChange={(e) => set({ note: e.target.value })} rows={2} placeholder="Note for the approver (competitor offer, customer's budget…)" className={field} />
      )}
      <button type="button" disabled={!canSave} onClick={() => void save()} className="w-full rounded-md bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40">
        {saving ? "Saving…" : askWho ? `Save and ask ${askWho}` : "Save quote"}
      </button>
      {!f.customer_name.trim() && ready && <p className="text-xs text-slate-500">Add the customer's name to save.</p>}
      {saveError && <p className="text-xs text-red-600">{saveError}</p>}
    </div>
  );

  return (
    <div className="grid gap-4 pb-20 lg:grid-cols-[1fr_380px] lg:pb-0">
      <div className="space-y-4">
        {enquiry.data && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Quote for {enquiry.data.customer.name}'s enquiry{enquiry.data.enquiry.model ? ` (${enquiry.data.enquiry.model})` : ""}. Saving it moves the enquiry to "quoted".
          </p>
        )}
        <Section title="Customer">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className={label}>Name</label>
              <input className={field} value={f.customer_name} onChange={(e) => set({ customer_name: e.target.value })} />
            </div>
            <div>
              <label className={label}>Mobile</label>
              <input className={field} inputMode="tel" value={f.customer_mobile} onChange={(e) => set({ customer_mobile: e.target.value })} />
            </div>
            <div>
              <label className={label}>Branch</label>
              <select className={field} value={f.outlet_id} onChange={(e) => set({ outlet_id: e.target.value })}>
                <option value="">Choose…</option>
                {m.outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name.replace(/^Rajesh Toyota\s*-\s*/i, "")}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Section>

        <Section title="Car">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={label}>Model</label>
              <select
                className={field}
                value={f.model_id}
                onChange={(e) => {
                  set({ model_id: e.target.value, variant_id: "", color_id: "", interior_color_id: "", ceramic_coating_id: "", insurance: "" });
                  setAccessoryIds([]);
                  setVasIds([]);
                  setSchemeIds([]);
                }}
              >
                <option value="">Choose…</option>
                {models.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>Variant</label>
              <select
                className={field}
                value={f.variant_id}
                disabled={!f.model_id}
                onChange={(e) => {
                  set({ variant_id: e.target.value, color_id: "", interior_color_id: "", ceramic_coating_id: "", insurance: "" });
                  setAccessoryIds([]);
                  setVasIds([]);
                  setSchemeIds([]);
                }}
              >
                <option value="">{f.model_id ? "Choose…" : "Pick a model first"}</option>
                {variantsOfModel.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.tkm_suffix_code ? ` (${v.tkm_suffix_code})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>Colour</label>
              <select className={field} value={f.color_id} disabled={!f.variant_id} onChange={(e) => set({ color_id: e.target.value })}>
                <option value="">Choose…</option>
                {colourOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>Interior</label>
              {interiors.length > 1 ? (
                <select className={field} value={f.interior_color_id} onChange={(e) => set({ interior_color_id: e.target.value })}>
                  <option value="">Choose…</option>
                  {interiors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="py-2 text-sm text-slate-500">{interiors[0]?.name ?? "—"}</p>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            <div>
              <span className={label}>Price list</span>
              <Pills value={f.price_list_type} options={LIST_TYPES} onChange={(v) => set({ price_list_type: v, insurance: "" })} />
            </div>
            <div>
              <span className={label}>Registration</span>
              <Pills value={f.rto_type} options={RTO_TYPES} onChange={(v) => set({ rto_type: v })} />
            </div>
            {f.rto_type === "TRC" && (
              <div>
                <label className={label}>TRC amount (₹, replaces RTO)</label>
                <input type="number" min={0} step="1" className={`${field} w-40`} value={f.trc_amount || ""} onChange={(e) => set({ trc_amount: Number(e.target.value) || 0 })} />
              </div>
            )}
          </div>
        </Section>

        {options.data && (
          <Section title="Insurance and protection">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={label}>Insurance</label>
                <select className={field} value={f.insurance} onChange={(e) => set({ insurance: e.target.value })}>
                  <option value="">No insurance</option>
                  {options.data.listOptions.map((o) => (
                    <option key={o} value={`list:${o}`}>
                      {o.replace("_3plus3", " 3+3").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                    </option>
                  ))}
                  {options.data.insurers.map((i) => (
                    <option key={i.provider_id} value={`insurer:${i.provider_id}`}>
                      {i.provider} {inr(i.premium)}
                      {i.is_cheapest ? " (cheapest)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              {options.data.ceramic.length > 0 && (
                <div>
                  <label className={label}>TGLOSS coating</label>
                  <select className={field} value={f.ceramic_coating_id} onChange={(e) => set({ ceramic_coating_id: e.target.value })}>
                    <option value="">None</option>
                    {options.data.ceramic.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {inr(c.price)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.include_extended_warranty} onChange={(e) => set({ include_extended_warranty: e.target.checked })} /> Extended warranty (T-Secure, 5th year)
            </label>
          </Section>
        )}

        {options.data && (
          <Section title="Accessories" note={accessoryIds.length ? `${accessoryIds.length} chosen` : undefined}>
            <input className={`${field} mb-2`} placeholder="Search accessories" value={accSearch} onChange={(e) => setAccSearch(e.target.value)} />
            <div className="grid gap-1 sm:grid-cols-2">
              {shownAcc.map((a) => (
                <label key={a.id} className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm ${accessoryIds.includes(a.id) ? "border-slate-900 bg-slate-50" : "border-slate-200"}`}>
                  <input type="checkbox" checked={accessoryIds.includes(a.id)} onChange={() => toggle(accessoryIds, a.id, setAccessoryIds)} />
                  {a.image_url && <img src={a.image_url} alt="" loading="lazy" className="h-8 w-10 rounded object-cover" />}
                  <span className="min-w-0 flex-1 truncate">{a.name}</span>
                  <span className="shrink-0 text-xs text-slate-500">{inr(a.price)}</span>
                </label>
              ))}
            </div>
            {!accSearch && accessories.length > shownAcc.length && (
              <button type="button" onClick={() => setAllAcc(true)} className="mt-2 text-xs text-sky-700 hover:underline">
                Show all {accessories.length}
              </button>
            )}
            {options.data.vas.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className={label}>Value-added services</p>
                <div className="grid gap-1 sm:grid-cols-2">
                  {options.data.vas.map((v) => (
                    <label key={v.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={vasIds.includes(v.id)} onChange={() => toggle(vasIds, v.id, setVasIds)} />
                      <span className="flex-1">{v.name}</span>
                      <span className="text-xs text-slate-500">{inr(v.price)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </Section>
        )}

        {options.data && (
          <Section title="Offers" note="Company schemes need the Team Leader">
            <label className="mb-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.exchange_interest} onChange={(e) => set({ exchange_interest: e.target.checked })} /> Customer has a car to exchange
            </label>
            {schemes.length === 0 ? (
              <p className="text-sm text-slate-500">No company schemes on this variant today.</p>
            ) : (
              <ul className="space-y-1">
                {schemes.map((s) => {
                  const on = schemeIds.includes(s.id);
                  const why = on ? null : blockedBy(s, picked, f.exchange_interest, scrap);
                  return (
                    <li key={s.id}>
                      <label className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${on ? "border-emerald-400 bg-emerald-50" : why ? "border-slate-100 bg-slate-50 text-slate-400" : "border-slate-200 hover:border-slate-300"}`}>
                        <input type="checkbox" checked={on} disabled={!!why} onChange={() => toggle(schemeIds, s.id, setSchemeIds)} />
                        <span className="flex-1">
                          {s.label}
                          {why && <span className="block text-xs">{why}</span>}
                        </span>
                        <span className={`text-sm font-medium ${on ? "text-emerald-700" : ""}`}>{s.is_foc ? `free (${inr(s.amount)})` : `− ${inr(s.amount)}`}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
        )}

        {options.data && (
          <Section title="Dealer discount" note={price.data ? `Room for discounts: ${inr(price.data.margin_available)}` : undefined}>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={label}>Additional dealer discount</label>
                <input className={field} type="number" min={0} inputMode="numeric" value={f.dealer_discount || ""} onChange={(e) => set({ dealer_discount: Math.max(0, Number(e.target.value) || 0) })} />
                {needs.data?.dealer_discount && <p className="mt-1 text-xs text-amber-800">Needs {needs.data.dealer_discount} approval</p>}
              </div>
              <div>
                <label className={label}>Coupon {price.data ? `(cap ${inr(price.data.coupon_cap)})` : ""}</label>
                <input className={field} type="number" min={0} inputMode="numeric" value={f.coupon_amount || ""} onChange={(e) => set({ coupon_amount: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <input type="checkbox" checked={f.apply_mr_discount} onChange={(e) => set({ apply_mr_discount: e.target.checked })} /> Pre-approved MR discount
              </label>
            </div>
          </Section>
        )}

        <section className="rounded-lg border border-slate-200 bg-white">
          <button type="button" onClick={() => setMore(!more)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-slate-900">
            More: fleet, finance, model year, RTO category
            <span className="text-slate-400">{more ? "▾" : "▸"}</span>
          </button>
          {more && (
            <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
              <div>
                <label className={label}>Number of cars</label>
                <input className={field} type="number" min={1} value={f.quantity} onChange={(e) => set({ quantity: Math.max(1, Number(e.target.value) || 1) })} />
              </div>
              <div>
                <label className={label}>Preferred financier</label>
                <select className={field} value={f.preferred_financier_id} onChange={(e) => set({ preferred_financier_id: e.target.value })}>
                  <option value="">None</option>
                  {m.financiers.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={label}>Model year</label>
                <select className={field} value={f.model_year} onChange={(e) => set({ model_year: e.target.value })}>
                  <option value="current">Current</option>
                  <option value="previous">Previous</option>
                </select>
              </div>
              <div>
                <label className={label}>RTO category</label>
                <select className={field} value={f.rto_category_id} onChange={(e) => set({ rto_category_id: e.target.value })}>
                  {m.rto.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </section>
      </div>

      <aside id="price" className="lg:sticky lg:top-4 lg:self-start">
        {price.error && <ErrorBox message={price.error} />}
        {!ready ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
            Pick the model, variant and colour{interiors.length > 1 ? " and interior" : ""} to see the on-road price.
          </div>
        ) : price.data ? (
          <PriceCard p={price.data} quantity={f.quantity} showMargin={isManager} footer={saveButton} />
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-400">Pricing…</div>
        )}
      </aside>

      {/* Phone: the total stays in view while choosing. */}
      {ready && price.data && (
        <a href="#price" className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between border-t border-slate-200 bg-white px-4 py-3 shadow-lg lg:hidden">
          <span>
            <span className="block text-[11px] uppercase text-slate-500">On-road</span>
            <span className="text-lg font-bold text-slate-900">{inr(price.data.total_amount)}</span>
          </span>
          <span className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white">{askWho ? "Review & ask" : "Review & save"}</span>
        </a>
      )}
    </div>
  );
}

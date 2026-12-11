import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { Loaded, fmtDateTime, inr, rpc, rpcRows } from "@/ui";
import { blockedBy, type Scheme } from "./QuoteBuilder";
import { stageTitle, standing, type QuoteRow } from "./Quotes";
import { ApprovalCard, PriceCard, StageTrack, age, quoteMessage, savings, shareUrl, whatsappHref, type InboxRow, type Priced } from "./shared";

type Quote = {
  id: string;
  customer_name: string;
  customer_mobile: string | null;
  customer_phone: string | null;
  employee_id: string;
  outlet_id: string;
  variant_id: string;
  color_id: string;
  rto_category_id: string;
  current_stage: string;
  quantity: number;
  source: string;
  exchange_interest: boolean;
  total_amount: number | null;
  dealer_discount: number;
  planned_dealer_discount: number;
  selected_scheme_line_item_ids: string[];
  pricing_extras: Record<string, unknown> | null;
  share_token: string;
  priced_snapshot: Priced | null;
  created_at: string;
  enquiry_id: string | null;
  variants: { name: string; model_id: string; tkm_suffix_code: string | null; models: { name: string } | null } | null;
  colors: { name: string } | null;
  employees: { name: string } | null;
  financiers: { name: string } | null;
};
type Version = {
  id: string;
  version_no: number;
  stage: string;
  total_amount: number;
  dealer_discount: number;
  created_at: string;
  approvals: { status: string; comment: string | null; counter_amount: number | null; request_note: string | null; decided_at: string | null; roles: { name: string } | null; approver: { name: string } | null } | null;
};
type Booking = { id: string; status: string; fleet_unit_no: number | null; total_amount: number | null; created_at: string };

export default function QuoteDetail() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const me = useCurrentEmployee();
  const data = useQuery(async () => {
    const [q, versions, bookings, editable, row, inbox] = await Promise.all([
      supabase
        .from("quotes")
        .select("*, variants(name, model_id, tkm_suffix_code, models(name)), colors(name), employees!quotes_employee_id_fkey(name), financiers(name)")
        .eq("id", id!)
        .single(),
      supabase
        .from("quote_versions")
        .select(
          "id, version_no, stage, total_amount, dealer_discount, created_at, approvals!quote_versions_approval_id_fkey(status, comment, counter_amount, request_note, decided_at, roles(name), approver:employees!approvals_approver_employee_id_fkey(name))",
        )
        .eq("quote_id", id!)
        .order("version_no"),
      supabase.from("bookings").select("id, status, fleet_unit_no, total_amount, created_at").eq("quote_id", id!).order("fleet_unit_no", { nullsFirst: true }),
      supabase.rpc("can_edit_quote", { p_quote_id: id }),
      rpcRows<QuoteRow>("quote_list", { p_search: null, p_limit: 1000 }).then((rows) => rows.find((r) => r.quote_id === id) ?? null),
      rpcRows<InboxRow>("approval_inbox", {}).then((rows) => rows.find((r) => r.quote_id === id) ?? null),
    ]);
    return {
      q: must(q) as unknown as Quote,
      versions: must(versions) as unknown as Version[],
      bookings: must(bookings) as Booking[],
      editable: must(editable) as { editable: boolean; reason?: string },
      row,
      inbox,
    };
  }, [id]);

  return (
    <Loaded q={data}>
      {({ q, versions, bookings, row, inbox }) => {
        const car = `${q.variants?.models?.name ?? ""} ${q.variants?.name ?? ""}`.trim();
        const state = row?.stage_state ?? "cleared";
        const mine = me?.id === q.employee_id;
        const isManager = (me?.roleRank ?? 99) <= 4;
        const s = row ? standing(row) : null;
        const live = bookings.filter((b) => b.status !== "cancelled");
        return (
          <div>
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <Link to="/quotes" className="text-xs text-slate-500 hover:underline">
                  ← Quotes
                </Link>
                <h1 className="text-lg font-semibold text-slate-900">
                  {q.customer_name} · {car}
                </h1>
                <p className="text-sm text-slate-500">
                  {q.colors?.name} · {q.employees?.name} · {fmtDateTime(q.created_at)}
                  {q.quantity > 1 && ` · fleet of ${q.quantity}`}
                  {q.exchange_interest && " · has a car to exchange"}
                  {q.financiers && ` · prefers ${q.financiers.name}`}
                  {q.enquiry_id && (
                    <>
                      {" · "}
                      <Link to={`/enquiries/${q.enquiry_id}`} className="text-sky-700 hover:underline">
                        enquiry
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <StageTrack stage={q.current_stage} state={state} waitingOn={row?.waiting_on} />
                {s && <span className="text-xs text-slate-600">{s.text}{row?.waiting_since && state === "pending" ? ` · ${age(row.waiting_since)}` : ""}</span>}
              </div>
            </div>
            {params.get("ask_error") && (
              <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">The quote is saved, but approval could not be asked: {params.get("ask_error")}. Ask again below.</p>
            )}

            <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
              <div className="space-y-4">
                {q.priced_snapshot && <PriceCard p={{ ...q.priced_snapshot, total_amount: Number(q.total_amount ?? q.priced_snapshot.total_amount) }} quantity={q.quantity} showMargin={isManager} />}
                <Share q={q} car={car} />
              </div>

              <div className="space-y-4">
                {inbox && <ApprovalCard r={inbox} onDone={data.reload} />}
                {mine && q.current_stage !== "final" && state !== "pending" && <NextStep q={q} state={state} onDone={data.reload} />}
                {state === "pending" && !inbox && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    Waiting for the {row?.waiting_on ?? "approver"} {row?.waiting_since ? `for ${age(row.waiting_since)}` : ""}
                    {row?.requested_amount ? ` · ${inr(row.requested_amount)} asked` : ""}.
                    {q.planned_dealer_discount > 0 && ` Once approved, the dealer discount of ${inr(q.planned_dealer_discount)} goes for approval by itself.`}
                  </div>
                )}
                {q.current_stage === "final" && <Bookings q={q} bookings={bookings} live={live} mine={mine} onDone={data.reload} />}
                <History versions={versions} />
              </div>
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

// The consultant's next move: ask for schemes and / or a dealer discount, or make the quote final.
function NextStep({ q, state, onDone }: { q: Quote; state: string; onDone: () => void }) {
  const atBasic = q.current_stage === "basic";
  const schemesOpen = atBasic || (q.current_stage === "with_schemes" && state === "rejected");
  const [schemeIds, setSchemeIds] = useState<string[]>(q.selected_scheme_line_item_ids ?? []);
  const [discount, setDiscount] = useState<number>(q.current_stage === "with_dealer_discount" ? Number(q.dealer_discount) : 0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opts = useQuery(() => (schemesOpen ? rpcRows<Scheme>("quote_scheme_options", { p_variant_id: q.variant_id }) : Promise.resolve([] as Scheme[])), [q.variant_id, schemesOpen]);
  const exchange = !!q.pricing_extras?.has_exchange || q.exchange_interest;
  const scrap = q.pricing_extras?.rto_type === "SCRAP";
  const picked = (opts.data ?? []).filter((s) => schemeIds.includes(s.id));
  const changed = schemesOpen && schemeIds.length > 0;
  const canFinal = state === "cleared" && !changed && !discount;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">Next step</h2>
      {state === "rejected" && <p className="mt-1 text-sm text-red-700">The last request was rejected. Change it and ask again, or make the quote final as it was.</p>}
      {schemesOpen && (opts.data?.length ?? 0) > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-xs font-medium text-slate-600">Company schemes (Team Leader)</p>
          <ul className="space-y-1">
            {opts.data!.map((s) => {
              const on = schemeIds.includes(s.id);
              const why = on ? null : blockedBy(s, picked, exchange, scrap);
              return (
                <li key={s.id}>
                  <label className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${on ? "border-emerald-400 bg-emerald-50" : why ? "border-slate-100 text-slate-400" : "border-slate-200"}`}>
                    <input type="checkbox" checked={on} disabled={!!why} onChange={() => setSchemeIds(on ? schemeIds.filter((x) => x !== s.id) : [...schemeIds, s.id])} />
                    <span className="flex-1">
                      {s.label}
                      {why && <span className="block text-xs">{why}</span>}
                    </span>
                    <span>{s.is_foc ? "free" : `− ${inr(s.amount)}`}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs font-medium text-slate-600">
          Dealer discount
          <input type="number" min={0} inputMode="numeric" value={discount || ""} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))} className="mt-1 block w-40 rounded-md border border-slate-300 px-2.5 py-2 text-sm" />
        </label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the approver" className="min-w-0 flex-1 rounded-md border border-slate-300 px-2.5 py-2 text-sm" />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || (!changed && !discount)}
          onClick={() => run(() => rpc("request_quote_approval", { p_quote_id: q.id, p_scheme_line_item_ids: schemesOpen ? schemeIds : null, p_dealer_discount: discount || null, p_note: note || null }))}
          className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          Ask for approval
        </button>
        <button type="button" disabled={busy || !canFinal} onClick={() => run(() => rpc("finalize_quote", { p_quote_id: q.id }))} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 disabled:opacity-40">
          Make final
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}

// WhatsApp, link and PDF for the customer.
function Share({ q, car }: { q: Quote; car: string }) {
  const [copied, setCopied] = useState(false);
  const link = shareUrl(q.share_token);
  const mobile = q.customer_mobile ?? q.customer_phone;
  const text = quoteMessage({ customer_name: q.customer_name, car, colour: q.colors?.name ?? "", total: q.total_amount, save: savings(q.priced_snapshot), link, consultant: q.employees?.name });
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">Send to the customer</h2>
      <p className="mt-0.5 text-xs text-slate-500">A clean page with the car, the on-road price, offers, an EMI estimate and the validity date. No margins.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={whatsappHref(mobile, text)} target="_blank" rel="noreferrer" className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
          WhatsApp
        </a>
        <button
          type="button"
          onClick={() => void navigator.clipboard?.writeText(link).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800"
        >
          {copied ? "Copied ✓" : "Copy link"}
        </button>
        <a href={`${link}?print=1`} target="_blank" rel="noreferrer" className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800">
          PDF
        </a>
      </div>
    </section>
  );
}

function Bookings({ q, bookings, live, mine, onDone }: { q: Quote; bookings: Booking[]; live: Booking[]; mine: boolean; onDone: () => void }) {
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">
        Booking{q.quantity > 1 ? `s · ${live.length} of ${q.quantity}` : ""}
      </h2>
      {bookings.length === 0 && <p className="mt-1 text-sm text-slate-500">The quote is final. Book it when the customer pays the booking amount.</p>}
      <ul className="mt-2 divide-y divide-slate-100 text-sm">
        {bookings.map((b) => (
          <li key={b.id} className="flex items-center justify-between py-1.5">
            <span>
              {b.fleet_unit_no ? `Car ${b.fleet_unit_no} · ` : ""}
              {fmtDateTime(b.created_at)}
              <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${b.status === "cancelled" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-800"}`}>{b.status}</span>
            </span>
            <Link to={`/reports/bookings/${b.id}`} className="text-sky-700 hover:underline">
              Open
            </Link>
          </li>
        ))}
      </ul>
      {mine && live.length === 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          <input type="number" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Booking amount" className="w-40 rounded-md border border-slate-300 px-2.5 py-2 text-sm" />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () =>
                must(
                  await supabase.from("bookings").insert({
                    quote_id: q.id,
                    outlet_id: q.outlet_id,
                    employee_id: q.employee_id,
                    variant_id: q.variant_id,
                    color_id: q.color_id,
                    rto_category_id: q.rto_category_id,
                    payment_amount: amount ? Number(amount) : null,
                    status: "booked",
                  }),
                ),
              )
            }
            className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            Book
          </button>
        </div>
      )}
      {live.length > 0 && live.length < q.quantity && (
        <button type="button" disabled={busy} onClick={() => run(() => rpc("expand_booking_to_fleet", { p_booking_id: live[0].id }))} className="mt-2 rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white">
          Create the other {q.quantity - live.length} bookings
        </button>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}

function History({ versions }: { versions: Version[] }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">History</h2>
      {versions.length === 0 && <p className="mt-1 text-sm text-slate-500">Saved; nothing asked yet.</p>}
      <ol className="mt-2 space-y-2 text-sm">
        {[...versions].reverse().map((v) => {
          const a = v.approvals;
          return (
            <li key={v.id} className="flex gap-3">
              <span className="w-28 shrink-0 text-xs text-slate-500">{fmtDateTime(v.created_at)}</span>
              <span className="flex-1">
                <span className="font-medium text-slate-900">{stageTitle(v.stage)}</span> · {inr(v.total_amount)}
                {Number(v.dealer_discount) > 0 && <span className="text-slate-500"> · discount {inr(v.dealer_discount)}</span>}
                {a && (
                  <span className="block text-xs text-slate-600">
                    {a.roles?.name}: <b className={a.status === "approved" ? "text-emerald-700" : a.status === "rejected" ? "text-red-700" : "text-amber-700"}>{a.status}</b>
                    {a.approver?.name ? ` by ${a.approver.name}` : ""}
                    {a.counter_amount ? ` at ${inr(a.counter_amount)}` : ""}
                    {a.comment ? ` — ${a.comment}` : ""}
                    {a.request_note && <span className="block text-slate-500">Asked with: “{a.request_note}”</span>}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

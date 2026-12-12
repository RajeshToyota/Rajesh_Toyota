import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { Chip, ErrorBox, Loaded, PageHeader, fmtDate, fmtDateTime, inputCls, inr, rpc, todayIst } from "@/ui";
import { Field, useAction } from "@/pages/bookings/hold-cancel/shared";
import { Section, SourceBadge, km, lakh, openPhoto, uploadStockDoc } from "./shared";
import { Papers } from "./Stock";

// A used car in stock (docs/ui-briefs/12): its papers, the refurbishment work against the office's
// estimate, the listing, the sale and the profit, and the approver's reverts.

type Doc = { slot: string; label: string; storage_path: string | null; not_applicable: boolean; can_be_na: boolean; done: boolean };
type Page = {
  id: string;
  evaluation_id: string;
  reg_no: string;
  status: string;
  procurement_price: number;
  procured_on: string;
  refurbishment_cost: number;
  listed_price: number | null;
  sold_price: number | null;
  sold_on: string | null;
  sale_type: string | null;
  buyer_name: string | null;
  buyer_mobile: string | null;
  notes: string | null;
  exchange_receipt_id: string | null;
  outlet: string;
  car: string;
  mfg_year: number | null;
  odometer_km: number | null;
  owners: number | null;
  fuel: string | null;
  transmission: string | null;
  colour: string | null;
  insurance_valid_till: string | null;
  hypothecated_to: string | null;
  is_accidental: boolean | null;
  utrust: boolean;
  from_customer: string;
  source: string;
  booking_id: string | null;
  booking_no: string | null;
  evaluator_price: number | null;
  refurb_estimate: number | null;
  refurb_work: string | null;
  procured_by_name: string | null;
  days_in_stock: number;
  documents: Doc[];
  refurb_items: { work: string; amount: number; created_at: string; by_name: string | null }[];
  events: { event: string; reason: string | null; created_at: string; by_name: string | null }[];
  market: { sold: { count: number; median: number | null; median_profit: number | null } };
  can_edit: boolean;
  can_approve: boolean;
};

const STEPS = [
  { id: "in_stock", label: "Bought in" },
  { id: "refurbishing", label: "Refurbishing" },
  { id: "listed", label: "Listed" },
  { id: "sold", label: "Sold" },
];

export default function StockCar() {
  const { id = "" } = useParams();
  const q = useQuery(() => rpc<Page>("used_car_page", { p_id: id }, { refresh: false }), [id]);
  return <Loaded q={q}>{(p) => <Body p={p} reload={q.reload} />}</Loaded>;
}

function Body({ p, reload }: { p: Page; reload: () => void }) {
  const live = !["sold", "returned"].includes(p.status);
  const stepAt = STEPS.findIndex((s) => s.id === p.status);
  const docsDone = p.documents.filter((d) => d.done).length;
  return (
    <div>
      <PageHeader
        title={`${p.reg_no} · ${p.car}`}
        note={
          <span className="flex flex-wrap items-center gap-2">
            <Link to="/used-cars/stock" className="text-blue-700 hover:underline">‹ Used Car Stock</Link>
            <SourceBadge source={p.source} />
            {p.utrust && <Chip tone="emerald">U Trust</Chip>}
            {p.is_accidental && <Chip tone="red">Accidental</Chip>}
            <span>
              {[p.mfg_year, km(p.odometer_km), p.owners && `${p.owners} owner${p.owners > 1 ? "s" : ""}`, p.fuel, p.transmission, p.colour].filter(Boolean).join(" · ")}
            </span>
          </span>
        }
      />
      <ol className="mb-4 flex items-center gap-1 text-xs">
        {p.status === "returned" ? (
          <Chip tone="slate">Returned — stock-in reverted</Chip>
        ) : (
          STEPS.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1">
              <span className={`rounded-full px-3 py-1 font-medium ${i < stepAt ? "bg-slate-700 text-white" : i === stepAt ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500"}`}>{s.label}</span>
              {i < STEPS.length - 1 && <span className="text-slate-300">—</span>}
            </li>
          ))
        )}
        <span className="ml-3 text-slate-500">{p.days_in_stock} days in stock</span>
      </ol>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div>
          <Section title={`Papers · ${docsDone}/9`} aside={<Papers done={docsDone} />}>
            <Docs p={p} reload={reload} />
          </Section>
          <Section title="Refurbishment">
            <Refurb p={p} live={live} reload={reload} />
          </Section>
          {live && p.can_edit && (
            <Section title={p.status === "listed" ? "Listing and sale" : "List for sale"}>
              <ListSell p={p} reload={reload} />
            </Section>
          )}
          {p.status === "sold" && (
            <Section title="Sale">
              <p className="text-sm">
                Sold to <b>{p.buyer_name}</b> {p.buyer_mobile && `(${p.buyer_mobile})`} on {fmtDate(p.sold_on)} for <b>{inr(p.sold_price)}</b> · {p.sale_type === "B2B" ? "to a dealer (B2B)" : "to a customer (B2C)"}
              </p>
            </Section>
          )}
          <Reverts p={p} reload={reload} />
        </div>
        <div>
          <Profit p={p} />
          <Section title="Bought">
            <dl className="space-y-1 text-sm">
              <Row k="From">{p.from_customer}</Row>
              {p.booking_id && (
                <Row k="Against booking">
                  <Link to={`/bookings/${p.booking_id}`} className="text-blue-700 hover:underline">
                    {p.booking_no ?? "Open booking"}
                  </Link>
                </Row>
              )}
              <Row k="On">{fmtDate(p.procured_on)} by {p.procured_by_name ?? "—"}</Row>
              <Row k="Valued / paid">{inr(p.evaluator_price)} / {inr(p.procurement_price)}</Row>
              {p.exchange_receipt_id && <Row k="Exchange receipt">posted on the booking</Row>}
              <Row k="Loan with">{p.hypothecated_to ?? "None"}</Row>
              <Row k="Insurance till">{fmtDate(p.insurance_valid_till)}</Row>
              {p.notes && <Row k="Collected">{p.notes}</Row>}
            </dl>
            <Link to={`/used-cars/exchange/board?car=${p.evaluation_id}`} className="mt-2 inline-block text-xs text-blue-700 underline">
              Inspection and negotiation
            </Link>
          </Section>
          {p.events.length > 0 && (
            <Section title="History">
              <ul className="space-y-1 text-xs text-slate-600">
                {p.events.map((e, i) => (
                  <li key={i}>
                    {fmtDateTime(e.created_at)} · {e.event === "stock_out_reverted" ? "Sale reverted" : "Stock-in reverted"} · {e.reason} · {e.by_name}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{k}</dt>
      <dd className="text-right text-slate-800">{children}</dd>
    </div>
  );
}

function Profit({ p }: { p: Page }) {
  const sale = p.sold_price ?? p.listed_price;
  const profit = sale != null ? sale - p.procurement_price - p.refurbishment_cost : null;
  const line = (k: string, v: number | null, sign = "") => (
    <div className="flex justify-between py-0.5 text-sm">
      <span className="text-slate-600">{k}</span>
      <span className="tabular-nums">
        {sign}
        {inr(v)}
      </span>
    </div>
  );
  return (
    <section className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{p.sold_price != null ? "Profit" : "Profit if sold at the listed price"}</h3>
      {line(p.sold_price != null ? "Sold for" : "Listed at", sale)}
      {line("Bought for", p.procurement_price, "− ")}
      {line("Refurbishment", p.refurbishment_cost, "− ")}
      <div className="mt-1 flex items-baseline justify-between border-t border-slate-200 pt-1">
        <span className="text-sm font-medium">Profit</span>
        <span className={`text-2xl font-semibold tabular-nums ${profit == null ? "text-slate-400" : profit >= 0 ? "text-emerald-700" : "text-red-700"}`}>{profit == null ? "—" : inr(profit)}</span>
      </div>
      {p.market.sold.count > 0 && (
        <p className="mt-1 text-xs text-slate-500">
          {p.market.sold.count} similar car(s) sold at a median {lakh(p.market.sold.median)}, profit {lakh(p.market.sold.median_profit)}.
        </p>
      )}
    </section>
  );
}

function Docs({ p, reload }: { p: Page; reload: () => void }) {
  const a = useAction();
  return (
    <>
      {a.error && <ErrorBox message={a.error} />}
      <div className="grid gap-2 sm:grid-cols-3">
        {p.documents.map((d) => (
          <div key={d.slot} className={`rounded-md border p-2 text-sm ${d.done ? "border-emerald-200 bg-emerald-50" : "border-dashed border-slate-300"}`}>
            <p className="font-medium text-slate-800">
              {d.done ? "✓ " : ""}
              {d.label}
            </p>
            <div className="mt-1 flex flex-wrap gap-2 text-xs">
              {d.not_applicable && <span className="text-slate-500">Not applicable</span>}
              {d.storage_path && (
                <button type="button" className="text-blue-700 underline" onClick={() => openPhoto(d.storage_path!)}>
                  View
                </button>
              )}
              {p.can_edit && (
                <label className="cursor-pointer text-slate-700 underline decoration-dotted">
                  {d.storage_path ? "Replace" : "Upload"}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f)
                        a.run(async () => {
                          const path = await uploadStockDoc(p.id, d.slot, f);
                          await rpc("set_used_car_document", { p_vehicle_id: p.id, p_slot: d.slot, p_path: path }, { refresh: false });
                          reload();
                        });
                    }}
                  />
                </label>
              )}
              {p.can_edit && d.can_be_na && !d.done && (
                <button type="button" className="text-slate-600 underline decoration-dotted" onClick={() => a.run(async () => { await rpc("set_used_car_document", { p_vehicle_id: p.id, p_slot: d.slot, p_not_applicable: true }, { refresh: false }); reload(); })}>
                  Mark N/A
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function Refurb({ p, live, reload }: { p: Page; live: boolean; reload: () => void }) {
  const [work, setWork] = useState("");
  const [amount, setAmount] = useState("");
  const a = useAction();
  const itemized = p.refurb_items.reduce((s, r) => s + Number(r.amount), 0);
  const earlier = Number(p.refurbishment_cost) - itemized;
  const est = Number(p.refurb_estimate ?? 0);
  return (
    <div>
      {p.refurb_work && (
        <p className="mb-2 text-sm text-slate-600">
          Office estimate: {p.refurb_work} · <b>{inr(p.refurb_estimate)}</b>
        </p>
      )}
      {est > 0 && (
        <div className="mb-3">
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full ${p.refurbishment_cost > est ? "bg-red-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, (p.refurbishment_cost / est) * 100)}%` }} />
          </div>
          <p className={`mt-0.5 text-xs ${p.refurbishment_cost > est ? "text-red-700" : "text-slate-500"}`}>
            Spent {inr(p.refurbishment_cost)} of {inr(est)}
            {p.refurbishment_cost > est && ` — over by ${inr(p.refurbishment_cost - est)}`}
          </p>
        </div>
      )}
      <table className="mb-2 w-full text-sm">
        <tbody>
          {earlier > 0 && (
            <tr className="border-b border-slate-100">
              <td className="py-1 text-slate-500">Earlier entries</td>
              <td />
              <td className="py-1 text-right tabular-nums">{inr(earlier)}</td>
            </tr>
          )}
          {p.refurb_items.map((r, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-1">{r.work}</td>
              <td className="py-1 text-xs text-slate-500">
                {fmtDate(r.created_at)} · {r.by_name}
              </td>
              <td className="py-1 text-right tabular-nums">{inr(r.amount)}</td>
            </tr>
          ))}
          {p.refurbishment_cost === 0 && (
            <tr>
              <td className="py-1 text-slate-400">No work yet.</td>
            </tr>
          )}
        </tbody>
      </table>
      {live && p.can_edit && (
        <div className="flex flex-wrap items-end gap-2">
          <input value={work} onChange={(e) => setWork(e.target.value)} placeholder="Work done: paint bumper, 2 tyres, service…" className={`${inputCls} min-w-56 flex-1`} />
          <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" placeholder="₹" className={`${inputCls} w-28`} />
          <button
            type="button"
            disabled={!work.trim() || !amount || a.busy}
            onClick={() => a.run(async () => { await rpc("add_used_car_refurbishment", { p_vehicle_id: p.id, p_work: work, p_amount: Number(amount) }, { refresh: false }); setWork(""); setAmount(""); reload(); })}
            className="rounded-md bg-slate-900 px-3 py-1 text-sm font-medium text-white disabled:opacity-40"
          >
            Add work
          </button>
          {a.error && <p className="w-full text-xs text-red-700">{a.error}</p>}
        </div>
      )}
    </div>
  );
}

function ListSell({ p, reload }: { p: Page; reload: () => void }) {
  const [list, setList] = useState(p.listed_price ? String(p.listed_price) : "");
  const [sell, setSell] = useState(false);
  const [s, setS] = useState({ price: p.listed_price ? String(p.listed_price) : "", buyer: "", mobile: "", type: "B2C", on: todayIst() });
  const a = useAction();
  const floor = Number(p.procurement_price) + Number(p.refurbishment_cost);
  return (
    <div className="space-y-3">
      {a.error && <ErrorBox message={a.error} />}
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Listed price ₹" hint={Number(list) > 0 ? `profit at this price ${inr(Number(list) - floor)}` : `cost so far ${inr(floor)}`}>
          <input value={list} onChange={(e) => setList(e.target.value)} type="number" className={`${inputCls} w-36`} />
        </Field>
        <button type="button" disabled={!list || a.busy} onClick={() => a.run(async () => { await rpc("update_used_car", { p_id: p.id, p: { status: "listed", listed_price: Number(list) } }, { refresh: false }); reload(); })} className="mb-5 rounded-md border border-slate-300 bg-white px-3 py-1 text-sm font-medium">
          {p.status === "listed" ? "Change price" : "List for sale"}
        </button>
      </div>
      {!sell ? (
        <button type="button" onClick={() => setSell(true)} className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white">
          Record the sale…
        </button>
      ) : (
        <div className="rounded-md bg-emerald-50 p-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Sold for ₹">
              <input value={s.price} onChange={(e) => setS({ ...s, price: e.target.value })} type="number" className={`${inputCls} w-full`} />
            </Field>
            <Field label="Buyer">
              <input value={s.buyer} onChange={(e) => setS({ ...s, buyer: e.target.value })} className={`${inputCls} w-full`} />
            </Field>
            <Field label="Buyer mobile">
              <input value={s.mobile} onChange={(e) => setS({ ...s, mobile: e.target.value })} className={`${inputCls} w-full`} />
            </Field>
            <Field label="Sold to">
              <div className="flex gap-1">
                {[["B2C", "Customer (B2C)"], ["B2B", "Dealer (B2B)"]].map(([id, l]) => (
                  <button key={id} type="button" onClick={() => setS({ ...s, type: id })} className={`rounded-md px-2 py-1 text-xs ring-1 ${s.type === id ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-300"}`}>
                    {l}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Sold on">
              <input type="date" value={s.on} max={todayIst()} onChange={(e) => setS({ ...s, on: e.target.value })} className={`${inputCls} w-full`} />
            </Field>
          </div>
          {Number(s.price) > 0 && (
            <p className={`mt-2 text-sm ${Number(s.price) - floor >= 0 ? "text-emerald-800" : "text-red-700"}`}>
              Profit {inr(Number(s.price) - floor)}
            </p>
          )}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={!s.price || !s.buyer.trim() || a.busy}
              onClick={() => a.run(async () => { await rpc("update_used_car", { p_id: p.id, p: { status: "sold", sold_price: Number(s.price), buyer_name: s.buyer, buyer_mobile: s.mobile, sale_type: s.type, sold_on: s.on } }, { refresh: false }); reload(); })}
              className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
            >
              Confirm sale
            </button>
            <button type="button" onClick={() => setSell(false)} className="text-sm text-slate-600">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Reverts({ p, reload }: { p: Page; reload: () => void }) {
  const [why, setWhy] = useState("");
  const a = useAction();
  if (!p.can_approve || p.status === "returned") return null;
  const sale = p.status === "sold";
  return (
    <details className="mb-4 rounded-lg border border-red-200 bg-white p-3 text-sm">
      <summary className="cursor-pointer font-medium text-red-700">{sale ? "Revert the sale" : "Revert the stock-in"} (Outlet Head)</summary>
      <p className="mt-2 text-xs text-slate-600">{sale ? "Puts the car back in stock and clears the buyer." : "Takes the car out of stock and cancels its exchange receipt on the booking."}</p>
      <div className="mt-2 flex gap-2">
        <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason" className={`${inputCls} flex-1`} />
        <button
          type="button"
          disabled={!why.trim() || a.busy}
          onClick={() => {
            if (!window.confirm(sale ? "Revert this sale?" : "Take this car out of stock and cancel its exchange receipt?")) return;
            a.run(async () => { await rpc(sale ? "revert_used_car_stock_out" : "revert_used_car_stock_in", { p_id: p.id, p_reason: why }, { refresh: false }); reload(); });
          }}
          className="rounded-md border border-red-300 px-3 py-1 text-sm font-medium text-red-700 disabled:opacity-40"
        >
          Revert
        </button>
      </div>
      {a.error && <p className="mt-1 text-xs text-red-700">{a.error}</p>}
    </details>
  );
}


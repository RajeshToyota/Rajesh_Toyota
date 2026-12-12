import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { Chip, ErrorBox, Loaded, Stat, fmtDate, fmtDateTime, inputCls, inr, rpc, todayIst } from "@/ui";
import { Field, useAction } from "@/pages/bookings/hold-cancel/shared";
import { Drawer, NO_DEAL, PriceBar, Section, SourceBadge, km, lakh } from "./shared";

// The deal panel (docs/ui-briefs/12): what the evaluator found, our offer against the customer's ask
// and the market guide, every round of the negotiation, and the decision: deal, approval, buy-in.

type Market = {
  bought: { count: number; median: number | null; low: number | null; high: number | null; median_km: number | null };
  sold: { count: number; median: number | null; median_profit: number | null };
  base: number | null;
  basis: string | null;
  adjustments: { label: string; amount: number }[];
  suggested: number | null;
};
export type Card = {
  id: string;
  status: string;
  deal_status: string;
  source: string;
  outlet: string;
  customer_name: string;
  customer_mobile: string | null;
  reg_no: string;
  make: string;
  model: string;
  variant: string | null;
  fuel: string | null;
  transmission: string | null;
  mfg_year: number | null;
  odometer_km: number | null;
  owners: number | null;
  colour: string | null;
  insurance_valid_till: string | null;
  hypothecated_to: string | null;
  accident_history: string | null;
  photo_paths: string[] | null;
  customer_expected: number | null;
  evaluator_price: number | null;
  offer_price: number | null;
  asking_price: number | null;
  final_price: number | null;
  offer_valid_till: string | null;
  offer_communicated_at: string | null;
  remarks: string | null;
  close_reason: string | null;
  no_deal_reason: string | null;
  refurb_required: boolean | null;
  refurb_estimate: number | null;
  refurb_work: string | null;
  is_accidental: boolean | null;
  requested_at: string;
  evaluated_at: string | null;
  booking_id: string | null;
  booking_no: string | null;
  booked_model: string | null;
  requested_by_name: string | null;
  evaluator_name: string | null;
  utrust: boolean;
  inspection: { is_draft: boolean; red_flags: string[]; computed_accidental: boolean; accidental_override: boolean; override_reason: string | null; checklist: Record<string, { finding?: string }> } | null;
  negotiations: { created_at: string; side: "dealer" | "customer"; amount: number; note: string | null; by_name: string | null }[];
  vehicle: { id: string; status: string } | null;
  lead: { id: string; status: string; lead_source: string; approved_price: number | null } | null;
  market: Market;
  can_inspect: boolean;
  can_approve: boolean;
  can_approve_outside: boolean;
  can_buy: boolean;
};

const STATUS: Record<string, string> = {
  requested: "Waiting for inspection",
  evaluated: "Valued",
  negotiating: "Negotiating",
  accepted: "Deal agreed",
  procured: "Bought in",
  rejected: "No deal",
  cancelled: "Cancelled",
};

export default function DealPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const q = useQuery(() => rpc<Card>("exchange_card", { p_id: id }, { refresh: false }), [id]);
  const done = () => {
    q.reload();
    onChanged();
  };
  return (
    <Drawer
      wide
      onClose={onClose}
      title={
        q.data ? (
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{q.data.reg_no}</span>
            <span className="font-normal text-slate-600">{[q.data.make, q.data.model, q.data.variant].filter(Boolean).join(" ")}</span>
            <SourceBadge source={q.data.source} />
          </span>
        ) : (
          "Exchange car"
        )
      }
    >
      <Loaded q={q}>{(c) => <Body c={c} onDone={done} />}</Loaded>
    </Drawer>
  );
}

function Body({ c, onDone }: { c: Card; onDone: () => void }) {
  const open = ["evaluated", "negotiating"].includes(c.status);
  const closed = ["rejected", "cancelled"].includes(c.status);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="text-sm">
          <p className="font-medium text-slate-900">
            {c.customer_name} {c.customer_mobile && <span className="font-normal text-slate-500">· {c.customer_mobile}</span>}
          </p>
          {c.booking_id && (
            <Link to={`/bookings/${c.booking_id}`} className="text-blue-700 hover:underline">
              Exchange against new {c.booked_model ?? "car"} · {c.booking_no ?? "booking"}
            </Link>
          )}
          <p className="text-xs text-slate-500">
            {c.outlet} · asked by {c.requested_by_name ?? "—"} on {fmtDate(c.requested_at)}
            {c.evaluator_name && <> · valued by {c.evaluator_name}</>}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Chip tone={closed ? "red" : c.status === "accepted" || c.status === "procured" ? "emerald" : "blue"}>{STATUS[c.status] ?? c.status}</Chip>
          {c.utrust && <Chip tone="emerald">U Trust eligible</Chip>}
        </div>
      </div>

      <Inspection c={c} />
      {c.status !== "requested" && <Prices c={c} />}
      {c.status !== "requested" && <Negotiation c={c} open={open} onDone={onDone} />}
      <Refurbishment c={c} onDone={onDone} />
      <Decision c={c} onDone={onDone} />
    </div>
  );
}

function Inspection({ c }: { c: Card }) {
  const i = c.inspection;
  const findings = i ? Object.values(i.checklist ?? {}).filter((x) => x.finding === "suspected" || x.finding === "confirmed").length : 0;
  const answered = i ? Object.values(i.checklist ?? {}).filter((x) => x.finding).length : 0;
  const canGo = c.can_inspect && ["requested", "evaluated", "negotiating", "accepted"].includes(c.status);
  return (
    <Section
      title="Inspection"
      aside={
        canGo && (
          <Link to={`/used-cars/inspect/${c.id}`} className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800">
            {c.status === "requested" ? (i ? "Continue inspection" : "Start inspection") : "Open inspection"}
          </Link>
        )
      }
    >
      {c.status === "requested" && !i ? (
        <p className="text-sm text-slate-600">Not inspected yet. The evaluator photographs the car, answers the 18 checkpoints and gives a value on the phone.</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
          <Fact label="Checklist">{i ? `${answered}/18 · ${findings} finding${findings === 1 ? "" : "s"}${i.is_draft ? " (draft)" : ""}` : "Not done"}</Fact>
          <Fact label="Red flags">{i?.red_flags.length ? <span className="text-red-700">{i.red_flags.map((f) => f.replace(/_/g, " ")).join(", ")}</span> : "None"}</Fact>
          <Fact label="Accidental">
            {c.is_accidental ? <span className="font-medium text-red-700">Yes</span> : i?.accidental_override ? `No — overridden (${i.override_reason})` : "No"}
          </Fact>
          <Fact label="Year · km · owners">{[c.mfg_year, km(c.odometer_km), c.owners && `${c.owners} owner${c.owners > 1 ? "s" : ""}`].filter(Boolean).join(" · ") || "—"}</Fact>
          <Fact label="Fuel · gearbox">{[c.fuel, c.transmission].filter(Boolean).join(" · ") || "—"}</Fact>
          <Fact label="Loan with">{c.hypothecated_to ?? "None"}</Fact>
          <Fact label="Insurance till">{fmtDate(c.insurance_valid_till)}</Fact>
          <Fact label="Photos">{c.photo_paths?.length ?? 0}</Fact>
          <Fact label="Valued at">
            <span className="font-semibold">{inr(c.evaluator_price)}</span>
            {c.offer_valid_till && <span className="text-xs text-slate-500"> · valid till {fmtDate(c.offer_valid_till)}</span>}
          </Fact>
          {c.remarks && <p className="col-span-full text-xs text-slate-600">Remarks: {c.remarks}</p>}
        </div>
      )}
    </Section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className="text-slate-800">{children}</p>
    </div>
  );
}

function Prices({ c }: { c: Card }) {
  const m = c.market;
  const gap = c.asking_price != null && c.offer_price != null ? c.asking_price - c.offer_price : null;
  return (
    <Section title="Offer · asking · market">
      <div className="mb-2 grid grid-cols-3 gap-2">
        <Stat label="Our offer" value={lakh(c.final_price ?? c.offer_price)} note={c.final_price != null ? "agreed" : c.offer_communicated_at ? `told ${fmtDate(c.offer_communicated_at)}` : "not told yet"} />
        <Stat label="Customer asks" value={lakh(c.asking_price ?? c.customer_expected)} note={gap != null && gap > 0 ? `gap ${lakh(gap)}` : c.asking_price == null && c.customer_expected != null ? "at request" : undefined} tone={gap != null && gap > 0 ? "amber" : undefined} />
        <Stat label="Market guide" value={lakh(m.suggested)} note={m.basis ?? "no similar cars yet"} />
      </div>
      <PriceBar offer={c.final_price ?? c.offer_price} asking={c.asking_price ?? c.customer_expected} valued={c.evaluator_price} market={m.suggested} low={m.bought.low} high={m.bought.high} />
      <div className="mt-1 text-xs text-slate-600">
        {m.base != null && (
          <p>
            Guide: {m.basis} {inr(m.base)}
            {m.adjustments.map((a) => (
              <span key={a.label}>
                {" "}
                − {a.label} {inr(-a.amount)}
              </span>
            ))}{" "}
            = <b>{inr(m.suggested)}</b>
          </p>
        )}
        {m.bought.count > 0 && (
          <p>
            Paid for {m.bought.count} similar car(s): {inr(m.bought.low)} – {inr(m.bought.high)}
          </p>
        )}
        {m.sold.count > 0 && (
          <p>
            Sold {m.sold.count} similar: median {inr(m.sold.median)}, median profit {inr(m.sold.median_profit)}
          </p>
        )}
        <p className="text-slate-400">A guide from our own buys and sales of the same model within a year of age; the evaluator's value still decides.</p>
      </div>
    </Section>
  );
}

function Negotiation({ c, open, onDone }: { c: Card; open: boolean; onDone: () => void }) {
  const [side, setSide] = useState<"dealer" | "customer">("dealer");
  const [amount, setAmount] = useState("");
  const [told, setTold] = useState(true);
  const a = useAction();
  const over = side === "dealer" && c.evaluator_price != null && Number(amount) > c.evaluator_price * 1.05;
  return (
    <Section title="Negotiation">
      {c.negotiations.length === 0 ? (
        <p className="mb-2 text-sm text-slate-500">No offers yet.</p>
      ) : (
        <ol className="mb-3 space-y-1.5">
          {c.negotiations.map((n, i) => (
            <li key={i} className={`flex ${n.side === "dealer" ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[75%] rounded-lg px-3 py-1.5 text-sm ${n.side === "dealer" ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"}`}>
                <span className="text-xs">{n.side === "dealer" ? "We offered" : "Customer asks"}</span> <b>{inr(n.amount)}</b>
                {n.note && !["Offer", "Asking price"].includes(n.note) && <span className="text-xs"> · {n.note}</span>}
                <div className="text-[11px] opacity-70">
                  {fmtDateTime(n.created_at)} · {n.by_name ?? "—"}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      {open && (
        <div className="rounded-md bg-slate-50 p-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex overflow-hidden rounded-md ring-1 ring-slate-300">
              {(["dealer", "customer"] as const).map((s) => (
                <button key={s} type="button" onClick={() => setSide(s)} className={`px-3 py-1 text-sm ${side === s ? "bg-slate-900 text-white" : "bg-white text-slate-700"}`}>
                  {s === "dealer" ? "We offer" : "Customer asks"}
                </button>
              ))}
            </div>
            <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹" className={`${inputCls} w-32`} />
            {side === "dealer" && (
              <label className="flex items-center gap-1 text-xs text-slate-600">
                <input type="checkbox" checked={told} onChange={(e) => setTold(e.target.checked)} /> told to the customer
              </label>
            )}
            <button
              type="button"
              disabled={!amount || a.busy}
              onClick={() =>
                a.run(async () => {
                  await rpc("set_used_car_offer", {
                    p_id: c.id,
                    p_offer: side === "dealer" ? Number(amount) : null,
                    p_asking: side === "customer" ? Number(amount) : null,
                    p_communicated: side === "dealer" ? told : c.offer_communicated_at != null,
                  });
                  setAmount("");
                  onDone();
                })
              }
              className="rounded-md bg-slate-900 px-3 py-1 text-sm font-medium text-white disabled:opacity-40"
            >
              Add
            </button>
          </div>
          {over && <p className="mt-1 text-xs text-amber-700">More than 5% above the valuation ({inr(c.evaluator_price)}): only the Outlet Head can make this offer.</p>}
          {a.error && <p className="mt-1 text-xs text-red-700">{a.error}</p>}
        </div>
      )}
    </Section>
  );
}

function Refurbishment({ c, onDone }: { c: Card; onDone: () => void }) {
  const [edit, setEdit] = useState(false);
  const [need, setNeed] = useState(c.refurb_required ?? true);
  const [est, setEst] = useState(c.refurb_estimate ? String(c.refurb_estimate) : "");
  const [work, setWork] = useState(c.refurb_work ?? "");
  const a = useAction();
  const canSet = c.can_approve && !["procured", "rejected", "cancelled", "requested"].includes(c.status);
  if (c.status === "requested") return null;
  return (
    <Section title="Refurbishment (office)" aside={canSet && !edit && <button type="button" onClick={() => setEdit(true)} className="text-xs underline">{c.refurb_required == null ? "Set" : "Change"}</button>}>
      {!edit ? (
        <p className="text-sm text-slate-700">
          {c.refurb_required == null ? "Not set yet — the office sets the work and estimate before the deal." : c.refurb_required ? <>Needed: {c.refurb_work} · estimate <b>{inr(c.refurb_estimate)}</b></> : "Not needed"}
        </p>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2 text-sm">
            <label className="flex items-center gap-1"><input type="radio" checked={need} onChange={() => setNeed(true)} /> Needed</label>
            <label className="flex items-center gap-1"><input type="radio" checked={!need} onChange={() => setNeed(false)} /> Not needed</label>
          </div>
          {need && (
            <div className="flex flex-wrap gap-2">
              <input value={work} onChange={(e) => setWork(e.target.value)} placeholder="Work: paint, tyres, service…" className={`${inputCls} flex-1`} />
              <input value={est} onChange={(e) => setEst(e.target.value)} type="number" placeholder="Estimate ₹" className={`${inputCls} w-32`} />
            </div>
          )}
          {a.error && <ErrorBox message={a.error} />}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={a.busy}
              onClick={() =>
                a.run(async () => {
                  await rpc("set_used_car_refurbishment", { p_id: c.id, p_required: need, p_estimate: need ? Number(est) || null : null, p_work: need ? work : null });
                  setEdit(false);
                  onDone();
                })
              }
              className="rounded-md bg-slate-900 px-3 py-1 text-sm font-medium text-white"
            >
              Save
            </button>
            <button type="button" onClick={() => setEdit(false)} className="text-sm text-slate-600">
              Cancel
            </button>
          </div>
        </div>
      )}
    </Section>
  );
}

function Decision({ c, onDone }: { c: Card; onDone: () => void }) {
  const open = ["evaluated", "negotiating"].includes(c.status);
  const closed = ["rejected", "cancelled"].includes(c.status);
  const outside = c.source === "outside";
  const last = [...c.negotiations].reverse().find((n) => n.side === "dealer")?.amount ?? c.offer_price ?? c.evaluator_price;
  const [price, setPrice] = useState(last ? String(last) : "");
  const [on, setOn] = useState(todayIst());
  const [notes, setNotes] = useState("");
  const [noDeal, setNoDeal] = useState(false);
  const [why, setWhy] = useState("");
  const [note, setNote] = useState("");
  const a = useAction();
  const btn = "rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-40";

  if (c.vehicle) {
    return (
      <Section title="Bought in">
        <p className="text-sm">
          Bought for <b>{inr(c.final_price)}</b>
          {c.booking_id && " and posted on the booking as an exchange receipt"}.{" "}
          <Link to={`/used-cars/stock/${c.vehicle.id}`} className="text-blue-700 underline">
            Open the stock page
          </Link>
        </p>
      </Section>
    );
  }

  return (
    <Section title="Decision">
      {a.error && <ErrorBox message={a.error} />}
      {open && !outside && (
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="Customer agreed at ₹">
            <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className={`${inputCls} w-36`} />
          </Field>
          <button type="button" disabled={!price || a.busy} className={`${btn} bg-emerald-700 text-white`} onClick={() => a.run(async () => { await rpc("accept_used_car_offer", { p_id: c.id, p_final_price: Number(price) }); onDone(); })}>
            Deal done
          </button>
          {c.evaluator_price != null && Number(price) > c.evaluator_price * 1.05 && <span className="text-xs text-amber-700">Above valuation + 5%: Outlet Head only.</span>}
        </div>
      )}
      {open && outside && (
        <div className="mb-3">
          {c.can_approve_outside ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Purchase price ₹">
                <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className={`${inputCls} w-36`} />
              </Field>
              <button type="button" disabled={!price || a.busy} className={`${btn} bg-emerald-700 text-white`} onClick={() => a.run(async () => { await rpc("approve_outside_purchase", { p_lead_id: c.lead?.id, p_price: Number(price) }); onDone(); })}>
                Approve purchase
              </button>
            </div>
          ) : (
            <p className="text-sm text-slate-600">An outside car is bought only after the Outlet Head approves the purchase price.</p>
          )}
        </div>
      )}
      {c.status === "accepted" && (
        <div className="mb-3 rounded-md bg-emerald-50 p-3">
          <p className="mb-2 text-sm text-emerald-900">
            Agreed at <b>{inr(c.final_price)}</b>.{" "}
            {c.booking_id ? "Buying in posts this amount on the new-car booking as an exchange receipt." : "Buying in adds the car to used-car stock."}
          </p>
          {c.can_buy ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Bought on">
                <input type="date" value={on} max={todayIst()} onChange={(e) => setOn(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Collected">
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="RC, keys, NOC…" className={`${inputCls} w-56`} />
              </Field>
              <button type="button" disabled={a.busy} className={`${btn} bg-slate-900 text-white`} onClick={() => a.run(async () => { await rpc("procure_used_car", { p_id: c.id, p_procured_on: on, p_notes: notes }); onDone(); })}>
                Buy in
              </button>
            </div>
          ) : (
            <p className="text-xs text-emerald-800">The used-car office buys the car in.</p>
          )}
        </div>
      )}
      {!closed && c.status !== "procured" && (
        <div>
          {!noDeal ? (
            <button type="button" onClick={() => setNoDeal(true)} className="text-sm text-red-700 underline decoration-dotted">
              No deal…
            </button>
          ) : (
            <div className="flex flex-wrap items-end gap-2 rounded-md bg-red-50 p-2">
              <Field label="Why">
                <select value={why} onChange={(e) => setWhy(e.target.value)} className={inputCls}>
                  <option value="">Choose…</option>
                  {NO_DEAL.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Note">
                <input value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} w-48`} />
              </Field>
              <button type="button" disabled={!why || a.busy} className={`${btn} border border-red-300 bg-white text-red-700`} onClick={() => a.run(async () => { await rpc("mark_used_car_no_deal", { p_id: c.id, p_reason: why, p_note: note }); onDone(); })}>
                Close as no deal
              </button>
            </div>
          )}
        </div>
      )}
      {closed && (
        <div className="flex flex-wrap items-end gap-2">
          <p className="w-full text-sm text-slate-700">Closed: {NO_DEAL.find((r) => r.id === c.no_deal_reason)?.name ?? c.close_reason ?? c.status}</p>
          <Field label="Reopen because">
            <input value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} w-56`} />
          </Field>
          <button type="button" disabled={!note || a.busy} className={`${btn} border border-slate-300 bg-white`} onClick={() => a.run(async () => { await rpc("reopen_used_car_evaluation", { p_id: c.id, p_reason: note }); onDone(); })}>
            Reopen
          </button>
        </div>
      )}
    </Section>
  );
}

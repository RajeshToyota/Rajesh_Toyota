import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { Chip, ErrorBox, Loaded, fmtDate, inputCls, rpc } from "@/ui";
import { AgeChip, Field, useAction } from "@/pages/bookings/hold-cancel/shared";
import { Drawer, NO_DEAL, SOURCES, STAGES, SourceBadge, daysSince, km, lakh } from "./shared";

const DealPanel = lazy(() => import("./DealPanel"));

// The Exchange board (docs/ui-briefs/12): every customer car from the request to the sale, one
// column per stage. A card opens the deal panel; bought-in cars open their stock page.

export type BoardCard = {
  id: string;
  vehicle_id: string | null;
  stage: string;
  stage_since: string | null;
  source: string;
  outlet: string;
  customer_name: string;
  customer_mobile: string | null;
  reg_no: string;
  car: string;
  mfg_year: number | null;
  odometer_km: number | null;
  booking_id: string | null;
  booking_no: string | null;
  booked_model: string | null;
  consultant: string | null;
  evaluator: string | null;
  customer_expected: number | null;
  evaluator_price: number | null;
  offer_price: number | null;
  asking_price: number | null;
  final_price: number | null;
  listed_price: number | null;
  sold_price: number | null;
  profit: number | null;
  is_accidental: boolean | null;
  inspection: "none" | "draft" | "final";
  photos: number;
  docs_done: number | null;
  requested_at: string;
  no_deal_reason: string | null;
  utrust: boolean;
};

export default function ExchangeBoard() {
  const [params, setParams] = useSearchParams();
  const open = params.get("car");
  const setOpen = (id: string | null) => {
    const p = new URLSearchParams(params);
    if (id) p.set("car", id);
    else p.delete("car");
    setParams(p, { replace: true });
  };
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [adding, setAdding] = useState(false);
  const canRequest = useRightGate("used_car_evaluations", "create");
  const q = useQuery(() => rpc<BoardCard[]>("exchange_board", {}, { refresh: false }), []);
  const nav = useNavigate();

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data ?? []).filter(
      (c) =>
        (!source || c.source === source || (source === "walkin" && c.source === "enquiry")) &&
        (!s || [c.reg_no, c.customer_name, c.car, c.booking_no, c.customer_mobile].some((v) => v?.toLowerCase().includes(s))),
    );
  }, [q.data, search, source]);

  const openCard = (c: BoardCard) => {
    if (c.vehicle_id && ["bought_in", "in_stock", "sold"].includes(c.stage)) nav(`/used-cars/stock/${c.vehicle_id}`);
    else setOpen(c.id);
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search reg. no., customer, booking…" className={`${inputCls} w-72`} />
        <div className="flex flex-wrap gap-1">
          {[["", "All sources"], ["booking", "Booking"], ["quote", "Quote"], ["walkin", "Walk-in"], ["outside", "Outside"]].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSource(id)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${source === id ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        {canRequest && (
          <button type="button" onClick={() => setAdding(true)} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
            + Ask for an evaluation
          </button>
        )}
      </div>
      <Loaded q={q}>
        {() => (
          <>
            <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
              {STAGES.map((s) => {
                const cards = rows.filter((c) => c.stage === s.id);
                const value =
                  s.id === "in_stock" ? cards.reduce((a, c) => a + Number(c.listed_price ?? 0), 0) : s.id === "sold" ? cards.reduce((a, c) => a + Number(c.profit ?? 0), 0) : null;
                return (
                  <section key={s.id} className="flex w-60 shrink-0 flex-col rounded-lg bg-slate-100/80">
                    <header className="px-3 pb-1 pt-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-800">{s.label}</h3>
                        <span className="rounded-full bg-white px-2 text-xs font-semibold text-slate-600">{cards.length}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {s.note}
                        {value != null && cards.length > 0 && <> · {s.id === "sold" ? "profit" : "listed"} {lakh(value)}</>}
                      </p>
                    </header>
                    <div className="flex min-h-24 flex-col gap-2 p-2">
                      {cards.length === 0 && <p className="py-4 text-center text-xs text-slate-400">—</p>}
                      {cards.map((c) => (
                        <CarCard key={c.id} c={c} warn={s.warn} late={s.late} onOpen={() => openCard(c)} />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
            <Closed rows={rows.filter((c) => c.stage === "closed")} onOpen={(c) => setOpen(c.id)} />
          </>
        )}
      </Loaded>
      {open && (
        <Suspense fallback={null}>
          <DealPanel id={open} onClose={() => setOpen(null)} onChanged={q.reload} />
        </Suspense>
      )}
      {adding && (
        <RequestDrawer
          onClose={() => setAdding(false)}
          onDone={(id) => {
            setAdding(false);
            q.reload();
            setOpen(id);
          }}
        />
      )}
    </div>
  );
}

function CarCard({ c, warn, late, onOpen }: { c: BoardCard; warn: number; late: number; onOpen: () => void }) {
  const days = daysSince(c.stage_since ?? c.requested_at);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      className="cursor-pointer rounded-md border border-slate-200 bg-white p-2.5 text-left shadow-sm transition hover:border-slate-400 hover:shadow"
    >
      <div className="flex items-start justify-between gap-1">
        <span className="font-mono text-xs font-semibold tracking-wide text-slate-900">{c.reg_no}</span>
        <SourceBadge source={c.source} />
      </div>
      <p className="mt-0.5 truncate text-sm font-medium text-slate-800" title={c.car}>
        {c.car}
      </p>
      <p className="text-[11px] text-slate-500">{[c.mfg_year, km(c.odometer_km)].filter(Boolean).join(" · ")}</p>
      <p className="mt-1 truncate text-xs text-slate-700">{c.customer_name}</p>
      {c.booking_id && (
        <Link to={`/bookings/${c.booking_id}`} onClick={(e) => e.stopPropagation()} className="block truncate text-[11px] text-blue-700 hover:underline">
          New {c.booked_model ?? "car"} · {c.booking_no ?? "booking"}
        </Link>
      )}
      <Money c={c} />
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {c.stage !== "sold" && <AgeChip days={days} warn={warn} late={late} suffix="here" />}
        {c.is_accidental && <Chip tone="red">Accidental</Chip>}
        {c.utrust && <Chip tone="emerald">U Trust</Chip>}
        {c.stage === "requested" && c.inspection === "draft" && <Chip tone="amber">Inspection draft</Chip>}
        {c.docs_done != null && c.stage === "bought_in" && <Chip tone={c.docs_done >= 9 ? "emerald" : "amber"}>Papers {c.docs_done}/9</Chip>}
      </div>
    </div>
  );
}

function Money({ c }: { c: BoardCard }) {
  const line = (label: string, v: number | null, cls = "text-slate-900") => (
    <span>
      <span className="text-slate-500">{label} </span>
      <span className={`font-semibold ${cls}`}>{lakh(v)}</span>
    </span>
  );
  let body;
  switch (c.stage) {
    case "requested":
      body = c.customer_expected ? line("Asks", c.customer_expected) : <span className="text-slate-400">No price yet</span>;
      break;
    case "inspected":
      body = (
        <>
          {line("Valued", c.evaluator_price)}
          {c.customer_expected != null && line("Asks", c.customer_expected, "text-slate-600")}
        </>
      );
      break;
    case "offered": {
      const gap = c.asking_price != null && c.offer_price != null ? c.asking_price - c.offer_price : null;
      body = (
        <>
          {line("Offer", c.offer_price, "text-emerald-700")}
          {line("Asks", c.asking_price, "text-red-700")}
          {gap != null && gap > 0 && <span className="text-amber-700">gap {lakh(gap)}</span>}
        </>
      );
      break;
    }
    case "deal":
      body = line("Agreed", c.final_price, "text-emerald-700");
      break;
    case "bought_in":
      body = line("Bought", c.final_price);
      break;
    case "in_stock":
      body = line("Listed", c.listed_price);
      break;
    case "sold":
      body = (
        <>
          {line("Sold", c.sold_price)}
          {line("Profit", c.profit, Number(c.profit) >= 0 ? "text-emerald-700" : "text-red-700")}
        </>
      );
      break;
    default:
      body = null;
  }
  return <div className="mt-1 flex flex-wrap gap-x-2 text-xs">{body}</div>;
}

function Closed({ rows, onOpen }: { rows: BoardCard[]; onOpen: (c: BoardCard) => void }) {
  const [show, setShow] = useState(false);
  if (!rows.length) return null;
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setShow((s) => !s)} className="text-xs font-medium text-slate-600 underline decoration-dotted">
        {show ? "Hide" : "Show"} {rows.length} closed in the last 30 days (no deal / cancelled)
      </button>
      {show && (
        <ul className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200 bg-white text-sm">
          {rows.map((c) => (
            <li key={c.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50" onClick={() => onOpen(c)}>
              <span className="font-mono text-xs">{c.reg_no}</span>
              <span className="flex-1 truncate">{c.car} · {c.customer_name}</span>
              <SourceBadge source={c.source} />
              <span className="text-xs text-slate-500">{NO_DEAL.find((r) => r.id === c.no_deal_reason)?.name ?? "Closed"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- ask for an evaluation ----------

type BookingHit = { id: string; customer_name: string; customer_mobile: string | null; order_booking_no: string | null; created_at: string };

function RequestDrawer({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [find, setFind] = useState("");
  const [booking, setBooking] = useState<BookingHit | null>(null);
  const [f, setF] = useState({ reg_no: "", make: "Toyota", model: "", variant: "", mfg_year: "", odometer_km: "", owners: "", customer_expected: "", customer_name: "", customer_mobile: "" });
  const hits = useQuery(async () => {
    const s = find.trim();
    if (s.length < 3) return [] as BookingHit[];
    const { data } = await supabase
      .from("bookings")
      .select("id, customer_name, customer_mobile, order_booking_no, created_at")
      .not("status", "in", "(delivered,cancelled)")
      .or(`customer_name.ilike.%${s.replace(/[%,()]/g, "")}%,customer_mobile.ilike.%${s.replace(/[%,()]/g, "")}%,order_booking_no.ilike.%${s.replace(/[%,()]/g, "")}%`)
      .limit(6);
    return (data ?? []) as BookingHit[];
  }, [find]);
  const a = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ok = f.reg_no.trim() && f.model.trim() && (booking || f.customer_name.trim());

  return (
    <Drawer title="Ask for an evaluation" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">
        The branch evaluator gets the car in <b>Requested</b>. Link the new-car booking so the agreed value is posted on it as an exchange receipt when the car is bought in.
      </p>
      <div className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
        <Field label="New-car booking (optional)" hint="Search by customer, mobile or booking number.">
          {booking ? (
            <div className="flex items-center justify-between rounded-md bg-emerald-50 px-2 py-1.5 text-sm">
              <span>
                {booking.customer_name} · {booking.order_booking_no ?? fmtDate(booking.created_at)}
              </span>
              <button type="button" className="text-xs underline" onClick={() => setBooking(null)}>
                change
              </button>
            </div>
          ) : (
            <>
              <input value={find} onChange={(e) => setFind(e.target.value)} className={`${inputCls} w-full`} placeholder="Type 3 letters…" />
              {(hits.data ?? []).map((b) => (
                <button key={b.id} type="button" onClick={() => setBooking(b)} className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-slate-100">
                  {b.customer_name} <span className="text-xs text-slate-500">{[b.customer_mobile, b.order_booking_no].filter(Boolean).join(" · ")}</span>
                </button>
              ))}
            </>
          )}
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <Field label="Registration no. *">
          <input value={f.reg_no} onChange={set("reg_no")} className={`${inputCls} w-full font-mono uppercase`} placeholder="KA 01 AB 1234" />
        </Field>
        <Field label="Make">
          <input value={f.make} onChange={set("make")} className={`${inputCls} w-full`} />
        </Field>
        <Field label="Model *">
          <input value={f.model} onChange={set("model")} className={`${inputCls} w-full`} placeholder="Innova Crysta" />
        </Field>
        <Field label="Variant">
          <input value={f.variant} onChange={set("variant")} className={`${inputCls} w-full`} />
        </Field>
        <Field label="Year">
          <input value={f.mfg_year} onChange={set("mfg_year")} type="number" className={`${inputCls} w-full`} />
        </Field>
        <Field label="Odometer (km)">
          <input value={f.odometer_km} onChange={set("odometer_km")} type="number" className={`${inputCls} w-full`} />
        </Field>
        <Field label="Owners">
          <input value={f.owners} onChange={set("owners")} type="number" className={`${inputCls} w-full`} />
        </Field>
        <Field label="Customer expects ₹">
          <input value={f.customer_expected} onChange={set("customer_expected")} type="number" className={`${inputCls} w-full`} />
        </Field>
        {!booking && (
          <>
            <Field label="Customer name *">
              <input value={f.customer_name} onChange={set("customer_name")} className={`${inputCls} w-full`} />
            </Field>
            <Field label="Mobile">
              <input value={f.customer_mobile} onChange={set("customer_mobile")} className={`${inputCls} w-full`} />
            </Field>
          </>
        )}
      </div>
      {a.error && <div className="mt-3"><ErrorBox message={a.error} /></div>}
      <div className="sticky bottom-0 mt-4 flex justify-end gap-2 bg-slate-50 py-2">
        <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
          Cancel
        </button>
        <button
          type="button"
          disabled={!ok || a.busy}
          onClick={() =>
            a.run(async () => {
              const id = await rpc<string>("request_evaluation", { p: { ...f, booking_id: booking?.id ?? "" } });
              onDone(id);
            })
          }
          className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
        >
          {a.busy ? "Sending…" : "Send to the evaluator"}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">Sources: {Object.values(SOURCES).map((s) => s.label).join(", ")}. Requests from bookings, quotes and the kiosk arrive here on their own.</p>
    </Drawer>
  );
}

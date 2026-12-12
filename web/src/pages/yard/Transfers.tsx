import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { useCurrentEmployee } from "@/lib/auth";
import { ErrorBox, Loaded, fmtDate, inputCls, rpc, rpcRows } from "@/ui";
import { useOutlets } from "@/pages/ops/shared";
import { Field, useAction } from "@/pages/bookings/hold-cancel/shared";
import { Drawer } from "@/pages/used/shared";
import type { YardCar } from "./YardMap";

// Transfers (docs/ui-briefs/13): branch transfers and transfers with other Toyota dealers in one list,
// each with its steps, who it waits on, and the next action for whoever may take it.

type T = {
  id: string;
  kind: "branch" | "inward" | "outward";
  vehicle_id: string | null;
  vin: string;
  car: string;
  from_label: string;
  to_label: string;
  our_outlet: string | null;
  customer_name: string | null;
  booking_id: string | null;
  reason: string;
  status: string;
  transfer_order_no: string | null;
  requested_by: string | null;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  ctdms_done_at: string | null;
  last_step_at: string;
  can_approve: boolean;
  can_move: boolean;
  can_cancel: boolean;
};

const KIND = {
  branch: { label: "Branch", cls: "bg-slate-100 text-slate-700" },
  inward: { label: "Dealer in", cls: "bg-emerald-100 text-emerald-800" },
  outward: { label: "Dealer out", cls: "bg-amber-100 text-amber-900" },
};

function steps(t: T) {
  const s: { label: string; at: string | null; key: string }[] = [
    { key: "requested", label: "Requested", at: t.requested_at },
    { key: "approved", label: "Approved", at: t.status === "rejected" ? null : t.decided_at },
  ];
  if (t.kind === "branch") s.push({ key: "received", label: "Arrived", at: t.received_at });
  if (t.kind === "outward") s.push({ key: "dispatched", label: "Dispatched", at: t.dispatched_at });
  if (t.kind === "inward") s.push({ key: "received", label: "Received", at: t.received_at });
  if (t.kind !== "branch") s.push({ key: "ctdms_done", label: "CTDMS done", at: t.ctdms_done_at });
  return s;
}

const waitingOn = (t: T) =>
  ({
    requested: t.kind === "branch" ? `${t.from_label} Outlet Head to approve` : "Outlet Head to approve",
    approved: t.kind === "branch" ? `${t.to_label} to confirm arrival` : t.kind === "outward" ? "Dispatch the car" : "Receive the car",
    dispatched: "Finish the transfer in CTDMS",
    received: "Finish the transfer in CTDMS",
  })[t.status];

export default function Transfers() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(true);
  const [kind, setKind] = useState("");
  const [adding, setAdding] = useState(!!params.get("vehicle"));
  const canBranch = useRightGate("stock_transfers", "create");
  const canDealer = useRightGate("dealer_transfers", "create");
  const q = useQuery(() => rpcRows<T>("transfers_board", { p_open_only: open }), [open]);
  const rows = (q.data ?? []).filter((t) => !kind || (kind === "dealer" ? t.kind !== "branch" : t.kind === kind));
  const waiting = (q.data ?? []).filter((t) => t.can_approve || t.can_move).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[["", "All"], ["branch", "Branch"], ["dealer", "Dealers"]].map(([id, l]) => (
          <button key={id} type="button" onClick={() => setKind(id)} className={`rounded-full px-3 py-1 text-xs font-medium ${kind === id ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>
            {l}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-1 text-xs text-slate-600">
          <input type="checkbox" checked={!open} onChange={(e) => setOpen(!e.target.checked)} /> include closed
        </label>
        {waiting > 0 && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">{waiting} waiting on you</span>}
        <div className="flex-1" />
        {(canBranch || canDealer) && (
          <button type="button" onClick={() => setAdding(true)} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
            + New transfer
          </button>
        )}
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 py-10 text-center text-sm text-slate-400">No transfers.</p>
          ) : (
            <div className="space-y-2">
              {rows.map((t) => (
                <Row key={t.id} t={t} onDone={q.reload} />
              ))}
            </div>
          )
        }
      </Loaded>
      {adding && (
        <NewTransfer
          vehicleId={params.get("vehicle")}
          canBranch={canBranch}
          canDealer={canDealer}
          onClose={() => {
            setAdding(false);
            if (params.get("vehicle")) setParams({}, { replace: true });
          }}
          onDone={() => {
            setAdding(false);
            setParams({}, { replace: true });
            q.reload();
          }}
        />
      )}
    </div>
  );
}

function Row({ t, onDone }: { t: T; onDone: () => void }) {
  const [reject, setReject] = useState(false);
  const [note, setNote] = useState("");
  const a = useAction();
  const fn = t.kind === "branch" ? "move_stock_transfer" : "move_dealer_transfer";
  const move = (status: string, n?: string) => a.run(async () => { await rpc(fn, { p_transfer_id: t.id, p_status: status, p_note: n ?? null }, { refresh: false }); onDone(); });
  const next =
    t.status === "approved" ? (t.kind === "branch" ? ["received", "Car arrived"] : t.kind === "outward" ? ["dispatched", "Dispatched"] : ["received", "Received"]) : ["dispatched", "received"].includes(t.status) ? ["ctdms_done", "CTDMS done"] : null;
  const closed = ["rejected", "cancelled"].includes(t.status);
  const st = steps(t);
  const at = st.findIndex((s) => !s.at);
  return (
    <div className={`rounded-lg border bg-white p-3 ${t.can_approve || t.can_move ? "border-blue-300" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-56 flex-1">
          <div className="flex items-center gap-2">
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${KIND[t.kind].cls}`}>{KIND[t.kind].label}</span>
            <span className="font-mono text-xs">{t.vin}</span>
          </div>
          <p className="text-sm font-medium text-slate-900">{t.car}</p>
          <p className="text-sm text-slate-700">
            {t.from_label} <span className="text-slate-400">→</span> {t.to_label}
          </p>
          <p className="text-xs text-slate-500">
            {t.reason}
            {t.customer_name && (
              <>
                {" · for "}
                {t.booking_id ? <Link to={`/bookings/${t.booking_id}`} className="text-blue-700 hover:underline">{t.customer_name}</Link> : t.customer_name}
              </>
            )}
            {t.transfer_order_no && ` · TO ${t.transfer_order_no}`} · asked by {t.requested_by ?? "—"}
          </p>
        </div>
        <ol className="flex items-start">
          {st.map((s, i) => {
            const done = !!s.at;
            const cur = !closed && i === at;
            return (
              <li key={s.key} className="flex items-start">
                <div className="flex w-20 flex-col items-center text-center">
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-emerald-600 text-white" : closed && i === at ? "bg-red-600 text-white" : cur ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-500"}`}>
                    {done ? "✓" : closed && i === at ? "×" : i + 1}
                  </span>
                  <span className={`mt-1 text-[11px] ${cur ? "font-semibold text-blue-800" : "text-slate-600"}`}>{s.label}</span>
                  <span className="text-[10px] text-slate-400">{s.at ? fmtDate(s.at) : ""}</span>
                </div>
                {i < st.length - 1 && <span className={`mt-3 h-0.5 w-6 ${st[i + 1].at ? "bg-emerald-500" : "bg-slate-200"}`} />}
              </li>
            );
          })}
        </ol>
        <div className="flex min-w-44 flex-col items-end gap-1.5">
          {closed ? (
            <span className="text-xs text-red-700">
              {t.status === "rejected" ? "Rejected" : "Cancelled"}
              {t.decision_note && `: ${t.decision_note}`}
            </span>
          ) : t.status === "ctdms_done" || (t.kind === "branch" && t.status === "received") ? (
            <span className="text-xs text-emerald-700">Done</span>
          ) : (
            <span className="text-xs text-slate-500">Waiting: {waitingOn(t)}</span>
          )}
          <div className="flex flex-wrap justify-end gap-1.5">
            {t.can_approve && !reject && (
              <>
                <button type="button" disabled={a.busy} onClick={() => move("approved")} className="rounded-md bg-emerald-700 px-3 py-1 text-xs font-medium text-white">
                  Approve
                </button>
                <button type="button" onClick={() => setReject(true)} className="rounded-md border border-red-300 px-3 py-1 text-xs text-red-700">
                  Reject
                </button>
              </>
            )}
            {t.can_move && next && (
              <button type="button" disabled={a.busy} onClick={() => move(next[0])} className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white">
                {next[1]}
              </button>
            )}
            {t.can_cancel && !reject && (
              <button type="button" disabled={a.busy} onClick={() => window.confirm("Cancel this transfer?") && move("cancelled")} className="rounded-md px-2 py-1 text-xs text-slate-500 underline">
                Cancel
              </button>
            )}
          </div>
          {reject && (
            <div className="flex gap-1">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why" className={`${inputCls} w-40`} />
              <button type="button" disabled={!note.trim() || a.busy} onClick={() => move("rejected", note)} className="rounded-md border border-red-300 px-2 text-xs text-red-700">
                Reject
              </button>
              <button type="button" onClick={() => setReject(false)} className="text-xs text-slate-500">
                ×
              </button>
            </div>
          )}
          {a.error && <span className="max-w-xs text-right text-xs text-red-700">{a.error}</span>}
        </div>
      </div>
    </div>
  );
}

type Named = { id: string; name: string };

function NewTransfer({ vehicleId, canBranch, canDealer, onClose, onDone }: { vehicleId: string | null; canBranch: boolean; canDealer: boolean; onClose: () => void; onDone: () => void }) {
  const me = useCurrentEmployee();
  const [type, setType] = useState<"branch" | "outward" | "inward">(canBranch ? "branch" : "inward");
  const outlets = useOutlets();
  const cars = useQuery(() => rpcRows<YardCar>("yard_stock", { p_outlet_id: null }), []);
  const masters = useQuery(async () => {
    const [dealers, variants, colors] = await Promise.all([
      supabase.from("other_dealers").select("id, name").eq("is_active", true).order("name"),
      supabase.from("variants").select("id, name, tkm_suffix_code").eq("is_active", true).order("name"),
      supabase.from("colors").select("id, name").order("name"),
    ]);
    return {
      dealers: must(dealers) as Named[],
      variants: (must(variants) as { id: string; name: string; tkm_suffix_code: string | null }[]).map((v) => ({ id: v.id, name: `${v.name} ${v.tkm_suffix_code ?? ""}` })),
      colors: must(colors) as Named[],
    };
  }, []);
  const [vin, setVin] = useState("");
  const [picked, setPicked] = useState<YardCar | null>(null);
  const [f, setF] = useState({ to: "", reason: "", dealer: "", newDealer: "", outlet: me?.outletId ?? "", variant: "", color: "", booking: "", order: "" });
  const a = useAction();
  const preset = useMemo(() => (vehicleId ? (cars.data ?? []).find((c) => c.vehicle_id === vehicleId) ?? null : null), [cars.data, vehicleId]);
  const car = picked ?? preset;
  const hits = vin.length >= 4 ? (cars.data ?? []).filter((c) => c.vin.includes(vin.toUpperCase())).slice(0, 6) : [];
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const sel = (k: keyof typeof f, opts: Named[], ph: string) => (
    <select value={f[k]} onChange={set(k)} className={`${inputCls} w-full`}>
      <option value="">{ph}</option>
      {opts.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );

  const submit = () =>
    a.run(async () => {
      let dealer = f.dealer;
      if (type !== "branch" && !dealer && f.newDealer.trim()) {
        const { data, error } = await supabase.from("other_dealers").insert({ name: f.newDealer.trim() }).select("id").single();
        if (error) throw new Error(error.message);
        dealer = data.id;
      }
      if (type === "branch") {
        if (!car) throw new Error("Pick the car");
        await rpc("request_stock_transfer", { p_vehicle_id: car.vehicle_id, p_to_outlet_id: f.to, p_reason: f.reason }, { refresh: false });
      } else if (type === "outward") {
        if (!car) throw new Error("Pick the car");
        await rpc("request_dealer_transfer", { p: { direction: "outward", other_dealer_id: dealer, vehicle_id: car.vehicle_id, transfer_order_no: f.order, reason: f.reason } }, { refresh: false });
      } else {
        if (vin.length !== 17) throw new Error("Enter the 17-character VIN of the car coming in");
        let bookingId: string | null = null;
        if (f.booking.trim()) {
          const { data } = await supabase.from("bookings").select("id").eq("ctdms_order_booking_no", f.booking.trim()).limit(2);
          if (!data || data.length !== 1) throw new Error("Booking not found by that CTDMS order number");
          bookingId = data[0].id;
        }
        await rpc(
          "request_dealer_transfer",
          { p: { direction: "inward", other_dealer_id: dealer, outlet_id: f.outlet, vin: vin.toUpperCase(), variant_id: f.variant, color_id: f.color, booking_id: bookingId, transfer_order_no: f.order, reason: f.reason } },
          { refresh: false },
        );
      }
      onDone();
    });

  return (
    <Drawer title="New transfer" onClose={onClose}>
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm">
        {([["branch", "To our branch", canBranch], ["outward", "To a dealer", canDealer], ["inward", "From a dealer", canDealer]] as const).map(([id, l, ok]) => (
          <button key={id} type="button" disabled={!ok} onClick={() => setType(id)} className={`rounded-md py-1.5 font-medium disabled:opacity-30 ${type === id ? "bg-white shadow" : "text-slate-600"}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
        {type !== "inward" ? (
          <Field label="Car">
            {car ? (
              <div className="flex items-center justify-between rounded-md bg-slate-50 px-2 py-1.5 text-sm">
                <span>
                  <span className="font-mono text-xs">{car.vin}</span> · {car.car} · {car.outlet}
                  {car.customer_name && <span className="text-amber-700"> · allotted to {car.customer_name}</span>}
                </span>
                <button type="button" className="text-xs underline" onClick={() => { setPicked(null); setVin(""); if (preset) onClose(); }}>
                  change
                </button>
              </div>
            ) : (
              <>
                <input value={vin} onChange={(e) => setVin(e.target.value)} placeholder="Last 4+ of the VIN" className={`${inputCls} w-full font-mono`} />
                {hits.map((c) => (
                  <button key={c.vehicle_id} type="button" onClick={() => setPicked(c)} className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-slate-100">
                    <span className="font-mono text-xs">{c.vin}</span> <span className="text-slate-500">{c.car} · {c.outlet}</span>
                  </button>
                ))}
              </>
            )}
          </Field>
        ) : (
          <>
            <Field label="VIN of the car coming in *">
              <input value={vin} onChange={(e) => setVin(e.target.value.toUpperCase())} maxLength={17} className={`${inputCls} w-full font-mono`} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Variant *">{sel("variant", masters.data?.variants ?? [], "Choose…")}</Field>
              <Field label="Colour *">{sel("color", masters.data?.colors ?? [], "Choose…")}</Field>
              <Field label="Our branch *">{sel("outlet", outlets.data ?? [], "Choose…")}</Field>
              <Field label="For customer (CTDMS order no.)" hint="Allotted to them on arrival">
                <input value={f.booking} onChange={set("booking")} className={`${inputCls} w-full`} />
              </Field>
            </div>
          </>
        )}
        {type === "branch" ? (
          <Field label="To branch *">{sel("to", (outlets.data ?? []).filter((o) => o.id !== car?.outlet_id), "Choose…")}</Field>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Dealer *">{sel("dealer", masters.data?.dealers ?? [], "Choose…")}</Field>
            {!f.dealer ? (
              <Field label="…or a new dealer">
                <input value={f.newDealer} onChange={set("newDealer")} className={`${inputCls} w-full`} />
              </Field>
            ) : (
              <span />
            )}
            <Field label="Transfer order no.">
              <input value={f.order} onChange={set("order")} className={`${inputCls} w-full`} />
            </Field>
          </div>
        )}
        <Field label="Reason *">
          <input value={f.reason} onChange={set("reason")} placeholder={type === "branch" ? "Customer at that branch wants this colour" : "Swap for a car our customer is waiting for"} className={`${inputCls} w-full`} />
        </Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {type === "branch"
          ? "The sending branch's Outlet Head approves; the car belongs to the new branch when it arrives. Do the matching transfer in CTDMS."
          : type === "outward"
            ? "The car leaves free stock as soon as it is requested. After the Outlet Head approves, mark it dispatched, then CTDMS done."
            : "After approval, receiving the car adds it to stock — allotted first to the customer it was bought for."}
      </p>
      {a.error && <div className="mt-3"><ErrorBox message={a.error} /></div>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm text-slate-600">
          Cancel
        </button>
        <button type="button" disabled={!f.reason.trim() || a.busy} onClick={submit} className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">
          Request transfer
        </button>
      </div>
    </Drawer>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { ErrorBox, Loaded, inputCls, inr, rpc, rpcRows } from "@/ui";
import { ApprovalCard, CANCEL_REASONS, Consequences, Field, reasonLabel, uploadBookingFile, useAction, type Request } from "./shared";
import { WinBack } from "./Queues";

// The Hold / Cancel sheet on the Booking page (docs/ui-briefs/11): choose hold or cancel, give the
// reason, and see what will happen before confirming. On a held booking: resume and win-back; on a
// pending cancellation: the Outlet Head's approval card.

type Preview = {
  booking_id: string;
  customer_name: string;
  status: string;
  hold: { id: string; reason: string; since: string; expected_resume_date: string | null } | null;
  cancellation: { id: string; reason_category: string; reason: string; requested_at: string; request_path: string | null; requested_by: string | null } | null;
  car: { vin: string; name: string } | null;
  billing_pending: boolean;
  invoiced: boolean;
  finance_open: { financier: string; status: string }[];
  refund: { customer: number; financiers: { name: string; amount: number }[]; total: number; uncleared: number; due: string };
  can_handle: boolean;
  hold_blocked: string | null;
  cancel_blocked: string | null;
  can_decide: boolean;
};

const HOLD_REASONS = ["Finance pending", "Customer travelling", "Wants delivery later", "Family decision", "Funds arranging"];
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export default function HoldCancelSheet({ bookingId, onClose, onChanged }: { bookingId: string; onClose: () => void; onChanged: () => void }) {
  const q = useQuery(() => rpc<Preview>("hold_cancel_preview", { p_booking_id: bookingId }, { refresh: false }), [bookingId]);
  const done = () => {
    q.reload();
    onChanged();
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" onClick={onClose}>
      <aside className="flex h-full w-full max-w-lg flex-col bg-slate-50 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Hold or cancel">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <h2 className="text-base font-semibold text-slate-900">Hold or cancel</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-lg text-slate-500 hover:bg-slate-100" aria-label="Close">
            ×
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4">
          <Loaded q={q}>{(p) => <Body p={p} onDone={done} />}</Loaded>
        </div>
      </aside>
    </div>
  );
}

function Body({ p, onDone }: { p: Preview; onDone: () => void }) {
  if (p.status === "cancelled") return <Cancelled p={p} />;
  if (p.cancellation) return <Pending p={p} onDone={onDone} />;
  if (p.hold) return <Held p={p} onDone={onDone} />;
  return <Choose p={p} onDone={onDone} />;
}

function Choose({ p, onDone }: { p: Preview; onDone: () => void }) {
  const [kind, setKind] = useState<"hold" | "cancel">(p.hold_blocked && !p.cancel_blocked ? "cancel" : "hold");
  if (!p.can_handle) return <p className="text-sm text-slate-600">Only the consultant, their Team Leader or the branch can hold or cancel this booking.</p>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200 p-1">
        {(["hold", "cancel"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-md py-2 text-sm font-medium ${kind === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>
            {k === "hold" ? "Put on hold" : "Cancel booking"}
          </button>
        ))}
      </div>
      {kind === "hold" ? <HoldForm p={p} onDone={onDone} /> : <CancelForm p={p} onDone={onDone} />}
    </div>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

function HoldForm({ p, onDone }: { p: Preview; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [back, setBack] = useState("");
  const a = useAction();
  if (p.hold_blocked) return <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{p.hold_blocked}</p>;
  return (
    <div className="space-y-3">
      <Box title="Why">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {HOLD_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)} className={`rounded-full border px-3 py-1 text-sm ${reason === r ? "border-amber-600 bg-amber-600 text-white" : "border-slate-300 text-slate-700"}`}>
              {r}
            </button>
          ))}
        </div>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" className={`${inputCls} w-full`} />
        <div className="mt-3">
          <Field label="Expected back (optional)">
            <input type="date" min={today()} value={back} onChange={(e) => setBack(e.target.value)} className={inputCls} />
          </Field>
        </div>
      </Box>
      <Box title="What will happen">
        <ul className="space-y-1 text-sm">
          <li>→ {p.car ? <>Car <span className="font-mono">{p.car.vin}</span> ({p.car.name}) will be released to stock</> : "No car is allotted"}</li>
          <li>→ The booking leaves the allotment queue until resumed</li>
          <li>→ It keeps its booking date: on resume it is back in its place</li>
          <li>→ Money received stays on the booking; nothing is refunded</li>
        </ul>
      </Box>
      {a.error && <ErrorBox message={a.error} />}
      <button
        type="button"
        disabled={a.busy || !reason.trim()}
        onClick={() => a.run(() => rpc("hold_booking", { p_booking_id: p.booking_id, p_reason: reason.trim(), p_expected_resume: back || null })).then((ok) => ok && onDone())}
        className="min-h-12 w-full rounded-xl bg-amber-600 text-base font-semibold text-white disabled:opacity-40"
      >
        {a.busy ? "…" : "Put on hold"}
      </button>
    </div>
  );
}

function CancelForm({ p, onDone }: { p: Preview; onDone: () => void }) {
  const [cat, setCat] = useState("");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const a = useAction();
  if (p.cancel_blocked) return <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{p.cancel_blocked}</p>;
  return (
    <div className="space-y-3">
      <Box title="Why">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {CANCEL_REASONS.map((r) => (
            <button key={r.id} type="button" onClick={() => setCat(r.id)} className={`rounded-full border px-3 py-1 text-sm ${cat === r.id ? "border-red-600 bg-red-600 text-white" : "border-slate-300 text-slate-700"}`}>
              {r.name}
            </button>
          ))}
        </div>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="The customer's reason, in their words" className={`${inputCls} w-full`} />
        <div className="mt-3">
          <Field label="Customer's written request (photo or PDF)">
            <input type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
          </Field>
        </div>
      </Box>
      <Box title="If the Outlet Head approves">
        <Consequences vin={p.car?.vin ?? null} car={p.car?.name} customer={p.refund.customer} financiers={p.refund.financiers} due={p.refund.due} />
        {p.finance_open.length > 0 && <p className="mt-2 text-xs text-slate-500">Finance cases closed: {p.finance_open.map((f) => `${f.financier} (${f.status.replace(/_/g, " ")})`).join(", ")}</p>}
        {Number(p.refund.uncleared) > 0 && <p className="mt-2 text-xs text-amber-800">{inr(p.refund.uncleared)} is still clearing and is not in the refund until it clears.</p>}
        {p.billing_pending && <p className="mt-2 text-xs text-slate-500">The billing request is withdrawn.</p>}
      </Box>
      {a.error && <ErrorBox message={a.error} />}
      <button
        type="button"
        disabled={a.busy || !cat || !reason.trim() || !file}
        onClick={() =>
          a
            .run(async () => {
              const path = await uploadBookingFile(p.booking_id, "cancellation", "request", file!);
              await rpc("request_cancellation", { p_booking_id: p.booking_id, p_reason_category: cat, p_reason: reason.trim(), p_request_path: path });
            })
            .then((ok) => ok && onDone())
        }
        className="min-h-12 w-full rounded-xl bg-red-600 text-base font-semibold text-white disabled:opacity-40"
      >
        {a.busy ? "…" : "Send to the Outlet Head"}
      </button>
      <p className="text-center text-xs text-slate-500">Nothing changes until the Outlet Head approves.</p>
    </div>
  );
}

function Held({ p, onDone }: { p: Preview; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [remark, setRemark] = useState("");
  const a = useAction();
  const h = p.hold!;
  const days = Math.floor((Date.now() - new Date(h.since).getTime()) / 86_400_000);
  const overdue = h.expected_resume_date && h.expected_resume_date < today();
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="text-base font-semibold text-amber-900">On hold for {days} day{days === 1 ? "" : "s"}</p>
        <p className="text-sm text-amber-900">{h.reason}</p>
        {h.expected_resume_date && (
          <p className={`mt-1 text-sm ${overdue ? "font-semibold text-red-700" : "text-amber-800"}`}>
            Expected back {new Date(h.expected_resume_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
            {overdue && ": overdue, call the customer"}
          </p>
        )}
      </div>
      <Box title="Win the customer back">
        <WinBack bookingId={p.booking_id} />
      </Box>
      {p.can_handle && (
        <Box title="Remark or resume">
          <div className="flex gap-2">
            <input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="What the customer said" className={`${inputCls} min-w-0 flex-1`} />
            <button
              type="button"
              disabled={a.busy || !remark.trim()}
              onClick={() => a.run(() => rpc("add_hold_remark", { p_booking_id: p.booking_id, p_remark: remark.trim() })).then((ok) => ok && setRemark(""))}
              className="rounded-md border border-slate-300 px-3 text-sm disabled:opacity-40"
            >
              Add
            </button>
          </div>
          <div className="mt-3 flex gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Resume note (optional)" className={`${inputCls} min-w-0 flex-1`} />
            <button
              type="button"
              disabled={a.busy}
              onClick={() => a.run(() => rpc("resume_booking", { p_booking_id: p.booking_id, p_note: note.trim() || null })).then((ok) => ok && onDone())}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Resume booking
            </button>
          </div>
          {a.error && <ErrorBox message={a.error} />}
        </Box>
      )}
      {!p.cancel_blocked && p.can_handle && (
        <details className="rounded-xl border border-slate-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-medium text-red-700">Customer wants to cancel instead</summary>
          <div className="mt-3">
            <CancelForm p={p} onDone={onDone} />
          </div>
        </details>
      )}
    </div>
  );
}

function Pending({ p, onDone }: { p: Preview; onDone: () => void }) {
  const card = useQuery(
    async () => (p.can_decide ? (await rpcRows<Request>("cancellation_requests")).find((r) => r.cancellation_id === p.cancellation!.id) ?? null : null),
    [p.cancellation!.id, p.can_decide],
  );
  const c = p.cancellation!;
  return (
    <Loaded q={card}>
      {(r) =>
        r ? (
          <ApprovalCard r={r} onDone={onDone} compact />
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-red-200 bg-red-50 p-4">
              <p className="text-base font-semibold text-red-900">Cancellation waiting for the Outlet Head</p>
              <p className="text-sm text-red-900">
                {reasonLabel(c.reason_category)}: “{c.reason}”
              </p>
              <p className="mt-1 text-xs text-red-800">
                Asked by {c.requested_by ?? "—"} on {new Date(c.requested_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
              </p>
            </div>
            <Box title="If approved">
              <Consequences vin={p.car?.vin ?? null} car={p.car?.name} customer={p.refund.customer} financiers={p.refund.financiers} due={p.refund.due} />
            </Box>
          </div>
        )
      }
    </Loaded>
  );
}

type RefundRow = { id: string; payee: string; payee_name: string | null; amount: number; status: string; due_date: string; paid_on: string | null; payment_mode: string | null; payment_reference: string | null };

function Cancelled({ p }: { p: Preview }) {
  const refunds = useQuery(
    async () =>
      must(await supabase.from("refunds").select("id, payee, payee_name, amount, status, due_date, paid_on, payment_mode, payment_reference").eq("booking_id", p.booking_id).order("created_at")) as RefundRow[],
    [p.booking_id],
  );
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <p className="text-base font-semibold text-slate-900">This booking is cancelled</p>
        <p className="text-sm text-slate-600">
          It can be revived from <Link to="/hold-cancel/closed" className="text-sky-700 underline">Hold &amp; cancel → Cancelled</Link> while no refund has been paid.
        </p>
      </div>
      <Box title="Refunds">
        <Loaded q={refunds}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-slate-400">No refunds were due.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span>
                      {inr(r.amount)} to {r.payee === "financier" ? r.payee_name : "the customer"}
                    </span>
                    <span className={r.status === "paid" ? "text-emerald-700" : r.status === "pending" ? "text-amber-700" : "text-slate-500"}>
                      {r.status === "paid" ? `Paid ${r.payment_mode?.toUpperCase()} ${r.payment_reference}` : r.status === "pending" ? `Due ${new Date(r.due_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : r.status}
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Box>
    </div>
  );
}

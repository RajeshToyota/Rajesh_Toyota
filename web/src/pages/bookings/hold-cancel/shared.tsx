import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { ErrorBox, inputCls, inr, rpc, todayIst } from "@/ui";

// Shared pieces of the Hold & cancel workspace (docs/ui-briefs/11): uploads, the age / due chips,
// the approval card and the refund forms.

export const BUCKET = "booking-documents";

export async function uploadBookingFile(bookingId: string, folder: "cancellation" | "refund", prefix: string, file: File) {
  const path = `${bookingId}/${folder}/${prefix}-${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return path;
}

export async function openFile(path: string) {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  if (data?.signedUrl) window.open(data.signedUrl, "_blank");
}

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// "3 days late" / "due today" / "due in 4 days", coloured by how close the promise is.
export function DueChip({ daysLeft, date }: { daysLeft: number; date?: string }) {
  const cls = daysLeft < 0 ? "bg-red-100 text-red-800" : daysLeft <= 2 ? "bg-amber-100 text-amber-900" : "bg-emerald-50 text-emerald-800";
  const text = daysLeft < 0 ? `${plural(-daysLeft, "day")} late` : daysLeft === 0 ? "due today" : `due in ${plural(daysLeft, "day")}`;
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${cls}`} title={date ? `Due ${new Date(date).toLocaleDateString("en-IN")}` : undefined}>
      {text}
    </span>
  );
}

// How long something has waited; amber after `warn` days, red after `late`.
export function AgeChip({ days, warn, late, suffix = "waiting" }: { days: number; warn: number; late: number; suffix?: string }) {
  const cls = days >= late ? "bg-red-100 text-red-800" : days >= warn ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700";
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{days === 0 ? `today` : `${plural(days, "day")} ${suffix}`}</span>;
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

// ---- The Outlet Head's approval card (phone-friendly) ----

export type Request = {
  cancellation_id: string;
  booking_id: string;
  customer_name: string;
  customer_mobile: string | null;
  ctdms_order_no: string | null;
  outlet: string;
  consultant: string | null;
  car: string;
  vin: string | null;
  reason_category: string;
  reason: string;
  request_path: string | null;
  requested_by: string | null;
  requested_at: string;
  age_days: number;
  customer_refund: number;
  financier_refund: number;
  financiers: string | null;
  can_decide: boolean;
};

export const CANCEL_REASONS = [
  { id: "finance_not_approved", name: "Finance not approved" },
  { id: "bought_elsewhere", name: "Bought elsewhere" },
  { id: "delivery_delay", name: "Delivery delay" },
  { id: "price", name: "Price" },
  { id: "changed_mind", name: "Changed mind / model" },
  { id: "personal", name: "Personal reasons" },
  { id: "other", name: "Other" },
];
export const reasonLabel = (id: string) => CANCEL_REASONS.find((r) => r.id === id)?.name ?? id;

// What approving does, in plain words: the same lines on the booking's sheet and on the card.
export function Consequences({ vin, car, customer, financiers, financierNames, due }: { vin: string | null; car?: string | null; customer: number; financiers: { name: string; amount: number }[] | number; financierNames?: string | null; due?: string | null }) {
  const finTotal = typeof financiers === "number" ? financiers : financiers.reduce((s, f) => s + Number(f.amount), 0);
  const total = Number(customer) + finTotal;
  return (
    <ul className="space-y-1 text-sm">
      <li className="flex gap-2">
        <span className="text-slate-400">→</span>
        <span>{vin ? <>Car <span className="font-mono">{vin}</span>{car ? ` (${car})` : ""} will be released to stock</> : "No car is allotted"}</span>
      </li>
      <li className="flex gap-2">
        <span className="text-slate-400">→</span>
        <span>
          {total > 0 ? (
            <>
              <b>{inr(total)}</b> refund will be raised
              {Number(customer) > 0 && `: ${inr(customer)} to the customer`}
              {typeof financiers === "number"
                ? finTotal > 0 && `${Number(customer) > 0 ? "," : ":"} ${inr(finTotal)} to ${financierNames ?? "the financier"}`
                : financiers.map((f) => `, ${inr(f.amount)} to ${f.name}`).join("")}
              {due && <span className="text-slate-500"> · due {new Date(due).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>}
            </>
          ) : (
            "No cleared money to refund"
          )}
        </span>
      </li>
      <li className="flex gap-2">
        <span className="text-slate-400">→</span>
        <span>Open finance cases are closed; billing requests are withdrawn</span>
      </li>
    </ul>
  );
}

export function ApprovalCard({ r, onDone, compact }: { r: Request; onDone: () => void; compact?: boolean }) {
  const [note, setNote] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const a = useAction();
  const decide = (approve: boolean) =>
    a.run(() => rpc("decide_cancellation", { p_cancellation_id: r.cancellation_id, p_approve: approve, p_note: note.trim() || null })).then((ok) => ok && onDone());
  return (
    <article className="rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          {!compact && (
            <Link to={`/bookings/${r.booking_id}?tab=delivery`} className="text-base font-semibold text-slate-900 hover:underline">
              {r.customer_name}
            </Link>
          )}
          <p className="text-sm text-slate-600">{r.car}</p>
          <p className="text-xs text-slate-400">
            {[r.ctdms_order_no, r.outlet, r.consultant && `SC ${r.consultant}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <AgeChip days={r.age_days} warn={1} late={3} />
      </header>
      <div className="space-y-3 px-4 py-3">
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <p className="font-medium text-slate-900">{reasonLabel(r.reason_category)}</p>
          <p className="text-slate-700">“{r.reason}”</p>
          <p className="mt-1 text-xs text-slate-500">
            Asked by {r.requested_by ?? "—"} on {new Date(r.requested_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
            {r.request_path ? (
              <>
                {" · "}
                <button type="button" onClick={() => openFile(r.request_path!)} className="text-sky-700 underline">
                  written request
                </button>
              </>
            ) : (
              <span className="text-amber-700"> · no written request attached</span>
            )}
          </p>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">If approved</p>
          <Consequences vin={r.vin} customer={r.customer_refund} financiers={Number(r.financier_refund)} financierNames={r.financiers} />
        </div>
        {a.error && <ErrorBox message={a.error} />}
        {r.can_decide ? (
          <div className="space-y-2">
            {rejecting && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why reject? (the consultant sees this)" className={`${inputCls} min-h-11 w-full`} />}
            <div className="flex gap-2">
              {rejecting ? (
                <>
                  <button type="button" onClick={() => setRejecting(false)} className="min-h-12 flex-1 rounded-lg border border-slate-300 text-sm">
                    Back
                  </button>
                  <button type="button" disabled={a.busy || !note.trim()} onClick={() => decide(false)} className="min-h-12 flex-1 rounded-lg bg-slate-900 text-sm font-semibold text-white disabled:opacity-40">
                    Reject request
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => setRejecting(true)} className="min-h-12 flex-1 rounded-lg border border-slate-300 text-sm font-medium">
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={a.busy}
                    onClick={() => window.confirm(`Cancel ${r.customer_name}'s booking? The car is released and the refund raised.`) && decide(true)}
                    className="min-h-12 flex-[2] rounded-lg bg-red-600 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    Approve cancellation
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs text-amber-700">Waiting for the branch&apos;s Outlet Head.</p>
        )}
      </div>
    </article>
  );
}

// ---- Accounts: the customer's bank details and the payment ----

const ACCOUNT_RE = /^[0-9]{6,20}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const MODES = [
  { id: "neft", name: "NEFT" },
  { id: "rtgs", name: "RTGS" },
  { id: "imps", name: "IMPS" },
  { id: "upi", name: "UPI" },
  { id: "cheque", name: "Cheque" },
];
export const maskAccount = (a: string) => (a.length > 4 ? `•••• ${a.slice(-4)}` : a);

export function BankForm({ bookingId, initialHolder, onSave }: { bookingId: string; initialHolder: string; onSave: (d: { holder: string; account: string; ifsc: string; bank: string | null; cheque: string }) => Promise<unknown> }) {
  const [holder, setHolder] = useState(initialHolder);
  const [account, setAccount] = useState("");
  const [again, setAgain] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [bank, setBank] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const a = useAction();
  const acc = account.replace(/\s/g, "");
  const errs = {
    account: acc && !ACCOUNT_RE.test(acc) ? "6 to 20 digits" : null,
    again: again && again.replace(/\s/g, "") !== acc ? "Does not match" : null,
    ifsc: ifsc && !IFSC_RE.test(ifsc.toUpperCase()) ? "Like HDFC0001234 (11 characters, 5th is 0)" : null,
  };
  const ok = holder.trim() && ACCOUNT_RE.test(acc) && again.replace(/\s/g, "") === acc && IFSC_RE.test(ifsc.toUpperCase()) && file;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Account holder">
          <input value={holder} onChange={(e) => setHolder(e.target.value)} className={`${inputCls} w-full`} />
        </Field>
        <Field label="Bank (optional)">
          <input value={bank} onChange={(e) => setBank(e.target.value)} className={`${inputCls} w-full`} />
        </Field>
        <Field label="Account number" hint={errs.account && <span className="text-red-600">{errs.account}</span>}>
          <input value={account} onChange={(e) => setAccount(e.target.value)} inputMode="numeric" className={`${inputCls} w-full font-mono`} />
        </Field>
        <Field label="Account number again" hint={errs.again && <span className="text-red-600">{errs.again}</span>}>
          <input value={again} onChange={(e) => setAgain(e.target.value)} inputMode="numeric" className={`${inputCls} w-full font-mono`} onPaste={(e) => e.preventDefault()} />
        </Field>
        <Field label="IFSC" hint={errs.ifsc && <span className="text-red-600">{errs.ifsc}</span>}>
          <input value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} maxLength={11} className={`${inputCls} w-full font-mono uppercase`} />
        </Field>
        <Field label="Cancelled cheque">
          <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
        </Field>
      </div>
      {a.error && <ErrorBox message={a.error} />}
      <button
        type="button"
        disabled={!ok || a.busy}
        onClick={() =>
          a.run(async () => {
            const cheque = await uploadBookingFile(bookingId, "refund", "cheque", file!);
            await onSave({ holder: holder.trim(), account: acc, ifsc: ifsc.toUpperCase(), bank: bank.trim() || null, cheque });
          })
        }
        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
      >
        {a.busy ? "Saving…" : "Save bank details"}
      </button>
    </div>
  );
}

export function PayForm({ bookingId, amount, payee, needsBank, onPay }: { bookingId: string; amount: number; payee: string; needsBank: boolean; onPay: (d: { mode: string; ref: string; on: string; bank: string | null; proof: string }) => Promise<unknown> }) {
  const [mode, setMode] = useState("neft");
  const [ref, setRef] = useState("");
  const [on, setOn] = useState(todayIst());
  const [bank, setBank] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const a = useAction();
  const blockedByBank = needsBank && mode !== "cheque";
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-700">
        Pay <b>{inr(amount)}</b> to {payee}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {MODES.map((m) => (
          <button key={m.id} type="button" onClick={() => setMode(m.id)} className={`rounded-full border px-3 py-1.5 text-sm ${mode === m.id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700"}`}>
            {m.name}
          </button>
        ))}
      </div>
      {blockedByBank && <p className="text-sm text-amber-800">Save the customer&apos;s bank details first, or pay by cheque.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={mode === "cheque" ? "Cheque number" : "UTR / reference"}>
          <input value={ref} onChange={(e) => setRef(e.target.value)} className={`${inputCls} w-full font-mono`} />
        </Field>
        <Field label="Paid on">
          <input type="date" value={on} max={todayIst()} onChange={(e) => setOn(e.target.value)} className={`${inputCls} w-full`} />
        </Field>
        <Field label="Paid from (our bank, optional)">
          <input value={bank} onChange={(e) => setBank(e.target.value)} className={`${inputCls} w-full`} />
        </Field>
        <Field label="Proof: bank advice or cheque copy">
          <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
        </Field>
      </div>
      {a.error && <ErrorBox message={a.error} />}
      <button
        type="button"
        disabled={a.busy || blockedByBank || !ref.trim() || !on || !file}
        onClick={() =>
          a.run(async () => {
            const proof = await uploadBookingFile(bookingId, "refund", "proof", file!);
            await onPay({ mode, ref: ref.trim(), on, bank: bank.trim() || null, proof });
          })
        }
        className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
      >
        {a.busy ? "Saving…" : "Mark paid"}
      </button>
    </div>
  );
}

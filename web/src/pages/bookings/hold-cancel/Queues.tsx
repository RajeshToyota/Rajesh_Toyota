import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { parseCsv } from "@/lib/csv";
import { ActionForm, Chip, ErrorBox, Loaded, RunButton, Stat, fmtDate, fmtDateTime, inr, inputCls, rpc, rpcRows, str, titleCase } from "@/ui";
import { AgeChip, ApprovalCard, BankForm, DueChip, Field, PayForm, maskAccount, openFile, plural, reasonLabel, useAction, type Request } from "./shared";

// The Hold & cancel workspace (docs/ui-briefs/11): On hold · Cancellation requests · Refunds to pay ·
// Cancelled. Each tab is a queue with its age; refunds carry the 7-working-day promise.

const Seg = ({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { id: string; label: string }[] }) => (
  <div className="inline-flex rounded-lg bg-slate-200 p-0.5">
    {options.map((o) => (
      <button key={o.id} type="button" onClick={() => onChange(o.id)} className={`rounded-md px-3 py-1 text-sm ${value === o.id ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-600"}`}>
        {o.label}
      </button>
    ))}
  </div>
);
const Empty = ({ text }: { text: string }) => <p className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-400">{text}</p>;
const daysFrom = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
const todayStr = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

// ---- Win-back: free cars that match a held booking, and a WhatsApp offer ----

type Free = { vehicle_id: string; vin: string; colour: string; same_colour: boolean; location: string | null; outlet: string | null; days_in_stock: number | null };

export function WinBack({ bookingId }: { bookingId: string }) {
  const q = useQuery(async () => {
    const [cars, b] = await Promise.all([
      rpcRows<Free>("hold_winback", { p_booking_id: bookingId }),
      supabase.from("bookings").select("customer_name, customer_mobile, variants(name, models(name))").eq("id", bookingId).maybeSingle(),
    ]);
    return { cars, b: b.data as unknown as { customer_name: string | null; customer_mobile: string | null; variants: { name: string; models: { name: string } | null } | null } | null };
  }, [bookingId]);
  const [sent, setSent] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {({ cars, b }) => {
        if (cars.length === 0) return <p className="text-sm text-slate-500">No free car of this variant right now.</p>;
        const model = [b?.variants?.models?.name, b?.variants?.name].filter(Boolean).join(" ");
        const mobile = b?.customer_mobile?.replace(/\D/g, "").slice(-10);
        return (
          <ul className="space-y-2">
            {cars.slice(0, 5).map((c) => {
              const text = `Dear ${b?.customer_name ?? "customer"}, good news from Rajesh Toyota: a ${model} in ${c.colour} is ready for you. Shall we resume your booking and fix a delivery date?`;
              return (
                <li key={c.vehicle_id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <span className={`h-2.5 w-2.5 rounded-full ${c.same_colour ? "bg-emerald-500" : "bg-sky-400"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-slate-900">{c.colour}</span>
                    <span className="text-slate-500">{c.same_colour ? " · their colour" : " · other colour"}</span>
                    <span className="block font-mono text-xs text-slate-500">
                      {c.vin}
                      {c.outlet ? ` · ${c.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")}` : ""}
                      {c.days_in_stock != null ? ` · ${c.days_in_stock} days in stock` : ""}
                    </span>
                  </span>
                  {mobile && (
                    <a
                      href={`https://wa.me/91${mobile}?text=${encodeURIComponent(text)}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => {
                        supabase.from("whatsapp_send_log").insert({ context: "winback", booking_id: bookingId, mobile, slot_ref: c.vin }).then(() => setSent(c.vin));
                      }}
                      className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      {sent === c.vin ? "Sent ✓" : "Offer on WhatsApp"}
                    </a>
                  )}
                </li>
              );
            })}
            {cars.length > 5 && <li className="text-xs text-slate-500">+{cars.length - 5} more free cars of this variant</li>}
          </ul>
        );
      }}
    </Loaded>
  );
}

// ---- On hold ----

type Hold = {
  booking_id: string;
  customer_name: string | null;
  customer_mobile: string | null;
  ctdms_order_no: string | null;
  outlet: string;
  consultant: string;
  car: string;
  colour: string;
  reason: string;
  held_at: string;
  expected_resume_date: string | null;
  held_by: string | null;
  last_remark: string | null;
  last_remark_at: string | null;
  free_same_colour: number;
  free_other_colours: number;
};

export function HoldTab() {
  const canEdit = useRightGate("hold_customers", "edit");
  const q = useQuery(() => rpcRows<Hold>("hold_list"), []);
  const [open, setOpen] = useState<string | null>(null);
  const today = todayStr();
  return (
    <Loaded q={q}>
      {(rows) => {
        const overdue = rows.filter((h) => h.expected_resume_date && h.expected_resume_date < today).length;
        const winnable = rows.filter((h) => h.free_same_colour + h.free_other_colours > 0).length;
        return (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label="On hold" value={rows.length} />
              <Stat label="Past their expected date" value={overdue} tone={overdue ? "red" : undefined} note="Call them" />
              <Stat label="A free car matches" value={winnable} tone={winnable ? "emerald" : undefined} note="Offer it" />
            </div>
            {rows.length === 0 ? (
              <Empty text="Nobody is on hold." />
            ) : (
              <ul className="space-y-2">
                {rows.map((h) => {
                  const late = h.expected_resume_date && h.expected_resume_date < today;
                  const free = h.free_same_colour + h.free_other_colours;
                  return (
                    <li key={h.booking_id} className="rounded-xl border border-slate-200 bg-white">
                      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <Link to={`/bookings/${h.booking_id}`} className="font-medium text-slate-900 hover:underline">
                            {h.customer_name}
                          </Link>
                          <p className="text-sm text-slate-600">
                            {h.car} · {h.colour}
                          </p>
                          <p className="text-xs text-slate-400">{[h.customer_mobile, h.ctdms_order_no, h.outlet.replace(/^Rajesh Toyota\s*-\s*/i, ""), `SC ${h.consultant}`].filter(Boolean).join(" · ")}</p>
                          <p className="mt-1 text-sm text-slate-700">{h.reason}</p>
                          {h.last_remark && (
                            <p className="text-xs text-slate-500">
                              “{h.last_remark}” · {fmtDateTime(h.last_remark_at)}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 text-right">
                          <AgeChip days={daysFrom(h.held_at)} warn={15} late={30} suffix="on hold" />
                          {h.expected_resume_date && <span className={`text-xs ${late ? "font-semibold text-red-700" : "text-slate-500"}`}>back {fmtDate(h.expected_resume_date)}</span>}
                          <button type="button" onClick={() => setOpen(open === h.booking_id ? null : h.booking_id)} className={`mt-1 rounded-full px-3 py-1 text-xs font-medium ${free ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>
                            {free ? `${plural(free, "free car")} · win back` : "No free car"}
                          </button>
                        </div>
                      </div>
                      {open === h.booking_id && (
                        <div className="space-y-3 border-t border-slate-100 bg-slate-50 px-4 py-3">
                          <WinBack bookingId={h.booking_id} />
                          <div className="flex flex-wrap gap-2">
                            <ActionForm
                              tone="light"
                              label="Add remark"
                              hidden={{}}
                              fields={[{ name: "remark", placeholder: "What the customer said", required: true, width: "w-56" }]}
                              action={async (fd) => {
                                await rpc("add_hold_remark", { p_booking_id: h.booking_id, p_remark: str(fd, "remark") });
                              }}
                            />
                            {canEdit && (
                              <ActionForm
                                label="Resume"
                                hidden={{}}
                                fields={[{ name: "note", placeholder: "Note", width: "w-32" }]}
                                action={async (fd) => {
                                  await rpc("resume_booking", { p_booking_id: h.booking_id, p_note: str(fd, "note") });
                                }}
                              />
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <details className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">Bulk hold and export</summary>
              <div className="mt-3 flex flex-wrap items-start gap-4">
                <RunButton tone="light" label="Export CSV" run={async () => exportCsv(rows)} />
                {canEdit && <BulkHold onDone={q.reload} />}
              </div>
            </details>
          </div>
        );
      }}
    </Loaded>
  );
}

function exportCsv(list: Hold[]) {
  const head = ["Customer", "Mobile", "CTDMS order", "Branch", "Consultant", "Car", "Colour", "Reason", "On hold since", "Expected back", "Last remark", "Free same colour", "Free other colours"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const body = list.map((h) =>
    [h.customer_name, h.customer_mobile, h.ctdms_order_no, h.outlet, h.consultant, h.car, h.colour, h.reason, h.held_at.slice(0, 10), h.expected_resume_date, h.last_remark, h.free_same_colour, h.free_other_colours].map(esc).join(","),
  );
  const url = URL.createObjectURL(new Blob([[head.join(","), ...body].join("\n")], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "on-hold.csv";
  a.click();
}

function BulkHold({ onDone }: { onDone: () => void }) {
  const [rows, setRows] = useState<{ order: string; reason: string }[] | null>(null);
  const [result, setResult] = useState<string | null>(null);
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-slate-500">CSV with columns: order (CTDMS order no.), reason.</p>
      <input
        type="file"
        accept=".csv"
        className="text-xs"
        onChange={(e) =>
          e.target.files?.[0]?.text().then((t) => {
            const all = parseCsv(t);
            const head = all[0]?.map((x) => x.trim().toLowerCase()) ?? [];
            setResult(null);
            setRows(
              all
                .slice(1)
                .filter((r) => r.some((c) => c.trim()))
                .map((r) => ({ order: (r[head.indexOf("order")] ?? "").trim(), reason: (r[head.indexOf("reason")] ?? "").trim() })),
            );
          })
        }
      />
      {result && <p className="text-slate-700">{result}</p>}
      {rows && rows.length > 0 && (
        <RunButton
          label={`Put ${rows.length} bookings on hold`}
          run={async () => {
            const errors: string[] = [];
            let ok = 0;
            for (const r of rows) {
              const { data } = await supabase.from("bookings").select("id").eq("ctdms_order_booking_no", r.order).neq("status", "cancelled").limit(2);
              if (!data || data.length !== 1) {
                errors.push(`${r.order}: ${data?.length ? "more than one booking" : "not found"}`);
                continue;
              }
              try {
                await rpc("hold_booking", { p_booking_id: data[0].id, p_reason: r.reason || "Bulk hold" }, { refresh: false });
                ok++;
              } catch (e) {
                errors.push(`${r.order}: ${e instanceof Error ? e.message : e}`);
              }
            }
            setResult(`${ok} put on hold.${errors.length ? ` Not done: ${errors.join("; ")}` : ""}`);
            setRows(null);
            onDone();
          }}
        />
      )}
    </div>
  );
}

// ---- Cancellation requests (the Outlet Head's queue) ----

export function RequestsTab() {
  const q = useQuery(() => rpcRows<Request>("cancellation_requests"), []);
  return (
    <Loaded q={q}>
      {(rows) => (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Waiting for a decision" value={rows.length} />
            <Stat label="Older than 2 days" value={rows.filter((r) => r.age_days > 2).length} tone={rows.some((r) => r.age_days > 2) ? "red" : undefined} />
            <Stat label="Refund if all approved" value={inr(rows.reduce((s, r) => s + Number(r.customer_refund) + Number(r.financier_refund), 0))} />
          </div>
          {rows.length === 0 ? (
            <Empty text="No cancellation is waiting." />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {rows.map((r) => (
                <ApprovalCard key={r.cancellation_id} r={r} onDone={q.reload} />
              ))}
            </div>
          )}
        </div>
      )}
    </Loaded>
  );
}

// ---- Refunds to pay (Accounts) ----

type ToPay = {
  kind: "cancellation" | "excess";
  id: string;
  booking_id: string;
  customer_name: string;
  customer_mobile: string | null;
  outlet: string;
  payee: "customer" | "financier";
  payee_name: string | null;
  amount: number;
  original_amount: number | null;
  adjust_reason: string | null;
  reason: string | null;
  raised_at: string;
  due_date: string;
  days_left: number;
  account_holder: string | null;
  account_number: string | null;
  ifsc: string | null;
  bank_name: string | null;
  cheque_path: string | null;
  can_pay: boolean;
  can_adjust: boolean;
};

export function RefundsTab() {
  const [view, setView] = useState("open");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Seg value={view} onChange={setView} options={[{ id: "open", label: "To pay" }, { id: "paid", label: "Paid" }]} />
        <p className="text-xs text-slate-500">Customer refunds are promised within 7 working days. Loan money goes back to the financier.</p>
      </div>
      {view === "open" ? <ToPayList /> : <PaidList />}
    </div>
  );
}

function ToPayList() {
  const q = useQuery(() => rpcRows<ToPay>("refunds_to_pay"), []);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(rows) => (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="To pay" value={inr(rows.reduce((s, r) => s + Number(r.amount), 0))} note={plural(rows.length, "refund")} />
            <Stat label="Late" value={rows.filter((r) => r.days_left < 0).length} tone={rows.some((r) => r.days_left < 0) ? "red" : undefined} />
            <Stat label="Need bank details" value={rows.filter((r) => r.payee === "customer" && !r.account_number).length} tone="amber" />
          </div>
          {rows.length === 0 ? (
            <Empty text="No refund is waiting." />
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <RefundRow key={r.id} r={r} open={open === r.id} toggle={() => setOpen(open === r.id ? null : r.id)} onDone={() => { setOpen(null); q.reload(); }} />
              ))}
            </ul>
          )}
          <NewExcess onDone={q.reload} />
        </div>
      )}
    </Loaded>
  );
}

function RefundRow({ r, open, toggle, onDone }: { r: ToPay; open: boolean; toggle: () => void; onDone: () => void }) {
  const [step, setStep] = useState<"pay" | "bank" | "adjust">(r.payee === "customer" && !r.account_number ? "bank" : "pay");
  const toFinancier = r.payee === "financier";
  return (
    <li className={`rounded-xl border bg-white ${r.days_left < 0 ? "border-red-200" : "border-slate-200"}`}>
      <button type="button" onClick={toggle} className="flex w-full flex-wrap items-start gap-3 px-4 py-3 text-left">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900">
            {toFinancier ? r.payee_name : r.customer_name}
            <span className="ml-2 text-xs font-normal text-slate-500">{toFinancier ? `financier · for ${r.customer_name}` : r.kind === "excess" ? "excess paid" : "customer"}</span>
          </p>
          <p className="text-xs text-slate-500">
            {r.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")} · raised {fmtDate(r.raised_at)}
            {r.reason ? ` · ${r.reason}` : ""}
          </p>
          <p className="mt-1 text-xs">
            {toFinancier ? (
              <span className="text-slate-500">Back to the financier&apos;s loan account</span>
            ) : r.account_number ? (
              <span className="text-slate-700">
                {r.account_holder} · <span className="font-mono">{maskAccount(r.account_number)}</span> · <span className="font-mono">{r.ifsc}</span>
                {r.bank_name ? ` · ${r.bank_name}` : ""}
              </span>
            ) : (
              <span className="font-medium text-amber-700">Bank details needed</span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-base font-semibold text-slate-900">{inr(r.amount)}</p>
          {r.original_amount != null && <p className="text-xs text-slate-500">was {inr(r.original_amount)}</p>}
          <DueChip daysLeft={r.days_left} date={r.due_date} />
        </div>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-100 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap gap-1.5 text-sm">
            {r.can_pay && <TabBtn on={step === "pay"} onClick={() => setStep("pay")}>Pay</TabBtn>}
            {!toFinancier && r.kind === "cancellation" && <TabBtn on={step === "bank"} onClick={() => setStep("bank")}>{r.account_number ? "Change bank details" : "Bank details"}</TabBtn>}
            {r.can_adjust && <TabBtn on={step === "adjust"} onClick={() => setStep("adjust")}>Change amount</TabBtn>}
            {r.cheque_path && (
              <button type="button" onClick={() => openFile(r.cheque_path!)} className="px-2 text-sky-700 underline">
                cancelled cheque
              </button>
            )}
            <Link to={`/bookings/${r.booking_id}`} className="px-2 text-sky-700 underline">
              booking
            </Link>
          </div>
          {step === "pay" && r.can_pay && (
            <PayForm
              bookingId={r.booking_id}
              amount={r.amount}
              payee={toFinancier ? r.payee_name ?? "the financier" : r.account_holder ?? r.customer_name}
              needsBank={!toFinancier && !r.account_number}
              onPay={async (d) => {
                if (r.kind === "excess") await rpc("pay_excess_refund", { p_id: r.id, p_mode: d.mode, p_reference: d.ref, p_paid_on: d.on, p_proof_path: d.proof });
                else await rpc("pay_refund", { p_refund_id: r.id, p_mode: d.mode, p_reference: d.ref, p_paid_on: d.on, p_bank_name: d.bank, p_proof_path: d.proof });
                onDone();
              }}
            />
          )}
          {step === "pay" && !r.can_pay && <p className="text-sm text-slate-500">Accounts of the branch pays this refund.</p>}
          {step === "bank" && (
            <BankForm
              bookingId={r.booking_id}
              initialHolder={r.account_holder ?? r.customer_name}
              onSave={async (d) => {
                await rpc("set_refund_bank_details", { p_refund_id: r.id, p_holder: d.holder, p_account: d.account, p_ifsc: d.ifsc, p_bank: d.bank, p_cheque_path: d.cheque });
                onDone();
              }}
            />
          )}
          {step === "adjust" && <Adjust r={r} onDone={onDone} />}
        </div>
      )}
    </li>
  );
}

const TabBtn = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className={`rounded-full px-3 py-1 ${on ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>
    {children}
  </button>
);

function Adjust({ r, onDone }: { r: ToPay; onDone: () => void }) {
  const [amount, setAmount] = useState(String(r.amount));
  const [reason, setReason] = useState("");
  const a = useAction();
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Refund amount (0 = no refund)">
          <input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} w-full`} />
        </Field>
        <Field label="Why">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. cancellation charges deducted" className={`${inputCls} w-full`} />
        </Field>
      </div>
      {a.error && <ErrorBox message={a.error} />}
      <button
        type="button"
        disabled={a.busy || !reason.trim() || amount === ""}
        onClick={() => a.run(() => rpc("adjust_refund", { p_refund_id: r.id, p_amount: Number(amount), p_reason: reason.trim() })).then((ok) => ok && onDone())}
        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
      >
        {Number(amount) === 0 ? "No refund is due" : "Change amount"}
      </button>
    </div>
  );
}

function NewExcess({ onDone }: { onDone: () => void }) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<{ id: string; customer_name: string | null } | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const matches = useQuery(async () => {
    const safe = search.replace(/[,()%*]/g, " ").trim();
    if (safe.length < 3) return [] as { id: string; customer_name: string | null; customer_mobile: string | null; ctdms_order_booking_no: string | null }[];
    return must(
      await supabase
        .from("bookings")
        .select("id, customer_name, customer_mobile, ctdms_order_booking_no")
        .neq("status", "cancelled")
        .or(`customer_name.ilike.%${safe}%,customer_mobile.ilike.%${safe}%,ctdms_order_booking_no.ilike.%${safe}%`)
        .limit(6),
    ) as { id: string; customer_name: string | null; customer_mobile: string | null; ctdms_order_booking_no: string | null }[];
  }, [search]);
  return (
    <details className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">Raise a refund of excess paid</summary>
      <div className="mt-3 space-y-3 text-sm">
        {!picked ? (
          <>
            <input className={`${inputCls} w-72`} placeholder="Customer, mobile or order no." value={search} onChange={(e) => setSearch(e.target.value)} />
            <ul className="space-y-1">
              {(matches.data ?? []).map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => setPicked(b)} className="text-sky-700 hover:underline">
                    {b.customer_name} <span className="text-xs text-slate-500">{b.customer_mobile} {b.ctdms_order_booking_no}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p>
              For <b>{picked.customer_name}</b>{" "}
              <button type="button" onClick={() => setPicked(null)} className="text-xs text-sky-700 underline">
                change
              </button>
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount" hint="Only what was received above the deal amount">
                <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} w-full`} />
              </Field>
              <Field label="Why">
                <input value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} w-full`} />
              </Field>
            </div>
            <BankForm
              bookingId={picked.id}
              initialHolder={picked.customer_name ?? ""}
              onSave={async (d) => {
                if (!Number(amount) || !reason.trim()) throw new Error("Enter the amount and the reason");
                await rpc("request_excess_refund", {
                  p_booking_id: picked.id,
                  p_amount: Number(amount),
                  p_reason: reason.trim(),
                  p_holder: d.holder,
                  p_account: d.account,
                  p_ifsc: d.ifsc,
                  p_bank: d.bank,
                  p_cheque_path: d.cheque,
                });
                setPicked(null);
                setSearch("");
                setAmount("");
                setReason("");
                onDone();
              }}
            />
          </>
        )}
      </div>
    </details>
  );
}

type Paid = { id: string; booking_id: string; who: string; customer: string | null; amount: number; status: string; how: string; on: string | null; proof: string | null; note: string | null };

function PaidList() {
  const q = useQuery(async () => {
    const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
    const [a, b] = await Promise.all([
      supabase
        .from("refunds")
        .select("id, booking_id, payee, payee_name, amount, status, payment_mode, payment_reference, paid_on, proof_path, waive_reason, created_at, bookings(customer_name)")
        .in("status", ["paid", "waived"])
        .gte("created_at", since)
        .order("paid_on", { ascending: false }),
      supabase
        .from("excess_refunds")
        .select("id, booking_id, account_holder, amount, status, payment_mode, payment_reference, paid_on, proof_path, reason, bookings(customer_name)")
        .in("status", ["paid", "void"])
        .gte("requested_at", since)
        .order("paid_on", { ascending: false }),
    ]);
    type R = { id: string; booking_id: string; payee: string; payee_name: string | null; amount: number; status: string; payment_mode: string | null; payment_reference: string | null; paid_on: string | null; proof_path: string | null; waive_reason: string | null; bookings: { customer_name: string | null } | null };
    type X = { id: string; booking_id: string; account_holder: string; amount: number; status: string; payment_mode: string | null; payment_reference: string | null; paid_on: string | null; proof_path: string | null; reason: string; bookings: { customer_name: string | null } | null };
    const rows: Paid[] = [
      ...(must(a) as unknown as R[]).map((r) => ({
        id: r.id,
        booking_id: r.booking_id,
        who: r.payee === "financier" ? r.payee_name ?? "Financier" : r.payee_name ?? "Customer",
        customer: r.bookings?.customer_name ?? null,
        amount: r.amount,
        status: r.status,
        how: r.status === "waived" ? "No refund" : `${r.payment_mode?.toUpperCase()} ${r.payment_reference}`,
        on: r.paid_on,
        proof: r.proof_path,
        note: r.waive_reason,
      })),
      ...(must(b) as unknown as X[]).map((x) => ({
        id: x.id,
        booking_id: x.booking_id,
        who: x.account_holder,
        customer: x.bookings?.customer_name ?? null,
        amount: x.amount,
        status: x.status,
        how: x.status === "void" ? "Voided" : `${x.payment_mode?.toUpperCase()} ${x.payment_reference}`,
        on: x.paid_on,
        proof: x.proof_path,
        note: `Excess: ${x.reason}`,
      })),
    ];
    return rows.sort((p, r) => (r.on ?? "").localeCompare(p.on ?? ""));
  }, []);
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty text="No refunds paid in the last 90 days." />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <Link to={`/bookings/${r.booking_id}`} className="font-medium text-slate-900 hover:underline">
                    {r.who}
                  </Link>
                  {r.customer && r.customer !== r.who && <span className="text-xs text-slate-500"> · for {r.customer}</span>}
                  {r.note && <p className="text-xs text-slate-500">{r.note}</p>}
                </div>
                <span className="font-mono text-xs text-slate-600">{r.how}</span>
                <span className="w-24 text-right text-xs text-slate-500">{fmtDate(r.on)}</span>
                <span className="w-28 text-right font-medium">{inr(r.amount)}</span>
                {r.proof ? (
                  <button type="button" onClick={() => openFile(r.proof!)} className="text-xs text-sky-700 underline">
                    proof
                  </button>
                ) : (
                  <span className="w-9" />
                )}
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

// ---- Cancelled: work each cancellation through to Done, or revive it ----

type Closed = {
  id: string;
  booking_id: string;
  reason_category: string;
  reason: string;
  decided_at: string | null;
  done_at: string | null;
  done_note: string | null;
  revived_at: string | null;
  revive_reason: string | null;
  bookings: { customer_name: string | null; customer_mobile: string | null; ctdms_order_booking_no: string | null; status: string; outlets: { name: string } | null } | null;
  refunds: { amount: number; status: string; payee: string }[];
};

export function ClosedTab() {
  const canEdit = useRightGate("cancelled_customers", "edit");
  const canRevive = useRightGate("cancelled_customers", "approve");
  const [view, setView] = useState("new");
  const q = useQuery(async () => {
    const cols =
      "id, booking_id, reason_category, reason, decided_at, done_at, done_note, revived_at, revive_reason, bookings(customer_name, customer_mobile, ctdms_order_booking_no, status, outlets(name)), refunds(amount, status, payee)";
    return must(await supabase.from("booking_cancellations").select(cols).eq("status", "approved").order("decided_at", { ascending: false }).limit(500)) as unknown as Closed[];
  }, []);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Loaded q={q}>
          {(all) => (
            <Seg
              value={view}
              onChange={setView}
              options={[
                { id: "new", label: `To close (${all.filter((c) => !c.done_at && !c.revived_at).length})` },
                { id: "done", label: "Done" },
                { id: "revived", label: "Revived" },
              ]}
            />
          )}
        </Loaded>
        <p className="text-xs text-slate-500">Done once CTDMS is cancelled and every refund is settled. Revive while no refund is paid.</p>
      </div>
      <Loaded q={q}>
        {(all) => {
          const rows = all.filter((c) => (view === "new" ? !c.done_at && !c.revived_at : view === "done" ? !!c.done_at : !!c.revived_at));
          if (rows.length === 0) return <Empty text="Nothing here." />;
          return (
            <ul className="space-y-2">
              {rows.map((c) => {
                const settled = c.refunds.every((r) => r.status !== "pending");
                return (
                  <li key={c.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <Link to={`/bookings/${c.booking_id}`} className="font-medium text-slate-900 hover:underline">
                        {c.bookings?.customer_name}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {[c.bookings?.customer_mobile, c.bookings?.ctdms_order_booking_no ?? "no CTDMS order", c.bookings?.outlets?.name?.replace(/^Rajesh Toyota\s*-\s*/i, "")].filter(Boolean).join(" · ")}
                      </p>
                      <p className="mt-1 text-sm text-slate-700">
                        {reasonLabel(c.reason_category)}: <span className="text-slate-500">{c.reason}</span>
                      </p>
                      <p className="text-xs text-slate-400">
                        Cancelled {fmtDate(c.decided_at)}
                        {c.done_at && ` · done ${fmtDate(c.done_at)}${c.done_note ? `: ${c.done_note}` : ""}`}
                        {c.revived_at && ` · revived ${fmtDate(c.revived_at)}: ${c.revive_reason}`}
                      </p>
                    </div>
                    <div className="space-y-1 text-right text-xs">
                      {c.refunds.length === 0 ? (
                        <span className="text-slate-400">No refund</span>
                      ) : (
                        c.refunds.map((r, i) => (
                          <div key={i}>
                            {titleCase(r.payee)} {inr(r.amount)} <Chip tone={r.status === "paid" ? "emerald" : r.status === "pending" ? "amber" : "slate"}>{r.status}</Chip>
                          </div>
                        ))
                      )}
                    </div>
                    {view === "new" && (
                      <div className="flex w-full flex-wrap justify-end gap-2 border-t border-slate-100 pt-2">
                        {canRevive && c.bookings?.status === "cancelled" && !c.refunds.some((r) => r.status === "paid") && (
                          <ActionForm
                            tone="light"
                            label="Revive"
                            hidden={{}}
                            fields={[
                              { name: "target", placeholder: "To", options: [{ id: "active", name: "Booked" }, { id: "hold", name: "On hold" }], required: true, width: "w-28" },
                              { name: "reason", placeholder: "Why the customer is back", required: true, width: "w-48" },
                            ]}
                            action={async (fd) => {
                              await rpc("revive_booking", { p_booking_id: c.booking_id, p_reason: str(fd, "reason"), p_target: str(fd, "target") });
                            }}
                          />
                        )}
                        {canEdit && (
                          <ActionForm
                            label={settled ? "Mark done" : "Mark done (refund pending)"}
                            tone={settled ? undefined : "light"}
                            hidden={{}}
                            fields={[{ name: "note", placeholder: "CTDMS cancelled on…", width: "w-44" }]}
                            action={async (fd) => {
                              await rpc("mark_cancellation_done", { p_cancellation_id: c.id, p_note: str(fd, "note") });
                            }}
                          />
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Loaded>
    </div>
  );
}

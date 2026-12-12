import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { refreshPages } from "@/compat/refresh";
import { ADMIN_BASE } from "@/base";
import { ActionForm, Card, Chip, EmptyRow, Loaded, PageHeader, RunButton, Table, Td, fmtDate, inputCls, inr, num, rpc, rpcRows, str, todayIst } from "@/ui";
import { MoneyCard, useMoney } from "./money";

// Payment receipts (docs/ui-briefs/09): enter one fast, clear cheques in bulk, print it with a QR
// the customer can scan to check it. The database checks every call (record_payment,
// set_payment_clearance, cancel_receipt, transfer_receipt): only the branch's Accounts records.

export const MODES = [
  { id: "cash", name: "Cash" },
  { id: "upi", name: "UPI" },
  { id: "bank_transfer", name: "NEFT / RTGS / IMPS" },
  { id: "cheque", name: "Cheque" },
  { id: "dd", name: "Demand draft" },
  { id: "card", name: "Card" },
  { id: "exchange", name: "Exchange car value" },
  { id: "scrap", name: "Scrap certificate value" },
  { id: "other", name: "Other" },
];
export const modeLabel = (m: string) => (m === "finance_disbursement" ? "Finance disbursement" : (MODES.find((x) => x.id === m)?.name ?? m));
const needsInstrument = (m: string) => m === "cheque" || m === "dd";

// ---------- record ----------

type Found = { id: string; customer_name: string | null; customer_mobile: string | null; ctdms_order_booking_no: string | null; status: string; outlets: { name: string } | null; variants: { name: string } | null };

function BookingSearch({ onPick }: { onPick: (b: Found) => void }) {
  const [text, setText] = useState("");
  const q = useQuery(async () => {
    const t = text.replace(/[,()%*]/g, " ").trim();
    if (t.length < 3) return [] as Found[];
    return must(
      await supabase
        .from("bookings")
        .select("id, customer_name, customer_mobile, ctdms_order_booking_no, status, outlets(name), variants(name)")
        .or(`customer_name.ilike.%${t}%,customer_mobile.ilike.%${t}%,ctdms_order_booking_no.ilike.%${t}%`)
        .neq("status", "cancelled")
        .order("created_at", { ascending: false })
        .limit(8),
    ) as unknown as Found[];
  }, [text]);
  return (
    <div className="space-y-1">
      <input autoFocus className={`${inputCls} w-full sm:w-96`} placeholder="Customer name, mobile or CTDMS order no." value={text} onChange={(e) => setText(e.target.value)} />
      {(q.data ?? []).length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 sm:w-[32rem]">
          {q.data!.map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => onPick(b)} className="w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50">
                <span className="font-medium">{b.customer_name}</span>{" "}
                <span className="text-xs text-slate-500">
                  {[b.ctdms_order_booking_no, b.customer_mobile, b.variants?.name, b.outlets?.name].filter(Boolean).join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {text.trim().length >= 3 && q.data?.length === 0 && !q.loading && <p className="text-xs text-slate-500">No open booking matches.</p>}
    </div>
  );
}

export function RecordReceipt({ bookingId, onDone }: { bookingId: string; onDone?: () => void }) {
  const [mode, setMode] = useState("cash");
  const [last, setLast] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {MODES.slice(0, 6).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`rounded-md border px-2.5 py-1 text-sm ${mode === m.id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
          >
            {m.name}
          </button>
        ))}
        <select className={inputCls} value={MODES.slice(6).some((m) => m.id === mode) ? mode : ""} onChange={(e) => e.target.value && setMode(e.target.value)}>
          <option value="">More…</option>
          {MODES.slice(6).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>
      <ActionForm
        key={mode}
        label={`Record ${modeLabel(mode).toLowerCase()} receipt`}
        hidden={{}}
        fields={[
          { name: "amount", placeholder: "Amount ₹", type: "number", required: true, width: "w-32" },
          { name: "on", placeholder: "Date", type: "date", required: true, width: "w-36", initial: todayIst() },
          ...(needsInstrument(mode) || mode === "bank_transfer" || mode === "upi"
            ? [{ name: "inst", placeholder: needsInstrument(mode) ? (mode === "dd" ? "DD no." : "Cheque no.") : "UTR / ref.", required: needsInstrument(mode), width: "w-36" }]
            : []),
          ...(needsInstrument(mode) ? [{ name: "bank", placeholder: "Drawn on (bank)", width: "w-36" }] : []),
          { name: "note", placeholder: "Note", width: "w-44" },
        ]}
        action={async (fd) => {
          const id = await rpc<string>("record_payment", {
            p_booking_id: bookingId,
            p_mode: mode,
            p_amount: num(fd, "amount"),
            p_received_on: str(fd, "on"),
            p_instrument_no: str(fd, "inst"),
            p_bank_name: str(fd, "bank"),
            p_notes: str(fd, "note"),
          });
          setLast(id);
          onDone?.();
        }}
      />
      <p className="text-xs text-slate-500">
        {needsInstrument(mode) ? "Counts as paid once Accounts marks it cleared." : "Counts as paid at once."} Loan disbursements are added from the finance case.
      </p>
      {last && (
        <p className="flex items-center gap-2 text-sm text-emerald-700">
          Receipt recorded.
          <RunButton tone="light" label="Print receipt" run={() => printReceipt(last)} />
        </p>
      )}
    </div>
  );
}

// ---------- print ----------

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${words(n % 100)}` : ""}`;
  for (const [size, name] of [[1e7, "crore"], [1e5, "lakh"], [1e3, "thousand"]] as [number, string][]) {
    if (n >= size) return `${words(Math.floor(n / size))} ${name}${n % size ? ` ${words(n % size)}` : ""}`;
  }
  return String(n);
}
export const rupeesInWords = (n: number) => {
  const w = words(Math.round(n));
  return `Rupees ${w.charAt(0).toUpperCase()}${w.slice(1)} only`;
};

type PrintRow = {
  receipt_no: string;
  mode: string;
  amount: number;
  received_on: string;
  instrument_no: string | null;
  bank_name: string | null;
  notes: string | null;
  clearance_status: string;
  outlets: { name: string; address: string | null; city: string | null } | null;
  bookings: { customer_name: string | null; customer_mobile: string | null; ctdms_order_booking_no: string | null; variants: { name: string } | null; colors: { name: string } | null } | null;
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function printReceipt(id: string) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("Allow pop-ups to print the receipt");
  const r = must(
    await supabase
      .from("payment_receipts")
      .select(
        "receipt_no, mode, amount, received_on, instrument_no, bank_name, notes, clearance_status, outlets(name, address, city), " +
          "bookings!payment_receipts_booking_id_fkey(customer_name, customer_mobile, ctdms_order_booking_no, variants(name), colors(name))",
      )
      .eq("id", id)
      .single(),
  ) as unknown as PrintRow;
  const verify = `${window.location.origin}${ADMIN_BASE}/verify/receipt?no=${encodeURIComponent(r.receipt_no)}`;
  const { toDataURL } = await import("qrcode");
  const qr = await toDataURL(verify, { margin: 0, width: 220 });
  const b = r.bookings;
  const rows: [string, string][] = [
    ["Received from", `${b?.customer_name ?? ""}${b?.customer_mobile ? ` (${b.customer_mobile})` : ""}`],
    ["Against booking", [b?.ctdms_order_booking_no, b?.variants?.name, b?.colors?.name].filter(Boolean).join(" · ")],
    ["Mode", [modeLabel(r.mode), r.instrument_no, r.bank_name].filter(Boolean).join(" · ")],
    ...(r.notes ? [["Note", r.notes] as [string, string]] : []),
  ];
  w.document.write(`<!doctype html><html><head><title>Receipt ${esc(r.receipt_no)}</title>
<style>body{font:14px system-ui,sans-serif;color:#0f172a;margin:32px}.box{max-width:640px;border:1px solid #cbd5e1;padding:24px}
h1{font-size:18px;margin:0}small{color:#64748b}table{width:100%;border-collapse:collapse;margin:16px 0}td{padding:6px 0;vertical-align:top;border-bottom:1px solid #f1f5f9}
td:first-child{color:#64748b;width:150px}.amt{font-size:22px;font-weight:600}.row{display:flex;justify-content:space-between;gap:24px;align-items:flex-start}
.note{font-size:12px;color:#64748b}@media print{body{margin:0}}</style></head><body><div class="box">
<div class="row"><div><h1>${esc(r.outlets?.name ?? "Rajesh Toyota")}</h1><small>${esc([r.outlets?.address, r.outlets?.city].filter(Boolean).join(", "))}</small></div>
<div style="text-align:right"><b>Payment receipt</b><br>${esc(r.receipt_no)}<br><small>${esc(fmtDate(r.received_on))}</small></div></div>
<table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}
<tr><td>Amount</td><td><span class="amt">${esc(inr(r.amount))}</span><br><small>${esc(rupeesInWords(Number(r.amount)))}</small></td></tr></table>
<div class="row"><p class="note">${r.mode === "cheque" || r.mode === "dd" ? "Subject to realisation of the cheque / draft." : ""}<br>
Scan the code, or open ${esc(window.location.host)}${ADMIN_BASE}/verify/receipt, to check this receipt.<br><br><br>Authorised signatory</p>
<img src="${qr}" width="110" height="110" alt="QR"></div></div><script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

// ---------- the booking's Payments tab ----------

type Receipt = {
  id: string;
  receipt_no: string;
  mode: string;
  amount: number;
  received_on: string;
  instrument_no: string | null;
  bank_name: string | null;
  notes: string | null;
  clearance_status: string;
  cleared_on: string | null;
  is_booking_amount: boolean;
  cancel_reason: string | null;
};

const statusChip = (s: string) => (
  <Chip tone={s === "cleared" ? "emerald" : s === "pending" ? "amber" : "red"}>{s === "pending" ? "awaiting clearance" : s}</Chip>
);

export function BookingPayments() {
  const { id = "" } = useParams();
  const money = useMoney(id);
  const list = useQuery(
    async () =>
      must(
        await supabase
          .from("payment_receipts")
          .select("id, receipt_no, mode, amount, received_on, instrument_no, bank_name, notes, clearance_status, cleared_on, is_booking_amount, cancel_reason")
          .eq("booking_id", id)
          .order("received_on")
          .order("created_at"),
      ) as Receipt[],
    [id],
  );
  const reload = () => {
    money.reload();
    list.reload();
  };
  const canRecord = money.data?.can_record ?? false;
  return (
    <div className="space-y-4">
      <Loaded q={money}>{(m) => <MoneyCard m={m} />}</Loaded>
      <Card title="Receipts">
        <Loaded q={list}>
          {(rows) => (
            <Table head={["Receipt", "Mode", "Amount", "Status", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={5} text="No receipts yet." />
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className={r.clearance_status === "bounced" || r.clearance_status === "cancelled" ? "text-slate-400" : ""}>
                    <Td>
                      <span className="font-mono text-xs">{r.receipt_no}</span>
                      {r.is_booking_amount && <span className="ml-1 text-xs text-slate-400">(booking amount)</span>}
                      <div className="text-xs text-slate-500">{fmtDate(r.received_on)}</div>
                    </Td>
                    <Td>
                      {modeLabel(r.mode)}
                      <div className="text-xs text-slate-500">{[r.instrument_no, r.bank_name, r.notes].filter(Boolean).join(" · ")}</div>
                    </Td>
                    <Td right>{inr(r.amount)}</Td>
                    <Td>
                      {statusChip(r.clearance_status)}
                      {r.cleared_on && r.clearance_status === "cleared" && r.mode !== "cash" && <div className="text-xs text-slate-500">{fmtDate(r.cleared_on)}</div>}
                      {r.cancel_reason && <div className="text-xs text-slate-500">{r.cancel_reason}</div>}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap justify-end gap-1">
                        {canRecord && r.clearance_status === "pending" && (
                          <>
                            <RunButton label="Cleared" run={async () => { await rpc("set_payment_clearance", { p_receipt_id: r.id, p_status: "cleared" }, { refresh: false }); reload(); }} />
                            <RunButton tone="danger" label="Bounced" confirm="Mark this receipt bounced? It will no longer count as paid." run={async () => { await rpc("set_payment_clearance", { p_receipt_id: r.id, p_status: "bounced" }, { refresh: false }); reload(); }} />
                          </>
                        )}
                        {r.clearance_status !== "cancelled" && <RunButton tone="light" label="Print" run={() => printReceipt(r.id)} />}
                      </div>
                    </Td>
                  </tr>
                ))
              )}
            </Table>
          )}
        </Loaded>
      </Card>
      {canRecord && (
        <Card title="Record a payment">
          <div className="px-3 py-3">
            <RecordReceipt bookingId={id} onDone={reload} />
          </div>
        </Card>
      )}
    </div>
  );
}

// ---------- Receipts screen: enter one, and the register ----------

type RegisterRow = Receipt & {
  booking_id: string;
  accounting_entry: boolean;
  due_before: number | null;
  due_after: number | null;
  bookings: { customer_name: string | null; ctdms_order_booking_no: string | null } | null;
};

export function ReceiptsPage() {
  const [picked, setPicked] = useState<Found | null>(null);
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const q = useQuery(async () => {
    let query = supabase
      .from("payment_receipts")
      .select(
        "id, receipt_no, booking_id, mode, amount, received_on, instrument_no, bank_name, notes, clearance_status, cleared_on, is_booking_amount, cancel_reason, accounting_entry, due_before, due_after, bookings!payment_receipts_booking_id_fkey(customer_name, ctdms_order_booking_no)",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (!showCancelled) query = query.neq("clearance_status", "cancelled");
    const safe = search.replace(/[,()%*]/g, " ").trim();
    if (safe) query = query.ilike("receipt_no", `%${safe}%`);
    return must(await query) as unknown as RegisterRow[];
  }, [search, showCancelled]);
  const money = useQuery(async () => (picked ? rpc<import("./money").Money>("booking_money", { p_booking_id: picked.id }, { refresh: false }) : null), [picked?.id]);
  return (
    <div>
      <PageHeader title="Receipts" note="Find the booking, pick how the customer paid, enter the amount. Print it with a QR the customer can scan to check it." />
      <Card title="New receipt">
        <div className="space-y-3 px-3 py-3">
          {!picked ? (
            <BookingSearch onPick={setPicked} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Link to={`/bookings/${picked.id}?tab=payments`} className="font-medium text-blue-700 hover:underline">
                  {picked.customer_name}
                </Link>
                <span className="text-xs text-slate-500">{[picked.ctdms_order_booking_no, picked.variants?.name, picked.outlets?.name].filter(Boolean).join(" · ")}</span>
                <button type="button" className="text-xs text-slate-500 underline" onClick={() => setPicked(null)}>
                  change
                </button>
              </div>
              {money.data && <MoneyCard m={money.data} compact />}
              {money.data && !money.data.can_record ? (
                <p className="text-sm text-amber-700">Only Accounts of this booking&apos;s branch can record its receipts.</p>
              ) : (
                <RecordReceipt
                  bookingId={picked.id}
                  onDone={() => {
                    money.reload();
                    q.reload();
                  }}
                />
              )}
            </>
          )}
        </div>
      </Card>
      <Card
        title="Register"
        note="Tick a receipt once it is entered in the accounts; an entered receipt cannot be cancelled. Moving a receipt to another booking is logged."
        aside={
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Cancelled
            </label>
            <input className={`${inputCls} w-36`} placeholder="Receipt no." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        }
      >
        <Loaded q={q}>
          {(rows) => (
            <Table head={["Receipt", "Customer", "Amount", "Due before → after", "Status", "In accounts", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={7} text="No receipts." />
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <Td>
                      <span className="font-mono text-xs">{r.receipt_no}</span>
                      <div className="text-xs text-slate-500">
                        {fmtDate(r.received_on)} · {modeLabel(r.mode)}
                        {r.instrument_no ? ` ${r.instrument_no}` : ""}
                      </div>
                    </Td>
                    <Td>
                      <Link to={`/bookings/${r.booking_id}?tab=payments`} className="text-blue-700 hover:underline">
                        {r.bookings?.customer_name}
                      </Link>
                      <div className="text-xs text-slate-500">{r.bookings?.ctdms_order_booking_no}</div>
                    </Td>
                    <Td right>{inr(r.amount)}</Td>
                    <Td right muted>{r.due_before != null ? `${inr(r.due_before)} → ${inr(r.due_after)}` : "—"}</Td>
                    <Td>
                      {statusChip(r.clearance_status)}
                      {r.cancel_reason && <div className="text-xs text-slate-500">{r.cancel_reason}</div>}
                    </Td>
                    <Td>
                      {r.clearance_status !== "cancelled" && (
                        <input
                          type="checkbox"
                          checked={r.accounting_entry}
                          onChange={() => rpc("set_receipt_accounting_entry", { p_receipt_id: r.id, p_on: !r.accounting_entry }).then(() => q.reload()).catch((e) => alert(e.message))}
                        />
                      )}
                    </Td>
                    <Td>
                      {r.clearance_status !== "cancelled" && (
                        <div className="flex flex-col items-end gap-1">
                          <RunButton tone="light" label="Print" run={() => printReceipt(r.id)} />
                          {r.mode !== "finance_disbursement" && <ReceiptMore receipt={r} onDone={q.reload} />}
                        </div>
                      )}
                    </Td>
                  </tr>
                ))
              )}
            </Table>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

function ReceiptMore({ receipt, onDone }: { receipt: RegisterRow; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="text-xs text-slate-500 underline" onClick={() => setOpen(true)}>
        Cancel or move…
      </button>
    );
  return (
    <div className="flex flex-col items-end gap-1">
      <ActionForm
        tone="danger"
        label="Cancel receipt"
        hidden={{}}
        fields={[{ name: "why", placeholder: "Reason", required: true, width: "w-36" }]}
        action={async (fd) => {
          await rpc("cancel_receipt", { p_receipt_id: receipt.id, p_reason: str(fd, "why") });
          onDone();
        }}
      />
      <ActionForm
        tone="light"
        label="Move"
        hidden={{}}
        fields={[
          { name: "order", placeholder: "To CTDMS order no.", required: true, width: "w-36" },
          { name: "why", placeholder: "Reason", required: true, width: "w-28" },
        ]}
        action={async (fd) => {
          const { data } = await supabase.from("bookings").select("id").eq("ctdms_order_booking_no", str(fd, "order")!).neq("status", "cancelled").limit(2);
          if (!data || data.length !== 1) throw new Error("Booking not found");
          await rpc("transfer_receipt", { p_receipt_id: receipt.id, p_to_booking_id: data[0].id, p_reason: str(fd, "why") });
          onDone();
        }}
      />
    </div>
  );
}

// ---------- Clearance & dues ----------

type Pending = {
  receipt_id: string;
  receipt_no: string;
  booking_id: string;
  customer_name: string;
  order_no: string | null;
  outlet: string;
  mode: string;
  instrument_no: string | null;
  bank_name: string | null;
  amount: number;
  received_on: string;
  days: number;
  can_clear: boolean;
};
type Owed = { booking_id: string; customer_name: string | null; ctdms_order_no: string | null; status: string; outlet: string; deal_amount: number; cleared: number; pending: number; outstanding: number };

export function ClearancePage() {
  const q = useQuery(() => rpcRows<Pending>("receipt_clearance_queue"), []);
  const owed = useQuery(async () => (await rpcRows<Owed>("outstanding_bookings")).filter((r) => Number(r.outstanding) > 0), []);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [on, setOn] = useState(todayIst());
  const rows = q.data ?? [];
  const clearable = rows.filter((r) => r.can_clear);
  const chosen = clearable.filter((r) => sel.has(r.receipt_id));
  const toggle = (id: string) => setSel((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  async function bulk(status: "cleared" | "bounced") {
    for (const r of chosen) await rpc("set_payment_clearance", { p_receipt_id: r.receipt_id, p_status: status, p_on: on }, { refresh: false });
    setSel(new Set());
    refreshPages();
  }
  return (
    <div>
      <PageHeader title="Clearance & dues" note="Cheques and drafts count as paid only once cleared. Tick the ones the bank has credited and clear them together." />
      <Card
        title={`Awaiting clearance (${rows.length})`}
        note={rows.length ? `${inr(rows.reduce((s, r) => s + Number(r.amount), 0))} in all` : undefined}
        aside={
          clearable.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <input type="date" className={inputCls} value={on} max={todayIst()} onChange={(e) => setOn(e.target.value)} />
              <RunButton label={`Cleared (${chosen.length})`} disabled={!chosen.length} run={() => bulk("cleared")} />
              <RunButton tone="danger" label={`Bounced (${chosen.length})`} disabled={!chosen.length} confirm={`Mark ${chosen.length} receipt(s) bounced? They will no longer count as paid.`} run={() => bulk("bounced")} />
            </div>
          )
        }
      >
        <Loaded q={q}>
          {() => (
            <Table
              head={[
                clearable.length ? (
                  <input key="all" type="checkbox" checked={chosen.length === clearable.length && clearable.length > 0} onChange={(e) => setSel(new Set(e.target.checked ? clearable.map((r) => r.receipt_id) : []))} />
                ) : (
                  ""
                ),
                "Receipt",
                "Customer",
                "Instrument",
                "Amount",
                "Waiting",
              ]}
            >
              {rows.length === 0 ? (
                <EmptyRow cols={6} text="No cheques or drafts waiting." />
              ) : (
                rows.map((r) => (
                  <tr key={r.receipt_id}>
                    <Td>{r.can_clear && <input type="checkbox" checked={sel.has(r.receipt_id)} onChange={() => toggle(r.receipt_id)} />}</Td>
                    <Td>
                      <span className="font-mono text-xs">{r.receipt_no}</span>
                      <div className="text-xs text-slate-500">{fmtDate(r.received_on)}</div>
                    </Td>
                    <Td>
                      <Link to={`/bookings/${r.booking_id}?tab=payments`} className="text-blue-700 hover:underline">
                        {r.customer_name}
                      </Link>
                      <div className="text-xs text-slate-500">{[r.order_no, r.outlet].filter(Boolean).join(" · ")}</div>
                    </Td>
                    <Td>
                      {modeLabel(r.mode)} {r.instrument_no}
                      <div className="text-xs text-slate-500">{r.bank_name}</div>
                    </Td>
                    <Td right>{inr(r.amount)}</Td>
                    <Td>{r.days > 3 ? <Chip tone="red">{r.days} days</Chip> : r.days > 1 ? <Chip tone="amber">{r.days} days</Chip> : `${r.days} day${r.days === 1 ? "" : "s"}`}</Td>
                  </tr>
                ))
              )}
            </Table>
          )}
        </Loaded>
      </Card>
      <Card title={`Allotted cars with money outstanding (${owed.data?.length ?? 0})`} note="Deal value less cleared receipts. A DO in hand covers its share once the bank pays.">
        <Loaded q={owed}>
          {(list) => (
            <Table head={["Customer", "Branch", "Stage", "Deal", "Received", "Awaiting", "Outstanding"]}>
              {list.length === 0 ? (
                <EmptyRow cols={7} text="Nothing outstanding on allotted cars." />
              ) : (
                list.map((r) => (
                  <tr key={r.booking_id}>
                    <Td>
                      <Link to={`/bookings/${r.booking_id}?tab=payments`} className="text-blue-700 hover:underline">
                        {r.customer_name}
                      </Link>
                      <div className="text-xs text-slate-500">{r.ctdms_order_no}</div>
                    </Td>
                    <Td muted>{r.outlet}</Td>
                    <Td muted>{r.status === "ready_to_invoice" ? "Sent for billing" : "Allotted"}</Td>
                    <Td right>{inr(r.deal_amount)}</Td>
                    <Td right>{inr(r.cleared)}</Td>
                    <Td right muted>{inr(r.pending)}</Td>
                    <Td right>
                      <span className="font-semibold text-red-700">{inr(r.outstanding)}</span>
                    </Td>
                  </tr>
                ))
              )}
            </Table>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

// ---------- public receipt check (no sign-in) ----------

export function VerifyReceipt() {
  const [no, setNo] = useState(new URLSearchParams(window.location.search).get("no") ?? "");
  const [res, setRes] = useState<{ receipt_no: string; received_on: string; amount: number; status: string } | null | undefined>(undefined);
  const check = async () => {
    const { data, error } = await supabase.rpc("verify_receipt", { p_receipt_no: no });
    if (error) throw new Error(error.message);
    setRes((data as (typeof res)[])?.[0] ?? null);
  };
  return (
    <div className="mx-auto mt-16 max-w-md rounded-md border border-slate-200 bg-white p-6 text-sm">
      <h1 className="mb-3 text-lg font-semibold">Check a Rajesh Toyota receipt</h1>
      <div className="flex gap-2">
        <input className="flex-1 rounded-md border border-slate-300 px-2 py-1" placeholder="Receipt number" value={no} onChange={(e) => setNo(e.target.value)} />
        <RunButton label="Check" run={check} />
      </div>
      {res === null && <p className="mt-3 text-red-600">No receipt with this number.</p>}
      {res && (
        <p className="mt-3">
          {res.receipt_no} · {fmtDate(res.received_on)} · {inr(res.amount)} ·{" "}
          <Chip tone={res.status === "valid" ? "emerald" : res.status === "awaiting clearance" ? "amber" : "red"}>{res.status}</Chip>
        </p>
      )}
    </div>
  );
}

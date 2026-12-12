import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, Card, Chip, EmptyRow, Loaded, RunButton, Table, Td, fmtDate, fmtDateTime, inr, num, rpc, rpcRows, str, todayIst } from "@/ui";
import { STAGES, type PipelineRow, type StageId } from "../shared";
import { MoneyCard, useMoney } from "../money";

// What each desk does to one car (docs/ui-briefs/09), and the desk's own side lists. The Desk page
// opens one of these under a row; every action is checked in the database.

type Row = PipelineRow;

export function MarkStage({ row, stage, needsNote, refLabel }: { row: Row; stage: string; needsNote?: boolean; refLabel?: string }) {
  if (row.stages?.[stage as StageId]?.status !== "pending") return null;
  return (
    <ActionForm
      label="Mark done"
      hidden={{}}
      fields={[
        { name: "note", placeholder: needsNote ? "How it is covered" : "Note", required: !!needsNote, width: "w-52" },
        ...(refLabel ? [{ name: "ref", placeholder: refLabel, width: "w-32" }] : []),
      ]}
      action={async (fd) => {
        await rpc("ops_mark_stage", { p_booking_id: row.booking_id, p_stage: stage, p_status: "done", p_note: str(fd, "note"), p_ref_no: str(fd, "ref") });
      }}
    />
  );
}

export function Reopen({ row, stage }: { row: Row; stage: StageId }) {
  const [show, setShow] = useState(false);
  const types = useQuery(async () => (show ? (must(await supabase.from("booking_document_types").select("code, label").order("sort_order")) as { code: string; label: string }[]) : []), [show]);
  const [docs, setDocs] = useState<string[]>([]);
  if (!["accounts", "accessories", "scheme", "scrap", "pdi", "gate_pass", "billing"].includes(stage)) return null;
  if (!show)
    return (
      <button type="button" className="mt-2 text-xs text-slate-500 underline" onClick={() => setShow(true)}>
        Ask to reopen a stage…
      </button>
    );
  return (
    <div className="mt-3 space-y-1 border-t border-slate-200 pt-2 text-sm">
      <p className="text-xs text-slate-500">The Outlet Head decides. Reopening billing cancels the invoice; documents you tick are cleared.</p>
      <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto text-xs">
        {(types.data ?? []).map((t) => (
          <label key={t.code} className="flex items-center gap-1">
            <input type="checkbox" checked={docs.includes(t.code)} onChange={() => setDocs(docs.includes(t.code) ? docs.filter((x) => x !== t.code) : [...docs, t.code])} />
            {t.label}
          </label>
        ))}
      </div>
      <ActionForm
        tone="danger"
        label="Ask to reopen"
        hidden={{}}
        fields={[
          {
            name: "stage",
            placeholder: "Stage",
            options: [{ id: "billing", name: "Billing (cancel invoice)" }, ...STAGES.filter((s) => ["accounts", "accessories", "scheme", "scrap", "pdi", "gate_pass"].includes(s.id)).map((s) => ({ id: s.id, name: s.label }))],
            required: true,
            width: "w-44",
            initial: stage,
          },
          { name: "reason", placeholder: "Reason", required: true, width: "w-56" },
        ]}
        action={async (fd) => {
          await rpc("request_stage_reversal_v2", { p_booking_id: row.booking_id, p_stage: str(fd, "stage"), p_reason: str(fd, "reason"), p_documents: docs });
          setShow(false);
        }}
      />
    </div>
  );
}

type Rework = { id: string; booking_id: string; stage: string; kind: string; amount: number; remarks: string; status: string; requested_at: string; bookings: { customer_name: string } | null };

function ReworkRequest({ row, stage, kinds }: { row: Row; stage: "insurance" | "accessories"; kinds: { id: string; name: string }[] }) {
  return (
    <ActionForm
      tone="light"
      label="Ask Accounts for a rework"
      hidden={{}}
      fields={[
        { name: "kind", placeholder: "What", options: kinds, required: true, width: "w-40" },
        { name: "amount", placeholder: "New amount (0 = none)", type: "number", required: true, width: "w-40" },
        { name: "remarks", placeholder: "Remarks", required: true, width: "w-56" },
      ]}
      action={async (fd) => {
        await rpc("request_rework", { p_booking_id: row.booking_id, p_stage: stage, p_kind: str(fd, "kind"), p_amount: num(fd, "amount"), p_remarks: str(fd, "remarks") });
      }}
    />
  );
}

export function ReworkQueue() {
  const q = useQuery(
    async () => must(await supabase.from("ops_reworks").select("id, booking_id, stage, kind, amount, remarks, status, requested_at, bookings(customer_name)").eq("status", "requested").order("requested_at")) as unknown as Rework[],
    [],
  );
  if (!q.data?.length) return null;
  return (
    <Card title="Reworks waiting for Accounts">
      <Table head={["Customer", "Stage", "Change", "New amount", ""]}>
        {q.data.map((w) => (
          <tr key={w.id}>
            <Td>{w.bookings?.customer_name}</Td>
            <Td>{stageLabel(w.stage)}</Td>
            <Td>
              {({ self: "Self-insured", add_ons: "Add-ons changed", reduce: "Reduce" } as Record<string, string>)[w.kind] ?? w.kind} <div className="text-xs text-slate-500">{w.remarks}</div>
            </Td>
            <Td right>{inr(w.amount)}</Td>
            <Td>
              <div className="flex gap-1">
                <RunButton label="Approve" run={async () => { await rpc("resolve_rework", { p_rework_id: w.id, p_approve: true }); q.reload(); }} />
                <RunButton
                  tone="danger"
                  label="Reject"
                  run={async () => {
                    const why = window.prompt("Why?");
                    if (why) {
                      await rpc("resolve_rework", { p_rework_id: w.id, p_approve: false, p_note: why });
                      q.reload();
                    }
                  }}
                />
              </div>
            </Td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

type Tracker = { booking_id: string; customer_name: string; outlet: string; consultant: string | null; status: string; booked_on: string; lag_days: number; missing: string };
export function CtdmsTracker({ outlet }: { outlet: string }) {
  const q = useQuery(() => rpcRows<Tracker>("ctdms_order_tracker", { p_outlet_id: outlet || null }), [outlet]);
  return (
    <Card title={`CTDMS order details missing (${q.data?.length ?? 0})`} note="Every booking should get its CTDMS order number and date within a day.">
      <Loaded q={q}>
        {(rows) => (
          <Table head={["Customer", "Branch", "Booked", "Lag", "Missing"]}>
            {rows.length === 0 ? (
              <EmptyRow cols={5} text="All bookings have their CTDMS order." />
            ) : (
              rows.slice(0, 50).map((t) => (
                <tr key={t.booking_id}>
                  <Td>
                    <Link to={`/bookings/${t.booking_id}`} className="text-blue-700 hover:underline">
                      {t.customer_name}
                    </Link>
                    <div className="text-xs text-slate-500">{t.consultant}</div>
                  </Td>
                  <Td muted>{t.outlet}</Td>
                  <Td muted>{fmtDate(t.booked_on)}</Td>
                  <Td>{t.lag_days > 1 ? <Chip tone="red">{t.lag_days} days</Chip> : `${t.lag_days} days`}</Td>
                  <Td>{t.missing}</Td>
                </tr>
              ))
            )}
          </Table>
        )}
      </Loaded>
    </Card>
  );
}

type Recon = { reg_no: string; vin: string; owner_name: string; booking_id: string | null; customer_name: string | null; match_basis: string; name_match: boolean | null; rto_status: string | null };
type Payout = { case_id: string; customer_name: string; financier: string; do_value: number; bank_payout: number; ca_payout: number; reg_no: string };
export function RtoRecon() {
  const [rows, setRows] = useState<Recon[] | null>(null);
  return (
    <Card title="RTO register" note="CSV columns: reg_no, vin, owner_name. Each row is matched to our bookings by registration, else VIN, and the owner's first name is compared.">
      <div className="px-3 py-2">
        <input
          type="file"
          accept=".csv"
          className="text-xs"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const { parseCsv } = await import("@/lib/csv");
            const grid = parseCsv(await f.text());
            const head = grid[0].map((h) => h.trim().toLowerCase());
            const data = grid.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
            setRows(await rpcRows<Recon>("rto_reconcile", { p_rows: data }));
          }}
        />
      </div>
      {rows && (
        <Table head={["Register", "Owner", "Our booking", "Matched by", "Name", "Our record"]}>
          {rows.map((r, i) => (
            <tr key={i}>
              <Td>
                {r.reg_no} <div className="font-mono text-xs text-slate-500">{r.vin}</div>
              </Td>
              <Td>{r.owner_name}</Td>
              <Td>{r.customer_name ?? "—"}</Td>
              <Td>
                <Chip tone={r.match_basis === "not found" ? "red" : "emerald"}>{r.match_basis}</Chip>
              </Td>
              <Td>{r.name_match == null ? "" : r.name_match ? <Chip tone="emerald">agrees</Chip> : <Chip tone="amber">differs</Chip>}</Td>
              <Td muted>{r.rto_status}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

export function InhousePayout() {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const q = useQuery(() => rpcRows<Payout>("inhouse_payout_expected", { p_month: `${month}-01` }), [month]);
  return (
    <Card title="Expected payout on in-house cases registered this month" aside={<input type="month" className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={month} onChange={(e) => setMonth(e.target.value)} />}>
      <Loaded q={q}>
        {(rows) => (
          <Table head={["Customer", "Bank", "Registration", "DO", "Bank payout", "CA payout"]}>
            {rows.length === 0 ? <EmptyRow cols={6} text="None." /> : rows.map((p) => (
              <tr key={p.case_id}>
                <Td>{p.customer_name}</Td>
                <Td muted>{p.financier}</Td>
                <Td muted>{p.reg_no}</Td>
                <Td right>{inr(p.do_value)}</Td>
                <Td right>{inr(p.bank_payout)}</Td>
                <Td right>{inr(p.ca_payout)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
    </Card>
  );
}

type Fitment = { item_key: string; label: string; fitted: boolean };
export function FitmentPanel({ row }: { row: Row }) {
  const q = useQuery(async () => {
    const [b, d, f] = await Promise.all([
      supabase.from("bookings").select("accessory_ids").eq("id", row.booking_id).single(),
      supabase.from("welcome_dockets").select("accessory_order_items").eq("booking_id", row.booking_id).maybeSingle(),
      supabase.from("accessory_fitments").select("item_key, label, fitted").eq("booking_id", row.booking_id),
    ]);
    const ids = ((must(b) as { accessory_ids: string[] }).accessory_ids ?? []) as string[];
    const docket = ((must(d) as { accessory_order_items: { accessory_id: string; name?: string; qty?: number }[] } | null)?.accessory_order_items ?? []) as { accessory_id: string; name?: string; qty?: number }[];
    const allIds = [...new Set([...ids, ...docket.map((x) => x.accessory_id)])];
    const names = allIds.length ? (must(await supabase.from("accessories").select("id, name").in("id", allIds)) as { id: string; name: string }[]) : [];
    const saved = new Map((must(f) as Fitment[]).map((x) => [x.item_key, x]));
    return allIds.map((id) => ({ item_key: id, label: names.find((n) => n.id === id)?.name ?? id, fitted: saved.get(id)?.fitted ?? false }));
  }, [row.booking_id]);
  const [items, setItems] = useState<Fitment[] | null>(null);
  const list = items ?? q.data ?? [];
  return (
    <div className="space-y-2 text-sm">
      {list.length === 0 ? (
        <p className="text-slate-500">No accessories on this booking.</p>
      ) : (
        <div className="flex flex-wrap gap-3">
          {list.map((i) => (
            <label key={i.item_key} className="flex items-center gap-1">
              <input type="checkbox" checked={i.fitted} onChange={() => setItems(list.map((x) => (x.item_key === i.item_key ? { ...x, fitted: !x.fitted } : x)))} />
              {i.label}
            </label>
          ))}
          <RunButton label="Save fitment" disabled={!items} run={async () => { await rpc("save_accessory_fitment", { p_booking_id: row.booking_id, p_items: list }); setItems(null); q.reload(); }} />
        </div>
      )}
      <ReworkRequest row={row} stage="accessories" kinds={[{ id: "reduce", name: "Reduce" }, { id: "add_ons", name: "Add more" }]} />
      <MarkStage row={row} stage="accessories" />
    </div>
  );
}

type Sale = { id: string; customer_name: string; customer_mobile: string | null; items: { name: string; qty: number; price: number }[]; total: number; payment_mode: string; sold_at: string };

export function CounterSales() {
  const outlets = useQuery(async () => must(await supabase.from("outlets").select("id, name").eq("is_active", true).order("sort_order").order("name")) as { id: string; name: string }[], []);
  const q = useQuery(async () => must(await supabase.from("counter_accessory_sales").select("id, customer_name, customer_mobile, items, total, payment_mode, sold_at").order("sold_at", { ascending: false }).limit(100)) as Sale[], []);
  const [lines, setLines] = useState<{ name: string; qty: number; price: number }[]>([{ name: "", qty: 1, price: 0 }]);
  const total = lines.reduce((s, l) => s + l.qty * l.price, 0);
  return (
    <>
      <Card title="Counter sale" note="Accessories sold to someone without a booking with us.">
        <div className="space-y-2 px-3 py-2 text-sm">
          {lines.map((l, i) => (
            <div key={i} className="flex gap-2">
              <input className="rounded-md border border-slate-300 px-2 py-1" placeholder="Item" value={l.name} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className="w-16 rounded-md border border-slate-300 px-2 py-1" type="number" min={1} value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value) } : x)))} />
              <input className="w-28 rounded-md border border-slate-300 px-2 py-1" type="number" placeholder="Price" value={l.price || ""} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, price: Number(e.target.value) } : x)))} />
            </div>
          ))}
          <RunButton tone="light" label="Add item" run={async () => setLines([...lines, { name: "", qty: 1, price: 0 }])} />
          <p>Total {inr(total)}</p>
          <ActionForm
            label="Record sale"
            hidden={{}}
            fields={[
              { name: "outlet", placeholder: "Branch", options: outlets.data ?? [], required: true, width: "w-36" },
              { name: "name", placeholder: "Customer", required: true, width: "w-40" },
              { name: "mobile", placeholder: "Mobile", width: "w-32" },
              { name: "mode", placeholder: "Paid by", options: [{ id: "cash", name: "Cash" }, { id: "upi", name: "UPI" }, { id: "card", name: "Card" }, { id: "bank_transfer", name: "Bank transfer" }], required: true, width: "w-32" },
              { name: "ref", placeholder: "Reference", width: "w-28" },
            ]}
            action={async (fd) => {
              const items = lines.filter((l) => l.name.trim() && l.price > 0);
              if (!items.length) throw new Error("Add the items sold");
              must(
                await supabase.from("counter_accessory_sales").insert({
                  outlet_id: str(fd, "outlet"),
                  customer_name: str(fd, "name"),
                  customer_mobile: str(fd, "mobile"),
                  items,
                  total: items.reduce((s, l) => s + l.qty * l.price, 0),
                  payment_mode: str(fd, "mode"),
                  payment_reference: str(fd, "ref"),
                }),
              );
              setLines([{ name: "", qty: 1, price: 0 }]);
              q.reload();
            }}
          />
        </div>
      </Card>
      <Card title="Recent counter sales">
        <Loaded q={q}>
          {(rows) => (
            <Table head={["When", "Customer", "Items", "Total", "Paid"]}>
              {rows.length === 0 ? <EmptyRow cols={5} text="None." /> : rows.map((s) => (
                <tr key={s.id}>
                  <Td muted>{fmtDateTime(s.sold_at)}</Td>
                  <Td>{s.customer_name} <span className="text-xs text-slate-500">{s.customer_mobile}</span></Td>
                  <Td muted>{s.items.map((i) => `${i.name} ×${i.qty}`).join(", ")}</Td>
                  <Td right>{inr(s.total)}</Td>
                  <Td muted>{s.payment_mode}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Loaded>
      </Card>
    </>
  );
}

export function SchemePanel({ row }: { row: Row }) {
  const q = useQuery(() => rpcRows<{ scheme_line_item_id: string; line: string; amount: number; has_proof: boolean }>("scheme_claim_status", { p_booking_id: row.booking_id }), [row.booking_id]);
  async function upload(lineId: string | null, kind: string, file: File) {
    const path = `${row.booking_id}/scheme/${kind}-${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
    const up = await supabase.storage.from("booking-documents").upload(path, file);
    if (up.error) throw new Error(up.error.message);
    must(await supabase.from("scheme_claim_documents").insert({ booking_id: row.booking_id, scheme_line_item_id: lineId, doc_kind: kind, storage_path: path }));
    q.reload();
  }
  return (
    <div className="space-y-2 text-sm">
      {(q.data ?? []).map((s) => (
        <div key={s.scheme_line_item_id} className="flex items-center gap-2">
          {s.has_proof ? <Chip tone="emerald">Proof in</Chip> : <Chip tone="amber">Proof needed</Chip>}
          {s.line} {inr(s.amount)}
          <input type="file" className="text-xs" onChange={(e) => e.target.files?.[0] && upload(s.scheme_line_item_id, "claim_proof", e.target.files[0]).catch((err) => alert(err.message))} />
        </div>
      ))}
      <div className="flex items-center gap-2">
        MSME certificate
        <input type="file" className="text-xs" onChange={(e) => e.target.files?.[0] && upload(null, "msme_certificate", e.target.files[0]).catch((err) => alert(err.message))} />
      </div>
      <MarkStage row={row} stage="scheme" refLabel="TKM claim no." />
    </div>
  );
}

// ===== New in brief 09: the forms that used to live on other pages, now under the row =====

function NotNeeded({ row, stage }: { row: Row; stage: StageId }) {
  if (row.stages?.[stage]?.status !== "pending") return null;
  return (
    <RunButton
      tone="light"
      label="Not needed"
      confirm="Mark this stage as not needed for this booking?"
      run={() => rpc("ops_mark_stage", { p_booking_id: row.booking_id, p_stage: stage, p_status: "na" })}
    />
  );
}

export function InvoicePanel({ row }: { row: Row }) {
  const canPullBack = useRightGate("ops_billing", "approve");
  if (row.invoice_no)
    return (
      <p className="text-sm">
        Invoiced {row.invoice_no} on {fmtDate(row.invoice_date)} for {inr(row.invoice_amount)}.
      </p>
    );
  return (
    <div className="space-y-2 text-sm">
      <p className="text-slate-600">
        Car <span className="font-mono">{row.vin}</span>
        {row.engine_no && <span className="font-mono"> · engine {row.engine_no}</span>} · booked at {inr(row.booked_price)}. Raise the invoice in CTDMS for exactly this car, then record it.
      </p>
      {row.can_invoice ? (
        <ActionForm
          label="Record invoice"
          hidden={{}}
          fields={[
            { name: "no", placeholder: "Invoice no.", required: true, width: "w-32" },
            { name: "date", placeholder: "Date", type: "date", required: true, width: "w-36", initial: todayIst() },
            { name: "amount", placeholder: "Amount ₹", type: "number", required: true, width: "w-32" },
          ]}
          action={async (fd) => {
            await rpc("record_invoice", { p_request_id: row.request_id, p_invoice_no: str(fd, "no"), p_invoice_date: str(fd, "date"), p_invoice_amount: num(fd, "amount") });
          }}
        />
      ) : (
        <p className="text-xs text-slate-500">Accounts of {row.outlet} records the invoice.</p>
      )}
      {canPullBack && (
        <ActionForm
          tone="danger"
          label="Pull back from billing"
          hidden={{}}
          fields={[{ name: "reason", placeholder: "Reason", required: true, width: "w-48" }]}
          action={async (fd) => {
            await rpc("cancel_billing_request", { p_request_id: row.request_id, p_reason: str(fd, "reason") });
          }}
        />
      )}
    </div>
  );
}

function AccountsPanel({ row }: { row: Row }) {
  const m = useMoney(row.booking_id);
  return (
    <div className="space-y-2">
      <Loaded q={m}>{(money) => <MoneyCard m={money} bookingId={row.booking_id} compact />}</Loaded>
      <MarkStage row={row} stage="accounts" needsNote />
    </div>
  );
}

function InsurancePanel({ row }: { row: Row }) {
  return (
    <div className="space-y-2 text-sm">
      {row.stages?.insurance?.status === "pending" && (
        <ActionForm
          label="Save policy"
          hidden={{}}
          fields={[
            { name: "insurer", placeholder: "Insurer", width: "w-36" },
            { name: "policy", placeholder: "Policy no.", required: true, width: "w-40" },
          ]}
          action={async (fd) => {
            await rpc("save_insurance_policy", { p_booking_id: row.booking_id, p: { insurer_name: str(fd, "insurer"), policy_no: str(fd, "policy") } });
          }}
        />
      )}
      <Link to={`/bookings/${row.booking_id}?tab=car`} className="text-xs text-blue-700 hover:underline">
        Full policy details (premium, IDV, dates, PDF)
      </Link>
      <ReworkRequest row={row} stage="insurance" kinds={[{ id: "self", name: "Self-insured" }, { id: "add_ons", name: "Add-ons changed" }]} />
    </div>
  );
}

function RtoPanel({ row }: { row: Row }) {
  return (
    <div className="space-y-2 text-sm">
      {row.stages?.rto?.status === "pending" && (
        <ActionForm
          label="Save registration"
          hidden={{}}
          fields={[{ name: "reg", placeholder: "Temporary / permanent reg. no.", required: true, width: "w-56" }]}
          action={async (fd) => {
            await rpc("save_rto_registration", { p_booking_id: row.booking_id, p: { temp_reg_no: str(fd, "reg") } });
          }}
        />
      )}
      <ActionForm
        tone="light"
        label="Save type"
        hidden={{}}
        fields={[
          { name: "type", placeholder: "Type", options: [{ id: "NORMAL", name: "Normal" }, { id: "BH", name: "BH series" }, { id: "TRANSFER", name: "Transfer" }], required: true, width: "w-32", initial: "NORMAL" },
          { name: "special", placeholder: "Special number", width: "w-36" },
          { name: "amt", placeholder: "Its cost ₹", type: "number", width: "w-28" },
        ]}
        action={async (fd) => {
          await rpc("set_rto_extras", { p_booking_id: row.booking_id, p_rto_type: str(fd, "type"), p_special_number: str(fd, "special"), p_special_amount: num(fd, "amt") });
        }}
      />
      <Link to={`/bookings/${row.booking_id}?tab=car`} className="text-xs text-blue-700 hover:underline">
        Permanent number and RTO receipt
      </Link>
    </div>
  );
}

function ScrapPanel({ row }: { row: Row }) {
  const suppliers = useQuery(async () => must(await supabase.from("scrap_suppliers").select("id, name").eq("is_active", true).order("name")) as { id: string; name: string }[], []);
  return (
    <div className="space-y-2">
      <ActionForm
        tone="light"
        label="Save scrap details"
        hidden={{}}
        fields={[
          { name: "supplier", placeholder: "Supplier", options: suppliers.data ?? [], width: "w-40" },
          { name: "cod", placeholder: "COD no.", required: true, width: "w-28" },
          { name: "date", placeholder: "Date", type: "date", width: "w-36" },
          { name: "price", placeholder: "Scrap price ₹", type: "number", width: "w-28" },
          { name: "disc", placeholder: "Certificate discount ₹", type: "number", width: "w-40" },
        ]}
        action={async (fd) => {
          await rpc("save_scrap_details", {
            p_booking_id: row.booking_id,
            p: { supplier_id: str(fd, "supplier"), cod_no: str(fd, "cod"), scrap_date: str(fd, "date"), scrap_price: num(fd, "price"), certificate_discount: num(fd, "disc") ?? 0 },
          });
        }}
      />
      <p className="text-xs text-slate-500">The certificate discount cannot be more than the scrap amount quoted.</p>
      <MarkStage row={row} stage="scrap" />
    </div>
  );
}

export function ScrapSuppliers() {
  const suppliers = useQuery(async () => must(await supabase.from("scrap_suppliers").select("id, name").eq("is_active", true).order("name")) as { id: string; name: string }[], []);
  const canEdit = useRightGate("ops_scrap", "edit");
  return (
    <Card title="Scrap suppliers">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
        {(suppliers.data ?? []).map((s) => (
          <Chip key={s.id}>{s.name}</Chip>
        ))}
        {suppliers.data?.length === 0 && <span className="text-slate-500">None yet.</span>}
        {canEdit && (
          <ActionForm
            tone="light"
            label="Add"
            hidden={{}}
            fields={[
              { name: "name", placeholder: "Supplier", required: true, width: "w-40" },
              { name: "phone", placeholder: "Phone", width: "w-28" },
            ]}
            action={async (fd) => {
              must(await supabase.from("scrap_suppliers").insert({ name: str(fd, "name"), phone: str(fd, "phone") }));
              suppliers.reload();
            }}
          />
        )}
      </div>
    </Card>
  );
}

// The panel under a row on a desk: that desk's form, "not needed" where it can be, and the reopen request.
export function DeskPanel({ desk, row }: { desk: StageId; row: Row }) {
  const body =
    desk === "billing" ? (
      <InvoicePanel row={row} />
    ) : desk === "accounts" ? (
      <AccountsPanel row={row} />
    ) : desk === "insurance" ? (
      <InsurancePanel row={row} />
    ) : desk === "rto" ? (
      <RtoPanel row={row} />
    ) : desk === "accessories" ? (
      <FitmentPanel row={row} />
    ) : desk === "scheme" ? (
      <SchemePanel row={row} />
    ) : desk === "scrap" ? (
      <ScrapPanel row={row} />
    ) : null;
  const done = row.stages?.[desk];
  return (
    <div className="space-y-2">
      {done && done.status !== "pending" && (
        <p className="text-sm text-slate-600">
          {done.status === "na" ? "Not needed" : "Done"}: {done.detail}
          {done.done_by ? ` · ${done.done_by}` : ""}
          {done.done_at ? `, ${fmtDateTime(done.done_at)}` : ""}
        </p>
      )}
      {body}
      {["accessories", "scheme", "scrap"].includes(desk) && <NotNeeded row={row} stage={desk} />}
      <Reopen row={row} stage={desk} />
    </div>
  );
}

export const stageLabel = (s: string) => STAGES.find((x) => x.id === s)?.label ?? s;

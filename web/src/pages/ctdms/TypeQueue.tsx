import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { refreshPages } from "@/compat/refresh";
import { rpc, rpcRows } from "@/ui";
import { Copy, DoneWith, Empty, Group, Td, Th, branch, one, type CtdmsRights } from "./shared";

// "Type into CTDMS": everything a person still has to key into Toyota's system, in one list, grouped by
// what has to be done. Each row carries the values to copy; Done takes the CTDMS number where there is one.

type Named = { name: string };
type EnquiryRow = {
  id: string;
  created_at: string;
  mode: string;
  source_desc: string | null;
  test_drive_given: boolean;
  temperature: string;
  crm_sync_status: string;
  ctdms_enquiry_no: string | null;
  customers: { name: string; mobile: string } | null;
  models: Named | null;
  variants: { tkm_suffix_code: string | null } | null;
  colors: { tkm_color_code: string | null } | null;
  outlets: Named | null;
  assigned: { name: string; ctdms_name: string | null } | null;
};
type BookingRow = {
  id: string;
  created_at: string;
  order_booking_no: string | null;
  ctdms_order_booking_no: string | null;
  customer_name: string | null;
  customer_mobile: string | null;
  payment_amount: number | null;
  crm_sync_status: string;
  variants: { name: string; tkm_suffix_code: string | null } | null;
  colors: { name: string; tkm_color_code: string | null } | null;
  outlets: Named | null;
  employees: { name: string; ctdms_name: string | null } | null;
};
type BlockRow = {
  id: string;
  action: "block" | "unblock";
  created_at: string;
  vehicles: { id: string; vin: string; ctdms_block_status: string | null } | null;
  bookings: { customer_name: string | null; ctdms_order_booking_no: string | null; outlets: Named | null } | null;
};
type WalkinRow = {
  walkin_id: string;
  visited_at: string;
  outlet: string | null;
  customer_name: string | null;
  mobile: string | null;
  model: string | null;
  consultant: string | null;
  enquiry_id: string | null;
  crm_sync_status: string | null;
  days_waiting: number;
  closure_id: string | null;
  closure_status: string | null;
  closure_reason: string | null;
  closure_note: string | null;
};
export type TypeData = { enquiries: EnquiryRow[]; bookings: BookingRow[]; blocks: BlockRow[]; walkins: WalkinRow[] };

const none = <T,>(): Promise<T[]> => Promise.resolve([]);

export function useTypeQueue(rights: CtdmsRights) {
  return useQuery<TypeData>(async () => {
    const [enquiries, bookings, blocks, walkins] = await Promise.all([
      rights.sync
        ? supabase
            .from("enquiries")
            .select(
              "id, created_at, mode, source_desc, test_drive_given, temperature, crm_sync_status, ctdms_enquiry_no, " +
                "customers(name, mobile), models(name), variants(tkm_suffix_code), colors(tkm_color_code), outlets(name), " +
                "assigned:employees!enquiries_assigned_employee_id_fkey(name, ctdms_name)",
            )
            .in("crm_sync_status", ["pending_entry", "mismatch"])
            .neq("stage", "lost")
            .order("created_at")
            .limit(500)
            .then((r) => must(r) as unknown as EnquiryRow[])
        : none<EnquiryRow>(),
      rights.sync
        ? supabase
            .from("bookings")
            .select(
              "id, created_at, order_booking_no, ctdms_order_booking_no, customer_name, customer_mobile, payment_amount, crm_sync_status, " +
                "variants(name, tkm_suffix_code), colors(name, tkm_color_code), outlets(name), employees!bookings_employee_id_fkey(name, ctdms_name)",
            )
            .eq("imported_from_ctdms", false)
            .in("crm_sync_status", ["pending_entry", "mismatch"])
            .neq("status", "cancelled")
            .order("created_at")
            .limit(500)
            .then((r) => must(r) as unknown as BookingRow[])
        : none<BookingRow>(),
      rights.blocks
        ? supabase
            .from("ctdms_block_tasks")
            .select("id, action, created_at, vehicles(id, vin, ctdms_block_status), bookings(customer_name, ctdms_order_booking_no, outlets(name))")
            .eq("status", "pending")
            .order("created_at")
            .then((r) => must(r) as unknown as BlockRow[])
        : none<BlockRow>(),
      // Converted walk-ins still waiting for their CTDMS enquiry number. Those whose enquiry is already in
      // the "enter enquiry" group above are left out, so nothing is listed twice.
      rights.walkins
        ? rpcRows<WalkinRow>("walkin_ctdms_queue", {}).then((rows) =>
            rows.filter((w) => !w.closure_id && !(rights.sync && ["pending_entry", "mismatch"].includes(w.crm_sync_status ?? ""))),
          )
        : none<WalkinRow>(),
    ]);
    return { enquiries, bookings, blocks, walkins };
  }, [rights.sync, rights.blocks, rights.walkins]);
}

export const typeCount = (d: TypeData | null) => (d ? d.enquiries.length + d.bookings.length + d.blocks.length + d.walkins.length : 0);

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const money = (n: number | null) => (n != null ? `₹${Number(n).toLocaleString("en-IN")}` : null);

function MismatchNote({ status, text }: { status: string; text: string }) {
  if (status !== "mismatch") return null;
  return <div className="mt-1 rounded bg-red-50 px-1.5 py-0.5 text-[11px] text-red-700">{text}</div>;
}

// Ticking rows for a bulk Done.
function useTicks() {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  return {
    ticked,
    has: (id: string) => ticked.has(id),
    toggle: (id: string) =>
      setTicked((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    setAll: (ids: string[], on: boolean) => setTicked(on ? new Set(ids) : new Set()),
    clear: () => setTicked(new Set()),
  };
}

function BulkDone({ ids, label, run, done }: { ids: string[]; label: string; run: (id: string) => Promise<unknown>; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!ids.length && !msg) return null;
  return (
    <span className="flex items-center gap-2">
      {msg && <span className="text-xs text-slate-600">{msg}</span>}
      {ids.length > 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!confirm(`${label} for ${ids.length} rows?`)) return;
            setBusy(true);
            let ok = 0;
            const failed: string[] = [];
            for (const id of ids) {
              try {
                await run(id);
                ok++;
              } catch (e) {
                failed.push(e instanceof Error ? e.message : String(e));
              }
            }
            setBusy(false);
            refreshPages();
            setMsg(`${ok} done${failed.length ? `, ${failed.length} failed: ${failed[0]}` : ""}`);
            done();
          }}
          className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
        >
          {busy ? "Working…" : `${label} (${ids.length})`}
        </button>
      )}
    </span>
  );
}

function TickAll({ ids, t }: { ids: string[]; t: ReturnType<typeof useTicks> }) {
  const all = ids.length > 0 && ids.every((id) => t.has(id));
  return <input type="checkbox" aria-label="Tick all" checked={all} onChange={(e) => t.setAll(ids, e.target.checked)} />;
}

export function TypeQueue({ data, rights }: { data: TypeData; rights: CtdmsRights }) {
  return (
    <div>
      <p className="mb-4 text-sm text-slate-600">
        Key each of these into CTDMS, then press Done. Click a value to copy it. The next upload checks your work: anything
        CTDMS still lacks comes back here marked in red.
      </p>
      {rights.sync && <EnterEnquiries rows={data.enquiries} />}
      {rights.sync && <EnterBookings rows={data.bookings} />}
      {rights.blocks && <Blocks rows={data.blocks} />}
      {rights.walkins && <WalkinNumbers rows={data.walkins} canEnter={rights.walkinsEdit} />}
    </div>
  );
}

function EnterEnquiries({ rows }: { rows: EnquiryRow[] }) {
  const t = useTicks();
  const ids = rows.map((r) => r.id);
  return (
    <Group
      title="Enter enquiry"
      count={rows.length}
      note="Enquiries made here that CTDMS does not have yet."
      actions={
        <BulkDone
          ids={ids.filter(t.has)}
          label="Mark entered"
          run={(id) => rpc("mark_enquiry_entered_in_ctdms", { p_enquiry_id: id, p_ctdms_enquiry_no: null }, { refresh: false })}
          done={() => t.clear()}
        />
      }
    >
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th className="w-8">
              <TickAll ids={ids} t={t} />
            </Th>
            <Th>Date · branch</Th>
            <Th>Customer · mobile</Th>
            <Th>Model · suffix / colour</Th>
            <Th>Mode · source</Th>
            <Th>Sales Officer</Th>
            <Th>CTDMS enquiry no.</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={7} text="Every enquiry is in CTDMS." />}
          {rows.map((e) => {
            const c = one(e.customers);
            const a = one(e.assigned);
            return (
              <tr key={e.id} className={t.has(e.id) ? "bg-sky-50" : ""}>
                <Td>
                  <input type="checkbox" aria-label="Tick" checked={t.has(e.id)} onChange={() => t.toggle(e.id)} />
                </Td>
                <Td className="whitespace-nowrap">
                  {day(e.created_at)}
                  <div className="text-xs text-slate-500">{branch(one(e.outlets)?.name)}</div>
                </Td>
                <Td>
                  <div className="flex flex-col items-start gap-1">
                    <Copy value={c?.name} label="name" />
                    <Copy value={c?.mobile} mono label="mobile" />
                  </div>
                  <Link href={`/enquiries/${e.id}`} className="text-[11px] text-sky-700 hover:underline">
                    open enquiry
                  </Link>
                </Td>
                <Td>
                  <div className="text-slate-800">{one(e.models)?.name ?? "—"}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Copy value={one(e.variants)?.tkm_suffix_code} mono label="suffix" />
                    <Copy value={one(e.colors)?.tkm_color_code} mono label="colour code" />
                  </div>
                  <div className="text-xs text-slate-500">
                    {e.temperature}
                    {e.test_drive_given ? " · test drive given" : ""}
                  </div>
                </Td>
                <Td>
                  <div>{e.mode}</div>
                  {e.source_desc && <div className="text-xs text-slate-500">{e.source_desc}</div>}
                </Td>
                <Td>
                  <Copy value={a?.ctdms_name ?? a?.name} label="sales officer" />
                </Td>
                <Td>
                  <DoneWith placeholder="ENQ no. (optional)" run={(v) => rpc("mark_enquiry_entered_in_ctdms", { p_enquiry_id: e.id, p_ctdms_enquiry_no: v || null })} />
                  <MismatchNote status={e.crm_sync_status} text={`Marked entered${e.ctdms_enquiry_no ? ` as ${e.ctdms_enquiry_no}` : ""}, but the last report did not have it.`} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Group>
  );
}

function EnterBookings({ rows }: { rows: BookingRow[] }) {
  return (
    <Group title="Enter booking" count={rows.length} note="Bookings taken here with no CTDMS order yet. Done needs the CTDMS order number.">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th>Booked · branch</Th>
            <Th>Customer · mobile</Th>
            <Th>Suffix / colour</Th>
            <Th>Amount</Th>
            <Th>Sales Officer</Th>
            <Th>CTDMS order no.</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={6} text="Every booking has its CTDMS order." />}
          {rows.map((b) => {
            const v = one(b.variants);
            const col = one(b.colors);
            const emp = one(b.employees);
            return (
              <tr key={b.id}>
                <Td className="whitespace-nowrap">
                  {day(b.created_at)}
                  <div className="text-xs text-slate-500">{branch(one(b.outlets)?.name)}</div>
                  {b.order_booking_no && <div className="text-xs text-slate-500">{b.order_booking_no}</div>}
                </Td>
                <Td>
                  <div className="flex flex-col items-start gap-1">
                    <Copy value={b.customer_name} label="name" />
                    <Copy value={b.customer_mobile} mono label="mobile" />
                  </div>
                </Td>
                <Td>
                  <div className="text-slate-800">{v?.name ?? "—"}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Copy value={v?.tkm_suffix_code} mono label="suffix" />
                    <Copy value={col?.tkm_color_code} mono label="colour code" />
                  </div>
                  {col && <div className="text-xs text-slate-500">{col.name}</div>}
                </Td>
                <Td>
                  <Copy value={b.payment_amount != null ? String(b.payment_amount) : null} label="amount" />
                  <div className="text-xs text-slate-500">{money(b.payment_amount)}</div>
                </Td>
                <Td>
                  <Copy value={emp?.ctdms_name ?? emp?.name} label="sales officer" />
                </Td>
                <Td>
                  <DoneWith placeholder="ORD no." required run={(v) => rpc("mark_booking_entered_in_ctdms", { p_booking_id: b.id, p_ctdms_order_no: v })} />
                  <MismatchNote status={b.crm_sync_status} text={`${b.ctdms_order_booking_no ?? "The order"} was not in the last open order list.`} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Group>
  );
}

function Blocks({ rows }: { rows: BlockRow[] }) {
  const t = useTicks();
  const ids = rows.map((r) => r.id);
  return (
    <Group
      title="Block / unblock car"
      count={rows.length}
      note="After an allotment here, block the car in CTDMS against the order (or free it)."
      actions={<BulkDone ids={ids.filter(t.has)} label="Mark done" run={(id) => rpc("mark_block_task_done", { p_task_id: id }, { refresh: false })} done={() => t.clear()} />}
    >
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th className="w-8">
              <TickAll ids={ids} t={t} />
            </Th>
            <Th>Do</Th>
            <Th>VIN</Th>
            <Th>CTDMS order</Th>
            <Th>Customer · branch</Th>
            <Th>CTDMS shows now</Th>
            <Th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={7} text="Nothing to block or unblock." />}
          {rows.map((r) => {
            const v = one(r.vehicles);
            const b = one(r.bookings);
            return (
              <tr key={r.id} className={t.has(r.id) ? "bg-sky-50" : ""}>
                <Td>
                  <input type="checkbox" aria-label="Tick" checked={t.has(r.id)} onChange={() => t.toggle(r.id)} />
                </Td>
                <Td>
                  <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${r.action === "block" ? "bg-blue-100 text-blue-800" : "bg-slate-200 text-slate-700"}`}>
                    {r.action === "block" ? "Block" : "Unblock"}
                  </span>
                  <div className="mt-1 text-xs text-slate-500">{day(r.created_at)}</div>
                </Td>
                <Td>
                  <Copy value={v?.vin} mono label="VIN" />
                </Td>
                <Td>
                  <Copy value={b?.ctdms_order_booking_no} mono label="order no." />
                </Td>
                <Td>
                  {b?.customer_name ?? "—"}
                  <div className="text-xs text-slate-500">{branch(one(b?.outlets)?.name)}</div>
                </Td>
                <Td className="text-xs text-slate-600">{v?.ctdms_block_status ?? "—"}</Td>
                <Td>
                  <button
                    type="button"
                    onClick={() => void rpc("mark_block_task_done", { p_task_id: r.id }).catch((e: Error) => alert(e.message))}
                    className="rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white"
                  >
                    Done
                  </button>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Group>
  );
}

function WalkinNumbers({ rows, canEnter }: { rows: WalkinRow[]; canEnter: boolean }) {
  return (
    <Group
      title="Enter enquiry number"
      count={rows.length}
      note={
        <>
          Walk-ins already in CTDMS whose enquiry number we still need. Closures and follow-ups are on{" "}
          <Link href="/reception/ctdms-queue" className="text-sky-700 hover:underline">
            Walk-in numbers
          </Link>
          .
        </>
      }
    >
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th>Visit · branch</Th>
            <Th>Customer · mobile</Th>
            <Th>Model · consultant</Th>
            <Th>Waiting</Th>
            <Th>CTDMS enquiry no.</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={5} text="Every converted walk-in has its CTDMS number." />}
          {rows.map((w) => (
            <tr key={w.walkin_id}>
              <Td className="whitespace-nowrap">
                {day(w.visited_at)}
                <div className="text-xs text-slate-500">{branch(w.outlet)}</div>
              </Td>
              <Td>
                <div className="flex flex-col items-start gap-1">
                  <Copy value={w.customer_name} label="name" />
                  <Copy value={w.mobile} mono label="mobile" />
                </div>
              </Td>
              <Td>
                {w.model ?? "—"}
                <div className="text-xs text-slate-500">{w.consultant}</div>
              </Td>
              <Td>
                <span className={`rounded-full px-2 text-xs font-medium ${w.days_waiting > 1 ? "bg-red-100 text-red-700" : w.days_waiting === 1 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                  {w.days_waiting} d
                </span>
              </Td>
              <Td>{canEnter ? <DoneWith placeholder="ENQ no." required run={(v) => rpc("submit_ctdms_enquiry_no", { p_walkin_id: w.walkin_id, p_ctdms_no: v })} /> : <span className="text-xs text-slate-400">—</span>}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </Group>
  );
}

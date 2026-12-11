import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ported } from "@/compat/ported";
import { Card, Chip, EmptyRow, Loaded, RunButton, Table, Tabs, Td, fmtDateTime, rpc, rpcRows } from "@/ui";
import { MISMATCH_LABELS } from "@/pages/ctdms/FixQueue";
import { branch, one } from "@/pages/ctdms/shared";

// The allotment inbox (docs/ui-briefs/07): everything the allotment desk has to act on, in one place —
// proposed allotments to confirm, allotted cars to send for billing, and the CTDMS block / unblock work
// that follows every allotment.

const Proposals = ported(() => import("@/pages/staff/stock/match/page"));
const ForBilling = ported(() => import("@/pages/staff/stock/allotted/page"));

type BlockTask = {
  id: string;
  action: "block" | "unblock";
  created_at: string;
  vehicles: { id: string; vin: string; ctdms_block_status: string | null } | null;
  bookings: { id: string; customer_name: string | null; ctdms_order_booking_no: string | null; outlets: { name: string } | null } | null;
};
type Mismatch = {
  kind: string;
  vehicle_id: string;
  vin: string;
  ctdms_block_status: string | null;
  ctdms_order_no: string | null;
  booking_id: string | null;
  booking_order_no: string | null;
  customer_name: string | null;
};

const TABS = ["proposals", "billing", "ctdms"] as const;
type TabId = (typeof TABS)[number];

// /stock/match opens it on "To confirm", /stock/allotted on "Waiting for billing". Each tab shows only for
// those with its right (Accounts sees the billing tab alone).
export default function AllotmentInbox({ initial = "proposals" }: { initial?: TabId }) {
  const [params, setParams] = useSearchParams();
  const allowed = {
    proposals: useRightGate("stock_match", "view"),
    billing: useRightGate("stock_allotted", "view"),
    ctdms: useRightGate("stock_ctdms", "view"),
  };
  const open = TABS.filter((t) => allowed[t]);
  const asked = TABS.find((t) => t === params.get("tab")) ?? initial;
  const tab: TabId = open.includes(asked) ? asked : (open[0] ?? initial);
  const canCtdms = allowed.ctdms;
  const counts = useQuery(async () => {
    if (!allowed.proposals) return { proposals: 0 };
    const [fifo, ctdms] = await Promise.all([
      rpcRows("propose_fifo_allotments", {}).catch(() => []),
      rpcRows("propose_ctdms_allotments", {}).catch(() => []),
    ]);
    return { proposals: fifo.length + ctdms.length };
  }, [allowed.proposals]);
  const todo = useQuery(() => loadCtdms(canCtdms), [canCtdms]);
  const ctdmsCount = todo.data ? todo.data.tasks.length + todo.data.mismatches.length : null;

  const label = (text: string, n: number | null | undefined) => (
    <span className="inline-flex items-center gap-1.5">
      {text}
      {n ? <span className="rounded-full bg-slate-900 px-1.5 text-[11px] font-semibold text-white">{n}</span> : null}
    </span>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Allotment inbox</h1>
          <p className="text-sm text-slate-500">
            Confirm proposed allotments, send allotted cars for billing, and keep CTDMS blocks in step. To decide one car, open its queue from{" "}
            <Link to="/stock" className="underline">
              Stock
            </Link>
            .
          </p>
        </div>
        <Tabs
          tabs={[
            { id: "proposals" as const, label: label("To confirm", counts.data?.proposals) },
            { id: "billing" as const, label: "Waiting for billing" },
            { id: "ctdms" as const, label: label("CTDMS to-do", ctdmsCount) },
          ].filter((t) => allowed[t.id])}
          current={tab}
          onChange={(t) => setParams(t === initial ? {} : { tab: t }, { replace: true })}
        />
      </div>
      {tab === "proposals" && allowed.proposals && <Proposals />}
      {tab === "billing" && allowed.billing && <ForBilling />}
      {tab === "ctdms" && canCtdms && <Loaded q={todo}>{(d) => <CtdmsTodo tasks={d.tasks} mismatches={d.mismatches} />}</Loaded>}
    </div>
  );
}

async function loadCtdms(allowed: boolean) {
  if (!allowed) return { tasks: [] as BlockTask[], mismatches: [] as Mismatch[] };
  const [tasks, mismatches] = await Promise.all([
    supabase
      .from("ctdms_block_tasks")
      .select("id, action, created_at, vehicles(id, vin, ctdms_block_status), bookings(id, customer_name, ctdms_order_booking_no, outlets(name))")
      .eq("status", "pending")
      .order("created_at")
      .then(must),
    rpcRows<Mismatch>("stock_ctdms_mismatches", {}),
  ]);
  return { tasks: (tasks ?? []) as unknown as BlockTask[], mismatches };
}

function CtdmsTodo({ tasks, mismatches }: { tasks: BlockTask[]; mismatches: Mismatch[] }) {
  return (
    <div className="space-y-4">
      <Card title={`Block or unblock in CTDMS (${tasks.length})`} note="Every allotment or release here needs the same change typed into CTDMS. Mark it done once it is.">
        <Table head={["", "Car", "Customer · order", "Branch", "CTDMS now", "Since", ""]}>
          {tasks.length === 0 && <EmptyRow cols={7} text="Nothing to block or unblock." />}
          {tasks.map((t) => {
            const b = one(t.bookings);
            const v = one(t.vehicles);
            return (
              <tr key={t.id}>
                <Td>
                  <Chip tone={t.action === "block" ? "blue" : "slate"}>{t.action === "block" ? "Block" : "Unblock"}</Chip>
                </Td>
                <Td>
                  {v ? (
                    <Link to={`/stock/vehicle/${v.id}`} className="font-mono text-xs text-sky-700 hover:underline">
                      {v.vin}
                    </Link>
                  ) : (
                    "—"
                  )}
                </Td>
                <Td>
                  {b ? (
                    <Link to={`/bookings/${b.id}`} className="hover:underline">
                      {b.customer_name}
                    </Link>
                  ) : (
                    "—"
                  )}
                  {b?.ctdms_order_booking_no && <span className="ml-1 font-mono text-xs text-slate-500">{b.ctdms_order_booking_no}</span>}
                </Td>
                <Td muted>{branch(one(b?.outlets ?? null)?.name)}</Td>
                <Td muted>{v?.ctdms_block_status ?? "—"}</Td>
                <Td muted>{fmtDateTime(t.created_at)}</Td>
                <Td>
                  <RunButton label="Done" tone="light" run={() => rpc("mark_block_task_done", { p_task_id: t.id })} />
                </Td>
              </tr>
            );
          })}
        </Table>
      </Card>
      <Card title={`Stock disagrees with CTDMS (${mismatches.length})`} note="From the latest stock statements. Fix it, then the next upload clears it.">
        <Table head={["What · fix", "Car", "CTDMS", "Ours", "Customer"]}>
          {mismatches.length === 0 && <EmptyRow cols={5} text="CTDMS and our allotments agree." />}
          {mismatches.map((m, i) => (
            <tr key={`${m.kind}-${m.vehicle_id}-${i}`}>
              <Td>
                <div className="text-slate-900">{MISMATCH_LABELS[m.kind]?.text ?? m.kind}</div>
                <div className="text-xs text-slate-500">{MISMATCH_LABELS[m.kind]?.fix}</div>
              </Td>
              <Td>
                <Link to={`/stock/vehicle/${m.vehicle_id}`} className="font-mono text-xs text-sky-700 hover:underline">
                  {m.vin}
                </Link>
              </Td>
              <Td muted>
                {m.ctdms_block_status ?? "—"} {m.ctdms_order_no && <span className="font-mono">{m.ctdms_order_no}</span>}
              </Td>
              <Td muted>{m.booking_id ? <span className="font-mono">{m.booking_order_no ?? "allotted"}</span> : "free"}</Td>
              <Td>
                {m.booking_id ? (
                  <Link to={`/bookings/${m.booking_id}`} className="hover:underline">
                    {m.customer_name ?? "—"}
                  </Link>
                ) : (
                  (m.customer_name ?? "—")
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

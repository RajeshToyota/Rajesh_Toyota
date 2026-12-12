import { useMemo, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { useRbacStore } from "@/lib/rbac";
import { Card, Chip, Loaded, PageHeader, Tabs, inr, rpcRows } from "@/ui";
import { DESKS, OutletPicker, StageChip, STAGES, carLine, daysSince, stageReady, targetFor, waitingSince, type DeskId, type PipelineRow } from "./shared";
import { CounterSales, CtdmsTracker, DeskPanel, InhousePayout, ReworkQueue, RtoRecon, ScrapSuppliers } from "./billing/panels";

// One desk (docs/ui-briefs/09): the cars waiting on it, oldest first, and the ones coming to it once
// billing is done. Each row opens the desk's small form. One page for every desk; the tabs at the
// top are the desks this person has.

function useDesks() {
  const rights = useRbacStore((s) => s);
  return DESKS.filter((d) => !rights.available || rights.isAdmin || rights.rights.has(`${d.module}:view`));
}

export function DeskIndex() {
  const desks = useDesks();
  if (!desks.length) return <p className="py-10 text-center text-sm text-slate-500">You are not on any billing desk.</p>;
  return <Navigate to={`/ops-billing/desk/${desks[0].id}`} replace />;
}

const EXTRAS: Partial<Record<DeskId, { id: string; label: string }[]>> = {
  billing: [{ id: "ctdms", label: "CTDMS order missing" }],
  rto: [
    { id: "recon", label: "Register reconciliation" },
    { id: "payout", label: "In-house payout expected" },
  ],
  accessories: [{ id: "counter", label: "Counter sales" }],
  scrap: [{ id: "suppliers", label: "Suppliers" }],
};

export default function Desk() {
  const { pathname } = useLocation();
  const desk = DESKS.find((d) => pathname.endsWith(`/desk/${d.id}`)) ?? DESKS[0];
  const desks = useDesks();
  const [outlet, setOutlet] = useState("");
  const [view, setView] = useState("cars");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery(() => rpcRows<PipelineRow>("ops_pipeline", { p_outlet_id: outlet || null }), [outlet]);
  const rows = useMemo(() => q.data ?? [], [q.data]);
  const waitingOn = (id: DeskId) => rows.filter((r) => r.stages?.[id]?.status === "pending" && stageReady(r, id));
  const waiting = waitingOn(desk.id).sort((a, b) => waitingSince(a, desk.id).localeCompare(waitingSince(b, desk.id)));
  const coming = rows.filter((r) => r.stages?.[desk.id]?.status === "pending" && !stageReady(r, desk.id));
  const extras = EXTRAS[desk.id] ?? [];

  return (
    <div>
      <PageHeader title={`${desk.label} desk`} note={`${desk.does}. Oldest first; red is past ${desk.target} day${desk.target === 1 ? "" : "s"}.`} actions={<OutletPicker value={outlet} onChange={setOutlet} />} />
      <nav className="mb-4 flex flex-wrap gap-1">
        {desks.map((d) => {
          const n = q.data ? waitingOn(d.id).length : null;
          const active = d.id === desk.id;
          return (
            <Link
              key={d.id}
              to={`/ops-billing/desk/${d.id}`}
              onClick={() => {
                setView("cars");
                setOpen(null);
              }}
              className={`rounded-md border px-3 py-1 text-sm ${active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
            >
              {d.label}
              {n ? <span className={`ml-1.5 text-xs ${active ? "text-slate-300" : "text-amber-700"}`}>{n}</span> : null}
            </Link>
          );
        })}
      </nav>

      {extras.length > 0 && <Tabs current={view} onChange={setView} tabs={[{ id: "cars", label: "Cars" }, ...extras]} />}

      {view === "ctdms" ? (
        <CtdmsTracker outlet={outlet} />
      ) : view === "recon" ? (
        <RtoRecon />
      ) : view === "payout" ? (
        <InhousePayout />
      ) : view === "counter" ? (
        <CounterSales />
      ) : view === "suppliers" ? (
        <ScrapSuppliers />
      ) : (
        <>
          {desk.id === "accounts" && <ReworkQueue />}
          <Card title={`Waiting on you (${waiting.length})`}>
            <Loaded q={q}>
              {() =>
                waiting.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-slate-500">Nothing waiting on this desk.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {waiting.map((r) => (
                      <CarRow key={r.booking_id} r={r} desk={desk.id} open={open === r.booking_id} onToggle={() => setOpen(open === r.booking_id ? null : r.booking_id)} />
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Card>
          {desk.id !== "billing" && (
            <Card title={`Coming to you soon (${coming.length})`} note="Sent for billing, not invoiced yet. They move up once the invoice is recorded.">
              {coming.length === 0 ? (
                <p className="px-3 py-4 text-center text-sm text-slate-500">Nothing on the way.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {coming.map((r) => (
                    <CarRow key={r.booking_id} r={r} desk={desk.id} coming open={open === r.booking_id} onToggle={() => setOpen(open === r.booking_id ? null : r.booking_id)} />
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function CarRow({ r, desk, coming, open, onToggle }: { r: PipelineRow; desk: DeskId; coming?: boolean; open: boolean; onToggle: () => void }) {
  const days = daysSince(waitingSince(r, desk));
  const target = targetFor(desk);
  return (
    <li className={open ? "bg-slate-50" : ""}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1 px-3 py-2.5">
        <div className="min-w-48 flex-1">
          <Link to={`/bookings/${r.booking_id}`} className="font-medium text-slate-900 hover:underline">
            {r.customer_name}
          </Link>
          <div className="text-xs text-slate-500">{[r.order_no, r.consultant, r.outlet].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="min-w-56 flex-1 text-sm">
          {carLine(r)}
          <div className="font-mono text-xs text-slate-500">{r.vin ?? "—"}</div>
        </div>
        <div className="w-40 text-sm">
          {r.invoice_no ?? <span className="text-slate-400">Not invoiced</span>}
          <div className="text-xs text-slate-500">{Number(r.outstanding) > 0 ? <span className="text-amber-700">{inr(r.outstanding)} due</span> : "Paid in full"}</div>
        </div>
        <div className="w-48 text-xs text-slate-600">
          {coming ? <span className="text-slate-500">Waiting for the invoice</span> : r.stages?.[desk]?.detail}
          {r.pending_reversals > 0 && (
            <div>
              <Chip tone="red">Reopen asked</Chip>
            </div>
          )}
        </div>
        <div className="flex w-36 items-center justify-end gap-2">
          {!coming && <Chip tone={days > target ? "red" : days === target ? "amber" : "slate"}>{days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"}`}</Chip>}
          <button type="button" onClick={onToggle} className="rounded-md border border-slate-300 px-2.5 py-1 text-sm text-slate-700 hover:bg-white">
            {open ? "Close" : "Open"}
          </button>
        </div>
      </div>
      {open && (
        <div className="space-y-3 border-t border-slate-200 px-3 pb-3 pt-2">
          <div className="flex flex-wrap gap-1">
            {STAGES.map((s) => (
              <StageChip key={s.id} stage={s.id} state={r.stages?.[s.id]} />
            ))}
          </div>
          <DeskPanel desk={desk} row={r} />
        </div>
      )}
    </li>
  );
}

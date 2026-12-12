import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { useCurrentEmployee } from "@/lib/auth";
import { ActionForm, Card, Chip, Loaded, PageHeader, RunButton, Stat, Table, Td, fmtDateTime, inr, rpc, rpcRows, str } from "@/ui";
import { OutletPicker, STAGES, carLine, daysSince, stageReady, targetFor, waitingSince, type PipeStage, type PipelineRow, type StageId } from "./shared";

// The delivery pipeline (docs/ui-briefs/09): every car sent for billing, one row each, a column per
// stage. ✓ done, – not needed, a day count where it is waiting (red past the stage's target), a dot
// where it cannot start yet. Click a row for the booking.

export default function Pipeline() {
  const [outlet, setOutlet] = useState("");
  const [stage, setStage] = useState<StageId | "">("");
  const [lateOnly, setLateOnly] = useState(false);
  const q = useQuery(() => rpcRows<PipelineRow>("ops_pipeline", { p_outlet_id: outlet || null }), [outlet]);
  const canApprove = useRightGate("ops_billing", "approve");
  const me = useCurrentEmployee();
  const navigate = useNavigate();

  const all = q.data ?? [];
  const waiting = (r: PipelineRow, s: StageId) => r.stages?.[s]?.status === "pending" && stageReady(r, s);
  const late = (r: PipelineRow, s: StageId) => waiting(r, s) && s !== "gate_pass" && daysSince(waitingSince(r, s)) > targetFor(s);
  const anyLate = (r: PipelineRow) => STAGES.some((s) => late(r, s.id));
  const rows = all.filter((r) => (!stage || waiting(r, stage)) && (!lateOnly || (stage ? late(r, stage) : anyLate(r))));

  return (
    <div>
      <PageHeader title="Delivery pipeline" note="Every car sent for billing until it leaves the gate. Each desk works its own list under My desks." actions={<OutletPicker value={outlet} onChange={setOutlet} />} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Cars in billing" value={all.length} />
        <Stat label="Not invoiced yet" value={all.filter((r) => r.stages?.billing?.status === "pending").length} />
        <Stat label="Late at a stage" value={all.filter(anyLate).length} tone={all.some(anyLate) ? "red" : undefined} />
        <Stat label="Ready for gate pass" value={all.filter((r) => r.stages?.gate_pass?.status === "pending").length} tone="emerald" />
      </div>

      {canApprove && <Reversals />}
      {me?.roleRank != null && me.roleRank <= 1 && <OpsSettings />}

      <Card
        title={stage ? `Waiting on ${STAGES.find((s) => s.id === stage)?.label} (${rows.length})` : `All cars (${rows.length})`}
        aside={
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={lateOnly} onChange={(e) => setLateOnly(e.target.checked)} /> Only late
          </label>
        }
      >
        <Loaded q={q}>
          {() => (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Customer · car</th>
                    {STAGES.map((s) => {
                      const n = all.filter((r) => waiting(r, s.id)).length;
                      const active = stage === s.id;
                      return (
                        <th key={s.id} className="px-1 py-1 text-center font-medium">
                          <button
                            type="button"
                            onClick={() => setStage(active ? "" : s.id)}
                            title={active ? "Show all cars" : `Only cars waiting on ${s.label}`}
                            className={`w-full rounded px-1.5 py-1 ${active ? "bg-slate-900 text-white" : "hover:bg-slate-200"}`}
                          >
                            {s.label}
                            <div className={`text-[11px] ${active ? "text-slate-300" : n ? "text-amber-700" : "text-slate-400"}`}>{n ? `${n} waiting` : "—"}</div>
                          </button>
                        </th>
                      );
                    })}
                    <th className="px-3 py-2 text-right font-medium">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={STAGES.length + 2} className="px-3 py-8 text-center text-slate-500">
                        {all.length ? "No car matches." : "No cars in billing."}
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.booking_id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/bookings/${r.booking_id}`)}>
                        <td className="px-3 py-2">
                          <Link to={`/bookings/${r.booking_id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-900 hover:underline">
                            {r.customer_name}
                          </Link>
                          {r.pending_reversals > 0 && (
                            <span className="ml-1">
                              <Chip tone="red">reopen asked</Chip>
                            </span>
                          )}
                          <div className="max-w-64 truncate text-xs text-slate-500">
                            {carLine(r)} · {r.outlet}
                          </div>
                        </td>
                        {STAGES.map((s) => (
                          <td key={s.id} className="px-1 py-2 text-center">
                            <Cell r={r} stage={s.id} st={r.stages?.[s.id]} />
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right">{Number(r.outstanding) > 0 ? <span className="text-amber-700">{inr(r.outstanding)}</span> : <span className="text-xs text-emerald-700">paid</span>}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Loaded>
        <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
          <span className="text-emerald-700">✓</span> done · – not needed · <span className="text-amber-700">2d</span> waiting that many days (red: past target) · · can&apos;t start yet. Hover a cell for details.
        </p>
      </Card>
    </div>
  );
}

function Cell({ r, stage, st }: { r: PipelineRow; stage: StageId; st?: PipeStage }) {
  const title = [st?.detail, st?.done_by, st?.done_at ? fmtDateTime(st.done_at) : null].filter(Boolean).join(" · ");
  if (!st) return null;
  if (st.status === "done")
    return (
      <span title={title} className="inline-block w-12 rounded bg-emerald-50 py-0.5 text-emerald-700">
        ✓
      </span>
    );
  if (st.status === "na")
    return (
      <span title={title} className="inline-block w-12 py-0.5 text-slate-400">
        –
      </span>
    );
  if (st.status === "pending" && stageReady(r, stage)) {
    if (stage === "gate_pass")
      return (
        <span title={title} className="inline-block rounded bg-emerald-600 px-1.5 py-0.5 text-xs text-white">
          ready
        </span>
      );
    const d = daysSince(waitingSince(r, stage));
    const t = targetFor(stage);
    return (
      <span title={title} className={`inline-block w-12 rounded py-0.5 text-xs font-medium ${d > t ? "bg-red-100 text-red-700" : d === t ? "bg-amber-100 text-amber-800" : "bg-amber-50 text-amber-700"}`}>
        {d}d
      </span>
    );
  }
  return (
    <span title={title || "Waits for an earlier stage"} className="inline-block w-12 py-0.5 text-slate-300">
      ·
    </span>
  );
}

type Reversal = { id: string; booking_id: string; customer_name: string; stage: string; reason: string; requested_by: string; requested_at: string };

function Reversals() {
  const q = useQuery(() => rpcRows<Reversal>("ops_reversal_requests"), []);
  if (!q.data?.length) return null;
  return (
    <Card title={`Requests to reopen a stage (${q.data.length})`} note="Approving reopens the stage and cancels the gate pass if one was issued.">
      <Table head={["Customer", "Stage", "Reason", "Asked by", ""]}>
        {q.data.map((r) => (
          <tr key={r.id}>
            <Td>{r.customer_name}</Td>
            <Td>{STAGES.find((s) => s.id === r.stage)?.label ?? r.stage}</Td>
            <Td>{r.reason}</Td>
            <Td muted>
              {r.requested_by}
              <div className="text-xs">{fmtDateTime(r.requested_at)}</div>
            </Td>
            <Td>
              <div className="flex gap-1">
                <RunButton label="Approve" run={() => rpc("decide_stage_reversal", { p_reversal_id: r.id, p_approve: true })} />
                <RunButton tone="danger" label="Reject" run={() => rpc("decide_stage_reversal", { p_reversal_id: r.id, p_approve: false })} />
              </div>
            </Td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

type OpsConfig = { enabled: boolean; slot_times: string[]; slot_capacity: number };

function OpsSettings() {
  const q = useQuery(async () => must(await supabase.from("ops_config").select("enabled, slot_times, slot_capacity").single()) as OpsConfig, []);
  if (!q.data) return null;
  const c = q.data;
  return (
    <Card
      title="Ops settings"
      note={
        c.enabled
          ? "On: a car can only be delivered once its gate pass is issued."
          : "Off: the boards can be used, but delivery does not wait for the gate pass yet."
      }
      aside={
        <RunButton
          tone={c.enabled ? "danger" : "dark"}
          label={c.enabled ? "Switch off" : "Switch on"}
          confirm={c.enabled ? "Stop requiring the gate pass for delivery?" : "Require the gate pass (and every ops stage) before delivery?"}
          run={() => rpc("ops_config_update", { p_enabled: !c.enabled })}
        />
      }
    >
      <div className="px-3 py-2">
        <ActionForm
          label="Save slots"
          hidden={{}}
          fields={[
            { name: "times", placeholder: "Slot times", initial: c.slot_times.join(", "), width: "w-72" },
            { name: "cap", placeholder: "Cars per slot", type: "number", initial: String(c.slot_capacity), width: "w-28" },
          ]}
          action={async (fd) => {
            const times = (str(fd, "times") ?? "").split(",").map((t) => t.trim()).filter(Boolean);
            await rpc("ops_config_update", { p_enabled: c.enabled, p_slot_times: times, p_slot_capacity: Number(str(fd, "cap")) });
          }}
        />
      </div>
    </Card>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, Card, Chip, EmptyRow, Loaded, PageHeader, RunButton, Stat, Table, Td, rpc, rpcRows, str, todayIst, type Tone } from "@/ui";
import { OutletPicker } from "./shared";

type FlowRow = {
  booking_id: string;
  customer_name: string;
  outlet_id: string;
  outlet: string;
  car: string;
  vin: string;
  location: string | null;
  stage: string;
  detail: string;
  inspection_id: string | null;
  scheduled_for: string | null;
  slot: string | null;
};

export const STAGE: Record<string, { label: string; tone: Tone }> = {
  to_rework: { label: "Rework", tone: "red" },
  pdi_pending: { label: "PDI", tone: "amber" },
  to_move: { label: "Move to bay", tone: "blue" },
  to_wash: { label: "Wash", tone: "blue" },
  ready: { label: "Ready", tone: "emerald" },
  no_vehicle: { label: "No car", tone: "slate" },
};

// Techwheels' PDI flow: failed → workshop → PDI again; passed → delivery bay → wash → ready.
export function PdiFlow() {
  const [outlet, setOutlet] = useState("");
  const canEdit = useRightGate("pdi_board", "edit");
  const q = useQuery(() => rpcRows<FlowRow>("pdi_flow_board", { p_outlet_id: outlet || null }), [outlet]);
  const yards = useQuery(async () => must(await supabase.from("yards").select("id, outlet_id, name, kind").eq("is_active", true)) as { id: string; outlet_id: string; name: string; kind: string }[], []);
  const yardOf = (outletId: string, kind: string) => yards.data?.find((y) => y.outlet_id === outletId && y.kind === kind)?.id;
  const counts = (q.data ?? []).reduce<Record<string, number>>((m, r) => ({ ...m, [r.stage]: (m[r.stage] ?? 0) + 1 }), {});
  return (
    <div>
      <PageHeader title="PDI Flow" note="Every allotted car until it is ready to hand over. The stage follows the PDI result and where the car is." actions={<OutletPicker value={outlet} onChange={setOutlet} />} />
      <div className="mb-4 grid gap-3 sm:grid-cols-5">
        {["to_rework", "pdi_pending", "to_move", "to_wash", "ready"].map((s) => (
          <Stat key={s} label={STAGE[s].label} value={counts[s] ?? 0} tone={s === "to_rework" && counts[s] ? "red" : undefined} />
        ))}
      </div>
      <Card>
        <Loaded q={q}>
          {(rows) => (
            <Table head={["Customer", "Car", "Where", "Stage", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={5} text="No allotted cars." />
              ) : (
                rows.map((r) => (
                  <tr key={r.booking_id}>
                    <Td>
                      <Link to={`/bookings/${r.booking_id}`} className="text-blue-700 hover:underline">{r.customer_name}</Link>
                      <div className="text-xs text-slate-500">{r.outlet}</div>
                    </Td>
                    <Td>
                      {r.car}
                      <div className="font-mono text-xs text-slate-500">{r.vin}</div>
                    </Td>
                    <Td muted>{r.location ?? "—"}</Td>
                    <Td>
                      <Chip tone={STAGE[r.stage]?.tone}>{STAGE[r.stage]?.label ?? r.stage}</Chip>
                      <div className="text-xs text-slate-500">{r.detail}</div>
                    </Td>
                    <Td>
                      {canEdit && (
                        <div className="flex flex-col gap-1">
                          {r.stage === "to_rework" && yardOf(r.outlet_id, "workshop") && (
                            <RunButton label="Moved to workshop" run={() => rpc("pdi_mark_at_location", { p_booking_id: r.booking_id, p_yard_id: yardOf(r.outlet_id, "workshop") })} />
                          )}
                          {r.stage === "pdi_pending" && (
                            <ActionForm
                              tone="light"
                              label={r.inspection_id ? "Move PDI" : "Schedule PDI"}
                              hidden={{}}
                              fields={[
                                { name: "date", placeholder: "Date", type: "date", required: true, width: "w-36", initial: r.scheduled_for ?? todayIst() },
                                { name: "time", placeholder: "Time", type: "time", required: true, width: "w-28", initial: r.slot ?? "" },
                              ]}
                              action={async (fd) => {
                                await rpc("schedule_pdi_at", { p_booking_id: r.booking_id, p_date: str(fd, "date"), p_time: str(fd, "time") });
                              }}
                            />
                          )}
                          {r.stage === "to_move" && yardOf(r.outlet_id, "delivery_bay") && (
                            <RunButton label="At the delivery bay" run={() => rpc("pdi_mark_at_location", { p_booking_id: r.booking_id, p_yard_id: yardOf(r.outlet_id, "delivery_bay") })} />
                          )}
                          {r.stage === "to_wash" && <RunButton label="Washed" run={() => rpc("pdi_mark_washed", { p_booking_id: r.booking_id })} />}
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

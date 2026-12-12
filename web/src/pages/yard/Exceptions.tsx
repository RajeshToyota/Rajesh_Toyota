import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { Loaded, Stat, inputCls, rpc, rpcRows, titleCase } from "@/ui";
import { OutletPicker } from "@/pages/ops/shared";
import { useAction } from "@/pages/bookings/hold-cancel/shared";

// Stock exceptions (docs/ui-briefs/13): the chassis monitor's counts on top, and below one inbox of
// everything that needs the stock team — each item with the action that clears it.

type Ex = { kind: string; vehicle_id: string; vin: string; car: string; outlet: string; outlet_id: string | null; detail: string; status: string; age_days: number | null; ref_id: string | null };
type Monitor = { ready_for_billing: number; billed_not_delivered: number; outward_still_in_report: number; free: number; in_transit: number; controls: { state: string; reason: string | null; cars: number }[] };
type Yard = { id: string; outlet_id: string; name: string };

const KINDS: Record<string, { label: string; hint: string; tone: string }> = {
  battery: { label: "Battery approvals", hint: "Allotted cars 90+ days from the TKM invoice: TKM must approve the battery change.", tone: "border-l-red-500" },
  outward_in_report: { label: "Sent but still in report", hint: "Cars sent to other dealers that TKM still shows as ours.", tone: "border-l-red-500" },
  transit_late: { label: "Transit past ETA", hint: "Cars on the road beyond the expected arrival.", tone: "border-l-amber-500" },
  no_location: { label: "No yard", hint: "Physical cars whose yard is not recorded.", tone: "border-l-amber-500" },
  job_card: { label: "Job cards over 3 days", hint: "Workshop job cards still open.", tone: "border-l-amber-500" },
  form22: { label: "Form 22 / CNG missing", hint: "Needed before RTO; upload the scan.", tone: "border-l-slate-400" },
};
const BATTERY = [
  { id: "pending", name: "Pending" },
  { id: "approval_mail_sent", name: "Mail sent" },
  { id: "approval_received", name: "Approved" },
  { id: "done", name: "Changed" },
];

export default function Exceptions() {
  const [outlet, setOutlet] = useState("");
  const [kind, setKind] = useState("");
  const [find, setFind] = useState("");
  const mon = useQuery(() => rpc<Monitor>("chassis_monitor", { p_outlet_id: outlet || null }, { refresh: false }), [outlet]);
  const q = useQuery(() => rpcRows<Ex>("stock_exceptions", { p_outlet_id: outlet || null }), [outlet]);
  const yards = useQuery(async () => must(await supabase.from("yards").select("id, outlet_id, name").eq("is_active", true).eq("kind", "normal").order("name")) as Yard[], []);
  const counts = useMemo(() => (q.data ?? []).reduce<Record<string, number>>((a, r) => ((a[r.kind] = (a[r.kind] ?? 0) + 1), a), {}), [q.data]);
  const first = Object.keys(KINDS).find((k) => counts[k]) ?? "";
  const cur = kind || first;
  const s = find.trim().toUpperCase();
  const rows = (q.data ?? []).filter((r) => r.kind === cur && (!s || r.vin.includes(s) || r.car.toUpperCase().includes(s) || r.detail.toUpperCase().includes(s)));
  const [limit, setLimit] = useState(50);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <OutletPicker value={outlet} onChange={setOutlet} />
      </div>
      <Loaded q={mon}>
        {(m) => (
          <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-5">
            <Stat label="Free stock" value={m.free} />
            <Stat label="In transit" value={m.in_transit} />
            <Stat label="Sent for billing" value={m.ready_for_billing} />
            <Stat label="Billed, not delivered" value={m.billed_not_delivered} />
            <Stat
              label="Under stock control"
              value={m.controls.reduce((a, c) => a + c.cars, 0)}
              note={m.controls.map((c) => `${c.state === "add" ? "+" : "−"}${c.cars} ${titleCase(c.reason ?? "other")}`).join(" · ") || "none"}
            />
          </div>
        )}
      </Loaded>
      <Loaded q={q}>
        {() => (
          <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
            <nav className="flex flex-row flex-wrap gap-1 lg:flex-col">
              {Object.entries(KINDS).map(([k, v]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => { setKind(k); setLimit(50); }}
                  className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm ${cur === k ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}
                >
                  <span>{v.label}</span>
                  <span className={`rounded-full px-2 text-xs font-semibold ${counts[k] ? (cur === k ? "bg-white text-slate-900" : "bg-red-100 text-red-800") : "text-slate-400"}`}>{counts[k] ?? 0}</span>
                </button>
              ))}
            </nav>
            <div>
              {!cur ? (
                <p className="rounded-lg border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500">Nothing needs attention. 🎉</p>
              ) : (
                <>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-slate-600">{KINDS[cur].hint}</p>
                    <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter VIN or model" className={`${inputCls} w-52`} />
                  </div>
                  <ul className="space-y-1.5">
                    {rows.slice(0, limit).map((r) => (
                      <Item key={`${r.kind}-${r.vehicle_id}-${r.ref_id ?? ""}`} r={r} tone={KINDS[r.kind].tone} yards={(yards.data ?? []).filter((y) => y.outlet_id === r.outlet_id)} onDone={q.reload} />
                    ))}
                  </ul>
                  {rows.length > limit && (
                    <button type="button" onClick={() => setLimit(limit + 100)} className="mt-2 text-sm text-slate-600 underline">
                      Show more ({rows.length - limit} left)
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Item({ r, tone, yards, onDone }: { r: Ex; tone: string; yards: Yard[]; onDone: () => void }) {
  const canEdit = useRightGate("vehicle_location", "edit");
  const a = useAction();
  const run = (fn: () => Promise<unknown>) => a.run(async () => { await fn(); onDone(); });
  const upload = (doc: string) => (
    <label className="cursor-pointer rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50">
      Upload {doc === "form_22" ? "Form 22" : "CNG form"}
      <input
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f)
            run(async () => {
              const path = `${r.vehicle_id}/${doc}-${Date.now()}-${f.name.replace(/[^\w.-]+/g, "_")}`;
              const { error } = await supabase.storage.from("vehicle-documents").upload(path, f);
              if (error) throw new Error(error.message);
              await rpc("set_vehicle_document", { p_vehicle_id: r.vehicle_id, p_doc_type: doc, p_storage_path: path }, { refresh: false });
            });
        }}
      />
    </label>
  );
  return (
    <li className={`rounded-md border border-l-4 border-slate-200 bg-white px-3 py-2 ${tone}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="min-w-60 flex-1">
          <span className="font-mono text-xs font-semibold">{r.vin}</span> <span className="text-sm text-slate-800">{r.car}</span>
          <p className="text-xs text-slate-600">
            {r.detail} · {r.outlet}
          </p>
        </div>
        {r.age_days != null && <span className={`text-xs font-medium ${r.age_days > 30 ? "text-red-700" : "text-slate-500"}`}>{r.age_days} days</span>}
        <div className="flex flex-wrap items-center gap-1">
          {r.kind === "battery" &&
            BATTERY.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={a.busy || b.id === r.status}
                onClick={() => run(() => rpc("set_battery_change_status", { p_vehicle_id: r.vehicle_id, p_status: b.id, p_note: null }, { refresh: false }))}
                className={`rounded-full px-2.5 py-1 text-xs ${b.id === r.status ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50"}`}
              >
                {b.name}
              </button>
            ))}
          {r.kind === "no_location" && canEdit && (
            <select
              defaultValue=""
              disabled={a.busy}
              onChange={(e) => e.target.value && run(() => rpc("log_vehicle_movement", { p_vehicle_id: r.vehicle_id, p_kind: "yard_move", p_yard_id: e.target.value, p_note: "Yard recorded from exceptions" }, { refresh: false }))}
              className={inputCls}
            >
              <option value="">Put in yard…</option>
              {yards.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </select>
          )}
          {r.kind === "job_card" && canEdit && r.ref_id && (
            <button type="button" disabled={a.busy} onClick={() => run(() => rpc("close_job_card", { p_job_card_id: r.ref_id, p_note: null }, { refresh: false }))} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
              Close job card
            </button>
          )}
          {r.kind === "form22" && canEdit && (
            <>
              {r.detail.includes("Form 22") && upload("form_22")}
              {r.detail.includes("CNG form") && upload("cng_form")}
            </>
          )}
          {r.kind === "transit_late" && (
            <Link to="/yard/transit" className="text-xs text-blue-700 underline">
              Open transit
            </Link>
          )}
          {r.kind === "outward_in_report" && r.status === "dispatched" && r.ref_id && (
            <button type="button" disabled={a.busy} onClick={() => run(() => rpc("move_dealer_transfer", { p_transfer_id: r.ref_id, p_status: "ctdms_done", p_note: null }, { refresh: false }))} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
              CTDMS done
            </button>
          )}
        </div>
      </div>
      {a.error && <p className="mt-1 text-xs text-red-700">{a.error}</p>}
    </li>
  );
}

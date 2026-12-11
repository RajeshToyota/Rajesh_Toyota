import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { Loaded, inr, inputCls, rpc, rpcRows } from "@/ui";
import { OutletPicker } from "@/pages/ops/shared";
import { BOARD_COLUMNS, columnOf, daysLabel, daysSince } from "./journey";

// The RM board (docs/ui-briefs/06): open bookings as cards in columns by where they are on the
// journey, with days at that step and a red flag past its target. Click a card for the Booking page.

type Row = {
  booking_id: string;
  customer_name: string;
  mobile: string | null;
  order_no: string | null;
  booked_on: string;
  outlet: string;
  outlet_id: string;
  consultant: string | null;
  rm: string | null;
  rm_employee_id: string | null;
  model: string | null;
  variant: string | null;
  color: string | null;
  step: string | null;
  step_label: string | null;
  waiting_on: string | null;
  detail: string | null;
  since: string | null;
  sla_days: number | null;
  overdue: boolean;
  on_hold: boolean;
  open_requests: number;
  outstanding: number | null;
  delivery_slot: string | null;
  likely_delivery_date: string | null;
};

const PAGE = 40;

export default function RmBoard() {
  const canSeeAll = useRightGate("rm_assign", "view");
  const canAssign = useRightGate("rm_assign", "edit");
  const [params, setParams] = useSearchParams();
  const who = params.get("rm") ?? (canSeeAll ? "" : "me");
  const outlet = params.get("outlet") ?? "";
  const [search, setSearch] = useState("");
  const [stuckOnly, setStuckOnly] = useState(false);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const q = useQuery(() => rpcRows<Row>("rm_board", { p_rm: who || null, p_outlet_id: outlet || null }), [who, outlet]);

  const rms = useMemo(
    () => [...new Map((q.data ?? []).filter((r) => r.rm_employee_id).map((r) => [r.rm_employee_id!, r.rm!])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    [q.data],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Bookings to delivery</h1>
          <p className="text-sm text-slate-500">Each booking sits in the column of the step it is waiting on. Red means past that step's target.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canSeeAll && (
            <select value={who} onChange={(e) => set("rm", e.target.value)} className={inputCls}>
              <option value="">All RMs</option>
              <option value="me">Mine</option>
              <option value="none">No RM yet</option>
              {rms.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {canSeeAll && <OutletPicker value={outlet} onChange={(v) => set("outlet", v)} />}
          <input className={`${inputCls} w-48`} placeholder="Customer, mobile, order" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="flex items-center gap-1 text-sm text-slate-700">
            <input type="checkbox" checked={stuckOnly} onChange={(e) => setStuckOnly(e.target.checked)} /> Stuck only
          </label>
        </div>
      </div>
      <Loaded q={q}>
        {(all) => {
          const s = search.trim().toLowerCase();
          const rows = all.filter(
            (r) =>
              (!stuckOnly || r.overdue || r.on_hold) &&
              (!s || [r.customer_name, r.mobile, r.order_no].some((x) => x?.toLowerCase().includes(s))),
          );
          const stuck = all.filter((r) => r.overdue).length;
          return (
            <>
              <p className="text-sm text-slate-600">
                {all.length} open booking{all.length === 1 ? "" : "s"} · <span className={stuck ? "font-medium text-red-700" : ""}>{stuck} past target</span> ·{" "}
                {all.filter((r) => r.on_hold).length} on hold · {all.filter((r) => !r.rm_employee_id).length} without an RM
              </p>
              <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:px-0">
                {BOARD_COLUMNS.map((c) => (
                  <Column key={c.id} label={c.label} note={c.note} rows={rows.filter((r) => columnOf(r.step) === c.id)} canAssign={canAssign} reload={q.reload} />
                ))}
              </div>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

function Column({ label, note, rows, canAssign, reload }: { label: string; note: string; rows: Row[]; canAssign: boolean; reload: () => void }) {
  const [limit, setLimit] = useState(PAGE);
  const late = rows.filter((r) => r.overdue).length;
  return (
    <section className="flex w-72 min-w-72 snap-start flex-col rounded-lg bg-slate-100">
      <header className="px-3 pb-2 pt-3">
        <p className="flex items-center justify-between text-sm font-semibold text-slate-900">
          {label}
          <span className="flex gap-1">
            {late > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs font-medium text-white">{late}</span>}
            <span className="rounded-full bg-white px-1.5 text-xs font-medium text-slate-700">{rows.length}</span>
          </span>
        </p>
        <p className="text-xs text-slate-500">{note}</p>
      </header>
      <ul className="flex flex-1 flex-col gap-2 px-2 pb-2">
        {rows.length === 0 && <li className="rounded-md border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-400">Nothing here</li>}
        {rows.slice(0, limit).map((r) => (
          <Card key={r.booking_id} r={r} canAssign={canAssign} reload={reload} />
        ))}
        {rows.length > limit && (
          <li>
            <button type="button" onClick={() => setLimit(limit + PAGE * 5)} className="w-full rounded-md py-1.5 text-xs text-slate-600 hover:bg-white">
              Show {Math.min(rows.length - limit, PAGE * 5)} more of {rows.length - limit}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

function Card({ r, canAssign, reload }: { r: Row; canAssign: boolean; reload: () => void }) {
  const days = daysSince(r.since);
  return (
    <li className={`rounded-md border bg-white shadow-sm ${r.overdue ? "border-red-300" : r.on_hold ? "border-amber-300" : "border-slate-200"}`}>
      <Link to={`/bookings/${r.booking_id}`} className="block px-3 pt-2.5 hover:bg-slate-50">
        <div className="flex items-start justify-between gap-2">
          <p className="truncate text-sm font-semibold text-slate-900">{r.customer_name}</p>
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${r.overdue ? "bg-red-600 text-white" : r.on_hold ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}
            title={r.sla_days != null ? `Target ${r.sla_days} day${r.sla_days === 1 ? "" : "s"}` : undefined}
          >
            {r.on_hold ? "On hold" : daysLabel(days)}
          </span>
        </div>
        <p className="truncate text-xs text-slate-600">{[r.model, r.variant?.replace(r.model ?? "", "").trim(), r.color].filter(Boolean).join(" · ")}</p>
        <p className="mt-1.5 text-xs">
          <span className="font-medium text-slate-800">{r.step_label}</span>
          {r.waiting_on && <span className="text-slate-500"> · {r.waiting_on}</span>}
        </p>
        <p className="line-clamp-2 text-xs text-slate-500">{r.detail}</p>
        <div className="mt-1.5 flex flex-wrap gap-1 pb-2">
          {r.open_requests > 0 && <span className="rounded bg-violet-100 px-1.5 text-[11px] font-medium text-violet-800">{r.open_requests} request{r.open_requests > 1 ? "s" : ""}</span>}
          {Number(r.outstanding) > 0 && r.step !== "docs" && r.step !== "finance" && r.step !== "car" && (
            <span className="rounded bg-amber-50 px-1.5 text-[11px] text-amber-800">Due {inr(r.outstanding)}</span>
          )}
          {r.delivery_slot && <span className="rounded bg-emerald-50 px-1.5 text-[11px] text-emerald-800">Slot {r.delivery_slot}</span>}
          <span className="text-[11px] text-slate-400">{r.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")}</span>
        </div>
      </Link>
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-500">
        <span className="truncate">SC {r.consultant ?? "—"}</span>
        {r.rm ? <span className="truncate">RM {r.rm}</span> : canAssign ? <AssignRm r={r} reload={reload} /> : <span className="text-amber-700">No RM</span>}
      </div>
    </li>
  );
}

function AssignRm({ r, reload }: { r: Row; reload: () => void }) {
  const [opts, setOpts] = useState<{ id: string; name: string; open_bookings: number }[] | null>(null);
  if (!opts)
    return (
      <button
        type="button"
        className="font-medium text-amber-700 underline"
        onClick={async () => {
          setOpts(await rpcRows("rm_candidates", { p_outlet_id: r.outlet_id }));
        }}
      >
        Assign RM
      </button>
    );
  return (
    <select
      autoFocus
      className="max-w-36 rounded border border-slate-300 px-1 py-0.5 text-[11px]"
      defaultValue=""
      onBlur={() => setOpts(null)}
      onChange={async (e) => {
        if (!e.target.value) return;
        try {
          await rpc("rm_assign_booking", { p_booking_id: r.booking_id, p_rm_employee_id: e.target.value }, { refresh: false });
          reload();
        } catch (err) {
          alert(err instanceof Error ? err.message : String(err));
        }
      }}
    >
      <option value="">Pick…</option>
      {opts.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} ({c.open_bookings})
        </option>
      ))}
    </select>
  );
}

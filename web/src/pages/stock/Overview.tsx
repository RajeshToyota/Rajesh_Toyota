import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { ported } from "@/compat/ported";
import { Card, Chip, Loaded, Stat, Tabs, inputCls, rpcRows } from "@/ui";
import { OutletPicker } from "@/pages/ops/shared";
import { carName } from "@/pages/bookings/journey";
import { AGE_BANDS, PLACE, ageBand, plural, queueHref } from "./shared";

// Stock overview (docs/ui-briefs/07): every variant × colour with its free cars, the customers waiting
// for it and how old the free cars are. A cell opens the queue for that car. The old one-row-per-chassis
// list stays one click away.

const FreeList = ported(() => import("@/pages/staff/stock/page"));

export type Cell = {
  model_id: string;
  model: string;
  variant_id: string;
  variant: string;
  color_id: string;
  color: string;
  free: number;
  in_transit: number;
  blocked: number;
  allotted: number;
  waiting: number;
  my_waiting: number;
  age_0_30: number;
  age_31_60: number;
  age_61_90: number;
  age_90: number;
  oldest_days: number | null;
};

type Waiting = {
  booking_id: string;
  customer_name: string;
  model: string;
  variant: string;
  variant_id: string;
  color: string;
  color_id: string;
  booking_date: string;
  place: string;
  queue_position: number | null;
  queue_length: number;
  free_cars: number;
  why: string;
};

const SHOW = [
  { id: "all", name: "All" },
  { id: "short", name: "Customers waiting, no car" },
  { id: "aged", name: "Cars over 60 days" },
  { id: "mine", name: "My customers' cars" },
];

export default function StockOverview() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "list" ? "list" : "matrix";
  const [outlet, setOutlet] = useState("");
  const [model, setModel] = useState("");
  const [show, setShow] = useState("all");
  const q = useQuery(() => rpcRows<Cell>("stock_matrix", { p_outlet_id: outlet || null }), [outlet]);
  const mine = useQuery(() => rpcRows<Waiting>("my_waiting_customers", {}), []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Stock</h1>
          <p className="text-sm text-slate-500">Free cars and the customers waiting for them, by variant and colour. Open a cell to see who is next and why.</p>
        </div>
        <Tabs
          tabs={[
            { id: "matrix", label: "By variant & colour" },
            { id: "list", label: "Every car" },
          ]}
          current={view}
          onChange={(v) => setParams(v === "list" ? { view: "list" } : {}, { replace: true })}
        />
      </div>

      {view === "list" ? (
        <FreeList />
      ) : (
        <>
          {(mine.data ?? []).length > 0 && <MyWaiting rows={mine.data!} />}
          <div className="flex flex-wrap items-center gap-2">
            <OutletPicker value={outlet} onChange={setOutlet} />
            <select value={model} onChange={(e) => setModel(e.target.value)} className={inputCls}>
              <option value="">All models</option>
              {[...new Set((q.data ?? []).map((c) => c.model))].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <select value={show} onChange={(e) => setShow(e.target.value)} className={inputCls}>
              {SHOW.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Legend />
          </div>
          <Loaded q={q}>{(cells) => <Matrix cells={cells} model={model} show={show} />}</Loaded>
        </>
      )}
    </div>
  );
}

function Legend() {
  return (
    <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-slate-500">
      <span>Oldest free car:</span>
      {AGE_BANDS.map((b) => (
        <span key={b.key} className="inline-flex items-center gap-1">
          <span className={`inline-block h-3 w-3 rounded-sm border border-slate-200 ${b.cell}`} />
          {b.label}
        </span>
      ))}
    </div>
  );
}

const keep = (c: Cell, show: string) =>
  show === "short" ? c.waiting > c.free : show === "aged" ? c.age_61_90 + c.age_90 > 0 : show === "mine" ? c.my_waiting > 0 : true;

function Matrix({ cells, model, show }: { cells: Cell[]; model: string; show: string }) {
  const rows = cells.filter((c) => (!model || c.model === model) && keep(c, show));
  const total = (k: keyof Cell) => rows.reduce((s, c) => s + (Number(c[k]) || 0), 0);
  const models = useMemo(() => {
    const m = new Map<string, Cell[]>();
    for (const c of rows) m.set(c.model, [...(m.get(c.model) ?? []), c]);
    return [...m.entries()];
  }, [rows]);
  const short = rows.filter((c) => c.waiting > c.free).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Free cars" value={total("free")} note={`${total("in_transit")} in transit`} />
        <Stat label="CTDMS-blocked" value={total("blocked")} note="go through Match & Allot" />
        <Stat label="Allotted, not billed" value={total("allotted")} />
        <Stat label="Customers waiting" value={total("waiting")} />
        <Stat label="Waiting with no car" value={short} note="variant + colours" tone={short ? "amber" : undefined} />
        <Stat label="Free over 90 days" value={total("age_90")} tone={total("age_90") ? "red" : undefined} note={`${total("age_61_90")} at 61–90`} />
      </div>
      {models.length === 0 && <p className="py-10 text-center text-sm text-slate-400">Nothing matches.</p>}
      {models.map(([name, list]) => (
        <ModelBlock key={name} name={name} cells={list} />
      ))}
    </div>
  );
}

function ModelBlock({ name, cells }: { name: string; cells: Cell[] }) {
  const variants = [...new Map(cells.map((c) => [c.variant_id, c.variant])).entries()];
  const colors = [...new Map(cells.map((c) => [c.color_id, c.color])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const at = new Map(cells.map((c) => [`${c.variant_id}|${c.color_id}`, c]));
  const free = cells.reduce((s, c) => s + c.free, 0);
  const waiting = cells.reduce((s, c) => s + c.waiting, 0);
  return (
    <Card title={name} aside={<span className="text-xs text-slate-500">{plural(free, "free car")} · {plural(waiting, "customer")} waiting</span>}>
      {/* Phones: one line per variant + colour. */}
      <ul className="divide-y divide-slate-100 sm:hidden">
        {cells.map((c) => (
          <li key={`${c.variant_id}|${c.color_id}`}>
            <Link to={queueHref(c.variant_id, c.color_id)} className={`flex items-center justify-between gap-3 px-3 py-2 ${ageBand(c.oldest_days).cell}`}>
              <span className="min-w-0">
                <span className="block truncate text-sm text-slate-900">{c.variant}</span>
                <span className="block truncate text-xs text-slate-500">{c.color}</span>
              </span>
              <CellNumbers c={c} />
            </Link>
          </li>
        ))}
      </ul>
      {/* Wider screens: variants down, colours across. */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="min-w-full table-fixed text-sm">
          <thead>
            <tr className="bg-slate-50 text-left text-xs text-slate-500">
              <th className="sticky left-0 w-52 bg-slate-50 px-3 py-2 font-medium">Variant</th>
              {colors.map(([id, color]) => (
                <th key={id} className="min-w-[7.5rem] px-2 py-2 font-medium">
                  {color}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {variants.map(([vid, variant]) => (
              <tr key={vid}>
                <td className="sticky left-0 bg-white px-3 py-2 text-slate-900">{variant}</td>
                {colors.map(([cid]) => {
                  const c = at.get(`${vid}|${cid}`);
                  return (
                    <td key={cid} className="p-1">
                      {c ? (
                        <Link
                          to={queueHref(c.variant_id, c.color_id)}
                          title={`${c.variant} · ${c.color}`}
                          className={`block rounded-md border px-2 py-1.5 hover:border-slate-400 ${ageBand(c.oldest_days).cell} ${c.my_waiting ? "border-blue-300" : "border-slate-200"}`}
                        >
                          <CellNumbers c={c} />
                        </Link>
                      ) : (
                        <span className="block px-2 text-slate-300">·</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function CellNumbers({ c }: { c: Cell }) {
  const short = c.waiting > c.free;
  return (
    <span className="flex flex-col items-end gap-0.5 text-right sm:items-start sm:text-left">
      <span className="text-base font-semibold leading-none text-slate-900">
        {c.free}
        <span className="ml-1 text-xs font-normal text-slate-500">free</span>
        {c.in_transit > 0 && <span className="ml-1 text-xs font-normal text-blue-700">({c.in_transit} transit)</span>}
      </span>
      <span className="text-xs leading-tight">
        {c.waiting > 0 && <span className={short ? "font-medium text-red-700" : "text-slate-600"}>{c.waiting} waiting</span>}
        {c.waiting > 0 && c.allotted > 0 && <span className="text-slate-400"> · </span>}
        {c.allotted > 0 && <span className="text-slate-500">{c.allotted} allotted</span>}
      </span>
      {(c.oldest_days != null && c.oldest_days > 60) || c.my_waiting > 0 || c.blocked > 0 ? (
        <span className="flex flex-wrap gap-1 text-[11px] leading-tight">
          {c.oldest_days != null && c.oldest_days > 60 && <span className="text-red-700">oldest {c.oldest_days}d</span>}
          {c.blocked > 0 && <span className="text-amber-700">{c.blocked} blocked</span>}
          {c.my_waiting > 0 && <span className="text-blue-700">{c.my_waiting} mine</span>}
        </span>
      ) : null}
    </span>
  );
}

function MyWaiting({ rows }: { rows: Waiting[] }) {
  return (
    <Card title="My customers waiting for a car" note="Where each one stands, and why — in words you can tell the customer.">
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => (
          <li key={r.booking_id} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0">
              <Link to={`/bookings/${r.booking_id}`} className="text-sm font-medium text-slate-900 hover:underline">
                {r.customer_name}
              </Link>
              <p className="text-xs text-slate-500">
                {carName(r.model, r.variant)} · {r.color}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">{r.why}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Chip tone={PLACE[r.place]?.tone}>{PLACE[r.place]?.label ?? r.place}</Chip>
              {r.queue_position != null && (
                <span className="text-sm font-semibold text-slate-900">
                  #{r.queue_position}
                  <span className="text-xs font-normal text-slate-500"> of {r.queue_length}</span>
                </span>
              )}
              <Link to={queueHref(r.variant_id, r.color_id)} className="text-xs text-sky-700 hover:underline">
                queue →
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

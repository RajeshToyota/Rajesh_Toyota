import { Children, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { inputCls, rpcRows, todayIst } from "@/ui";
import { useOutlets } from "@/pages/ops/shared";

// The shared report template (docs/ui-briefs/14): one filter bar whose choice lives in the URL, summary
// tiles that compare with the period before, one main chart, a drill-down table with export, and
// saved views. Every number comes from functions that run as the signed-in user, so a consultant
// sees their own, a team lead their team, an outlet head their branch and a business head all.

// ---- Period --------------------------------------------------------------------------------------

export const PRESETS = [
  { id: "month", name: "This month" },
  { id: "last_month", name: "Last month" },
  { id: "30d", name: "Last 30 days" },
  { id: "90d", name: "Last 90 days" },
  { id: "fy", name: "This financial year" },
  { id: "custom", name: "Custom dates" },
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) =>
  iso(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
export const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  ) + 1;

export function resolvePeriod(
  preset: string,
  cFrom?: string | null,
  cTo?: string | null,
) {
  const today = todayIst();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  let from = iso(new Date(Date.UTC(y, m - 1, 1)));
  let to = today;
  let prevFrom: string;
  let prevTo: string;
  if (preset === "last_month") {
    from = iso(new Date(Date.UTC(y, m - 2, 1)));
    to = iso(new Date(Date.UTC(y, m - 1, 0)));
  } else if (preset === "30d") from = addDays(today, -29);
  else if (preset === "90d") from = addDays(today, -89);
  else if (preset === "fy")
    from = iso(new Date(Date.UTC(m >= 4 ? y : y - 1, 3, 1)));
  else if (preset === "custom") {
    from = cFrom || from;
    to = cTo || to;
    if (from > to) [from, to] = [to, from];
  }
  if (preset === "month" || preset === "last_month") {
    // The same days of the month before, so "this month so far" compares fairly.
    const [fy, fm] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
    prevFrom = iso(new Date(Date.UTC(fy, fm - 2, 1)));
    const lastOfPrev = iso(new Date(Date.UTC(fy, fm - 1, 0)));
    const candidate = iso(new Date(Date.UTC(fy, fm - 2, Number(to.slice(8)))));
    prevTo =
      candidate > lastOfPrev || candidate.slice(5, 7) !== prevFrom.slice(5, 7)
        ? lastOfPrev
        : candidate;
  } else {
    const n = daysBetween(from, to);
    prevTo = addDays(from, -1);
    prevFrom = addDays(prevTo, -(n - 1));
  }
  return { from, to, prevFrom, prevTo };
}

export const fmtDay = (s: string) =>
  new Date(`${s}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
export const fmtRange = (a: string, b: string) =>
  `${fmtDay(a)} – ${fmtDay(b)} ${b.slice(0, 4)}`;

// The filters every report reads. Kept in the URL so a link, a refresh or a saved view reopens the same report.
export function useFilters() {
  const [params, setParams] = useSearchParams();
  const preset = params.get("period") ?? "month";
  const period = resolvePeriod(preset, params.get("from"), params.get("to"));
  const get = (k: string) => params.get(k) ?? "";
  const set = (patch: Record<string, string>) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        for (const [k, v] of Object.entries(patch))
          v ? n.set(k, v) : n.delete(k);
        return n;
      },
      { replace: true },
    );
  return {
    preset,
    ...period,
    outlet: get("outlet"),
    team: get("team"),
    person: get("person"),
    model: get("model"),
    get,
    set,
    query: params.toString(),
  };
}
export type Filters = ReturnType<typeof useFilters>;

// ---- People (for the team / consultant filters and names in tables) -------------------------------

export type Person = {
  id: string;
  name: string;
  outlet_id: string | null;
  reports_to_employee_id: string | null;
  is_active: boolean;
  roles: { name: string } | null;
};

export function usePeople() {
  return useQuery(
    async () =>
      must(
        await supabase
          .from("employees")
          .select(
            "id, name, outlet_id, reports_to_employee_id, is_active, roles(name)",
          )
          .order("name"),
      ) as unknown as Person[],
    [],
  );
}

// Team leads = anyone someone reports to. A person's team is the lead's direct reports.
export function teamOf(people: Person[]) {
  const lead = new Map<string, string>();
  for (const p of people)
    if (p.reports_to_employee_id) lead.set(p.id, p.reports_to_employee_id);
  const leads = [...new Set(lead.values())]
    .map((id) => people.find((p) => p.id === id))
    .filter(Boolean) as Person[];
  return { lead, leads: leads.sort((a, b) => a.name.localeCompare(b.name)) };
}

// ---- Sales rows ---------------------------------------------------------------------------------

export type SalesRow = {
  day: string;
  outlet_id: string;
  employee_id: string | null;
  model: string;
  source: string;
  enquiries: number;
  test_drives: number;
  quotes: number;
  bookings: number;
  billed: number;
  delivered: number;
  cancelled: number;
  lost: number;
};
export const METRICS = [
  "enquiries",
  "test_drives",
  "quotes",
  "bookings",
  "billed",
  "delivered",
  "cancelled",
  "lost",
] as const;
export type Metric = (typeof METRICS)[number];
export const METRIC_LABEL: Record<Metric, string> = {
  enquiries: "Enquiries",
  test_drives: "Test drives",
  quotes: "Quotes",
  bookings: "Bookings",
  billed: "Retail (billed)",
  delivered: "Delivered",
  cancelled: "Cancelled",
  lost: "Lost",
};

export const loadSales = (from: string, to: string, outlet: string) =>
  rpcRows<SalesRow>("sales_insights", {
    p_from: from,
    p_to: to,
    p_outlet_id: outlet || null,
  });

export function sum<T>(rows: T[], f: (r: T) => number) {
  let t = 0;
  for (const r of rows) t += f(r) || 0;
  return t;
}
export function totals(rows: SalesRow[]) {
  const t = Object.fromEntries(METRICS.map((m) => [m, 0])) as Record<
    Metric,
    number
  >;
  for (const r of rows) for (const m of METRICS) t[m] += r[m];
  return t;
}
export const pct = (a: number, b: number) =>
  b > 0 ? `${Math.round((a / b) * 100)}%` : "—";
export const inrShort = (n: number) =>
  n >= 1e7
    ? `₹${(n / 1e7).toFixed(2)} Cr`
    : n >= 1e5
      ? `₹${(n / 1e5).toFixed(1)} L`
      : `₹${Math.round(n).toLocaleString("en-IN")}`;

// ---- Filter bar with saved views ------------------------------------------------------------------

export function FilterBar({
  f,
  show = [],
  people,
  models,
  children,
  period = true,
}: {
  f: Filters;
  show?: ("team" | "person" | "model")[];
  people?: Person[];
  models?: string[];
  children?: ReactNode;
  period?: boolean;
}) {
  const outlets = useOutlets();
  const { leads } = useMemo(() => teamOf(people ?? []), [people]);
  const sel = `${inputCls} py-1.5`;
  const scoped = (people ?? []).filter(
    (p) =>
      (!f.outlet || p.outlet_id === f.outlet) &&
      (!f.team || p.reports_to_employee_id === f.team || p.id === f.team),
  );
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {period && (
        <select
          value={f.preset}
          onChange={(e) =>
            f.set({ period: e.target.value === "month" ? "" : e.target.value })
          }
          className={sel}
          aria-label="Period"
        >
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      {period && f.preset === "custom" && (
        <>
          <input
            type="date"
            value={f.from}
            onChange={(e) => f.set({ from: e.target.value })}
            className={sel}
            aria-label="From"
          />
          <input
            type="date"
            value={f.to}
            onChange={(e) => f.set({ to: e.target.value })}
            className={sel}
            aria-label="To"
          />
        </>
      )}
      <select
        value={f.outlet}
        onChange={(e) =>
          f.set({ outlet: e.target.value, team: "", person: "" })
        }
        className={sel}
        aria-label="Branch"
      >
        <option value="">All my branches</option>
        {(outlets.data ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      {show.includes("team") && leads.length > 0 && (
        <select
          value={f.team}
          onChange={(e) => f.set({ team: e.target.value, person: "" })}
          className={sel}
          aria-label="Team"
        >
          <option value="">All teams</option>
          {leads
            .filter((l) => !f.outlet || l.outlet_id === f.outlet)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}'s team
              </option>
            ))}
        </select>
      )}
      {show.includes("person") && (
        <select
          value={f.person}
          onChange={(e) => f.set({ person: e.target.value })}
          className={sel}
          aria-label="Consultant"
        >
          <option value="">Everyone</option>
          {scoped
            .filter((p) => p.is_active || p.id === f.person)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      )}
      {show.includes("model") && (
        <select
          value={f.model}
          onChange={(e) => f.set({ model: e.target.value })}
          className={sel}
          aria-label="Model"
        >
          <option value="">All models</option>
          {(models ?? []).map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      )}
      {children}
      {period && (
        <span className="text-xs text-slate-500">
          {fmtRange(f.from, f.to)} · compared with{" "}
          {fmtRange(f.prevFrom, f.prevTo)}
        </span>
      )}
      <SavedViews f={f} />
    </div>
  );
}

type View = { name: string; query: string };

function SavedViews({ f }: { f: Filters }) {
  const key = `insights.views.${location.pathname}`;
  const [views, setViews] = useState<View[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "[]") as View[];
    } catch {
      return [];
    }
  });
  const [open, setOpen] = useState(false);
  const save = (v: View[]) => {
    setViews(v);
    localStorage.setItem(key, JSON.stringify(v));
  };
  const [, setParams] = useSearchParams();
  return (
    <div className="relative ml-auto">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
      >
        Saved views{views.length > 0 && ` (${views.length})`} ▾
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-64 rounded-md border border-slate-200 bg-white p-2 text-sm shadow-lg">
          {views.length === 0 && (
            <p className="px-2 py-1 text-xs text-slate-500">
              No saved views yet. Set the filters, then save them here.
            </p>
          )}
          {views.map((v) => (
            <div
              key={v.name}
              className="flex items-center gap-1 rounded hover:bg-slate-50"
            >
              <button
                type="button"
                className="flex-1 px-2 py-1 text-left text-slate-800"
                onClick={() => {
                  setParams(new URLSearchParams(v.query), { replace: true });
                  setOpen(false);
                }}
              >
                {v.name}
              </button>
              <button
                type="button"
                aria-label={`Delete ${v.name}`}
                className="px-2 text-slate-400 hover:text-red-600"
                onClick={() => save(views.filter((x) => x.name !== v.name))}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="mt-1 w-full rounded-md bg-slate-900 px-2 py-1.5 text-white"
            onClick={() => {
              const name = prompt("Name this view", "My view")?.trim();
              if (name)
                save([
                  ...views.filter((x) => x.name !== name),
                  { name, query: f.query },
                ]);
            }}
          >
            Save current filters
          </button>
        </div>
      )}
    </div>
  );
}

// ---- Tiles ----------------------------------------------------------------------------------------

// A KPI with its change against the previous period. `lowerIsBetter` flips the colour (lost, cancelled, ageing).
export function Tile({
  label,
  value,
  prev,
  display,
  note,
  to,
  lowerIsBetter,
}: {
  label: string;
  value: number | null;
  prev?: number | null;
  display?: string;
  note?: ReactNode;
  to?: string;
  lowerIsBetter?: boolean;
}) {
  let delta: ReactNode = null;
  if (value != null && prev != null) {
    if (prev === 0 && value === 0)
      delta = <span className="text-slate-400">no change</span>;
    else if (prev === 0)
      delta = <span className="text-slate-500">new this period</span>;
    else {
      const ch = Math.round(((value - prev) / prev) * 100);
      const good = lowerIsBetter ? ch < 0 : ch > 0;
      delta =
        ch === 0 ? (
          <span className="text-slate-400">same as before</span>
        ) : (
          <span className={good ? "text-emerald-700" : "text-red-700"}>
            {ch > 0 ? "▲" : "▼"} {Math.abs(ch)}%{" "}
            <span className="text-slate-400">
              vs {prevLabel(prev, display)}
            </span>
          </span>
        );
    }
  }
  const body = (
    <>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 whitespace-nowrap text-2xl font-semibold tabular-nums text-slate-900">
        {display ?? (value == null ? "—" : value.toLocaleString("en-IN"))}
      </div>
      <div className="mt-1 text-xs">{delta}</div>
      {note && <div className="mt-0.5 text-xs text-slate-500">{note}</div>}
    </>
  );
  const cls = "block rounded-lg border border-slate-200 bg-white p-3";
  return to ? (
    <Link to={to} className={`${cls} hover:border-slate-400`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
const prevLabel = (prev: number, display?: string) =>
  display?.startsWith("₹")
    ? inrShort(prev)
    : display?.endsWith("%")
      ? `${prev}%`
      : prev.toLocaleString("en-IN");

const XL_COLS: Record<number, string> = {
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
  6: "lg:grid-cols-3 xl:grid-cols-6",
  7: "lg:grid-cols-4 xl:grid-cols-7",
  8: "lg:grid-cols-4 xl:grid-cols-8",
};
export function Tiles({ children }: { children: ReactNode }) {
  const n = Children.toArray(children).filter(Boolean).length;
  return (
    <div
      className={`mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 ${XL_COLS[n] ?? "lg:grid-cols-4"}`}
    >
      {children}
    </div>
  );
}

// ---- Charts (one hue; hover shows the number; the table under each chart is its data view) ---------

export const BAR = "#2563eb"; // blue-600
const BAR_SOFT = "#bfdbfe"; // blue-200

// Horizontal bars: a funnel, a breakdown, a ranking. Values are written at the bar end.
export function BarList({
  rows,
  format = (n) => n.toLocaleString("en-IN"),
  empty = "Nothing in this period.",
}: {
  rows: { label: string; value: number; note?: string; to?: string }[];
  format?: (n: number) => string;
  empty?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0)
    return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => {
        const inner = (
          <>
            <span
              className="w-36 shrink-0 truncate text-sm text-slate-700"
              title={r.label}
            >
              {r.label}
            </span>
            <span className="relative h-5 flex-1">
              <span
                className="absolute inset-y-0 left-0 rounded-r-[4px] transition-opacity group-hover:opacity-80"
                style={{
                  width: `${Math.max(0.5, (r.value / max) * 100)}%`,
                  background: BAR,
                }}
              />
            </span>
            <span className="w-28 shrink-0 text-right text-sm tabular-nums text-slate-900">
              {format(r.value)}
              {r.note && (
                <span className="ml-1 text-xs text-slate-500">{r.note}</span>
              )}
            </span>
          </>
        );
        return (
          <li
            key={r.label}
            title={`${r.label}: ${format(r.value)}${r.note ? ` (${r.note})` : ""}`}
          >
            {r.to ? (
              <Link
                to={r.to}
                className="group flex items-center gap-3 rounded px-1 hover:bg-slate-50"
              >
                {inner}
              </Link>
            ) : (
              <div className="group flex items-center gap-3 px-1">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Columns over time. Buckets by day for up to 31 days, by week up to 120, else by month.
export function bucketOf(from: string, to: string) {
  const n = daysBetween(from, to);
  return n <= 31 ? "day" : n <= 120 ? "week" : "month";
}
export function bucketKey(day: string, b: string) {
  if (b === "day") return day;
  if (b === "month") return day.slice(0, 7) + "-01";
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return iso(new Date(d.getTime() - dow * 86_400_000));
}
export function buckets(from: string, to: string) {
  const b = bucketOf(from, to);
  const keys: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = bucketKey(d, b);
    if (keys[keys.length - 1] !== k) keys.push(k);
  }
  return { b, keys };
}
const bucketLabel = (k: string, b: string) =>
  b === "month"
    ? new Date(`${k}T00:00:00`).toLocaleDateString("en-IN", {
        month: "short",
        year: "2-digit",
      })
    : b === "week"
      ? `wk of ${fmtDay(k)}`
      : fmtDay(k);

export function Trend({
  points,
  b,
  label,
}: {
  points: { key: string; value: number }[];
  b: string;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 180;
  const pad = { l: 34, r: 8, t: 10, b: 24 };
  const max = Math.max(1, ...points.map((p) => p.value));
  const nice = niceMax(max);
  const bw = (W - pad.l - pad.r) / Math.max(1, points.length);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / nice);
  const every = Math.ceil(points.length / 8);
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={`${label} over time`}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(nice * t)}
              y2={y(nice * t)}
              stroke="#e2e8f0"
              strokeWidth={1}
            />
            <text
              x={pad.l - 6}
              y={y(nice * t) + 4}
              textAnchor="end"
              fontSize={10}
              fill="#64748b"
            >
              {Math.round(nice * t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = pad.l + i * bw;
          const h = H - pad.b - y(p.value);
          const w = Math.max(2, bw - 2);
          return (
            <g key={p.key} onMouseEnter={() => setHover(i)}>
              <rect
                x={x}
                y={pad.t}
                width={bw}
                height={H - pad.t - pad.b}
                fill="transparent"
              />
              {p.value > 0 && (
                <path
                  d={roundTop(x + 1, y(p.value), w, h)}
                  fill={hover === null || hover === i ? BAR : BAR_SOFT}
                />
              )}
              {i % every === 0 && (
                <text
                  x={x + bw / 2}
                  y={H - 8}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#64748b"
                >
                  {bucketLabel(p.key, b).replace("wk of ", "")}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && points[hover] && (
        <div
          className="pointer-events-none absolute top-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs shadow"
          style={{
            left: `${((pad.l + (hover + 0.5) * bw) / W) * 100}%`,
            transform: "translateX(-50%)",
          }}
        >
          <div className="text-slate-500">
            {bucketLabel(points[hover].key, b)}
          </div>
          <div className="font-medium text-slate-900">
            {points[hover].value.toLocaleString("en-IN")} {label.toLowerCase()}
          </div>
        </div>
      )}
    </div>
  );
}
function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
function roundTop(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// ---- Drill-down table with export ---------------------------------------------------------------

export type Col<T> = {
  key: string;
  label: string;
  value: (r: T) => number | string | null;
  right?: boolean;
  render?: (r: T) => ReactNode;
  total?: number | string;
};

export function DrillTable<T>({
  cols,
  rows,
  rowKey,
  onRow,
  exportName,
  sortBy,
  empty = "Nothing in this period.",
}: {
  cols: Col<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  onRow?: (r: T) => void;
  exportName: string;
  sortBy?: string;
  empty?: string;
}) {
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({
    key: sortBy ?? cols[1]?.key ?? cols[0].key,
    desc: true,
  });
  const col = cols.find((c) => c.key === sort.key) ?? cols[0];
  const sorted = [...rows].sort((a, b) => {
    const x = col.value(a);
    const y = col.value(b);
    const c =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x ?? "").localeCompare(String(y ?? ""));
    return sort.desc ? -c : c;
  });
  const hasTotal = cols.some((c) => c.total !== undefined);
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              exportName,
              cols.map((c) => c.label),
              [
                ...sorted.map((r) => cols.map((c) => c.value(r))),
                ...(hasTotal
                  ? [cols.map((c, i) => (i === 0 ? "Total" : (c.total ?? "")))]
                  : []),
              ],
            )
          }
          className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700 hover:bg-slate-50"
        >
          ⬇ Export to Excel
        </button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              {cols.map((c) => (
                <th
                  key={c.key}
                  className={`whitespace-nowrap px-3 py-2 ${c.right ? "text-right" : "text-left"}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort({
                        key: c.key,
                        desc: sort.key === c.key ? !sort.desc : true,
                      })
                    }
                    className="uppercase hover:text-slate-900"
                  >
                    {c.label}
                    {sort.key === c.key && (sort.desc ? " ↓" : " ↑")}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sorted.length === 0 && (
              <tr>
                <td
                  colSpan={cols.length}
                  className="px-3 py-6 text-center text-slate-500"
                >
                  {empty}
                </td>
              </tr>
            )}
            {sorted.map((r) => (
              <tr
                key={rowKey(r)}
                onClick={onRow ? () => onRow(r) : undefined}
                className={onRow ? "cursor-pointer hover:bg-blue-50" : ""}
              >
                {cols.map((c) => (
                  <td
                    key={c.key}
                    className={`px-3 py-2 ${c.right ? "text-right tabular-nums" : ""} ${c === cols[0] ? "whitespace-nowrap font-medium text-slate-900" : ""}`}
                  >
                    {c.render ? c.render(r) : (c.value(r) ?? "—")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {hasTotal && sorted.length > 0 && (
            <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
              <tr>
                {cols.map((c, i) => (
                  <td
                    key={c.key}
                    className={`px-3 py-2 ${c.right ? "text-right tabular-nums" : ""}`}
                  >
                    {i === 0 ? "Total" : (c.total ?? "")}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

// A CSV with a byte-order mark opens straight in Excel with the ₹ and names intact.
export function downloadCsv(
  name: string,
  head: string[],
  rows: (string | number | null)[][],
) {
  const esc = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv =
    "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = `${name} ${todayIst()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// A white panel with a title row, used for the main chart and side panels.
export function Panel({
  title,
  note,
  aside,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {note && <p className="text-xs text-slate-500">{note}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`rounded px-2.5 py-1 ${value === o.id ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function groupBy<T>(rows: T[], f: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = f(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export function useOutletNames() {
  const o = useOutlets();
  return useMemo(
    () => new Map((o.data ?? []).map((x) => [x.id, x.name])),
    [o.data],
  );
}

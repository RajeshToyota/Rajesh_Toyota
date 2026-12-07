import React, { Fragment, useMemo, useRef, useState } from "react";
import * as XLSX from "@/lib/xlsx-write";
import { useRightGate } from "@/lib/rbac";
import { supabase } from "@/lib/supabase/client";
import RtoLostSalesJourney from "./RtoLostSalesJourney";
import {
  BOOKING_FLAGS,
  CHANNELS,
  CHANNEL_BY_KEY,
  MONTHS,
  OUTCOMES,
  OUTCOME_BY_KEY,
  bookingStatusLabel,
  cleanName,
  customerExportRow,
  fmtAvgDays,
  groupByModel,
  groupBySalesperson,
  groupCompetitors,
  pct,
  summaryExportRow,
  totals,
  visibleRows,
  withEnquiries,
} from "./rtoLostSalesData";

// RTO Lost Sales (RTO-first) — ported from Techwheels (src/pages/admin/RtoLostSalesPage.jsx).
// For the selected RTO registration period, lists vehicles sold by other
// dealers / brands whose owner had touched us before buying: CTDMS enquiry,
// CRM enquiry, walk-in, test drive, quote, website, or a booking (live / hold /
// cancelled). Rajesh Toyota's own registrations are never shown. The heavy
// match runs on the server (migration 20261209000001_rto_lost_sales.sql), one
// registration year (or month) at a time; the vehicle list is paged on the server.
// RTO data: the monthly RTO dumps uploaded on Reporting → Lost to Competition.

const PAGE_SIZE = 50;
const EXPORT_BATCH = 1000; // PostgREST max_rows
const EXPORT_MAX_ROWS = 25000;

const TONE = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  red: "border-red-200 bg-red-50 text-red-800",
  sky: "border-sky-200 bg-sky-50 text-sky-800",
  violet: "border-violet-200 bg-violet-50 text-violet-800",
  slate: "border-slate-200 bg-slate-50 text-slate-700",
};

const CHANNEL_TONE = {
  ctdms: "bg-indigo-100 text-indigo-800",
  enquiry: "bg-slate-100 text-slate-700",
  walkin: "bg-sky-100 text-sky-800",
  test_drive: "bg-green-100 text-green-800",
  quote: "bg-cyan-100 text-cyan-800",
  web: "bg-violet-100 text-violet-800",
  booking: "bg-amber-100 text-amber-800",
};

const BOOKING_TONE = {
  cancelled: "bg-red-100 text-red-800",
  hold: "bg-amber-100 text-amber-800",
  delivered: "bg-emerald-100 text-emerald-800",
  booked: "bg-emerald-100 text-emerald-800",
};

function yearOptions(today = new Date()) {
  const y = today.getFullYear();
  return [y, y - 1, y - 2, y - 3];
}

function fmtDate(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString("en-IN");
}

function KpiTile({ label, value, sub, tone, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border p-3 text-left shadow-sm transition hover:shadow ${TONE[tone] || TONE.slate}`}
    >
      <div className="text-xs font-medium uppercase tracking-wide opacity-80">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtNum(value)}</div>
      {sub ? <div className="mt-0.5 text-xs opacity-80">{sub}</div> : null}
    </button>
  );
}

function ChannelChip({ channel, count }) {
  const c = CHANNEL_BY_KEY[channel];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${CHANNEL_TONE[channel] || "bg-slate-100 text-slate-700"}`}>
      {c?.label || channel}
      {count > 1 ? <span className="opacity-70">×{count}</span> : null}
    </span>
  );
}

function CountCell({ value, onClick, strong, tone = "text-sky-700" }) {
  const n = Number(value || 0);
  if (!n) return <td className="px-2.5 py-2 text-right text-slate-300">0</td>;
  return (
    <td className="px-2.5 py-2 text-right">
      <button
        type="button"
        onClick={onClick}
        className={`tabular-nums hover:underline ${strong ? "font-semibold text-slate-900" : tone}`}
        title="Show vehicles"
      >
        {fmtNum(n)}
      </button>
    </td>
  );
}

// Summary columns and the drill-down filter each one opens.
const COLUMNS = [
  { key: "vehicles", label: "Vehicles lost", drill: {}, strong: true },
  { key: "lost_toyota", label: "Other Toyota dealer", drill: { outcomes: ["lost_toyota"] }, tone: "text-amber-700" },
  { key: "lost_brand", label: "Other brand", drill: { outcomes: ["lost_brand"] }, tone: "text-red-700" },
  ...CHANNELS.map((c) => ({ key: c.countKey, label: c.label, drill: { channels: [c.key] }, group: "channel" })),
  ...BOOKING_FLAGS.map((f) => ({
    key: f.countKey,
    label: f.label,
    drill: { bookingFlags: [f.key] },
    tone: f.key === "live" ? "text-emerald-700 font-medium" : f.key === "hold" ? "text-amber-700" : "text-red-700",
  })),
];

// Enquiries / sold are counted per customer, not per lost vehicle, so they
// are plain numbers (no drill-down into the lost-vehicle list).
function EnquiryCells({ r, muted }) {
  const enq = Number(r.enquiries || 0);
  const sold = Number(r.sold || 0);
  const base = muted ? "py-1.5" : "py-2";
  return (
    <>
      <td className={`border-l border-slate-200 px-2.5 ${base} text-right tabular-nums ${enq ? (muted ? "text-slate-600" : "font-medium text-slate-800") : "text-slate-300"}`}>
        {fmtNum(enq)}
      </td>
      <td className={`px-2.5 ${base} text-right tabular-nums`}>
        {sold ? (
          <>
            <span className={muted ? "text-emerald-700" : "font-medium text-emerald-700"}>{fmtNum(sold)}</span>
            <span className="ml-1 text-xs text-slate-400">{pct(sold, enq)}</span>
          </>
        ) : (
          <span className="text-slate-300">0</span>
        )}
      </td>
    </>
  );
}

function SummaryTable({ groups, labelHeader, onDrill, groupFilter, childFilter, periodText }) {
  const [expanded, setExpanded] = useState(() => new Set());

  function toggle(key) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  if (!groups.length) {
    return <div className="p-6 text-center text-sm text-slate-500">No lost vehicles in this period.</div>;
  }

  const cells = (r, filter) =>
    COLUMNS.map((c) => (
      <CountCell key={c.key} value={r[c.key]} strong={c.strong} tone={c.tone} onClick={() => onDrill({ ...filter, ...c.drill })} />
    ));

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <th rowSpan={2} className="whitespace-nowrap px-3 py-2 text-left align-bottom font-medium text-slate-600">{labelHeader}</th>
            <th
              rowSpan={2}
              className="whitespace-nowrap px-2.5 py-2 text-right align-bottom font-medium text-slate-600"
              title="Average days from first contact with you to registration elsewhere"
            >
              Avg days
              <br />
              <span className="text-xs font-normal text-slate-400">to buy</span>
            </th>
            <th
              colSpan={2}
              className="border-l border-slate-200 px-2.5 pt-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-500"
              title="Customers who reached you in this period (CRM enquiry, walk-in, test drive, quote, website, booking; CTDMS enquiries from the uploaded dump have no date and count in every period), and how many of them booked with you (not cancelled / on hold)"
            >
              Your enquiries · {periodText}
            </th>
            <th colSpan={3} className="border-l border-slate-200 px-2.5 pt-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">Lost to</th>
            <th colSpan={CHANNELS.length} className="border-l border-slate-200 px-2.5 pt-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">How they reached you</th>
            <th colSpan={BOOKING_FLAGS.length} className="border-l border-slate-200 px-2.5 pt-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">Booking with you</th>
          </tr>
          <tr>
            <th className="whitespace-nowrap border-l border-slate-200 px-2.5 pb-2 pt-1 text-right font-medium text-slate-600">Enquiries</th>
            <th className="whitespace-nowrap px-2.5 pb-2 pt-1 text-right font-medium text-slate-600">Sold</th>
            {COLUMNS.map((c, i) => (
              <th
                key={c.key}
                className={`whitespace-nowrap px-2.5 pb-2 pt-1 text-right font-medium text-slate-600 ${i === 0 || i === 3 || i === 3 + CHANNELS.length ? "border-l border-slate-200" : ""}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {groups.map((g) => {
            const open = expanded.has(g.key);
            return (
              <Fragment key={g.key}>
                <tr className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-2">
                    <button type="button" onClick={() => toggle(g.key)} className="flex items-center gap-2 font-medium text-slate-900">
                      <span className="inline-block w-3 text-slate-400">{open ? "▾" : "▸"}</span>
                      {g.label}
                    </button>
                  </td>
                  <td className="px-2.5 py-2 text-right tabular-nums font-medium text-slate-800">{fmtAvgDays(g)}</td>
                  <EnquiryCells r={g} />
                  {cells(g, groupFilter(g))}
                </tr>
                {open &&
                  g.children.map((c) => (
                    <tr key={c.key} className="bg-slate-50/60">
                      <td className="whitespace-nowrap py-1.5 pl-10 pr-3 text-slate-600">{c.label}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums text-slate-600">{fmtAvgDays(c)}</td>
                      <EnquiryCells r={c} muted />
                      {cells(c, childFilter(g, c))}
                    </tr>
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RankList({ title, rows, total, tone }) {
  const max = rows[0]?.count || 1;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        <span className="text-xs text-slate-500">{fmtNum(total)} vehicles</span>
      </div>
      {!rows.length ? (
        <div className="py-4 text-center text-sm text-slate-500">None.</div>
      ) : (
        <ul className="space-y-1.5">
          {rows.slice(0, 15).map((r) => (
            <li key={r.name} className="text-sm">
              <div className="flex justify-between gap-3">
                <span className="truncate text-slate-700" title={r.name}>{r.name}</span>
                <span className="tabular-nums font-medium text-slate-900">{fmtNum(r.count)}</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded bg-slate-100">
                <div className={`h-1.5 rounded ${tone}`} style={{ width: `${Math.max(4, (r.count / max) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FilterChips({ options, selected, onToggle }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = selected.includes(o.key);
        return (
          <button
            key={o.key}
            type="button"
            onClick={() => onToggle(o.key)}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium ${on ? "border-sky-300 bg-sky-50 text-sky-800" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
          >
            {on ? "✓ " : ""}{o.label}
          </button>
        );
      })}
    </div>
  );
}

export default function RtoLostSalesPage() {
  const canView = useRightGate("rpt_rto_lost_sales", "view");
  const checking = false;

  const years = useMemo(() => yearOptions(), []);
  const [year, setYear] = useState(String(years[0]));
  const [month, setMonth] = useState("");

  // Parameters of the last successful run (drill-down / export use these).
  const [run, setRun] = useState(null);
  const [summary, setSummary] = useState([]);
  const [competitors, setCompetitors] = useState([]);
  const [enquiryRows, setEnquiryRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("salesperson");

  // Drill-down
  const [drill, setDrill] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [rows, setRows] = useState([]);
  const [rowTotal, setRowTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [exporting, setExporting] = useState("");
  const [journeyFor, setJourneyFor] = useState(null);
  const drillRef = useRef(null);

  const visible = useMemo(
    () => withEnquiries(visibleRows(summary), enquiryRows),
    [summary, enquiryRows, run]
  );
  const spGroups = useMemo(() => groupBySalesperson(visible), [visible]);
  const modelGroups = useMemo(() => groupByModel(visible), [visible]);
  const grand = useMemo(() => totals(visible), [visible]);
  const comp = useMemo(() => groupCompetitors(competitors), [competitors]);

  const salespersonOptions = useMemo(
    () => spGroups.map((g) => ({ id: g.salesperson_id, name: g.label })).sort((a, b) => a.name.localeCompare(b.name)),
    [spGroups]
  );
  const modelOptions = useMemo(() => modelGroups.map((g) => g.model).sort(), [modelGroups]);

  function periodLabel(r = run) {
    if (!r) return "";
    return r.month ? `${MONTHS[Number(r.month) - 1]} ${r.year}` : `${r.year}`;
  }

  function baseParams(r = run) {
    return { p_year: Number(r.year), p_month: r.month ? Number(r.month) : null };
  }

  async function handleRun() {
    const next = { year, month };
    setLoading(true);
    setError("");
    setDrill(null);
    setRows([]);
    try {
      const [s, c, e] = await Promise.all([
        supabase.rpc("admin_rto_lost_sales_summary", baseParams(next)),
        supabase.rpc("admin_rto_lost_sales_competitors", baseParams(next)),
        supabase.rpc("admin_rto_lost_sales_enquiries", baseParams(next)),
      ]);
      if (s.error) throw s.error;
      if (c.error) throw c.error;
      if (e.error) throw e.error;
      setSummary(s.data || []);
      setCompetitors(c.data || []);
      setEnquiryRows(e.data || []);
      setRun(next);
    } catch (err) {
      setError(err?.message || "Failed to load the report.");
    } finally {
      setLoading(false);
    }
  }

  function drillParams(d, limit, offset) {
    return {
      ...baseParams(),
      p_salesperson_names: d.salespersonIds?.length ? d.salespersonIds : null,
      p_models: d.models?.length ? d.models : null,
      p_outcomes: d.outcomes?.length ? d.outcomes : null,
      p_channels: d.channels?.length ? d.channels : null,
      p_booking_flags: d.bookingFlags?.length ? d.bookingFlags : null,
      p_search: d.search?.trim() || null,
      p_limit: limit,
      p_offset: offset,
    };
  }

  async function loadRows(d, targetPage) {
    if (!run) return;
    setRowsLoading(true);
    setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc(
        "admin_rto_lost_sales_customers",
        drillParams(d, PAGE_SIZE, targetPage * PAGE_SIZE)
      );
      if (rpcError) throw rpcError;
      setRows(data || []);
      setRowTotal(data?.[0]?.total_count != null ? Number(data[0].total_count) : 0);
      setPage(targetPage);
    } catch (err) {
      setRows([]);
      setRowTotal(0);
      setError(err?.message || "Failed to load vehicles.");
    } finally {
      setRowsLoading(false);
    }
  }

  function openDrill(filter) {
    const d = { salespersonIds: [], models: [], outcomes: [], channels: [], bookingFlags: [], search: "", ...filter };
    setDrill(d);
    setSearchInput(d.search || "");
    loadRows(d, 0);
    setTimeout(() => drillRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  function updateDrill(patch) {
    const d = { ...drill, ...patch };
    setDrill(d);
    loadRows(d, 0);
  }

  function toggleIn(field, key) {
    const cur = drill[field] || [];
    updateDrill({ [field]: cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key] });
  }

  function stamp() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  function handleExportSummary() {
    if (!run) return;
    const wb = XLSX.utils.book_new();
    const sp = [];
    for (const g of spGroups) {
      sp.push(summaryExportRow(g.label, "Sales Person", g));
      for (const c of g.children) sp.push(summaryExportRow(`   ${g.label} › ${c.label}`, "Sales Person", c));
    }
    sp.push(summaryExportRow("TOTAL", "Sales Person", grand));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sp), "Sales Person wise");

    const md = [];
    for (const g of modelGroups) {
      md.push(summaryExportRow(g.label, "Model", g));
      for (const c of g.children) md.push(summaryExportRow(`   ${g.label} › ${c.label}`, "Model", c));
    }
    md.push(summaryExportRow("TOTAL", "Model", grand));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(md), "Model wise");

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        competitors.map((r) => ({
          "Lost to": OUTCOME_BY_KEY[r.outcome]?.label || r.outcome,
          Maker: r.rto_maker,
          Dealer: r.rto_dealer,
          "Model (RTO)": r.rto_model,
          Vehicles: r.vehicles,
        }))
      ),
      "Where they went"
    );
    XLSX.writeFile(wb, `rto-lost-sales_${periodLabel().replace(/\s+/g, "-")}_${stamp()}.xlsx`);
  }

  async function handleExportRows() {
    if (!run || !drill) return;
    setExporting("Preparing…");
    setError("");
    try {
      const all = [];
      for (let offset = 0; offset < EXPORT_MAX_ROWS; offset += EXPORT_BATCH) {
        setExporting(`Fetching ${fmtNum(all.length)}${rowTotal ? ` / ${fmtNum(rowTotal)}` : ""}…`);
        const { data, error: rpcError } = await supabase.rpc("admin_rto_lost_sales_customers", drillParams(drill, EXPORT_BATCH, offset));
        if (rpcError) throw rpcError;
        all.push(...(data || []));
        if (!data || data.length < EXPORT_BATCH) break;
      }
      if (!all.length) {
        setError("No vehicles to export.");
        return;
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(all.map(customerExportRow)), "Vehicles");
      XLSX.writeFile(wb, `rto-lost-sales-vehicles_${periodLabel().replace(/\s+/g, "-")}_${stamp()}.xlsx`);
      if (all.length >= EXPORT_MAX_ROWS) setError(`Export capped at ${fmtNum(EXPORT_MAX_ROWS)} rows. Narrow the filters to export the rest.`);
    } catch (err) {
      setError(err?.message || "Failed to export vehicles.");
    } finally {
      setExporting("");
    }
  }

  if (checking) return <div className="mx-auto max-w-7xl text-sm text-slate-600">Loading…</div>;

  if (!canView) {
    return (
      <div className="mx-auto max-w-7xl">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          You do not have permission to view RTO Lost Sales.
        </div>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(rowTotal / PAGE_SIZE));
  const spName = (id) => salespersonOptions.find((o) => o.id === id)?.name || "Unassigned";

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">RTO Lost Sales</h1>
        <p className="mt-1 text-sm text-slate-600">
          Vehicles registered in the selected period by <strong>other dealers or brands</strong> whose owner had reached you
          before buying — a CTDMS enquiry, CRM enquiry, showroom walk-in, test drive, quote, website lead, or a booking
          (live, on hold or cancelled). Touches count from 12 months before the registration up to 7 days after; CTDMS
          enquiries from the uploaded enquiry dump have no date and always count. Your own (Rajesh Toyota) sales are never
          shown. RTO data comes from the monthly RTO dumps uploaded on Lost to Competition.
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-4">
          <label className="text-sm text-slate-700">
            RTO registration year
            <select
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="mt-1 block w-36 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            >
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
          <label className="text-sm text-slate-700">
            Month
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="mt-1 block w-40 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            >
              <option value="">Full year</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={String(i + 1)}>{m}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleRun}
            disabled={loading}
            className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Matching RTO data…" : "Run report"}
          </button>
          {run && (
            <button
              type="button"
              onClick={handleExportSummary}
              className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
            >
              Export summary
            </button>
          )}
        </div>
        {error && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      </div>

      {!run ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
          Choose an RTO registration year (and optionally a month) and click Run report. A full year takes a few seconds.
        </div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <KpiTile label={`Vehicles lost · ${periodLabel()}`} value={grand.vehicles} sub={`sold by others · avg ${fmtAvgDays(grand).replace(" d", " days")} from first contact`} tone="slate" onClick={() => openDrill({})} />
            <KpiTile label="Other Toyota dealer" value={grand.lost_toyota} sub={pct(grand.lost_toyota, grand.vehicles)} tone="amber" onClick={() => openDrill({ outcomes: ["lost_toyota"] })} />
            <KpiTile label="Other brand" value={grand.lost_brand} sub={pct(grand.lost_brand, grand.vehicles)} tone="red" onClick={() => openDrill({ outcomes: ["lost_brand"] })} />
            <KpiTile label="Live booking with you" value={grand.live_booking} sub="still booked / on hold now" tone="emerald" onClick={() => openDrill({ bookingFlags: ["live"] })} />
            <KpiTile label="Booking on hold" value={grand.on_hold} tone="amber" onClick={() => openDrill({ bookingFlags: ["hold"] })} />
            <KpiTile label="Booking cancelled" value={grand.cancelled} tone="red" onClick={() => openDrill({ bookingFlags: ["cancelled"] })} />
          </div>

          {/* Channel strip */}
          <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <span className="self-center pr-1 text-xs font-medium uppercase tracking-wide text-slate-500">Reached you via</span>
            {CHANNELS.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => openDrill({ channels: [c.key] })}
                className={`rounded-lg px-3 py-1.5 text-sm ${CHANNEL_TONE[c.key]} hover:opacity-80`}
              >
                {c.label} <span className="font-semibold tabular-nums">{fmtNum(grand[c.countKey])}</span>
              </button>
            ))}
          </div>

          {/* Tabs */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap gap-1 border-b border-slate-200 px-3 pt-3">
              {[
                ["salesperson", "Sales person wise"],
                ["model", "Model wise"],
                ["competitors", "Where they went"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`-mb-px rounded-t-lg px-4 py-2 text-sm font-medium ${
                    tab === key ? "border border-slate-200 border-b-white bg-white text-sky-700" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
              <span className="ml-auto self-center pb-2 text-xs text-slate-500">Click ▸ to expand · click any number to see the vehicles</span>
            </div>

            {tab === "salesperson" && (
              <SummaryTable
                key={`sp-${periodLabel()}`}
                groups={spGroups}
                labelHeader="Sales person › Model enquired"
                periodText={periodLabel()}
                onDrill={openDrill}
                groupFilter={(g) => ({ salespersonIds: [g.salesperson_id] })}
                childFilter={(g, c) => ({ salespersonIds: [g.salesperson_id], models: [c.enquiry_model] })}
              />
            )}
            {tab === "model" && (
              <SummaryTable
                key={`m-${periodLabel()}`}
                groups={modelGroups}
                labelHeader="Model enquired › Sales person"
                periodText={periodLabel()}
                onDrill={openDrill}
                groupFilter={(g) => ({ models: [g.model] })}
                childFilter={(g, c) => ({ models: [g.model], salespersonIds: [c.salesperson_id] })}
              />
            )}
            {tab === "competitors" && (
              <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-3">
                <RankList title="Other Toyota dealers" rows={comp.dealers} total={grand.lost_toyota} tone="bg-amber-400" />
                <RankList title="Other brands" rows={comp.brands} total={grand.lost_brand} tone="bg-red-400" />
                <RankList title="Other-brand models they bought" rows={comp.models} total={grand.lost_brand} tone="bg-slate-400" />
              </div>
            )}
          </div>

          {/* Drill-down */}
          {drill && (
            <div ref={drillRef} className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="space-y-3 border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900">
                    Vehicles · {periodLabel()}
                    <span className="ml-2 text-sm font-normal text-slate-500">
                      {rowsLoading ? "loading…" : `${fmtNum(rowTotal)} vehicle${rowTotal === 1 ? "" : "s"}`}
                    </span>
                  </h2>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleExportRows}
                      disabled={!!exporting || !rowTotal}
                      className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                    >
                      {exporting || "Export vehicles"}
                    </button>
                    <button type="button" onClick={() => setDrill(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                      Close
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-sm text-slate-700">
                    Sales person
                    <select
                      value={drill.salespersonIds?.[0] ?? ""}
                      onChange={(e) => updateDrill({ salespersonIds: e.target.value === "" ? [] : [e.target.value] })}
                      className="mt-1 block w-52 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                    >
                      <option value="">All</option>
                      {salespersonOptions.map((o) => (
                        <option key={o.id} value={o.id}>{o.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm text-slate-700">
                    Model enquired
                    <select
                      value={drill.models?.[0] ?? ""}
                      onChange={(e) => updateDrill({ models: e.target.value ? [e.target.value] : [] })}
                      className="mt-1 block w-40 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                    >
                      <option value="">All</option>
                      {modelOptions.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <form
                    className="text-sm text-slate-700"
                    onSubmit={(e) => {
                      e.preventDefault();
                      updateDrill({ search: searchInput });
                    }}
                  >
                    Search
                    <div className="mt-1 flex gap-1">
                      <input
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Owner, phone or reg. no."
                        className="w-56 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                      />
                      <button type="submit" className="rounded-lg border border-slate-300 px-3 text-sm hover:bg-slate-50">Go</button>
                    </div>
                  </form>
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-24 text-xs text-slate-500">Lost to</span>
                    <FilterChips options={OUTCOMES} selected={drill.outcomes || []} onToggle={(k) => toggleIn("outcomes", k)} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-24 text-xs text-slate-500">Reached via</span>
                    <FilterChips options={CHANNELS} selected={drill.channels || []} onToggle={(k) => toggleIn("channels", k)} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-24 text-xs text-slate-500">Booking</span>
                    <FilterChips options={BOOKING_FLAGS} selected={drill.bookingFlags || []} onToggle={(k) => toggleIn("bookingFlags", k)} />
                  </div>
                </div>
                {(drill.salespersonIds?.length > 0 || drill.models?.length > 0) && (
                  <div className="text-xs text-slate-500">
                    Showing{drill.salespersonIds?.length ? ` ${spName(drill.salespersonIds[0])}` : ""}
                    {drill.models?.length ? ` · ${drill.models[0]}` : ""}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      {["Vehicle (RTO)", "Owner", "Bought from", "How they reached you", "Quotes", "Booking with you", "Sales person / Model"].map((h) => (
                        <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-medium text-slate-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className={`divide-y divide-slate-100 ${rowsLoading ? "opacity-50" : ""}`}>
                    {rows.map((r) => {
                      const o = OUTCOME_BY_KEY[r.outcome];
                      const counts = {
                        ctdms: r.ctdms_count, enquiry: r.enquiry_count, walkin: r.walkin_count, test_drive: r.test_drive_count,
                        quote: r.quote_count, web: r.web_count, booking: r.booking_count,
                      };
                      return (
                        <tr key={r.registration_no} className="align-top hover:bg-slate-50">
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-900">{r.registration_no}</div>
                            <div className="text-xs text-slate-600">{r.rto_model}</div>
                            <div className="text-xs text-slate-500">Reg. {fmtDate(r.registration_date)}</div>
                          </td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => setJourneyFor(r)}
                              className="text-left font-medium text-sky-700 hover:underline"
                              title="See customer journey"
                            >
                              {r.owner_name || "Customer"}
                            </button>
                            <div className="text-xs text-slate-500">{r.phone}</div>
                            <button type="button" onClick={() => setJourneyFor(r)} className="mt-0.5 text-xs text-sky-600 hover:underline">
                              View journey →
                            </button>
                          </td>
                          <td className="px-3 py-2">
                            {o && <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[o.tone]}`}>{o.label}</span>}
                            <div className="mt-0.5 text-xs text-slate-600">{r.rto_dealer || "Dealer not in RTO data"}</div>
                            <div className="text-xs text-slate-400">{r.rto_maker}</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex max-w-xs flex-wrap gap-1">
                              {(r.channels || []).map((c) => (
                                <ChannelChip key={c} channel={c} count={counts[c]} />
                              ))}
                            </div>
                            <div className="mt-1 text-xs text-slate-500">
                              {fmtDate(r.first_touch_at)}
                              {r.last_touch_at && fmtDate(r.last_touch_at) !== fmtDate(r.first_touch_at) ? ` → ${fmtDate(r.last_touch_at)}` : ""}
                            </div>
                            {r.days_to_buy != null && (
                              <div className="text-xs font-medium text-slate-700">Bought elsewhere {r.days_to_buy} day{r.days_to_buy === 1 ? "" : "s"} after first contact</div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {r.quote_count > 0 ? (
                              <>
                                <div className="text-slate-800">{r.quote_count} quote{r.quote_count > 1 ? "s" : ""}</div>
                                <div className="text-xs text-slate-500">{(r.quote_models || []).join(", ")}</div>
                              </>
                            ) : (
                              <span className="text-slate-400">No quote</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {r.live_booking_status ? (
                              <div>
                                <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${BOOKING_TONE[r.live_booking_status]}`}>
                                  Live: {bookingStatusLabel(r.live_booking_status)}
                                </span>
                                {r.live_booking_model ? <span className="ml-1 text-xs text-slate-600">{r.live_booking_model}</span> : null}
                              </div>
                            ) : null}
                            {r.booking_count > 0 ? (
                              <div className="mt-0.5 text-xs text-slate-500">
                                {r.booking_count} booking{r.booking_count > 1 ? "s" : ""}
                                {(r.booking_models || []).length ? ` · ${r.booking_models.join(", ")}` : ""}
                                {[r.has_hold && "had hold", r.has_cancelled && "cancelled", r.has_delivered && "delivered"].filter(Boolean).length
                                  ? ` · ${[r.has_hold && "had hold", r.has_cancelled && "cancelled", r.has_delivered && "delivered"].filter(Boolean).join(", ")}`
                                  : ""}
                              </div>
                            ) : !r.live_booking_status ? (
                              <span className="text-slate-400">No booking</span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2">
                            <div className="text-slate-800">{cleanName(r.salesperson_name)}</div>
                            <div className="text-xs text-slate-500">{r.enquiry_model}</div>
                          </td>
                        </tr>
                      );
                    })}
                    {!rows.length && !rowsLoading && (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-slate-500">No vehicles match these filters.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {rowTotal > PAGE_SIZE && (
                <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-2 text-sm text-slate-600">
                  <span>Page {page + 1} of {totalPages}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => loadRows(drill, page - 1)}
                      disabled={rowsLoading || page <= 0}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => loadRows(drill, page + 1)}
                      disabled={rowsLoading || page + 1 >= totalPages}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {journeyFor && <RtoLostSalesJourney vehicle={journeyFor} onClose={() => setJourneyFor(null)} />}
    </div>
  );
}

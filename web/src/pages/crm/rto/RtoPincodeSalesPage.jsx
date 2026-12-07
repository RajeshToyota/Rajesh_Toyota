import React, { useMemo, useState } from "react";
import * as XLSX from "@/lib/xlsx-write";
import { useRightGate } from "@/lib/rbac";
import { supabase } from "@/lib/supabase/client";
import MultiSelectDropdown from "./MultiSelectDropdown";

// RTO Pincode Sales: how many cars (and for what sale value) were registered
// in each pin code, which dealer sold them, and which models — for the
// chosen reg year / brand / model / amount band.
// Ported from Techwheels (src/pages/admin/RtoPincodeSalesPage.jsx). Data: the
// monthly RTO dumps uploaded on Lost to Competition (cars only); the pin code
// is read from the owner's address. Server side: migration
// 20261209000004_rto_pincode_report.sql.
//
// Every view is ONE call to admin_rto_pincode_report that returns the
// already-aggregated rows for that view; the breakdown inside a row (models /
// dealers / pin codes) is fetched only when the row is expanded.

const RPC = "admin_rto_pincode_report";
const RENDER_STEP = 300;
const NO_PIN = "(No pin code)";
const NO_MODEL = "(Unknown model)";
const NO_DEALER = "(Dealer not recorded)";
const NO_DISTRICT = "(District unknown)";

const EMPTY_FILTERS = {
  regYears: [],
  makers: [],
  models: [],
  pinCodes: [],
  taxiFilter: "",
  amountBand: "",
  minAmount: "",
  maxAmount: "",
};

const TAXI_FILTER_OPTIONS = [
  { value: "", label: "Any" },
  { value: "taxi", label: "Taxi only (T plate)" },
  { value: "non_taxi", label: "Exclude Taxi" },
];

const LAKH = 100000;
const AMOUNT_BANDS = [
  { value: "", label: "Any amount", min: null, max: null },
  { value: "lt5", label: "Below ₹5 L", min: null, max: 5 * LAKH - 1 },
  { value: "5to8", label: "₹5 L – ₹8 L", min: 5 * LAKH, max: 8 * LAKH - 1 },
  { value: "8to12", label: "₹8 L – ₹12 L", min: 8 * LAKH, max: 12 * LAKH - 1 },
  { value: "12to20", label: "₹12 L – ₹20 L", min: 12 * LAKH, max: 20 * LAKH - 1 },
  { value: "20to35", label: "₹20 L – ₹35 L", min: 20 * LAKH, max: 35 * LAKH - 1 },
  { value: "gte35", label: "₹35 L and above", min: 35 * LAKH, max: null },
  { value: "custom", label: "Custom range…", min: null, max: null },
];

const VIEWS = [
  { value: "pincode", label: "Pin code wise" },
  { value: "district", label: "District wise" },
  { value: "dealer", label: "Dealer wise" },
  { value: "model", label: "Model wise" },
  { value: "pincode_model", label: "Pin code × Model" },
];

const SORTS = [
  { value: "units", label: "Units sold" },
  { value: "amount", label: "Sale amount" },
  { value: "avg", label: "Avg. sale amount" },
  { value: "name", label: "Name (A–Z)" },
];

// ---------------------------------------------------------------- helpers

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatInt(value) {
  return toNumber(value).toLocaleString("en-IN");
}

function formatRupees(value) {
  const n = toNumber(value);
  return n ? `₹${Math.round(n).toLocaleString("en-IN")}` : "-";
}

function formatCompactRupees(value) {
  const n = toNumber(value);
  if (!n) return "-";
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= LAKH) return `₹${(n / LAKH).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function pct(part, whole) {
  return whole ? (part / whole) * 100 : 0;
}

function formatPct(part, whole) {
  return whole ? `${pct(part, whole).toFixed(1)}%` : "-";
}

function avgOf(r) {
  return r.priced ? r.amount / r.priced : 0;
}

function resolveAmountRange(filters) {
  if (filters.amountBand === "custom") {
    const min = filters.minAmount === "" ? null : Math.round(toNumber(filters.minAmount) * LAKH);
    const max = filters.maxAmount === "" ? null : Math.round(toNumber(filters.maxAmount) * LAKH);
    return { min, max };
  }
  const band = AMOUNT_BANDS.find((b) => b.value === filters.amountBand);
  return { min: band?.min ?? null, max: band?.max ?? null };
}

function buildFilterParams(filters) {
  const { min, max } = resolveAmountRange(filters);
  return {
    p_reg_years: filters.regYears.length ? filters.regYears.map(Number) : null,
    p_makers: filters.makers.length ? filters.makers : null,
    p_models: filters.models.length ? filters.models : null,
    p_pincodes: filters.pinCodes.length ? filters.pinCodes : null,
    p_taxi_filter: filters.taxiFilter || null,
    p_min_sale_amount: min,
    p_max_sale_amount: max,
  };
}

function hasScopeFilter(filters) {
  return (
    filters.regYears.length > 0 ||
    filters.makers.length > 0 ||
    filters.models.length > 0 ||
    filters.pinCodes.length > 0
  );
}

// {cols, rows: [[...]]} -> [{col: value}]
function rowsToObjects(payload) {
  const cols = payload?.cols || [];
  return (payload?.rows || []).map((arr) => {
    const o = {};
    cols.forEach((c, i) => { o[c] = arr[i]; });
    o.units = toNumber(o.units);
    o.priced = toNumber(o.priced);
    o.amount = toNumber(o.amount);
    return o;
  });
}

function detailRows(list, cols) {
  return (list || []).map((arr) => {
    const o = {};
    cols.forEach((c, i) => { o[c] = arr[i]; });
    o.units = toNumber(o.units);
    o.priced = toNumber(o.priced);
    o.amount = toNumber(o.amount);
    return o;
  });
}

function pinLabel(pin) {
  return pin || NO_PIN;
}

function districtLabel(district) {
  return district || NO_DISTRICT;
}

function dealerLabel(dealer) {
  return dealer || NO_DEALER;
}

function modelText(maker, model, showMaker) {
  const m = model || NO_MODEL;
  return showMaker && maker ? `${m} · ${maker}` : m;
}

function areaCell(area) {
  if (!area) return <span className="text-slate-400">-</span>;
  return (
    <span className="block max-w-[14rem] truncate" title={area}>
      {area}
    </span>
  );
}

function placeText(city, district) {
  return [city, district && district !== city ? district : ""].filter(Boolean).join(", ");
}

function rowKey(view, r) {
  if (view === "pincode") return `p:${r.pin}`;
  if (view === "dealer") return `d:${r.dealer}`;
  if (view === "district") return `ds:${r.district}|${r.state}`;
  if (view === "model") return `m:${r.maker}|${r.model}`;
  return `pm:${r.pin}|${r.maker}|${r.model}`;
}

function rowName(view, r, showMaker) {
  if (view === "pincode") return pinLabel(r.pin);
  if (view === "dealer") return dealerLabel(r.dealer);
  if (view === "district") return districtLabel(r.district);
  if (view === "model") return modelText(r.maker, r.model, showMaker);
  return `${pinLabel(r.pin)} ${modelText(r.maker, r.model, showMaker)}`;
}

function rowSearchText(view, r) {
  return [r.pin, r.area, r.city, r.district, r.state, r.dealer, r.maker, r.model, r.top_dealer, r.top_model, r.top_pin, r.top_pin_city, r.top_pin_area]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function sortRows(list, sortBy, nameOf) {
  const copy = list.slice();
  copy.sort((a, b) => {
    if (sortBy === "amount") return b.amount - a.amount || b.units - a.units;
    if (sortBy === "avg") return avgOf(b) - avgOf(a) || b.units - a.units;
    if (sortBy === "name") return String(nameOf(a)).localeCompare(String(nameOf(b)), "en", { numeric: true });
    return b.units - a.units || b.amount - a.amount;
  });
  return copy;
}

function dateStamp() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- small UI

function ShareBar({ value, max, label }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-20 rounded-full bg-slate-100">
        <div className="h-2 rounded-full bg-sky-500" style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} />
      </div>
      <span className="text-xs tabular-nums text-slate-600">{label}</span>
    </div>
  );
}

function DetailTable({ title, note, rows, nameOf, subOf, parentUnits, emptyText }) {
  const maxUnits = rows.reduce((m, r) => Math.max(m, r.units), 0);
  return (
    <div className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white">
      <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 px-3 py-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">{title}</div>
        {note && <div className="text-xs text-amber-700">{note}</div>}
      </div>
      <div className="max-h-72 overflow-auto">
        <table className="min-w-full text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-1.5 text-left font-medium">Name</th>
              <th className="px-3 py-1.5 text-right font-medium">Units</th>
              <th className="px-3 py-1.5 text-left font-medium">Share</th>
              <th className="px-3 py-1.5 text-right font-medium">Avg. sale</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="px-3 py-1.5 text-slate-800">
                  {nameOf(r)}
                  {subOf && subOf(r) && <span className="ml-1.5 text-slate-500">{subOf(r)}</span>}
                </td>
                <td className="px-3 py-1.5 text-right font-medium tabular-nums text-slate-900">{formatInt(r.units)}</td>
                <td className="px-3 py-1.5">
                  <ShareBar value={r.units} max={maxUnits} label={formatPct(r.units, parentUnits)} />
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-600">{formatRupees(avgOf(r))}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr><td colSpan={4} className="px-3 py-4 text-center text-slate-500">{emptyText}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- page

export default function RtoPincodeSalesPage() {
  const canView = useRightGate("rpt_rto_pincode", "view");
  const checking = false;

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(null); // filters the loaded data belongs to
  const [view, setView] = useState("pincode");
  const [viewData, setViewData] = useState({}); // view -> {totals, rows}
  const [loadingView, setLoadingView] = useState(null);
  const [details, setDetails] = useState({}); // rowKey -> {loading, error, data}
  const [expanded, setExpanded] = useState(() => new Set());
  const [error, setError] = useState("");

  const [sortBy, setSortBy] = useState("units");
  const [tableSearch, setTableSearch] = useState("");
  const [renderLimit, setRenderLimit] = useState(RENDER_STEP);

  // Lazy dropdown lookups (reuse the RTO Data page RPCs).
  const [yearOptions, setYearOptions] = useState([]);
  const [yearsLoaded, setYearsLoaded] = useState(false);
  const [yearsLoading, setYearsLoading] = useState(false);
  const [makerOptions, setMakerOptions] = useState([]);
  const [makersLoaded, setMakersLoaded] = useState(false);
  const [makersLoading, setMakersLoading] = useState(false);
  const [modelOptions, setModelOptions] = useState([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsLoadedForMakers, setModelsLoadedForMakers] = useState(null);
  const [pinCodeOptions, setPinCodeOptions] = useState([]);
  const [pinCodesLoaded, setPinCodesLoaded] = useState(false);
  const [pinCodesLoading, setPinCodesLoading] = useState(false);

  function updateFilter(key, value) {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  async function loadLookup(rpc, args, mapRow, setOptions, setLoadingFlag, onDone, label) {
    setLoadingFlag(true);
    try {
      const { data, error: rpcError } = await supabase.rpc(rpc, args);
      if (rpcError) throw rpcError;
      setOptions((data || []).map(mapRow));
      onDone();
    } catch (err) {
      setError(err?.message || `Failed to load ${label}.`);
    } finally {
      setLoadingFlag(false);
    }
  }

  function loadYears() {
    if (yearsLoaded || yearsLoading) return;
    loadLookup("rto_pincode_distinct_reg_years", undefined,
      (r) => ({ id: String(r.reg_year), name: String(r.reg_year) }),
      setYearOptions, setYearsLoading, () => setYearsLoaded(true), "registration years");
  }

  function loadMakers() {
    if (makersLoaded || makersLoading) return;
    loadLookup("rto_pincode_distinct_makers", undefined,
      (r) => ({ id: r.maker_name, name: r.maker_name }),
      setMakerOptions, setMakersLoading, () => setMakersLoaded(true), "makers");
  }

  function loadModels() {
    const makerKey = filters.makers.slice().sort().join("|");
    if (modelsLoadedForMakers === makerKey || modelsLoading) return;
    loadLookup("rto_pincode_distinct_models", { p_makers: filters.makers.length ? filters.makers : null },
      (r) => ({ id: r.model_name, name: r.model_name }),
      setModelOptions, setModelsLoading, () => setModelsLoadedForMakers(makerKey), "models");
  }

  function loadPinCodes() {
    if (pinCodesLoaded || pinCodesLoading) return;
    loadLookup("rto_pincode_distinct_pincodes", undefined,
      (r) => ({ id: r.pin_code, name: r.pin_code }),
      setPinCodeOptions, setPinCodesLoading, () => setPinCodesLoaded(true), "pin codes");
  }

  function handleMakersChange(next) {
    updateFilter("makers", next);
    setModelsLoadedForMakers(null);
  }

  async function fetchView(targetView, forFilters) {
    setLoadingView(targetView);
    setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc(RPC, {
        p_group: targetView,
        ...buildFilterParams(forFilters),
      });
      if (rpcError) throw rpcError;
      setViewData((prev) => ({ ...prev, [targetView]: { totals: data?.totals || {}, rows: rowsToObjects(data) } }));
    } catch (err) {
      setError(err?.message || "Failed to load the report.");
    } finally {
      setLoadingView(null);
    }
  }

  function runReport() {
    if (!canView) return;
    if (!hasScopeFilter(filters)) {
      setError("Select at least a registration year, maker, model or pin code before running the report.");
      return;
    }
    if (filters.amountBand === "custom") {
      const { min, max } = resolveAmountRange(filters);
      if (min != null && max != null && min > max) {
        setError("Custom sale amount: the minimum is greater than the maximum.");
        return;
      }
    }
    const snapshot = { ...filters };
    setApplied(snapshot);
    setViewData({});
    setDetails({});
    setExpanded(new Set());
    setRenderLimit(RENDER_STEP);
    fetchView(view, snapshot);
  }

  function switchView(next) {
    setView(next);
    setExpanded(new Set());
    setRenderLimit(RENDER_STEP);
    if (applied && !viewData[next] && loadingView !== next) fetchView(next, applied);
  }

  function handleClear() {
    setFilters(EMPTY_FILTERS);
    setApplied(null);
    setViewData({});
    setDetails({});
    setExpanded(new Set());
    setError("");
    setTableSearch("");
    setModelsLoadedForMakers(null);
  }

  async function loadDetail(key, row) {
    if (details[key]?.data || details[key]?.loading) return;
    setDetails((prev) => ({ ...prev, [key]: { loading: true } }));
    const focus =
      view === "pincode"
        ? { p_group: "pin_detail", p_focus_pin: row.pin || "" }
        : view === "dealer"
          ? { p_group: "dealer_detail", p_focus_dealer: row.dealer || "" }
          : view === "district"
            ? { p_group: "district_detail", p_focus_district: row.district || "", p_focus_state: row.state || "" }
            : { p_group: "model_detail", p_focus_maker: row.maker || "", p_focus_model: row.model || "" };
    try {
      const { data, error: rpcError } = await supabase.rpc(RPC, { ...buildFilterParams(applied), ...focus });
      if (rpcError) throw rpcError;
      setDetails((prev) => ({
        ...prev,
        [key]: {
          data: {
            models: detailRows(data?.models, ["maker", "model", "units", "priced", "amount"]),
            dealers: detailRows(data?.dealers, ["dealer", "units", "priced", "amount"]),
            pins: detailRows(data?.pins, ["pin", "city", "district", "units", "priced", "amount", "area"]),
          },
        },
      }));
    } catch (err) {
      setDetails((prev) => ({ ...prev, [key]: { error: err?.message || "Failed to load breakdown." } }));
    }
  }

  function toggleRow(key, row) {
    const opening = !expanded.has(key);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (opening) next.add(key);
      else next.delete(key);
      return next;
    });
    if (opening) loadDetail(key, row);
  }

  // Show "model · maker" only when the result can span several makers.
  const showMaker = !applied || applied.makers.length !== 1;

  const current = viewData[view];
  const totals = current?.totals || Object.values(viewData)[0]?.totals || null;

  const visibleRows = useMemo(() => {
    if (!current) return [];
    const q = tableSearch.trim().toLowerCase();
    const filtered = q ? current.rows.filter((r) => rowSearchText(view, r).includes(q)) : current.rows;
    return sortRows(filtered, sortBy, (r) => rowName(view, r, showMaker));
  }, [current, tableSearch, sortBy, view, showMaker]);

  function handleExport() {
    if (!current?.rows?.length) return;
    const t = toNumber(current.totals?.units);
    const base = (r) => ({
      "Units Sold": r.units,
      "Share of Units %": Number(pct(r.units, t).toFixed(2)),
      "Total Sale Amount": Math.round(r.amount),
      "Avg Sale Amount": Math.round(avgOf(r)),
    });
    const rows = sortRows(current.rows, sortBy, (r) => rowName(view, r, true)).map((r) => {
      if (view === "pincode") {
        return {
          "Pin Code": r.pin || "", "Area": r.area || "", "City": r.city || "", "District": r.district || "", "State": r.state || "",
          ...base(r),
          "Models": toNumber(r.models), "Dealers": toNumber(r.dealers),
          "Top Dealer": r.top_dealer || "",
          "Top Dealer Units": toNumber(r.top_dealer_units),
          "Top Dealer % of Pin": Number(pct(toNumber(r.top_dealer_units), r.units).toFixed(2)),
          "Cars With Dealer Recorded": toNumber(r.dealer_units),
          "Top Model": modelText(r.top_maker, r.top_model, true),
          "Top Model Units": toNumber(r.top_model_units),
        };
      }
      if (view === "district") {
        return {
          "District": districtLabel(r.district), "State": r.state || "", ...base(r),
          "Pin Codes": toNumber(r.pins), "Cities / Towns": toNumber(r.cities), "Dealers": toNumber(r.dealers),
          "Top Dealer": r.top_dealer || "",
          "Top Dealer Units": toNumber(r.top_dealer_units),
          "Top Dealer % of District": Number(pct(toNumber(r.top_dealer_units), r.units).toFixed(2)),
          "Cars With Dealer Recorded": toNumber(r.dealer_units),
          "Top Model": modelText(r.top_maker, r.top_model, true),
          "Top Model Units": toNumber(r.top_model_units),
          "Top Pin Code": r.top_pin || "", "Top Pin Area": r.top_pin_area || "", "Top Pin Units": toNumber(r.top_pin_units),
        };
      }
      if (view === "dealer") {
        return {
          "Dealer": dealerLabel(r.dealer), ...base(r),
          "Pin Codes": toNumber(r.pins), "Models": toNumber(r.models),
          "Top Pin Code": r.top_pin || "", "Top Pin City": r.top_pin_city || "", "Top Pin Units": toNumber(r.top_pin_units),
        };
      }
      if (view === "model") {
        return { "Maker": r.maker || "", "Model": r.model || NO_MODEL, ...base(r), "Pin Codes": toNumber(r.pins) };
      }
      return {
        "Pin Code": r.pin || "", "Area": r.area || "", "City": r.city || "", "District": r.district || "",
        "Maker": r.maker || "", "Model": r.model || NO_MODEL, ...base(r),
      };
    });
    const wb = XLSX.utils.book_new();
    const label = VIEWS.find((v) => v.value === view)?.label || view;
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), label.replace(/[^A-Za-z0-9 ]/g, "").slice(0, 31));
    XLSX.writeFile(wb, `rto-pincode-sales_${view}_${dateStamp()}.xlsx`);
  }

  // -------------------------------------------------------------- render

  if (checking) {
    return <div className="mx-auto max-w-6xl text-sm text-slate-600">Loading…</div>;
  }

  if (!canView) {
    return (
      <div className="mx-auto max-w-6xl">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          You do not have permission to view RTO Pincode Sales.
        </div>
      </div>
    );
  }

  const inputClass =
    "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500";

  const totalUnits = toNumber(totals?.units);
  const dealerCoverage = pct(toNumber(totals?.dealer_units), totalUnits);
  const maxUnits = visibleRows.reduce((m, r) => Math.max(m, r.units), 0);
  const shownRows = visibleRows.slice(0, renderLimit);
  const filtersChanged = applied && JSON.stringify(applied) !== JSON.stringify(filters);
  const isLoadingCurrent = loadingView === view;

  // Column layout per view.
  const columns = {
    pincode: ["Pin Code", "Area", "City", "District", "Units", "Share", "Sale amount", "Avg. sale", "Top dealer", "Top model"],
    district: ["District", "Pin codes", "Units", "Share", "Sale amount", "Avg. sale", "Top dealer", "Top model", "Top pin code"],
    dealer: ["Dealer", "Pin codes", "Models", "Units", "Share", "Sale amount", "Avg. sale", "Top pin code"],
    model: ["Model", "Pin codes", "Units", "Share", "Sale amount", "Avg. sale"],
    pincode_model: ["Pin Code", "Area", "City", "District", "Model", "Units", "Share", "Sale amount", "Avg. sale"],
  }[view];
  const rightAligned = new Set(["Units", "Sale amount", "Avg. sale", "Pin codes", "Models"]);
  const canExpand = view !== "pincode_model";

  function renderDetail(key, r) {
    const d = details[key];
    if (!d || d.loading) {
      return <div className="px-4 py-4 text-sm text-slate-500">Loading breakdown…</div>;
    }
    if (d.error) {
      return <div className="px-4 py-4 text-sm text-red-700">{d.error}</div>;
    }
    const { models, dealers, pins } = d.data;
    const missingDealer = dealers.find((x) => !x.dealer)?.units || 0;
    const dealerNote = missingDealer ? `Dealer not recorded for ${formatInt(missingDealer)} of ${formatInt(r.units)} cars` : "";

    if (view === "pincode") {
      return (
        <div className="flex flex-col gap-3 p-3 lg:flex-row">
          <DetailTable title={`Sold by dealer in ${pinLabel(r.pin)}`} note={dealerNote} rows={dealers}
            nameOf={(x) => dealerLabel(x.dealer)} parentUnits={r.units} emptyText="No dealers." />
          <DetailTable title="Models" rows={models}
            nameOf={(x) => modelText(x.maker, x.model, showMaker)} parentUnits={r.units} emptyText="No models." />
        </div>
      );
    }
    if (view === "district") {
      return (
        <div className="flex flex-col gap-3 p-3 xl:flex-row">
          <DetailTable title={`Pin codes in ${districtLabel(r.district)}`} rows={pins}
            nameOf={(x) => pinLabel(x.pin)} subOf={(x) => [x.area, x.city].filter(Boolean).join(" · ")}
            parentUnits={r.units} emptyText="No pin codes." />
          <DetailTable title="Sold by dealer" note={dealerNote} rows={dealers}
            nameOf={(x) => dealerLabel(x.dealer)} parentUnits={r.units} emptyText="No dealers." />
          <DetailTable title="Models" rows={models}
            nameOf={(x) => modelText(x.maker, x.model, showMaker)} parentUnits={r.units} emptyText="No models." />
        </div>
      );
    }
    if (view === "dealer") {
      return (
        <div className="flex flex-col gap-3 p-3 lg:flex-row">
          <DetailTable title="Pin codes" rows={pins}
            nameOf={(x) => pinLabel(x.pin)} subOf={(x) => [x.area, placeText(x.city, x.district)].filter(Boolean).join(" · ")} parentUnits={r.units} emptyText="No pin codes." />
          <DetailTable title="Models" rows={models}
            nameOf={(x) => modelText(x.maker, x.model, showMaker)} parentUnits={r.units} emptyText="No models." />
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-3 p-3 lg:flex-row">
        <DetailTable title="Pin codes" rows={pins}
          nameOf={(x) => pinLabel(x.pin)} subOf={(x) => [x.area, placeText(x.city, x.district)].filter(Boolean).join(" · ")} parentUnits={r.units} emptyText="No pin codes." />
        <DetailTable title="Sold by dealer" note={dealerNote} rows={dealers}
          nameOf={(x) => dealerLabel(x.dealer)} parentUnits={r.units} emptyText="No dealers." />
      </div>
    );
  }

  function renderCells(r) {
    const share = <ShareBar value={r.units} max={maxUnits} label={formatPct(r.units, totalUnits)} />;
    const units = <span className="font-semibold text-slate-900">{formatInt(r.units)}</span>;
    const amount = formatRupees(r.amount);
    const avg = formatRupees(avgOf(r));
    if (view === "pincode") {
      const topDealerUnits = toNumber(r.top_dealer_units);
      return [
        pinLabel(r.pin), areaCell(r.area), r.city || "-", r.district || "-", units, share, amount, avg,
        r.top_dealer ? (
          <span>
            {r.top_dealer}
            <span className="ml-1 text-xs text-slate-500">{formatPct(topDealerUnits, r.units)}</span>
          </span>
        ) : <span className="text-slate-400">-</span>,
        r.top_model ? (
          <span>
            {modelText(r.top_maker, r.top_model, showMaker)}
            <span className="ml-1 text-xs text-slate-500">{formatInt(r.top_model_units)}</span>
          </span>
        ) : "-",
      ];
    }
    if (view === "district") {
      const topDealerUnits = toNumber(r.top_dealer_units);
      return [
        <span>
          {districtLabel(r.district)}
          {r.state && <span className="ml-1.5 text-xs font-normal text-slate-500">{r.state}</span>}
          {!r.district && <span className="ml-1.5 text-xs font-normal text-slate-500">pin code missing or not in directory</span>}
        </span>,
        formatInt(r.pins), units, share, amount, avg,
        r.top_dealer ? (
          <span>
            {r.top_dealer}
            <span className="ml-1 text-xs text-slate-500">{formatPct(topDealerUnits, r.units)}</span>
          </span>
        ) : <span className="text-slate-400">-</span>,
        r.top_model ? (
          <span>
            {modelText(r.top_maker, r.top_model, showMaker)}
            <span className="ml-1 text-xs text-slate-500">{formatInt(r.top_model_units)}</span>
          </span>
        ) : "-",
        r.top_pin ? (
          <span>
            {r.top_pin}
            {r.top_pin_area && <span className="ml-1 text-xs text-slate-500">{r.top_pin_area}</span>}
            <span className="ml-1 text-xs text-slate-500">({formatInt(r.top_pin_units)})</span>
          </span>
        ) : "-",
      ];
    }
    if (view === "dealer") {
      return [
        dealerLabel(r.dealer), formatInt(r.pins), formatInt(r.models), units, share, amount, avg,
        r.top_pin ? (
          <span>
            {r.top_pin}
            {r.top_pin_city && <span className="ml-1 text-xs text-slate-500">{r.top_pin_city}</span>}
            <span className="ml-1 text-xs text-slate-500">({formatInt(r.top_pin_units)})</span>
          </span>
        ) : "-",
      ];
    }
    if (view === "model") {
      return [modelText(r.maker, r.model, showMaker), formatInt(r.pins), units, share, amount, avg];
    }
    return [pinLabel(r.pin), areaCell(r.area), r.city || "-", r.district || "-", modelText(r.maker, r.model, showMaker), units, share, amount, avg];
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">RTO Pincode Sales</h1>
        <p className="mt-1 text-sm text-slate-600">
          How many cars were registered in each pin code and district (with area and city), which dealers sold them and which models,
          from the RTO registration dumps uploaded on Lost to Competition (cars only; the pin code is read from the owner's
          address). Pick a registration year and brand, then click a row to see its breakdown.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <MultiSelectDropdown label="Registration Year" options={yearOptions} selectedIds={filters.regYears}
            onChange={(next) => updateFilter("regYears", next)} onOpen={loadYears} loading={yearsLoading} emptyText="No years found." />
          <MultiSelectDropdown label="Brand (Maker)" options={makerOptions} selectedIds={filters.makers}
            onChange={handleMakersChange} onOpen={loadMakers} loading={makersLoading} searchable emptyText="No makers found." />
          <MultiSelectDropdown label="Model" options={modelOptions} selectedIds={filters.models}
            onChange={(next) => updateFilter("models", next)} onOpen={loadModels} loading={modelsLoading} searchable
            emptyText={filters.makers.length ? "No models for the selected makers." : "No models found."} />
          <MultiSelectDropdown label="Pin Code" options={pinCodeOptions} selectedIds={filters.pinCodes}
            onChange={(next) => updateFilter("pinCodes", next)} onOpen={loadPinCodes} loading={pinCodesLoading} searchable
            emptyText="No pin codes found." />
          <label className="text-sm text-slate-700">
            Sale Amount
            <select value={filters.amountBand} onChange={(e) => updateFilter("amountBand", e.target.value)} className={inputClass}>
              {AMOUNT_BANDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
          </label>
          <label className="text-sm text-slate-700">
            Taxi
            <select value={filters.taxiFilter} onChange={(e) => updateFilter("taxiFilter", e.target.value)} className={inputClass}>
              {TAXI_FILTER_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>
          </label>
        </div>

        {filters.amountBand === "custom" && (
          <div className="mt-4 grid grid-cols-2 gap-4 sm:max-w-md">
            <label className="text-sm text-slate-700">
              Min (₹ lakh)
              <input type="number" min="0" step="0.5" placeholder="e.g. 6" value={filters.minAmount}
                onChange={(e) => updateFilter("minAmount", e.target.value)} className={inputClass} />
            </label>
            <label className="text-sm text-slate-700">
              Max (₹ lakh)
              <input type="number" min="0" step="0.5" placeholder="e.g. 10" value={filters.maxAmount}
                onChange={(e) => updateFilter("maxAmount", e.target.value)} className={inputClass} />
            </label>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={runReport} disabled={!!loadingView}
            className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60">
            {loadingView ? "Loading…" : "Run Report"}
          </button>
          <button type="button" onClick={handleClear} disabled={!!loadingView}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60">
            Clear
          </button>
          <button type="button" onClick={handleExport} disabled={!current?.rows?.length}
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60">
            Export this view
          </button>
          {filtersChanged && <span className="text-xs text-amber-700">Filters changed — click Run Report to refresh.</span>}
        </div>

        {error && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      </div>

      {!applied ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
          Pick a registration year and brand, then click Run Report.
        </div>
      ) : (
        <>
          {totals && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {[
                { label: "Cars registered", value: formatInt(totalUnits) },
                { label: "Pin codes", value: formatInt(totals.pins) },
                { label: "Total sale amount", value: formatCompactRupees(totals.amount) },
                { label: "Avg. sale amount", value: formatCompactRupees(toNumber(totals.priced) ? toNumber(totals.amount) / toNumber(totals.priced) : 0) },
                { label: "Dealer recorded", value: totalUnits ? `${dealerCoverage.toFixed(1)}%` : "-",
                  hint: dealerCoverage < 90 ? "RTO data has no dealer name for many of these cars" : "" },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{kpi.label}</div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{kpi.value}</div>
                  {kpi.hint && <div className="mt-1 text-xs text-amber-700">{kpi.hint}</div>}
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
              <div className="inline-flex flex-wrap rounded-lg border border-slate-300 p-0.5" role="tablist">
                {VIEWS.map((v) => (
                  <button key={v.value} type="button" role="tab" aria-selected={view === v.value} onClick={() => switchView(v.value)}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === v.value ? "bg-sky-600 text-white" : "text-slate-700 hover:bg-slate-50"}`}>
                    {v.label}
                  </button>
                ))}
              </div>
              <label className="text-sm text-slate-700">
                Sort by
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={`${inputClass} py-1.5`}>
                  {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
              <label className="min-w-[200px] flex-1 text-sm text-slate-700">
                Find
                <input type="text" placeholder="Pin code, area, city, district, dealer or model…" value={tableSearch}
                  onChange={(e) => { setTableSearch(e.target.value); setRenderLimit(RENDER_STEP); }} className={`${inputClass} py-1.5`} />
              </label>
              {current && (
                <span className="pb-2 text-sm text-slate-500">
                  {formatInt(visibleRows.length)} row{visibleRows.length === 1 ? "" : "s"}
                </span>
              )}
            </div>

            {isLoadingCurrent || !current ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {isLoadingCurrent ? "Loading…" : "No data loaded for this view."}
              </div>
            ) : (
              <div className="max-h-[75vh] overflow-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr>
                      {columns.map((c) => (
                        <th key={c} className={`whitespace-nowrap px-3 py-2 font-medium text-slate-600 ${rightAligned.has(c) ? "text-right" : "text-left"}`}>
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shownRows.map((r) => {
                      const key = rowKey(view, r);
                      const isOpen = expanded.has(key);
                      const cells = renderCells(r);
                      return (
                        <React.Fragment key={key}>
                          <tr className={`${canExpand ? "cursor-pointer" : ""} ${isOpen ? "bg-sky-50/60" : "hover:bg-slate-50"}`}
                            onClick={canExpand ? () => toggleRow(key, r) : undefined}>
                            {cells.map((cell, i) => (
                              <td key={i} className={`px-3 py-2 ${rightAligned.has(columns[i]) ? "text-right tabular-nums" : ""} ${i === 0 ? "font-medium text-slate-900" : "text-slate-700"} ${["Model", "Top dealer", "Dealer", "Top model", "Top pin code"].includes(columns[i]) ? "" : "whitespace-nowrap"}`}>
                                {i === 0 && canExpand && <span className="mr-1 inline-block w-3 text-slate-400">{isOpen ? "▾" : "▸"}</span>}
                                {cell}
                              </td>
                            ))}
                          </tr>
                          {isOpen && (
                            <tr>
                              <td colSpan={columns.length} className="bg-slate-50 p-0">{renderDetail(key, r)}</td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                    {!visibleRows.length && (
                      <tr><td colSpan={columns.length} className="px-3 py-6 text-center text-slate-500">No registrations match these filters.</td></tr>
                    )}
                  </tbody>
                </table>
                {visibleRows.length > shownRows.length && (
                  <div className="flex items-center justify-center gap-3 border-t border-slate-200 p-3 text-sm text-slate-600">
                    Showing {formatInt(shownRows.length)} of {formatInt(visibleRows.length)} rows (all rows are in the export).
                    <button type="button" onClick={() => setRenderLimit((n) => n + RENDER_STEP * 3)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-white">Show more</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

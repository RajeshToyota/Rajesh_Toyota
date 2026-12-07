// Pure helpers for the RTO Lost Sales page (RTO-first): vehicles registered
// by other dealers / brands whose owner had touched us in some channel.
// Ported from Techwheels (src/pages/admin/rtoLostSalesData.js). Rajesh Toyota
// has no IVR / WhatsApp / campaign data; its channels are the CTDMS enquiry
// dump, CRM enquiries, walk-ins, test drives, quotes, website and bookings.
// Sales persons are keyed by name (CTDMS officers may have no employee row).

export const OUTCOMES = [
  { key: "lost_toyota", label: "Other Toyota dealer", tone: "amber" },
  { key: "lost_brand", label: "Other brand", tone: "red" },
];

export const OUTCOME_BY_KEY = Object.fromEntries(OUTCOMES.map((o) => [o.key, o]));

// key = channel code from the API, countKey = summary column
export const CHANNELS = [
  { key: "ctdms", label: "CTDMS enquiry", countKey: "ctdms" },
  { key: "enquiry", label: "CRM enquiry", countKey: "enquiry" },
  { key: "walkin", label: "Walk-in", countKey: "walkin" },
  { key: "test_drive", label: "Test drive", countKey: "test_drive" },
  { key: "quote", label: "Quote", countKey: "quoted" },
  { key: "web", label: "Website", countKey: "web" },
  { key: "booking", label: "Booking", countKey: "booked" },
];

export const CHANNEL_BY_KEY = Object.fromEntries(CHANNELS.map((c) => [c.key, c]));

export const BOOKING_FLAGS = [
  { key: "live", label: "Live booking now", countKey: "live_booking", tone: "emerald" },
  { key: "hold", label: "On hold", countKey: "on_hold", tone: "amber" },
  { key: "cancelled", label: "Cancelled", countKey: "cancelled", tone: "red" },
];

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const COUNT_KEYS = [
  "vehicles", "lost_toyota", "lost_brand",
  "ctdms", "enquiry", "walkin", "test_drive", "quoted", "web", "booked",
  "on_hold", "cancelled", "live_booking",
  "days_sum", "days_n",
  "enquiries", "sold",
];

export function emptyCounts() {
  return Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));
}

function addCounts(target, row) {
  for (const k of COUNT_KEYS) target[k] += Number(row[k] || 0);
  return target;
}

export function cleanName(name) {
  return String(name || "").replace(/\s+/g, " ").trim() || "Unassigned";
}

// Techwheels splits summary rows by campaign_only; Rajesh Toyota has no
// campaigns, so every row is shown.
export function visibleRows(summaryRows) {
  return summaryRows || [];
}

// enquiryRows: admin_rto_lost_sales_enquiries (salesperson_id, salesperson_name,
// enquiry_model, enquiries, sold). Appended as summary-shaped rows with zero
// loss counts so the existing groupers roll them up alongside the losses.
export function withEnquiries(summaryRows, enquiryRows) {
  const extra = (enquiryRows || []).map((r) => ({
    salesperson_id: r.salesperson_id,
    salesperson_name: r.salesperson_name,
    enquiry_model: r.enquiry_model,
    enquiries: Number(r.enquiries || 0),
    sold: Number(r.sold || 0),
  }));
  return [...(summaryRows || []), ...extra];
}

export function totals(rows) {
  return (rows || []).reduce((acc, r) => addCounts(acc, r), emptyCounts());
}

// Sales person key: the name (drill-downs filter on it).
function spId(r) {
  return cleanName(r.salesperson_name);
}

export function groupBySalesperson(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const id = spId(r);
    if (!map.has(id)) {
      map.set(id, { key: id, salesperson_id: id, label: id, children: new Map(), ...emptyCounts() });
    }
    const g = map.get(id);
    addCounts(g, r);
    const model = r.enquiry_model || "Unknown";
    if (!g.children.has(model)) g.children.set(model, { key: `${id}|${model}`, label: model, enquiry_model: model, ...emptyCounts() });
    addCounts(g.children.get(model), r);
  }
  return finish(map);
}

export function groupByModel(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const model = r.enquiry_model || "Unknown";
    if (!map.has(model)) map.set(model, { key: model, model, label: model, children: new Map(), ...emptyCounts() });
    const g = map.get(model);
    addCounts(g, r);
    const id = spId(r);
    if (!g.children.has(id)) g.children.set(id, { key: `${model}|${id}`, label: cleanName(r.salesperson_name), salesperson_id: id, ...emptyCounts() });
    addCounts(g.children.get(id), r);
  }
  return finish(map);
}

function finish(map) {
  const list = Array.from(map.values()).map((g) => ({
    ...g,
    children: Array.from(g.children.values()).sort(byLostThenEnquiries),
  }));
  return list.sort(byLostThenEnquiries);
}

function byLostThenEnquiries(a, b) {
  return b.vehicles - a.vehicles || b.enquiries - a.enquiries;
}

// Average days from first contact to registration elsewhere.
export function avgDays(row) {
  const n = Number(row?.days_n || 0);
  if (!n) return null;
  return Number(row.days_sum || 0) / n;
}

export function fmtAvgDays(row) {
  const v = avgDays(row);
  return v == null ? "–" : `${Math.round(v)} d`;
}

export function pct(part, whole) {
  const w = Number(whole || 0);
  if (!w) return "–";
  return `${((Number(part || 0) / w) * 100).toFixed(1)}%`;
}

// competitorRows: admin_rto_lost_sales_competitors (outcome, rto_maker, rto_dealer, rto_model, vehicles)
export function groupCompetitors(competitorRows) {
  const dealers = new Map();
  const brands = new Map();
  const models = new Map();
  const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
  for (const r of competitorRows || []) {
    const n = Number(r.vehicles || 0);
    if (r.outcome === "lost_toyota") {
      add(dealers, r.rto_dealer, n);
    } else {
      // Models list is other brands only (Toyota models are covered by dealers).
      add(brands, r.rto_maker, n);
      add(models, `${r.rto_maker} — ${r.rto_model}`, n);
    }
  }
  const toList = (m) => Array.from(m.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  return { dealers: toList(dealers), brands: toList(brands), models: toList(models) };
}

export function bookingStatusLabel(status) {
  switch (status) {
    case "cancelled": return "Cancelled";
    case "hold": return "On hold";
    case "delivered": return "Delivered";
    case "booked": return "Booked";
    default: return "";
  }
}

function d10(v) {
  return v ? String(v).slice(0, 10) : "";
}

export function customerExportRow(r) {
  const ch = new Set(r.channels || []);
  return {
    "Reg No.": r.registration_no || "",
    "Reg Date": r.registration_date || "",
    "Owner": r.owner_name || "",
    "Phone": r.phone || "",
    "Bought (RTO)": r.rto_model || "",
    "Maker": r.rto_maker || "",
    "Dealer": r.rto_dealer || "",
    "Lost to": OUTCOME_BY_KEY[r.outcome]?.label || r.outcome || "",
    "Sales Person": cleanName(r.salesperson_name),
    "Model enquired": r.enquiry_model || "",
    "Channels": (r.channels || []).map((c) => CHANNEL_BY_KEY[c]?.label || c).join(", "),
    "First touch": d10(r.first_touch_at),
    "Last touch": d10(r.last_touch_at),
    "Days to buy": r.days_to_buy ?? "",
    "CTDMS enquiries": r.ctdms_count ?? 0,
    "CRM enquiries": r.enquiry_count ?? 0,
    "Walk-ins": r.walkin_count ?? 0,
    "Test drives": r.test_drive_count ?? 0,
    "Quotes": r.quote_count ?? 0,
    "Quoted models": (r.quote_models || []).join(", "),
    "Website": ch.has("web") ? "Yes" : "No",
    "Bookings": r.booking_count ?? 0,
    "Booked models": (r.booking_models || []).join(", "),
    "Had hold": r.has_hold ? "Yes" : "No",
    "Had cancelled": r.has_cancelled ? "Yes" : "No",
    "Live booking now": r.live_booking_status ? `${bookingStatusLabel(r.live_booking_status)} – ${r.live_booking_model || ""}`.trim() : "No",
    "RTO Sale Amount": r.rto_sale_amount ?? "",
  };
}

export function summaryExportRow(label, labelHeader, r) {
  return {
    [labelHeader]: label,
    "Enquiries": r.enquiries,
    "Sold": r.sold,
    "Conversion %": r.enquiries ? Math.round((r.sold / r.enquiries) * 1000) / 10 : "",
    "Vehicles lost": r.vehicles,
    "Other Toyota dealer": r.lost_toyota,
    "Other brand": r.lost_brand,
    "CTDMS enquiry": r.ctdms,
    "CRM enquiry": r.enquiry,
    "Walk-in": r.walkin,
    "Test drive": r.test_drive,
    "Quote": r.quoted,
    "Website": r.web,
    "Booking": r.booked,
    "On hold": r.on_hold,
    "Cancelled": r.cancelled,
    "Live booking now": r.live_booking,
    "Avg days to buy": avgDays(r) == null ? "" : Math.round(avgDays(r) * 10) / 10,
  };
}

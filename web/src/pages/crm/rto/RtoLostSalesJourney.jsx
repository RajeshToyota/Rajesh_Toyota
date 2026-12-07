import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { CHANNEL_BY_KEY, OUTCOME_BY_KEY, cleanName } from "./rtoLostSalesData";

// Slide-over showing one customer's full journey (every touch across CTDMS
// enquiry, CRM enquiry and follow-ups, walk-in, test drive, quote, website,
// booking and RTO). Ported from Techwheels (RtoLostSalesJourney.jsx). CTDMS
// enquiries from the uploaded dump have no date and are listed first.

const JOURNEY_CHANNEL = {
  ctdms: { label: "CTDMS", dot: "bg-indigo-500", chip: "bg-indigo-100 text-indigo-800" },
  enquiry: { label: "Enquiry", dot: "bg-slate-400", chip: "bg-slate-100 text-slate-700" },
  walkin: { label: "Walk-in", dot: "bg-sky-500", chip: "bg-sky-100 text-sky-800" },
  test_drive: { label: "Test drive", dot: "bg-green-500", chip: "bg-green-100 text-green-800" },
  quote: { label: "Quote", dot: "bg-cyan-500", chip: "bg-cyan-100 text-cyan-800" },
  web: { label: "Website", dot: "bg-violet-500", chip: "bg-violet-100 text-violet-800" },
  booking: { label: "Booking", dot: "bg-amber-500", chip: "bg-amber-100 text-amber-800" },
  rto: { label: "RTO", dot: "bg-red-500", chip: "bg-red-100 text-red-800" },
};

const STATUS_TONE = {
  cancelled: "text-red-700",
  hold: "text-amber-700",
  delivered: "text-emerald-700",
  booked: "text-emerald-700",
  ours: "text-emerald-700",
  other: "text-red-700",
  released: "text-sky-700",
};

function fmtDay(d) {
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}

function fmtTime(d) {
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function daysBetween(a, b) {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export default function RtoLostSalesJourney({ vehicle, onClose }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const { data, error: rpcError } = await supabase.rpc("admin_rto_lost_sales_journey", { p_phone: vehicle.phone });
        if (rpcError) throw rpcError;
        if (!cancelled) setEvents(data || []);
      } catch (err) {
        if (!cancelled) setError(err?.message || "Failed to load the customer journey.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [vehicle.phone]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const regDate = vehicle.registration_date ? new Date(vehicle.registration_date) : null;

  // Group by day; mark where the registration sits.
  const days = useMemo(() => {
    const list = events.map((e) => ({ ...e, d: e.at ? new Date(e.at) : null }));
    const out = [];
    for (const e of list) {
      const key = e.d ? e.d.toDateString() : "undated";
      let day = out[out.length - 1];
      if (!day || day.key !== key) {
        day = { key, date: e.d, items: [] };
        out.push(day);
      }
      day.items.push(e);
    }
    return out;
  }, [events]);

  const counts = useMemo(() => {
    const c = {};
    for (const e of events) c[e.channel] = (c[e.channel] || 0) + 1;
    return c;
  }, [events]);

  const firstTouch = events.find((e) => e.at && e.channel !== "rto");
  const daysToLoss = firstTouch && regDate ? daysBetween(new Date(firstTouch.at), regDate) : null;
  const o = OUTCOME_BY_KEY[vehicle.outcome];

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/30" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-xl">
        {/* Header */}
        <div className="border-b border-slate-200 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{vehicle.owner_name || "Customer"}</h2>
              <div className="text-sm text-slate-600">{vehicle.phone}</div>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
              Close
            </button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-red-200 bg-red-50 p-2.5">
              <div className="text-xs font-medium uppercase tracking-wide text-red-700">{o?.label || "Bought elsewhere"}</div>
              <div className="font-medium text-slate-900">{vehicle.registration_no} · {vehicle.rto_model}</div>
              <div className="text-xs text-slate-600">
                {vehicle.rto_dealer || "Dealer not in RTO data"}
                {regDate ? ` · ${fmtDay(regDate)}` : ""}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-500">With you</div>
              <div className="font-medium text-slate-900">{cleanName(vehicle.salesperson_name)} · {vehicle.enquiry_model}</div>
              <div className="text-xs text-slate-600">
                {firstTouch ? `First contact ${fmtDay(new Date(firstTouch.at))}` : "No direct contact"}
                {daysToLoss != null && daysToLoss >= 0 ? ` · bought elsewhere ${daysToLoss} day${daysToLoss === 1 ? "" : "s"} later` : ""}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {Object.entries(JOURNEY_CHANNEL)
              .filter(([k]) => counts[k])
              .map(([k, c]) => (
                <span key={k} className={`rounded px-1.5 py-0.5 text-xs font-medium ${c.chip}`}>
                  {CHANNEL_BY_KEY[k]?.label || c.label} {counts[k]}
                </span>
              ))}
          </div>
        </div>

        {/* Timeline */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading && <div className="py-10 text-center text-sm text-slate-500">Loading journey…</div>}
          {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
          {!loading && !error && !days.length && <div className="py-10 text-center text-sm text-slate-500">No activity found for this number.</div>}

          {!loading &&
            days.map((day) => {
              const afterReg = regDate && day.date && day.date > regDate && day.date.toDateString() !== regDate.toDateString();
              return (
                <div key={day.key} className="mb-4">
                  <div className={`sticky top-0 z-10 -mx-1 mb-2 bg-white px-1 py-1 text-xs font-semibold uppercase tracking-wide ${afterReg ? "text-slate-400" : "text-slate-600"}`}>
                    {day.date ? fmtDay(day.date) : "No date (CTDMS enquiry dump)"}
                    {afterReg ? <span className="ml-2 font-normal normal-case">· after they bought elsewhere</span> : null}
                  </div>
                  <ol className="relative ml-2 border-l border-slate-200">
                    {day.items.map((e, i) => {
                      const c = JOURNEY_CHANNEL[e.channel] || JOURNEY_CHANNEL.enquiry;
                      const isRto = e.channel === "rto";
                      return (
                        <li key={`${e.at}-${i}`} className={`relative pb-3 pl-5 ${afterReg ? "opacity-60" : ""}`}>
                          <span className={`absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${c.dot}`} />
                          <div className={`rounded-lg ${isRto ? "border border-red-200 bg-red-50 p-2" : ""}`}>
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${c.chip}`}>{c.label}</span>
                              <span className="text-sm font-medium text-slate-900">{e.title}</span>
                              {!isRto && e.d && <span className="text-xs text-slate-400">{fmtTime(e.d)}</span>}
                              {e.status && !isRto ? (
                                <span className={`text-xs ${STATUS_TONE[e.status] || "text-slate-500"}`}>{e.status}</span>
                              ) : null}
                            </div>
                            {e.detail ? <div className="mt-0.5 whitespace-pre-line break-words text-sm text-slate-600">{e.detail}</div> : null}
                            {(e.salesperson_name || (e.model && !isRto)) && (
                              <div className="mt-0.5 text-xs text-slate-500">
                                {[e.model && !isRto ? e.model : null, e.salesperson_name ? cleanName(e.salesperson_name) : null].filter(Boolean).join(" · ")}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}

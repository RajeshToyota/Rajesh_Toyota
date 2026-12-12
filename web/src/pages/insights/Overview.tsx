import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { can } from "@/lib/rbac";
import { Loaded, rpc, rpcRows } from "@/ui";
import {
  BarList,
  FilterBar,
  METRIC_LABEL,
  Panel,
  Segmented,
  Tile,
  bucketKey,
  buckets,
  groupBy,
  inrShort,
  loadSales,
  pct,
  sum,
  totals,
  useFilters,
  usePeople,
  Trend,
  type Metric,
} from "./report";

// Insights home (docs/ui-briefs/14): the handful of numbers management asks about, each against the
// period before and each opening its report. Everything respects the hierarchy.

type Ageing = {
  outlet_id: string;
  age_band: string;
  cars: number;
  free_cars: number;
  interest: number;
};
type Owed = { outstanding: number };
type Lost = { vehicles: number; lost_toyota: number; lost_brand: number };

export default function Overview() {
  const f = useFilters();
  const people = usePeople();
  const cur = useQuery(
    () => loadSales(f.from, f.to, f.outlet),
    [f.from, f.to, f.outlet],
  );
  const prev = useQuery(
    () => loadSales(f.prevFrom, f.prevTo, f.outlet),
    [f.prevFrom, f.prevTo, f.outlet],
  );
  const ageing = useQuery(
    () =>
      can("rpt_stock_ageing")
        ? rpcRows<Ageing>("stock_ageing", { p_outlet_id: f.outlet || null })
        : Promise.resolve(null),
    [f.outlet],
  );
  const owed = useQuery(
    () =>
      can("payments") || can("ops_receipts")
        ? rpcRows<Owed>("outstanding_bookings")
        : Promise.resolve(null),
    [],
  );
  const lost = useQuery(async () => {
    if (!can("rpt_rto_lost_sales")) return null;
    const last = await rpc<string | null>(
      "rto_latest_date",
      {},
      { refresh: false },
    );
    if (!last) return null;
    const y = Number(last.slice(0, 4));
    const m = Number(last.slice(5, 7));
    const from = `${last.slice(0, 7)}-01`;
    const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const [rows, ours] = await Promise.all([
      rpcRows<Lost>("admin_rto_lost_sales_summary", { p_year: y, p_month: m }),
      loadSales(from, to, ""),
    ]);
    const lostN = sum(rows, (r) => r.lost_toyota + r.lost_brand);
    const billed = sum(ours, (r) => r.billed);
    return {
      month: new Date(`${from}T00:00:00`).toLocaleDateString("en-IN", {
        month: "short",
        year: "numeric",
      }),
      lost: lostN,
      toBrand: sum(rows, (r) => r.lost_brand),
      share: lostN + billed ? Math.round((lostN / (lostN + billed)) * 100) : 0,
    };
  }, []);
  const [trendOf, setTrendOf] = useState<Metric>("bookings");

  const name = new Map((people.data ?? []).map((p) => [p.id, p.name]));
  const q = f.query ? `?${f.query}` : "";

  return (
    <div>
      <FilterBar f={f} />
      <Loaded q={cur}>
        {(rows) => {
          const t = totals(rows);
          const p = totals(prev.data ?? []);
          const conv = t.enquiries
            ? Math.round((t.bookings / t.enquiries) * 100)
            : 0;
          const pconv = p.enquiries
            ? Math.round((p.bookings / p.enquiries) * 100)
            : 0;
          const old = (ageing.data ?? []).filter((a) => a.age_band === "90+");
          const oldCars = sum(old, (a) => a.cars);
          const outstanding = owed.data
            ? sum(owed.data, (r) => Math.max(0, Number(r.outstanding)))
            : null;
          const { b, keys } = buckets(f.from, f.to);
          const byBucket = new Map<string, number>();
          for (const r of rows)
            byBucket.set(
              bucketKey(r.day, b),
              (byBucket.get(bucketKey(r.day, b)) ?? 0) + r[trendOf],
            );
          const topPeople = [
            ...groupBy(rows, (r) => r.employee_id ?? "none").entries(),
          ]
            .map(([id, rs]) => ({
              id,
              label: name.get(id) ?? "Not assigned",
              value: sum(rs, (r) => r.bookings),
              enq: sum(rs, (r) => r.enquiries),
            }))
            .filter((x) => x.value > 0)
            .sort((a, c) => c.value - a.value)
            .slice(0, 6);
          const byModel = [...groupBy(rows, (r) => r.model).entries()]
            .map(([label, rs]) => ({
              label,
              value: sum(rs, (r) => r.bookings),
            }))
            .filter((x) => x.value > 0)
            .sort((a, c) => c.value - a.value)
            .slice(0, 6);
          return (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Tile
                  label="Enquiries"
                  value={t.enquiries}
                  prev={p.enquiries}
                  to={`/insights/sales${q}`}
                />
                <Tile
                  label="Conversion"
                  value={conv}
                  prev={pconv}
                  display={t.enquiries ? `${conv}%` : "—"}
                  note="bookings ÷ enquiries"
                  to={`/insights/sales${q}`}
                />
                <Tile
                  label="Bookings"
                  value={t.bookings}
                  prev={p.bookings}
                  note={`${t.cancelled} cancelled`}
                  to={`/insights/sales${q}`}
                />
                <Tile
                  label="Retail (billed)"
                  value={t.billed}
                  prev={p.billed}
                  note={`${t.delivered} delivered`}
                  to={`/insights/sales${q}`}
                />
                {lost.data !== null && (
                  <Tile
                    label="Lost to competition"
                    value={lost.data?.share ?? null}
                    display={lost.data ? `${lost.data.share}%` : "…"}
                    note={
                      lost.data
                        ? `${lost.data.lost} buyers who touched us bought elsewhere · ${lost.data.month} RTO`
                        : "Reading RTO data…"
                    }
                    to="/insights/lost"
                  />
                )}
                {ageing.data !== null && (
                  <Tile
                    label="Stock over 90 days"
                    value={oldCars}
                    display={ageing.data ? String(oldCars) : "…"}
                    note={
                      ageing.data
                        ? `${sum(old, (a) => a.free_cars)} free · interest ${inrShort(sum(old, (a) => Number(a.interest)))}`
                        : undefined
                    }
                    to={`/insights/operations${q}`}
                  />
                )}
                {owed.data !== null && (
                  <Tile
                    label="Outstanding from customers"
                    value={outstanding}
                    display={outstanding == null ? "…" : inrShort(outstanding)}
                    note={
                      owed.data
                        ? `${owed.data.filter((r) => Number(r.outstanding) > 0).length} bookings`
                        : undefined
                    }
                    to="/ops-billing/receipts/clearance"
                  />
                )}
                <Tile
                  label="Lost enquiries"
                  value={t.lost}
                  prev={p.lost}
                  lowerIsBetter
                  note={`${pct(t.lost, t.lost + t.bookings)} of closed enquiries`}
                  to={`/insights/sales${q}`}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <Panel
                    title={`${METRIC_LABEL[trendOf]} by ${b}`}
                    note="Hover a column for the number."
                    aside={
                      <Segmented
                        value={trendOf}
                        onChange={setTrendOf}
                        options={[
                          { id: "enquiries", label: "Enquiries" },
                          { id: "bookings", label: "Bookings" },
                          { id: "billed", label: "Retail" },
                          { id: "delivered", label: "Delivered" },
                        ]}
                      />
                    }
                  >
                    <Trend
                      points={keys.map((k) => ({
                        key: k,
                        value: byBucket.get(k) ?? 0,
                      }))}
                      b={b}
                      label={METRIC_LABEL[trendOf]}
                    />
                  </Panel>
                </div>
                <Panel
                  title="Bookings by model"
                  aside={
                    <Link
                      to={`/insights/sales${q}`}
                      className="text-xs text-blue-700 hover:underline"
                    >
                      Funnel →
                    </Link>
                  }
                >
                  <BarList rows={byModel} empty="No bookings in this period." />
                </Panel>
              </div>
              <div className="mt-4">
                <Panel
                  title="Most bookings"
                  note="Bookings, with conversion from that person's enquiries in the period."
                  aside={
                    <Link
                      to={`/insights/sales${q}`}
                      className="text-xs text-blue-700 hover:underline"
                    >
                      All consultants →
                    </Link>
                  }
                >
                  <BarList
                    rows={topPeople.map((x) => ({
                      label: x.label,
                      value: x.value,
                      note: pct(x.value, x.enq),
                      to: `/insights/sales?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(f.query)), person: x.id })}`,
                    }))}
                    empty="No bookings in this period."
                  />
                </Panel>
              </div>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

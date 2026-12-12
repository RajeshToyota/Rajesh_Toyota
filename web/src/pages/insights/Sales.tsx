import { useMemo, useState } from "react";
import { useQuery } from "@/lib/query";
import { Loaded, rpcRows, titleCase } from "@/ui";
import {
  BarList,
  DrillTable,
  FilterBar,
  groupBy,
  useOutletNames,
  METRIC_LABEL,
  Panel,
  Segmented,
  Tile,
  Tiles,
  Trend,
  bucketKey,
  buckets,
  loadSales,
  pct,
  sum,
  teamOf,
  totals,
  useFilters,
  usePeople,
  type Col,
  type Metric,
  type SalesRow,
} from "./report";

// Sales funnel & conversion (docs/ui-briefs/14): replaces Pipeline, Consultants, Sources & Reasons and
// Walk-in Conversion. One set of filters; tiles compare with the period before; the funnel or the trend;
// a table that drills by consultant, team, branch, model or source.

type Group = "person" | "team" | "outlet" | "model" | "source";
type Breakdown = {
  kind: string;
  label: string;
  total: number;
  converted: number;
};
type Snapshot = {
  outlet_id: string;
  employee_id: string | null;
  open_enquiries: number;
  quoted_enquiries: number;
  awaiting_car: number;
  allotted: number;
  with_accounts: number;
  billed_not_delivered: number;
  on_hold: number;
  cancel_requested: number;
};
type Walk = {
  outlet: string;
  walkins: number;
  visitors: number;
  attended: number;
  converted: number;
  left_unattended: number;
  booked: number;
  avg_wait_min: number | null;
};

const MODE: Record<string, string> = {
  walk_in: "Walk-in",
  walkin: "Walk-in",
  phone: "Phone",
  web: "Website",
  website: "Website",
  referral: "Referral",
  social: "Social media",
  event: "Event",
  ctdms: "CTDMS",
};
const modeLabel = (s: string) => MODE[s] ?? titleCase(s);

export default function Sales() {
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
  const snap = useQuery(
    () =>
      rpcRows<Snapshot>("pipeline_snapshot", { p_outlet_id: f.outlet || null }),
    [f.outlet],
  );
  const why = useQuery(
    () =>
      rpcRows<Breakdown>("pipeline_breakdowns", {
        p_from: f.from,
        p_to: f.to,
        p_outlet_id: f.outlet || null,
      }),
    [f.from, f.to, f.outlet],
  );
  const walk = useQuery(
    () =>
      rpcRows<Walk>("walkin_conversion", {
        p_from: f.from,
        p_to: f.to,
        p_outlet_id: f.outlet || null,
      }),
    [f.from, f.to, f.outlet],
  );
  const [group, setGroup] = useState<Group>("person");
  const [chart, setChart] = useState<"funnel" | "trend">("funnel");
  const [trendOf, setTrendOf] = useState<Metric>("bookings");

  const ppl = people.data ?? [];
  const { lead } = useMemo(() => teamOf(ppl), [ppl]);
  const name = useMemo(() => new Map(ppl.map((p) => [p.id, p.name])), [ppl]);
  const outletName = useOutletNames();
  const models = useMemo(
    () => [...new Set((cur.data ?? []).map((r) => r.model))].sort(),
    [cur.data],
  );

  const keep = (r: { employee_id: string | null; model?: string }) =>
    (!f.person || r.employee_id === f.person) &&
    (!f.team ||
      (r.employee_id != null &&
        (lead.get(r.employee_id) === f.team || r.employee_id === f.team))) &&
    (!f.model || r.model === undefined || r.model === f.model);

  return (
    <div>
      <FilterBar
        f={f}
        show={["team", "person", "model"]}
        people={ppl}
        models={models}
      />
      <Loaded q={cur}>
        {(raw) => {
          const rows = raw.filter(keep);
          const t = totals(rows);
          const p = totals((prev.data ?? []).filter(keep));
          const conv = t.enquiries
            ? Math.round((t.bookings / t.enquiries) * 100)
            : 0;
          const pconv = p.enquiries
            ? Math.round((p.bookings / p.enquiries) * 100)
            : 0;
          const snapRows = (snap.data ?? []).filter((s) =>
            keep({ employee_id: s.employee_id }),
          );
          const openEnq = sum(
            snapRows,
            (s) => s.open_enquiries + s.quoted_enquiries,
          );
          const openBk = sum(
            snapRows,
            (s) =>
              s.awaiting_car +
              s.allotted +
              s.with_accounts +
              s.billed_not_delivered +
              s.on_hold +
              s.cancel_requested,
          );
          const funnel: Metric[] = [
            "enquiries",
            "test_drives",
            "quotes",
            "bookings",
            "billed",
            "delivered",
          ];
          const { b, keys } = buckets(f.from, f.to);
          const byBucket = new Map<string, number>();
          for (const r of rows)
            byBucket.set(
              bucketKey(r.day, b),
              (byBucket.get(bucketKey(r.day, b)) ?? 0) + r[trendOf],
            );

          // Drill-down rows
          const keyOf = (r: SalesRow) =>
            group === "person"
              ? (r.employee_id ?? "none")
              : group === "team"
                ? r.employee_id
                  ? (lead.get(r.employee_id) ?? r.employee_id)
                  : "none"
                : group === "outlet"
                  ? r.outlet_id
                  : group === "model"
                    ? r.model
                    : r.source;
          const labelOf = (k: string) =>
            group === "person"
              ? (name.get(k) ?? "Not assigned")
              : group === "team"
                ? k === "none"
                  ? "Not assigned"
                  : `${name.get(k) ?? "Unknown"}'s team`
                : group === "outlet"
                  ? (outletName.get(k) ?? "Unknown branch")
                  : group === "source"
                    ? modeLabel(k)
                    : k;
          const agg = groupBy(rows, keyOf);
          const openBy = new Map<string, { e: number; b: number }>();
          if (group === "person" || group === "team" || group === "outlet")
            for (const s of snapRows) {
              const k =
                group === "outlet"
                  ? s.outlet_id
                  : group === "person"
                    ? (s.employee_id ?? "none")
                    : s.employee_id
                      ? (lead.get(s.employee_id) ?? s.employee_id)
                      : "none";
              const o = openBy.get(k) ?? { e: 0, b: 0 };
              o.e += s.open_enquiries + s.quoted_enquiries;
              o.b +=
                s.awaiting_car +
                s.allotted +
                s.with_accounts +
                s.billed_not_delivered +
                s.on_hold +
                s.cancel_requested;
              openBy.set(k, o);
            }
          type D = {
            key: string;
            label: string;
            open?: { e: number; b: number };
          } & Record<Metric, number>;
          const drill: D[] = [...agg.entries()].map(([k, rs]) => ({
            key: k,
            label: labelOf(k),
            open: openBy.get(k),
            ...totals(rs),
          }));
          const showOpen =
            group === "person" || group === "team" || group === "outlet";
          const num = (m: Metric): Col<D> => ({
            key: m,
            label: METRIC_LABEL[m].replace(" (billed)", ""),
            value: (r) => r[m],
            right: true,
            total: t[m],
          });
          const cols: Col<D>[] = [
            {
              key: "label",
              label: {
                person: "Consultant",
                team: "Team",
                outlet: "Branch",
                model: "Model",
                source: "Source",
              }[group],
              value: (r) => r.label,
            },
            num("enquiries"),
            num("test_drives"),
            num("quotes"),
            num("bookings"),
            num("billed"),
            num("delivered"),
            num("cancelled"),
            num("lost"),
            {
              key: "conv",
              label: "Conversion",
              value: (r) =>
                r.enquiries ? Math.round((r.bookings / r.enquiries) * 100) : 0,
              render: (r) => pct(r.bookings, r.enquiries),
              right: true,
              total: pct(t.bookings, t.enquiries),
            },
            ...(showOpen
              ? [
                  {
                    key: "oe",
                    label: "Open enq.",
                    value: (r: D) => r.open?.e ?? 0,
                    right: true,
                    total: openEnq,
                  },
                  {
                    key: "ob",
                    label: "Open bkg.",
                    value: (r: D) => r.open?.b ?? 0,
                    right: true,
                    total: openBk,
                  },
                ]
              : []),
          ];
          const reasons = (kind: string) =>
            (why.data ?? [])
              .filter((x) => x.kind === kind)
              .sort((a, b2) => b2.total - a.total)
              .slice(0, 8)
              .map((x) => ({
                label: kind === "cancel_reason" ? titleCase(x.label) : x.label,
                value: x.total,
              }));

          return (
            <>
              <Tiles>
                <Tile
                  label="Enquiries"
                  value={t.enquiries}
                  prev={p.enquiries}
                />
                <Tile
                  label="Test drives"
                  value={t.test_drives}
                  prev={p.test_drives}
                  note={`${pct(t.test_drives, t.enquiries)} of enquiries`}
                />
                <Tile label="Quotes" value={t.quotes} prev={p.quotes} />
                <Tile label="Bookings" value={t.bookings} prev={p.bookings} />
                <Tile
                  label="Conversion"
                  value={conv}
                  prev={pconv}
                  display={t.enquiries ? `${conv}%` : "—"}
                  note="bookings ÷ enquiries"
                />
                <Tile
                  label="Retail (billed)"
                  value={t.billed}
                  prev={p.billed}
                />
                <Tile
                  label="Delivered"
                  value={t.delivered}
                  prev={p.delivered}
                />
                <Tile
                  label="Lost"
                  value={t.lost}
                  prev={p.lost}
                  lowerIsBetter
                  note={`${t.cancelled} bookings cancelled`}
                />
              </Tiles>

              <div className="mb-4 grid gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <Panel
                    title={
                      chart === "funnel"
                        ? "Funnel"
                        : `${METRIC_LABEL[trendOf]} by ${b}`
                    }
                    note={
                      chart === "funnel"
                        ? "Each step as a share of enquiries in the period. Steps count what happened in the period, so a booking may come from an older enquiry."
                        : "Hover a column for the number."
                    }
                    aside={
                      <div className="flex gap-2">
                        {chart === "trend" && (
                          <select
                            value={trendOf}
                            onChange={(e) =>
                              setTrendOf(e.target.value as Metric)
                            }
                            className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                            aria-label="Measure"
                          >
                            {(
                              [
                                "enquiries",
                                "test_drives",
                                "quotes",
                                "bookings",
                                "billed",
                                "delivered",
                                "lost",
                              ] as Metric[]
                            ).map((m) => (
                              <option key={m} value={m}>
                                {METRIC_LABEL[m]}
                              </option>
                            ))}
                          </select>
                        )}
                        <Segmented
                          value={chart}
                          onChange={setChart}
                          options={[
                            { id: "funnel", label: "Funnel" },
                            { id: "trend", label: "Trend" },
                          ]}
                        />
                      </div>
                    }
                  >
                    {chart === "funnel" ? (
                      <BarList
                        rows={funnel.map((m) => ({
                          label: METRIC_LABEL[m],
                          value: t[m],
                          note:
                            m === "enquiries"
                              ? undefined
                              : pct(t[m], t.enquiries),
                        }))}
                      />
                    ) : (
                      <Trend
                        points={keys.map((k) => ({
                          key: k,
                          value: byBucket.get(k) ?? 0,
                        }))}
                        b={b}
                        label={METRIC_LABEL[trendOf]}
                      />
                    )}
                  </Panel>
                </div>
                <Panel
                  title="Where enquiries come from"
                  note="Enquiries by source, and the share that booked."
                >
                  <BarList
                    rows={[...groupBy(rows, (r) => r.source).entries()]
                      .map(([k, rs]) => ({
                        label: modeLabel(k),
                        value: sum(rs, (r) => r.enquiries),
                        note:
                          pct(
                            sum(rs, (r) => r.bookings),
                            sum(rs, (r) => r.enquiries),
                          ) + " booked",
                      }))
                      .filter((x) => x.value > 0)
                      .sort((a, b2) => b2.value - a.value)
                      .slice(0, 8)}
                  />
                </Panel>
              </div>

              <Panel
                title="Drill down"
                note={
                  group === "person"
                    ? "Click a consultant to filter the whole report to them."
                    : "Open enquiries and bookings are as of now."
                }
                aside={
                  <Segmented
                    value={group}
                    onChange={setGroup}
                    options={[
                      { id: "person", label: "Consultant" },
                      { id: "team", label: "Team" },
                      { id: "outlet", label: "Branch" },
                      { id: "model", label: "Model" },
                      { id: "source", label: "Source" },
                    ]}
                  />
                }
              >
                <DrillTable
                  cols={cols}
                  rows={drill}
                  rowKey={(r) => r.key}
                  sortBy="bookings"
                  exportName={`Sales by ${group}`}
                  onRow={
                    group === "person"
                      ? (r) => r.key !== "none" && f.set({ person: r.key })
                      : group === "team"
                        ? (r) =>
                            r.key !== "none" &&
                            f.set({ team: r.key, person: "" })
                        : group === "model"
                          ? (r) => f.set({ model: r.key })
                          : undefined
                  }
                />
              </Panel>

              <div className="mt-4 grid gap-4 lg:grid-cols-3">
                <Panel
                  title="Why enquiries were lost"
                  note="Branch and period only."
                >
                  <BarList
                    rows={reasons("lost_reason")}
                    empty="No enquiries lost in this period."
                  />
                </Panel>
                <Panel
                  title="Why bookings were cancelled"
                  note="Branch and period only."
                >
                  <BarList
                    rows={reasons("cancel_reason")}
                    empty="No cancellations in this period."
                  />
                </Panel>
                <Panel
                  title="Showroom walk-ins"
                  note="From the reception register: walk-in → enquiry → booking."
                >
                  <WalkIns rows={walk.data ?? []} />
                </Panel>
              </div>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

function WalkIns({ rows }: { rows: Walk[] }) {
  if (rows.length === 0)
    return (
      <p className="py-6 text-center text-sm text-slate-500">
        No walk-ins in this period.
      </p>
    );
  const w = sum(rows, (r) => r.walkins);
  const c = sum(rows, (r) => r.converted);
  const bk = sum(rows, (r) => r.booked);
  const left = sum(rows, (r) => r.left_unattended);
  return (
    <div>
      <BarList
        rows={[
          { label: "Walk-ins", value: w },
          { label: "Became enquiries", value: c, note: pct(c, w) },
          { label: "Booked", value: bk, note: pct(bk, w) },
          { label: "Left unattended", value: left, note: pct(left, w) },
        ]}
      />
      {rows.length > 1 && (
        <table className="mt-3 w-full text-xs">
          <tbody>
            {rows.map((r) => (
              <tr key={r.outlet} className="border-t border-slate-100">
                <td className="py-1 text-slate-600">{r.outlet}</td>
                <td className="py-1 text-right tabular-nums">{r.walkins} in</td>
                <td className="py-1 text-right tabular-nums">
                  {pct(r.booked, r.walkins)} booked
                </td>
                <td className="py-1 text-right tabular-nums text-slate-500">
                  {r.avg_wait_min != null ? `${r.avg_wait_min} min wait` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

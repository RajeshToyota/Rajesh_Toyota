import { useMemo } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { can } from "@/lib/rbac";
import { Loaded, rpcRows, titleCase } from "@/ui";
import {
  BarList,
  DrillTable,
  FilterBar,
  Panel,
  Segmented,
  Tile,
  Tiles,
  groupBy,
  inrShort,
  pct,
  sum,
  useFilters,
  useOutletNames,
  usePeople,
  type Filters,
} from "./report";

// Operational reports (docs/ui-briefs/14): stock ageing, follow-up compliance, approvals turnaround
// and margin, each in the shared template. Each section shows only to people with its report right.

const SECTIONS = [
  { id: "ageing", label: "Stock ageing", module: "rpt_stock_ageing" },
  { id: "followups", label: "Follow-ups", module: "rpt_followups" },
  { id: "approvals", label: "Approvals", module: "rpt_approvals" },
  { id: "margin", label: "Margin", module: "rpt_margin" },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

export default function Operations() {
  const f = useFilters();
  const mine = SECTIONS.filter((s) => can(s.module));
  const section = (mine.find((s) => s.id === f.get("view"))?.id ??
    mine[0]?.id) as Section | undefined;
  if (!section)
    return (
      <p className="text-sm text-slate-500">You have no operational reports.</p>
    );
  return (
    <div>
      <div className="mb-3">
        <Segmented
          value={section}
          onChange={(v) => f.set({ view: v === mine[0].id ? "" : v })}
          options={mine.map((s) => ({ id: s.id, label: s.label }))}
        />
      </div>
      {section === "ageing" && <Ageing f={f} />}
      {section === "followups" && <Followups f={f} />}
      {section === "approvals" && <Approvals f={f} />}
      {section === "margin" && <Margin f={f} />}
    </div>
  );
}

// ---- Stock ageing ------------------------------------------------------------------------------

type AgeRow = {
  outlet_id: string;
  source: string;
  age_band: string;
  cars: number;
  free_cars: number;
  interest: number;
  invoice_value: number;
};
const BANDS = ["0-30", "31-60", "61-90", "90+", "unknown"];

function Ageing({ f }: { f: Filters }) {
  const q = useQuery(
    () => rpcRows<AgeRow>("stock_ageing", { p_outlet_id: f.outlet || null }),
    [f.outlet],
  );
  const outlets = useOutletNames();
  return (
    <div>
      <FilterBar f={f} period={false}>
        <span className="text-xs text-slate-500">
          Unbilled cars as of today.
        </span>
      </FilterBar>
      <Loaded q={q}>
        {(rows) => {
          const cars = sum(rows, (r) => r.cars);
          const old = rows.filter((r) => r.age_band === "90+");
          const transit = sum(
            rows.filter((r) => r.source === "transit"),
            (r) => r.cars,
          );
          type D = { id: string; name: string } & Record<string, number>;
          const byOutlet: D[] = [
            ...groupBy(rows, (r) => r.outlet_id).entries(),
          ].map(([id, rs]) => {
            const d: D = { id, name: outlets.get(id) ?? "Unknown branch" } as D;
            for (const band of BANDS) {
              const b = rs.filter((r) => r.age_band === band);
              d[band] = sum(b, (r) => r.cars);
              d[`${band}_free`] = sum(b, (r) => r.free_cars);
            }
            d.cars = sum(rs, (r) => r.cars);
            d.interest = sum(rs, (r) => Number(r.interest));
            d.value = sum(rs, (r) => Number(r.invoice_value));
            return d;
          });
          return (
            <>
              <Tiles>
                <Tile
                  label="Unbilled cars"
                  value={cars}
                  note={`${transit} in transit`}
                />
                <Tile
                  label="Free (not allotted)"
                  value={sum(rows, (r) => r.free_cars)}
                  note={pct(
                    sum(rows, (r) => r.free_cars),
                    cars,
                  )}
                />
                <Tile
                  label="Over 90 days"
                  value={sum(old, (r) => r.cars)}
                  note={`${sum(old, (r) => r.free_cars)} of them free`}
                />
                <Tile
                  label="Stock value"
                  value={null}
                  display={inrShort(sum(rows, (r) => Number(r.invoice_value)))}
                />
                <Tile
                  label="Interest to date"
                  value={null}
                  display={inrShort(sum(rows, (r) => Number(r.interest)))}
                  note={`${inrShort(sum(old, (r) => Number(r.interest)))} on 90+ day cars`}
                />
              </Tiles>
              <div className="mb-4 grid gap-4 lg:grid-cols-2">
                <Panel title="Cars by age" note="Days since the TKM invoice.">
                  <BarList
                    rows={BANDS.map((band) => ({
                      label:
                        band === "unknown" ? "No invoice date" : `${band} days`,
                      value: sum(
                        rows.filter((r) => r.age_band === band),
                        (r) => r.cars,
                      ),
                      note: `${sum(
                        rows.filter((r) => r.age_band === band),
                        (r) => r.free_cars,
                      )} free`,
                    })).filter((x) => x.value > 0)}
                  />
                </Panel>
                <Panel
                  title="Interest by age"
                  note="What carrying each age band has cost so far."
                >
                  <BarList
                    format={inrShort}
                    rows={BANDS.map((band) => ({
                      label:
                        band === "unknown" ? "No invoice date" : `${band} days`,
                      value: sum(
                        rows.filter((r) => r.age_band === band),
                        (r) => Number(r.interest),
                      ),
                    })).filter((x) => x.value > 0)}
                  />
                </Panel>
              </div>
              <DrillTable
                exportName="Stock ageing"
                rows={byOutlet}
                rowKey={(r) => r.id}
                sortBy="cars"
                cols={[
                  { key: "name", label: "Branch", value: (r) => r.name },
                  ...BANDS.slice(0, 4).map((band) => ({
                    key: band,
                    label: `${band} days`,
                    right: true,
                    value: (r: D) => r[band],
                    render: (r: D) => (
                      <span
                        className={
                          band === "90+" && r[band]
                            ? "font-medium text-red-700"
                            : ""
                        }
                      >
                        {r[band]}{" "}
                        <span className="text-xs text-slate-400">
                          ({r[`${band}_free`]} free)
                        </span>
                      </span>
                    ),
                    total: sum(
                      rows.filter((x) => x.age_band === band),
                      (x) => x.cars,
                    ),
                  })),
                  {
                    key: "cars",
                    label: "Cars",
                    value: (r) => r.cars,
                    right: true,
                    total: cars,
                  },
                  {
                    key: "value",
                    label: "Value",
                    value: (r) => Math.round(r.value),
                    render: (r) => inrShort(r.value),
                    right: true,
                    total: inrShort(sum(rows, (r) => Number(r.invoice_value))),
                  },
                  {
                    key: "interest",
                    label: "Interest",
                    value: (r) => Math.round(r.interest),
                    render: (r) => inrShort(r.interest),
                    right: true,
                    total: inrShort(sum(rows, (r) => Number(r.interest))),
                  },
                ]}
              />
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

// ---- Follow-up compliance ---------------------------------------------------------------------

type Comp = {
  employee_id: string;
  employee: string;
  outlet: string | null;
  logged: number;
  on_time: number;
  late: number;
  overdue_now: number;
  open_enquiries: number;
};

function Followups({ f }: { f: Filters }) {
  const q = useQuery(
    () =>
      rpcRows<Comp>("followup_compliance", {
        p_from: f.from,
        p_to: f.to,
        p_outlet_id: f.outlet || null,
      }),
    [f.from, f.to, f.outlet],
  );
  const people = usePeople();
  return (
    <div>
      <FilterBar f={f} show={["team"]} people={people.data ?? []} />
      <Loaded q={q}>
        {(all) => {
          const lead = new Map(
            (people.data ?? []).map((p) => [p.id, p.reports_to_employee_id]),
          );
          const rows = all.filter(
            (r) =>
              !f.team ||
              lead.get(r.employee_id) === f.team ||
              r.employee_id === f.team,
          );
          const logged = sum(rows, (r) => r.logged);
          const onTime = sum(rows, (r) => r.on_time);
          return (
            <>
              <Tiles>
                <Tile label="Follow-ups logged" value={logged} />
                <Tile
                  label="On time"
                  value={null}
                  display={pct(onTime, logged)}
                  note={`${onTime} of ${logged}`}
                />
                <Tile label="Late" value={sum(rows, (r) => r.late)} />
                <Tile
                  label="Overdue right now"
                  value={sum(rows, (r) => r.overdue_now)}
                  note={`across ${sum(rows, (r) => r.open_enquiries)} open enquiries`}
                />
              </Tiles>
              <div className="mb-4">
                <Panel
                  title="On-time rate by consultant"
                  note="Day 1 / 4 / 7 follow-ups done by their due time, lowest first."
                >
                  <BarList
                    format={(n) => `${n}%`}
                    rows={rows
                      .filter((r) => r.logged > 0)
                      .map((r) => ({
                        label: r.employee,
                        value: Math.round((r.on_time / r.logged) * 100),
                        note: `${r.overdue_now} overdue`,
                      }))
                      .sort((a, b) => a.value - b.value)
                      .slice(0, 12)}
                    empty="No follow-ups logged in this period."
                  />
                </Panel>
              </div>
              <DrillTable
                exportName="Follow-up compliance"
                rows={rows}
                rowKey={(r) => r.employee_id}
                sortBy="overdue"
                cols={[
                  {
                    key: "employee",
                    label: "Consultant",
                    value: (r) => r.employee,
                  },
                  { key: "outlet", label: "Branch", value: (r) => r.outlet },
                  {
                    key: "logged",
                    label: "Logged",
                    value: (r) => r.logged,
                    right: true,
                    total: logged,
                  },
                  {
                    key: "on_time",
                    label: "On time",
                    value: (r) => r.on_time,
                    render: (r) => `${r.on_time} (${pct(r.on_time, r.logged)})`,
                    right: true,
                    total: `${onTime} (${pct(onTime, logged)})`,
                  },
                  {
                    key: "late",
                    label: "Late",
                    value: (r) => r.late,
                    right: true,
                    total: sum(rows, (r) => r.late),
                  },
                  {
                    key: "overdue",
                    label: "Overdue now",
                    value: (r) => r.overdue_now,
                    render: (r) => (
                      <span
                        className={
                          r.overdue_now ? "font-medium text-red-700" : ""
                        }
                      >
                        {r.overdue_now}
                      </span>
                    ),
                    right: true,
                    total: sum(rows, (r) => r.overdue_now),
                  },
                  {
                    key: "open",
                    label: "Open enquiries",
                    value: (r) => r.open_enquiries,
                    right: true,
                    total: sum(rows, (r) => r.open_enquiries),
                  },
                ]}
              />
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

// ---- Approvals turnaround -----------------------------------------------------------------------

type Appr = {
  id: string;
  stage: string | null;
  status: string;
  required_role: string | null;
  requested_by: string | null;
  approver: string | null;
  customer_name: string | null;
  discount: number | null;
  created_at: string;
  decided_at: string | null;
  hours: number;
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const hrs = (h: number | null) =>
  h == null
    ? "—"
    : h < 1
      ? `${Math.round(h * 60)} min`
      : h < 48
        ? `${Math.round(h * 10) / 10} h`
        : `${Math.round(h / 24)} days`;

function Approvals({ f }: { f: Filters }) {
  const q = useQuery(
    () =>
      rpcRows<Appr>("approvals_turnaround", {
        p_from: f.from,
        p_to: f.to,
        p_outlet_id: f.outlet || null,
      }),
    [f.from, f.to, f.outlet],
  );
  return (
    <div>
      <FilterBar f={f} />
      <Loaded q={q}>
        {(rows) => {
          const decided = rows.filter((r) => r.decided_at);
          const pending = rows.filter((r) => !r.decided_at);
          type D = {
            key: string;
            n: number;
            approved: number;
            rejected: number;
            pending: number;
            med: number | null;
            slowest: number;
          };
          const byRole: D[] = [
            ...groupBy(rows, (r) => r.required_role ?? "Not set").entries(),
          ].map(([key, rs]) => ({
            key,
            n: rs.length,
            approved: rs.filter((r) => r.status === "approved").length,
            rejected: rs.filter((r) => r.status === "rejected").length,
            pending: rs.filter((r) => !r.decided_at).length,
            med: median(
              rs.filter((r) => r.decided_at).map((r) => Number(r.hours)),
            ),
            slowest: Math.max(
              0,
              ...rs.filter((r) => r.decided_at).map((r) => Number(r.hours)),
            ),
          }));
          return (
            <>
              <Tiles>
                <Tile label="Approval requests" value={rows.length} />
                <Tile
                  label="Decided"
                  value={decided.length}
                  note={`${decided.filter((r) => r.status === "approved").length} approved · ${decided.filter((r) => r.status === "rejected").length} rejected`}
                />
                <Tile
                  label="Typical wait"
                  value={null}
                  display={hrs(median(decided.map((r) => Number(r.hours))))}
                  note="median, request to decision"
                />
                <Tile
                  label="Still waiting"
                  value={pending.length}
                  note={
                    pending.length
                      ? `oldest ${hrs(Math.max(...pending.map((r) => Number(r.hours))))}`
                      : undefined
                  }
                />
              </Tiles>
              <div className="mb-4 grid gap-4 lg:grid-cols-2">
                <Panel
                  title="Typical wait by approver"
                  note="Median hours from request to decision."
                >
                  <BarList
                    format={(n) => hrs(n)}
                    rows={byRole
                      .filter((r) => r.med != null)
                      .map((r) => ({
                        label: r.key,
                        value: r.med ?? 0,
                        note: `${r.n} req.`,
                      }))
                      .sort((a, b) => b.value - a.value)}
                    empty="No decided approvals in this period."
                  />
                </Panel>
                <Panel
                  title="Waiting now"
                  note="Requests from this period not yet decided, oldest first."
                >
                  {pending.length === 0 ? (
                    <p className="py-6 text-center text-sm text-slate-500">
                      Nothing waiting.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                      {[...pending]
                        .sort((a, b) => Number(b.hours) - Number(a.hours))
                        .slice(0, 8)
                        .map((r) => (
                          <li
                            key={r.id}
                            className="flex justify-between gap-2 py-1.5"
                          >
                            <span>
                              {r.customer_name ?? "—"}{" "}
                              <span className="text-xs text-slate-500">
                                · {titleCase(r.stage ?? "")} · asked by{" "}
                                {r.requested_by ?? "—"} · for{" "}
                                {r.required_role ?? "—"}
                              </span>
                            </span>
                            <span className="whitespace-nowrap font-medium text-red-700">
                              {hrs(Number(r.hours))}
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </Panel>
              </div>
              <DrillTable
                exportName="Approvals turnaround"
                rows={byRole}
                rowKey={(r) => r.key}
                sortBy="n"
                cols={[
                  { key: "key", label: "Approver", value: (r) => r.key },
                  {
                    key: "n",
                    label: "Requests",
                    value: (r) => r.n,
                    right: true,
                    total: rows.length,
                  },
                  {
                    key: "approved",
                    label: "Approved",
                    value: (r) => r.approved,
                    right: true,
                    total: rows.filter((r) => r.status === "approved").length,
                  },
                  {
                    key: "rejected",
                    label: "Rejected",
                    value: (r) => r.rejected,
                    right: true,
                    total: rows.filter((r) => r.status === "rejected").length,
                  },
                  {
                    key: "pending",
                    label: "Waiting",
                    value: (r) => r.pending,
                    right: true,
                    total: pending.length,
                  },
                  {
                    key: "med",
                    label: "Typical wait",
                    value: (r) => r.med ?? -1,
                    render: (r) => hrs(r.med),
                    right: true,
                    total: hrs(median(decided.map((r) => Number(r.hours)))),
                  },
                  {
                    key: "slowest",
                    label: "Slowest",
                    value: (r) => r.slowest,
                    render: (r) => (r.slowest ? hrs(r.slowest) : "—"),
                    right: true,
                  },
                ]}
              />
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

// ---- Margin -------------------------------------------------------------------------------------

type Bk = {
  dealer_margin: number | null;
  total_amount: number | null;
  outlet_id: string;
  employee_id: string | null;
  variant: { models: { name: string } | null } | null;
};

function Margin({ f }: { f: Filters }) {
  const people = usePeople();
  const outlets = useOutletNames();
  const q = useQuery(async () => {
    let query = supabase
      .from("bookings")
      .select(
        "dealer_margin, total_amount, outlet_id, employee_id, variant:variant_id(models(name))",
      )
      .neq("status", "cancelled")
      .gte("created_at", `${f.from}T00:00:00+05:30`)
      .lte("created_at", `${f.to}T23:59:59+05:30`);
    if (f.outlet) query = query.eq("outlet_id", f.outlet);
    return must(await query) as unknown as Bk[];
  }, [f.from, f.to, f.outlet]);
  const name = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p.name])),
    [people.data],
  );
  const by = (f.get("by") || "outlet") as "outlet" | "person" | "model";
  return (
    <div>
      <FilterBar f={f} show={["person"]} people={people.data ?? []} />
      <Loaded q={q}>
        {(all) => {
          const rows = all.filter(
            (r) => !f.person || r.employee_id === f.person,
          );
          const margin = sum(rows, (r) => Number(r.dealer_margin ?? 0));
          const revenue = sum(rows, (r) => Number(r.total_amount ?? 0));
          const keyOf = (r: Bk) =>
            by === "outlet"
              ? r.outlet_id
              : by === "person"
                ? (r.employee_id ?? "none")
                : (r.variant?.models?.name ?? "Not mapped");
          const label = (k: string) =>
            by === "outlet"
              ? (outlets.get(k) ?? "Unknown")
              : by === "person"
                ? (name.get(k) ?? "Not assigned")
                : k;
          type D = {
            key: string;
            label: string;
            n: number;
            revenue: number;
            margin: number;
          };
          const grouped: D[] = [...groupBy(rows, keyOf).entries()].map(
            ([key, rs]) => ({
              key,
              label: label(key),
              n: rs.length,
              revenue: sum(rs, (r) => Number(r.total_amount ?? 0)),
              margin: sum(rs, (r) => Number(r.dealer_margin ?? 0)),
            }),
          );
          return (
            <>
              <Tiles>
                <Tile label="Bookings" value={rows.length} />
                <Tile
                  label="Booking value"
                  value={null}
                  display={inrShort(revenue)}
                />
                <Tile
                  label="Dealer margin"
                  value={null}
                  display={inrShort(margin)}
                />
                <Tile
                  label="Margin per car"
                  value={null}
                  display={rows.length ? inrShort(margin / rows.length) : "—"}
                  note={
                    revenue
                      ? `${((margin / revenue) * 100).toFixed(1)}% of value`
                      : undefined
                  }
                />
              </Tiles>
              <div className="mb-4">
                <Panel
                  title="Margin per car"
                  note="Average dealer margin on bookings made in the period (cancelled excluded)."
                  aside={
                    <Segmented
                      value={by}
                      onChange={(v) => f.set({ by: v === "outlet" ? "" : v })}
                      options={[
                        { id: "outlet", label: "Branch" },
                        { id: "person", label: "Consultant" },
                        { id: "model", label: "Model" },
                      ]}
                    />
                  }
                >
                  <BarList
                    format={inrShort}
                    rows={grouped
                      .filter((g) => g.n > 0)
                      .map((g) => ({
                        label: g.label,
                        value: g.margin / g.n,
                        note: `${g.n} cars`,
                      }))
                      .sort((a, b) => b.value - a.value)
                      .slice(0, 12)}
                    empty="No bookings in this period."
                  />
                </Panel>
              </div>
              <DrillTable
                exportName={`Margin by ${by}`}
                rows={grouped}
                rowKey={(r) => r.key}
                sortBy="margin"
                cols={[
                  {
                    key: "label",
                    label: {
                      outlet: "Branch",
                      person: "Consultant",
                      model: "Model",
                    }[by],
                    value: (r) => r.label,
                  },
                  {
                    key: "n",
                    label: "Bookings",
                    value: (r) => r.n,
                    right: true,
                    total: rows.length,
                  },
                  {
                    key: "revenue",
                    label: "Value",
                    value: (r) => Math.round(r.revenue),
                    render: (r) => inrShort(r.revenue),
                    right: true,
                    total: inrShort(revenue),
                  },
                  {
                    key: "margin",
                    label: "Margin",
                    value: (r) => Math.round(r.margin),
                    render: (r) => inrShort(r.margin),
                    right: true,
                    total: inrShort(margin),
                  },
                  {
                    key: "per",
                    label: "Per car",
                    value: (r) => Math.round(r.margin / Math.max(1, r.n)),
                    render: (r) => inrShort(r.margin / Math.max(1, r.n)),
                    right: true,
                    total: rows.length ? inrShort(margin / rows.length) : "—",
                  },
                ]}
              />
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

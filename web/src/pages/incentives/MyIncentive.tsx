import type { ReactNode } from "react";
import { useQuery } from "@/lib/query";
import { Chip, Loaded, inr, rpc, rpcRows } from "@/ui";
import { HELD, KINDS, monthLabel } from "./shared";

// My incentive (docs/ui-briefs/15): this month so far against target, what it is worth now, the gates
// that decide whether it is paid, and what would earn more. Built for a phone first.

type Line = { month: string; status: string; kind: string; gross: number; eligible: boolean; ineligible_reason: string | null; release_now: number; held: number; held_until: string | null; held_released_at: string | null; basis: Record<string, unknown> };
type Now = {
  month: string;
  role: string | null;
  scheme: string | null;
  units: number;
  target: number | null;
  models: { model: string; cars: number }[];
  pipeline: number;
  days_left: number;
  rate?: number;
  base_rate?: number;
  focus_bonus?: number;
  focus_models?: { model: string; bonus: number }[];
  cap?: number | null;
  gross?: number;
  release_now_pct?: number;
  held_until?: string | null;
  next?: { min_units: number; per_unit: number; cars_to_go: number; gross_at: number } | null;
  gates?: {
    digital_checkin: { required: boolean; met: boolean };
    lead_checks: { required: number; done: number; counted_from_followups: boolean };
    assessment: { required: boolean; met: boolean };
  };
};

export default function MyIncentive() {
  const now = useQuery(() => rpc<Now>("my_incentive_now", {}, { refresh: false }), []);
  const history = useQuery(() => rpcRows<Line>("my_incentive", { p_months: 12 }), []);
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-semibold text-slate-900">My incentive</h1>
      <Loaded q={now}>{(n) => <ThisMonth n={n} />}</Loaded>
      <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-900">Last 12 months</h2>
      <Loaded q={history}>{(rows) => <History rows={rows} />}</Loaded>
    </div>
  );
}

function Ring({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0" role="img" aria-label={`${value} of ${max} cars`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="#e2e8f0" strokeWidth="10" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="#2563eb" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${pct * c} ${c}`} transform="rotate(-90 50 50)" />
      <text x="50" y="49" textAnchor="middle" className="fill-slate-900" fontSize="24" fontWeight="600">
        {value}
      </text>
      <text x="50" y="66" textAnchor="middle" className="fill-slate-500" fontSize="10">
        of {max} cars
      </text>
    </svg>
  );
}

function Panel({ title, children, className = "" }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-4 ${className}`}>
      {title && <h2 className="mb-2 text-sm font-semibold text-slate-900">{title}</h2>}
      {children}
    </section>
  );
}

function ThisMonth({ n }: { n: Now }) {
  const g = n.gates;
  const gates = g
    ? [
        g.digital_checkin.required && { label: "Digital check-in", met: g.digital_checkin.met, detail: g.digital_checkin.met ? "Done" : "Not recorded yet" },
        g.lead_checks.required > 0 && {
          label: "Lead checks",
          met: g.lead_checks.done >= g.lead_checks.required,
          detail: `${g.lead_checks.done} of ${g.lead_checks.required}`,
          note: g.lead_checks.counted_from_followups ? "Counted as days with a follow-up logged" : undefined,
        },
        g.assessment.required && { label: "Learning assessment", met: g.assessment.met, detail: g.assessment.met ? "Passed" : "Not passed yet" },
      ].filter((x): x is { label: string; met: boolean; detail: string; note?: string } => !!x)
    : [];
  const missed = gates.filter((x) => !x.met).length;
  const gross = Number(n.gross ?? 0);
  const pctNow = Number(n.release_now_pct ?? 100);
  const withSalary = Math.round((gross * pctNow) / 100);
  const target = Number(n.target ?? 0);
  const capped = n.cap != null && gross >= Number(n.cap);

  return (
    <>
      <p className="mb-3 text-sm text-slate-500">
        {monthLabel(n.month)} · {n.days_left} day{n.days_left === 1 ? "" : "s"} left{n.scheme ? ` · ${n.scheme}` : ""}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <Panel className="flex items-center gap-4">
          {target > 0 ? (
            <Ring value={n.units} max={target} />
          ) : (
            <div className="flex h-28 w-28 shrink-0 flex-col items-center justify-center rounded-full border-[10px] border-slate-200">
              <span className="text-2xl font-semibold">{n.units}</span>
              <span className="text-[10px] text-slate-500">cars</span>
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs text-slate-500">Earned so far</div>
            <div className="text-3xl font-semibold tracking-tight text-slate-900">{n.scheme ? inr(gross) : "—"}</div>
            {n.scheme ? (
              <div className="mt-1 text-xs text-slate-600">
                {n.units} × {inr(n.rate ?? 0)}
                {Number(n.focus_bonus) > 0 && ` + focus ${inr(n.focus_bonus)}`}
                {capped && " (capped)"}
              </div>
            ) : (
              <div className="mt-1 text-xs text-slate-600">No incentive scheme applies to your role this month.</div>
            )}
            {target > 0 && <div className="mt-1 text-xs text-slate-500">{n.units >= target ? "Target reached" : `${target - n.units} to target`}</div>}
          </div>
        </Panel>

        {n.scheme && (
          <Panel title="When it is paid">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-xs text-slate-500">With salary</div>
                <div className="font-semibold">{inr(withSalary)}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-xs text-slate-500">Held{n.held_until ? ` for ${HELD[n.held_until] ?? n.held_until}` : ""}</div>
                <div className="font-semibold">{inr(gross - withSalary)}</div>
              </div>
            </div>
            {missed > 0 ? (
              <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-800">Not payable while {missed} gate{missed === 1 ? " is" : "s are"} missed.</p>
            ) : (
              <p className="mt-2 text-xs text-slate-500">Paid once the month's run is approved.</p>
            )}
          </Panel>
        )}

        {gates.length > 0 && (
          <Panel title="Gates">
            <ul className="space-y-2">
              {gates.map((x) => (
                <li key={x.label} className="flex items-start gap-2 text-sm">
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs text-white ${x.met ? "bg-emerald-600" : "bg-amber-500"}`} aria-hidden>
                    {x.met ? "✓" : "!"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{x.label}</span>
                    {x.note && <span className="block text-xs text-slate-500">{x.note}</span>}
                  </span>
                  <span className="whitespace-nowrap text-xs text-slate-600">{x.detail}</span>
                </li>
              ))}
            </ul>
            {missed > 0 && <p className="mt-2 text-xs text-slate-500">Check-in and the assessment are recorded by your branch head.</p>}
          </Panel>
        )}

        {n.scheme && (
          <Panel title="To earn more">
            <ul className="space-y-2 text-sm">
              {n.next && (
                <li>
                  Sell <b>{n.next.cars_to_go}</b> more car{n.next.cars_to_go === 1 ? "" : "s"} and every car pays <b>{inr(n.next.per_unit)}</b>: the month would be worth <b>{inr(n.next.gross_at)}</b>
                  <span className="text-emerald-700"> (+{inr(n.next.gross_at - gross)})</span>.
                </li>
              )}
              {!n.next && !capped && <li>You are on the top slab: every car adds {inr(n.rate ?? 0)}.</li>}
              {capped && <li>You have reached the month's cap of {inr(n.cap)}.</li>}
              {n.pipeline > 0 && (
                <li>
                  <b>{n.pipeline}</b> of your booking{n.pipeline === 1 ? " has" : "s have"} a car allotted but not invoiced. Get {n.pipeline === 1 ? "it" : "them"} invoiced in the next {n.days_left} day{n.days_left === 1 ? "" : "s"}.
                </li>
              )}
              {gates.filter((x) => !x.met).map((x) => (
                <li key={x.label}>Complete <b>{x.label.toLowerCase()}</b> ({x.detail.toLowerCase()}).</li>
              ))}
              {(n.focus_models ?? []).length > 0 && (
                <li>
                  Focus models pay extra per car:
                  <div className="mt-1 flex flex-wrap gap-1">
                    {n.focus_models!.map((f) => (
                      <Chip key={f.model} tone="blue">
                        {f.model} +{inr(f.bonus)}
                      </Chip>
                    ))}
                  </div>
                </li>
              )}
            </ul>
          </Panel>
        )}

        {n.models.length > 0 && (
          <Panel title="Cars this month">
            <ul className="space-y-1.5">
              {n.models.map((m) => (
                <li key={m.model} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-2 text-sm">
                  <span className="truncate">{m.model}</span>
                  <span className="h-2 rounded bg-slate-100">
                    <span className="block h-2 rounded bg-blue-600" style={{ width: `${(m.cars / Math.max(...n.models.map((x) => x.cars))) * 100}%` }} />
                  </span>
                  <span className="text-right tabular-nums">{m.cars}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </>
  );
}

function History({ rows }: { rows: Line[] }) {
  if (rows.length === 0) return <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">No incentive calculated for you yet.</p>;
  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
      {rows.map((r, i) => (
        <li key={i} className="px-4 py-2.5 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{monthLabel(r.month)}</span>
            <span className="font-semibold tabular-nums">{inr(r.gross)}</span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-3 text-xs text-slate-500">
            <span>
              {KINDS[r.kind] ?? r.kind}
              {r.basis?.units != null && ` · ${String(r.basis.units)} cars`}
            </span>
            <span className="text-right">
              {inr(r.release_now)} with salary
              {Number(r.held) > 0 && ` · ${inr(r.held)} ${r.held_released_at ? "released" : "held"}`}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="text-xs text-amber-800">{!r.eligible && r.ineligible_reason}</span>
            <Chip tone={r.status === "approved" ? "emerald" : "amber"}>{r.status === "approved" ? "Approved" : "Not approved yet"}</Chip>
          </div>
        </li>
      ))}
    </ul>
  );
}

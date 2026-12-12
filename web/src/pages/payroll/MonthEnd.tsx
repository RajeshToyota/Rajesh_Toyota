import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { refreshPages } from "@/compat/refresh";
import { Card, Chip, ErrorBox, Loaded, RunButton, Select, Stat, fmtDate, fmtDateTime, inputCls, inr, rpc, type Tone } from "@/ui";
import { RunPanel } from "@/pages/incentives/Runs";
import { TabBar, monthLabel, useMonthParam } from "@/pages/incentives/shared";
import { PayLines, exportBank, printSlips, type Emp, type Entry } from "./Payroll";

// Payroll month-end (docs/ui-briefs/15) as five steps, each with its own check:
// attendance → incentives → calculate and review the exceptions → lock → slips and the bank file.

type Payee = Emp & { is_active: boolean; exit_date: string | null; payment_type: string; bank_account_no: string | null; bank_ifsc: string | null; monthly_salary: number };
type Attendance = { employee_id: string; present_days: number; leave_days: number };
type MonthData = {
  payees: Payee[];
  emps: Emp[];
  attendance: Attendance[];
  run: { status: string; calculated_at: string | null; locked_at: string | null } | null;
  entries: Entry[];
  incentive: { status: string } | null;
  allowance: number;
};

async function loadMonth(month: string): Promise<MonthData> {
  const [emps, salaries, attendance, run, entries, incentive, cfg] = await Promise.all([
    supabase.from("employees").select("id, name, employee_code, role_id, is_active, exit_date, roles(name)").order("name"),
    supabase.from("employee_salary").select("employee_id, monthly_salary, payment_type, bank_account_no, bank_ifsc"),
    supabase.from("payroll_attendance").select("employee_id, present_days, leave_days").eq("month", month),
    supabase.from("payroll_runs").select("status, calculated_at, locked_at").eq("month", month).maybeSingle(),
    supabase.from("payroll_entries").select("*").eq("month", month),
    supabase.from("incentive_runs").select("status").eq("month", month).neq("status", "cancelled").maybeSingle(),
    supabase.from("payroll_config").select("paid_leave_allowance").maybeSingle(),
  ]);
  const all = must(emps) as unknown as (Emp & { is_active: boolean; exit_date: string | null })[];
  const sal = must(salaries) as { employee_id: string; monthly_salary: number; payment_type: string; bank_account_no: string | null; bank_ifsc: string | null }[];
  // The same people calculate_payroll pays: a salary on file, and working or left during this month.
  const payees = sal
    .flatMap((s): Payee[] => {
      const e = all.find((x) => x.id === s.employee_id);
      return e && (e.is_active || (e.exit_date ?? "") >= month) ? [{ ...e, ...s }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    payees,
    emps: all,
    attendance: must(attendance) as Attendance[],
    run: must(run) as MonthData["run"],
    entries: must(entries) as Entry[],
    incentive: must(incentive) as MonthData["incentive"],
    allowance: (must(cfg) as { paid_leave_allowance: number } | null)?.paid_leave_allowance ?? 4,
  };
}

type Issue = { tone: Tone; who?: string; text: string; fix?: ReactNode };

function issuesFor(d: MonthData, goTo: (s: StepId) => void): Issue[] {
  const out: Issue[] = [];
  const fixAttendance = <button type="button" className="underline" onClick={() => goTo("attendance")}>Enter attendance</button>;
  const payTab = (id: string) => <Link className="underline" to={`/people/${id}?tab=pay`}>Open pay details</Link>;
  if (d.incentive?.status !== "approved")
    out.push({ tone: "amber", text: d.incentive ? "The incentive run is not approved, so no incentive is in this payroll." : "No incentive run for this month, so no incentive is in this payroll.", fix: <button type="button" className="underline" onClick={() => goTo("incentives")}>Go to incentives</button> });
  for (const p of d.payees) {
    if (!d.attendance.some((a) => a.employee_id === p.id)) out.push({ tone: "amber", who: p.name, text: "No attendance: no leave will be deducted.", fix: fixAttendance });
    if (p.payment_type === "NEFT" && (!p.bank_account_no || !p.bank_ifsc)) out.push({ tone: "red", who: p.name, text: "Paid by NEFT but the bank account or IFSC is missing.", fix: payTab(p.id) });
  }
  if (d.run) {
    for (const p of d.payees) if (!d.entries.some((e) => e.employee_id === p.id)) out.push({ tone: "amber", who: p.name, text: "Not in the calculation (salary added after it ran). Recalculate." });
    for (const e of d.entries) {
      const who = d.emps.find((x) => x.id === e.employee_id)?.name ?? "";
      if (Number(e.net_payable) <= 0) out.push({ tone: "red", who, text: `Net pay is ${inr(e.net_payable)}.`, fix: payTab(e.employee_id) });
      if (e.override_notes) out.push({ tone: "slate", who, text: `Overridden: ${e.override_notes}` });
    }
  }
  return out;
}

const STEPS = [
  { id: "attendance", label: "Attendance" },
  { id: "incentives", label: "Incentives" },
  { id: "review", label: "Calculate & review" },
  { id: "lock", label: "Lock" },
  { id: "pay", label: "Slips & bank file" },
] as const;
type StepId = (typeof STEPS)[number]["id"];

export default function MonthEnd() {
  const [month, setMonth] = useMonthParam();
  const first = `${month}-01`;
  const q = useQuery(() => loadMonth(first), [first]);
  return (
    <div>
      <TabBar month={month} onMonth={setMonth} note="Net = base − leave beyond the paid allowance + approved incentive + car, model, above-target, finance, used-car and accessories payouts − advance." />
      <Loaded q={q}>{(d) => <Steps month={first} d={d} reload={q.reload} />}</Loaded>
    </div>
  );
}

function Steps({ month, d, reload }: { month: string; d: MonthData; reload: () => void }) {
  const [params, setParams] = useSearchParams();
  const locked = d.run?.status === "locked";
  const missing = d.payees.filter((p) => !d.attendance.some((a) => a.employee_id === p.id)).length;
  const goTo = (s: StepId) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set("step", s);
        return n;
      },
      { replace: true },
    );
  const issues = issuesFor(d, goTo);
  const blocking = issues.filter((i) => i.tone === "red").length;

  const state: Record<StepId, { done: boolean; text: string; tone: Tone }> = {
    attendance: missing === 0 ? { done: true, text: `${d.payees.length} people`, tone: "emerald" } : { done: false, text: `${missing} missing`, tone: "amber" },
    incentives:
      d.incentive?.status === "approved" ? { done: true, text: "Approved", tone: "emerald" } : { done: false, text: d.incentive ? "Waiting for approval" : "Not calculated", tone: "amber" },
    review: !d.run ? { done: false, text: "Not calculated", tone: "slate" } : issues.length ? { done: !blocking, text: `${issues.length} to check`, tone: blocking ? "red" : "amber" } : { done: true, text: "No exceptions", tone: "emerald" },
    lock: locked ? { done: true, text: `Locked ${fmtDate(d.run?.locked_at)}`, tone: "emerald" } : { done: false, text: "Open", tone: "slate" },
    pay: locked ? { done: true, text: "Ready", tone: "emerald" } : { done: false, text: "After lock", tone: "slate" },
  };
  // Once locked the month is closed: what was left open in earlier steps is history, not a to-do.
  if (locked) for (const k of ["attendance", "incentives", "review"] as const) if (!state[k].done) state[k] = { done: true, text: `Closed · ${state[k].text}`, tone: "slate" };
  const firstOpen = locked ? "pay" : (STEPS.find((s) => !state[s.id].done)?.id ?? "lock");
  const asked = params.get("step") as StepId | null;
  const step: StepId = asked && STEPS.some((s) => s.id === asked) ? asked : firstOpen;
  const index = STEPS.findIndex((s) => s.id === step);

  return (
    <>
      <ol className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STEPS.map((s, i) => {
          const st = state[s.id];
          const current = s.id === step;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => goTo(s.id)}
                aria-current={current ? "step" : undefined}
                className={`flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left ${current ? "border-slate-900 bg-white shadow-sm" : "border-slate-200 bg-slate-50 hover:bg-white"}`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${st.done ? "bg-emerald-600 text-white" : current ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-600"}`}
                >
                  {st.done ? "✓" : i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-slate-900">{s.label}</span>
                  <span className={`block truncate text-xs ${st.tone === "red" ? "text-red-700" : st.tone === "amber" ? "text-amber-700" : st.tone === "emerald" ? "text-emerald-700" : "text-slate-500"}`}>{st.text}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {step === "attendance" && <AttendanceStep month={month} d={d} locked={locked} reload={reload} />}
      {step === "incentives" && <RunPanel month={month} />}
      {step === "review" && <ReviewStep month={month} d={d} locked={locked} issues={issues} reload={reload} />}
      {step === "lock" && <LockStep month={month} d={d} locked={locked} issues={issues} blocking={blocking} />}
      {step === "pay" && <PayStep month={month} d={d} locked={locked} />}

      <div className="mt-4 flex justify-between">
        {index > 0 ? <button type="button" className="text-sm text-slate-600 underline" onClick={() => goTo(STEPS[index - 1].id)}>← {STEPS[index - 1].label}</button> : <span />}
        {index < STEPS.length - 1 && (
          <button type="button" className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800" onClick={() => goTo(STEPS[index + 1].id)}>
            Next: {STEPS[index + 1].label} →
          </button>
        )}
      </div>
    </>
  );
}

// Step 1: everyone's days in one grid, saved together.
function AttendanceStep({ month, d, locked, reload }: { month: string; d: MonthData; locked: boolean; reload: () => void }) {
  const canEdit = useRightGate("payroll", "edit") && !locked;
  const [edits, setEdits] = useState<Record<string, { p: string; l: string }>>({});
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = (id: string) => d.attendance.find((a) => a.employee_id === id);
  const rows = d.payees.filter((p) => !onlyMissing || !saved(p.id));
  const changed = Object.entries(edits).filter(([id, v]) => {
    const s = saved(id);
    return v.p !== "" && (!s || String(s.present_days) !== v.p || String(s.leave_days) !== (v.l || "0"));
  });
  const value = (id: string, k: "p" | "l") => edits[id]?.[k] ?? (saved(id) ? String(k === "p" ? saved(id)!.present_days : saved(id)!.leave_days) : "");
  const set = (id: string, k: "p" | "l", v: string) => setEdits((e) => ({ ...e, [id]: { ...(e[id] ?? { p: value(id, "p"), l: value(id, "l") }), [k]: v } }));

  async function save() {
    setSaving(true);
    setError(null);
    const { error: err } = await supabase.from("payroll_attendance").upsert(changed.map(([id, v]) => ({ employee_id: id, month, present_days: Number(v.p), leave_days: Number(v.l || 0) })));
    setSaving(false);
    if (err) return setError(err.message);
    setEdits({});
    reload();
    refreshPages();
  }

  return (
    <Card
      title={`Attendance, ${monthLabel(month)}`}
      note={`Half days count as 0.5. ${d.allowance} paid leaves a month; leave beyond them is deducted from base. Someone with no attendance has no leave deducted.`}
      aside={
        <label className="flex items-center gap-1 text-xs text-slate-600">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Only missing
        </label>
      }
    >
      <div className="max-h-[28rem] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Employee</th>
              <th className="w-28 px-3 py-2 text-right font-medium">Present</th>
              <th className="w-28 px-3 py-2 text-right font-medium">Leave</th>
              <th className="w-40 px-3 py-2 font-medium">Deducted</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-slate-500">{onlyMissing ? "Everyone has attendance." : "No one on payroll this month."}</td>
              </tr>
            )}
            {rows.map((p) => {
              const leave = Number(value(p.id, "l") || 0);
              const extra = Math.max(0, leave - d.allowance);
              return (
                <tr key={p.id} className={saved(p.id) ? "" : "bg-amber-50/50"}>
                  <td className="px-3 py-1.5">
                    {p.name}
                    <span className="ml-2 text-xs text-slate-500">{p.roles?.name}</span>
                  </td>
                  {(["p", "l"] as const).map((k) => (
                    <td key={k} className="px-3 py-1.5 text-right">
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="31"
                        aria-label={`${k === "p" ? "Present" : "Leave"} days, ${p.name}`}
                        disabled={!canEdit}
                        className={`${inputCls} w-20 text-right`}
                        value={value(p.id, k)}
                        onChange={(e) => set(p.id, k, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-xs text-slate-500">{extra > 0 ? `${extra} day${extra === 1 ? "" : "s"} unpaid` : saved(p.id) || value(p.id, "p") ? "Nothing" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="flex items-center gap-3 border-t border-slate-100 px-3 py-2">
          <button type="button" disabled={!changed.length || saving} onClick={save} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">
            {saving ? "Saving…" : `Save ${changed.length || ""} change${changed.length === 1 ? "" : "s"}`}
          </button>
          {error && <ErrorBox message={error} />}
        </div>
      )}
    </Card>
  );
}

const issueTone: Record<string, string> = { red: "border-red-200 bg-red-50", amber: "border-amber-200 bg-amber-50", slate: "border-slate-200 bg-slate-50" };

function Issues({ issues }: { issues: Issue[] }) {
  if (!issues.length) return <p className="px-3 py-3 text-sm text-emerald-700">No exceptions. Everyone has attendance, a way to be paid and a positive net.</p>;
  return (
    <ul className="space-y-1.5 p-3">
      {issues.map((i, n) => (
        <li key={n} className={`flex flex-wrap items-baseline gap-x-2 rounded-md border px-3 py-1.5 text-sm ${issueTone[i.tone] ?? issueTone.slate}`}>
          {i.who && <span className="font-medium text-slate-900">{i.who}</span>}
          <span className="text-slate-700">{i.text}</span>
          {i.fix && <span className="ml-auto text-xs text-slate-600">{i.fix}</span>}
        </li>
      ))}
    </ul>
  );
}

// Step 3: calculate, see what needs a look, and adjust single lines.
function ReviewStep({ month, d, locked, issues, reload }: { month: string; d: MonthData; locked: boolean; issues: Issue[]; reload: () => void }) {
  const canEdit = useRightGate("payroll", "edit");
  const name = (id: string) => d.emps.find((e) => e.id === id)?.name ?? id;
  return (
    <>
      <Card
        title={d.run ? `Calculated ${fmtDateTime(d.run.calculated_at)}` : "Not calculated yet"}
        note="Recalculate after any change to attendance, salaries, rules or the incentive run. Lines you locked keep their numbers."
        aside={canEdit && !locked ? <RunButton label={d.run ? "Recalculate" : "Calculate"} run={() => rpc("calculate_payroll", { p_month: month })} /> : locked ? <Chip tone="emerald">Locked</Chip> : null}
      >
        <Issues issues={issues} />
      </Card>
      {d.run && (
        <Card title={`Lines (${d.entries.length})`}>
          <PayLines month={month} locked={locked} rows={[...d.entries].sort((a, b) => name(a.employee_id).localeCompare(name(b.employee_id)))} name={name} reload={reload} />
        </Card>
      )}
    </>
  );
}

const sum = (rows: Entry[], f: (e: Entry) => number) => rows.reduce((a, e) => a + Number(f(e) || 0), 0);

function Totals({ d }: { d: MonthData }) {
  const by = (type: string) => d.entries.filter((e) => d.payees.find((p) => p.id === e.employee_id)?.payment_type === type);
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-5">
      <Stat label="People" value={String(d.entries.length)} />
      <Stat label="Gross" value={inr(sum(d.entries, (e) => e.gross_payout))} />
      <Stat label="Leave + advances" value={inr(sum(d.entries, (e) => e.leave_deduction + e.advance_deduction))} />
      <Stat label="Net to pay" value={inr(sum(d.entries, (e) => e.net_payable))} />
      <Stat label="NEFT · DCR" value={`${inr(sum(by("NEFT"), (e) => e.net_payable))} · ${inr(sum(by("DCR"), (e) => e.net_payable))}`} />
    </div>
  );
}

// Step 4: the totals and the lock. Locking applies advance recoveries and stops any change.
function LockStep({ month, d, locked, issues, blocking }: { month: string; d: MonthData; locked: boolean; issues: Issue[]; blocking: number }) {
  const canApprove = useRightGate("payroll", "approve");
  if (!d.run) return <Card title="Calculate first"><p className="px-3 py-3 text-sm text-slate-500">There is nothing to lock until the month is calculated.</p></Card>;
  return (
    <>
      <Totals d={d} />
      <Card
        title={locked ? `Locked ${fmtDateTime(d.run.locked_at)}` : "Lock the month"}
        note={locked ? "The month is final. Slips and the bank file are ready." : "Locking applies this month's advance recoveries and freezes every line. It cannot be undone here."}
        aside={
          !locked && canApprove ? (
            <RunButton tone="danger" label="Lock & finalise" disabled={blocking > 0} confirm={`Lock ${monthLabel(month)} for ${d.entries.length} people, net ${inr(sum(d.entries, (e) => e.net_payable))}?`} run={() => rpc("lock_payroll", { p_month: month })} />
          ) : null
        }
      >
        {!locked && blocking > 0 && <p className="px-3 pt-3 text-sm font-medium text-red-700">Fix the {blocking} item{blocking === 1 ? "" : "s"} in red before locking.</p>}
        {!locked && !canApprove && <p className="px-3 pt-3 text-sm text-slate-500">Locking needs Payroll: approve.</p>}
        {!locked && <Issues issues={issues} />}
      </Card>
    </>
  );
}

// Step 5: slips for everyone or one person, and the bank files.
function PayStep({ month, d, locked }: { month: string; d: MonthData; locked: boolean }) {
  const [who, setWho] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const name = (id: string) => d.emps.find((e) => e.id === id)?.name ?? id;
  const options = useMemo(() => d.entries.map((e) => ({ id: e.employee_id, name: name(e.employee_id) })).sort((a, b) => a.name.localeCompare(b.name)), [d]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!locked)
    return (
      <Card title="Lock the month first">
        <p className="px-3 py-3 text-sm text-slate-500">Slips and the bank file come from the locked numbers, so they open once the month is locked.</p>
      </Card>
    );
  const file = (type: "NEFT" | "DCR") => {
    const rows = d.entries.filter((e) => d.payees.find((p) => p.id === e.employee_id)?.payment_type === type);
    return (
      <div className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
        <span>
          <span className="font-medium">{type}</span>
          <span className="ml-2 text-slate-500">
            {rows.length} people · {inr(sum(rows, (e) => e.net_payable))}
          </span>
        </span>
        <RunButton tone="light" label={`Download ${type} file`} disabled={!rows.length} run={async () => setDone(`${type} file: ${await exportBank(month, type)} rows downloaded.`)} />
      </div>
    );
  };
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Salary slips" note="One page per person, ready to print or save as PDF.">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <Select value={who} onChange={setWho} placeholder={`Everyone (${options.length})`} options={options} />
          <RunButton label="Print slips" disabled={!d.entries.length} run={async () => printSlips(month, d.entries.filter((e) => !who || e.employee_id === who), d.emps)} />
        </div>
      </Card>
      <Card title="Bank files" note="Upload to the bank portal. The file lists account, IFSC and amount.">
        <div className="divide-y divide-slate-100">
          {file("NEFT")}
          {file("DCR")}
        </div>
        {done && <p className="px-3 pb-2 text-xs text-emerald-700">{done}</p>}
      </Card>
    </div>
  );
}

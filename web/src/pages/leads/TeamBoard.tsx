import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { ASSIGN_MAX_RANK } from "@/lib/enquiries";
import { ErrorBox, rpc, rpcRows, todayIst } from "@/ui";
import { TempChip, shortDate } from "./followup";

// Team board (brief 03): for Team Leaders and above. Per consultant: open enquiries, calls due today,
// overdue, logged today and how well the Day 1 / 4 / 7 cadence is kept; enquiries whose owner has left;
// pick enquiries and hand them to someone else in one go.
type F = {
  enquiry_id: string;
  customer_name: string;
  mobile: string;
  model: string | null;
  temperature: string;
  stage: string;
  assigned_to: string;
  assigned_employee_id: string;
  enquiry_date: string;
  d1_due: string;
  d1_done_at: string | null;
  d4_due: string;
  d4_done_at: string | null;
  d7_due: string;
  d7_done_at: string | null;
  current_day: number | null;
  current_due: string | null;
  followups: number;
};
type Compliance = { employee_id: string; employee: string; logged: number };
type Person = { id: string; name: string; open: number; due: number; overdue: number; logged: number; kept: number; slots: number; left: boolean };
const ORPHANS = "__left__";

const istDate = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export default function TeamBoard() {
  const me = useCurrentEmployee();
  const allowed = me?.roleRank != null && me.roleRank <= ASSIGN_MAX_RANK;
  const today = todayIst();
  const q = useQuery(async () => {
    if (!allowed) return null;
    const [rows, compliance, active] = await Promise.all([
      rpcRows<F>("crm_followups", { p_when: "all" }),
      rpcRows<Compliance>("followup_compliance", { p_from: today, p_to: today, p_outlet_id: null }),
      supabase.from("employees").select("id, name, roles(rank)").eq("is_active", true).order("name"),
    ]);
    return { rows, compliance, active: must(active) as unknown as { id: string; name: string; roles: { rank: number } | null }[] };
  }, [allowed, today]);

  const [pick, setPick] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const board = useMemo(() => {
    if (!q.data) return null;
    const activeIds = new Set(q.data.active.map((a) => a.id));
    const people = new Map<string, Person>();
    const get = (id: string, name: string) => {
      const key = activeIds.has(id) ? id : ORPHANS;
      let p = people.get(key);
      if (!p) people.set(key, (p = { id: key, name: key === ORPHANS ? "Owner has left" : name, open: 0, due: 0, overdue: 0, logged: 0, kept: 0, slots: 0, left: key === ORPHANS }));
      return p;
    };
    for (const r of q.data.rows) {
      const p = get(r.assigned_employee_id, r.assigned_to);
      p.open++;
      if (r.current_due && r.current_due < today) p.overdue++;
      else if (r.current_due === today) p.due++;
      // Cadence kept: of the slots already due, how many were logged by their day.
      for (const [due, doneAt] of [
        [r.d1_due, r.d1_done_at],
        [r.d4_due, r.d4_done_at],
        [r.d7_due, r.d7_done_at],
      ] as const) {
        if (due > today) continue;
        p.slots++;
        if (doneAt && istDate(doneAt) <= due) p.kept++;
      }
    }
    for (const c of q.data.compliance) {
      const p = people.get(c.employee_id);
      if (p) p.logged = c.logged;
    }
    return [...people.values()].sort((a, b) => Number(b.left) - Number(a.left) || b.overdue - a.overdue || a.name.localeCompare(b.name));
  }, [q.data, today]);

  if (!allowed)
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
        <h1 className="mb-1 text-lg font-semibold text-slate-900">Team board</h1>
        The team board is for Team Leaders and above. Your own calls are on{" "}
        <Link to="/my-day" className="underline">
          My day
        </Link>
        .
      </div>
    );

  const list = (q.data?.rows ?? [])
    .filter((r) => (pick === ORPHANS ? !q.data!.active.some((a) => a.id === r.assigned_employee_id) : r.assigned_employee_id === pick))
    .sort((a, b) => (a.current_due ?? "9").localeCompare(b.current_due ?? "9"));
  const targets = (q.data?.active ?? []).filter((a) => a.roles && me?.roleRank != null && a.roles.rank >= me.roleRank && a.id !== pick);
  const totals = board?.reduce((t, p) => ({ open: t.open + p.open, due: t.due + p.due, overdue: t.overdue + p.overdue, logged: t.logged + p.logged }), { open: 0, due: 0, overdue: 0, logged: 0 });

  async function reassign() {
    setBusy(true);
    setMsg(null);
    let ok = 0;
    const failed: string[] = [];
    for (const id of sel) {
      try {
        await rpc("reassign_enquiry", { p_enquiry_id: id, p_employee_id: to }, { refresh: false });
        ok++;
      } catch (e) {
        failed.push(e instanceof Error ? e.message : String(e));
      }
    }
    setBusy(false);
    setSel(new Set());
    setMsg(`${ok} enquir${ok === 1 ? "y" : "ies"} handed to ${targets.find((t) => t.id === to)?.name}.${failed.length ? ` ${failed.length} failed: ${failed[0]}` : ""}`);
    q.reload();
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4">
        <h1 className="text-xl font-semibold text-slate-900">Team board</h1>
        <p className="text-sm text-slate-500">
          Open enquiries and the Day 1 / 4 / 7 follow-up cadence, per consultant.
          {totals && (
            <>
              {" "}
              <strong className="text-slate-800">{totals.open}</strong> open · <strong className="text-amber-700">{totals.due}</strong> due today ·{" "}
              <strong className="text-red-700">{totals.overdue}</strong> overdue · <strong className="text-emerald-700">{totals.logged}</strong> logged today
            </>
          )}
        </p>
      </div>
      {q.error && <ErrorBox message={q.error} />}
      {!board ? (
        <p className="py-10 text-center text-sm text-slate-400">Loading…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Consultant</th>
                <th className="px-3 py-2 text-right font-medium">Open</th>
                <th className="px-3 py-2 text-right font-medium">Due today</th>
                <th className="px-3 py-2 text-right font-medium">Overdue</th>
                <th className="px-3 py-2 text-right font-medium">Logged today</th>
                <th className="w-48 px-3 py-2 font-medium">Cadence kept</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {board.map((p) => {
                const pct = p.slots ? Math.round((p.kept / p.slots) * 100) : null;
                return (
                  <tr
                    key={p.id}
                    onClick={() => {
                      setPick(pick === p.id ? null : p.id);
                      setSel(new Set());
                      setTo("");
                    }}
                    className={`cursor-pointer ${pick === p.id ? "bg-slate-100" : p.left ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-slate-50"}`}
                  >
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {p.name}
                      {p.left && <span className="ml-2 text-xs font-normal text-amber-800">hand these to someone</span>}
                    </td>
                    <td className="px-3 py-2 text-right">{p.open}</td>
                    <td className={`px-3 py-2 text-right ${p.due ? "font-medium text-amber-700" : "text-slate-400"}`}>{p.due}</td>
                    <td className={`px-3 py-2 text-right ${p.overdue ? "font-semibold text-red-700" : "text-slate-400"}`}>{p.overdue}</td>
                    <td className={`px-3 py-2 text-right ${p.logged ? "text-emerald-700" : "text-slate-400"}`}>{p.left ? "—" : p.logged}</td>
                    <td className="px-3 py-2">
                      {pct === null ? (
                        <span className="text-xs text-slate-400">nothing due yet</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div className={`h-full ${pct >= 80 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-500" : "bg-red-500"}`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-9 text-right text-xs text-slate-600">{pct}%</span>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {board.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                    No open enquiries in your team.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-400">Cadence kept: of the Day 1 / 4 / 7 calls already due on open enquiries, the share logged by their day. Click a row to see and reassign its enquiries.</p>

      {msg && <p className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</p>}

      {pick && (
        <section className="mt-5">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {board?.find((p) => p.id === pick)?.name} · {list.length} open
            </p>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setSel(sel.size === list.length ? new Set() : new Set(list.map((r) => r.enquiry_id)))} className="text-xs text-slate-600 underline">
                {sel.size === list.length && list.length ? "Clear" : "Select all"}
              </button>
              <select value={to} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                <option value="">Hand selected to…</option>
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button type="button" disabled={!to || sel.size === 0 || busy} onClick={() => void reassign()} className="rounded-md bg-slate-900 px-3 py-1 text-sm font-medium text-white disabled:opacity-40">
                {busy ? "Reassigning…" : `Reassign ${sel.size || ""}`}
              </button>
            </div>
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {list.map((r) => {
              const late = r.current_due && r.current_due < today;
              return (
                <li key={r.enquiry_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={sel.has(r.enquiry_id)}
                    onChange={() => {
                      const n = new Set(sel);
                      if (n.has(r.enquiry_id)) n.delete(r.enquiry_id);
                      else n.add(r.enquiry_id);
                      setSel(n);
                    }}
                    className="h-4 w-4"
                    aria-label={`Select ${r.customer_name}`}
                  />
                  <Link to={`/enquiries/${r.enquiry_id}`} className="min-w-0 flex-1 truncate font-medium text-slate-900 hover:underline">
                    {r.customer_name}
                  </Link>
                  <TempChip t={r.temperature} />
                  <span className="hidden w-32 truncate text-xs text-slate-500 sm:block">{r.model}</span>
                  <span className="w-20 text-xs text-slate-500">{shortDate(r.enquiry_date)}</span>
                  <span className={`w-28 text-right text-xs ${late ? "font-medium text-red-700" : "text-slate-500"}`}>
                    {r.current_day ? `Day ${r.current_day} ${late ? "missed" : r.current_due === today ? "today" : shortDate(r.current_due!)}` : "cadence done"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

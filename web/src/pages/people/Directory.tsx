import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { Chip, Loaded, fmtDate, inputCls, todayIst } from "@/ui";
import { DEPARTMENTS, canManageHr, canSeeHr, label } from "./hr";
import { Avatar, STAFF_SELECT, loginState, type Staff } from "./shared";

// People directory (docs/ui-briefs/15): everyone in one list with role / branch / status filters and
// the things HR chases: onboarding not finished, no login yet, assets still out with leavers.
// HR and the Business Head see everyone; an Outlet Head sees their branch (row-level security).

type Extra = { tasks: { employee_id: string; kind: string; status: string }[]; assets: { employee_id: string }[] };

export function useStaff() {
  return useQuery(async () => {
    const [staff, tasks, assets] = await Promise.all([
      supabase.from("employees").select(STAFF_SELECT).order("name").limit(2000),
      supabase.from("employee_tasks").select("employee_id, kind, status"),
      supabase.from("employee_assets").select("employee_id").is("returned_on", null),
    ]);
    return { staff: must(staff) as unknown as Staff[], tasks: must(tasks) as Extra["tasks"], assets: must(assets) as Extra["assets"] };
  }, []);
}

const STATUS = [
  { id: "active", name: "Working" },
  { id: "onboarding", name: "Onboarding not finished" },
  { id: "nologin", name: "No CRM login" },
  { id: "left", name: "Left" },
  { id: "assets", name: "Left with assets out" },
];

export default function Directory() {
  const me = useCurrentEmployee();
  const [params, setParams] = useSearchParams();
  const q = useStaff();
  const set = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const status = params.get("status") ?? "active";
  const role = params.get("role") ?? "";
  const outlet = params.get("outlet") ?? "";
  const dept = params.get("dept") ?? "";
  const find = (params.get("q") ?? "").trim().toLowerCase();

  const derived = useMemo(() => {
    if (!q.data) return null;
    const progress = new Map<string, { on: [number, number]; off: [number, number] }>();
    for (const t of q.data.tasks) {
      const p = progress.get(t.employee_id) ?? { on: [0, 0], off: [0, 0] };
      const k = t.kind === "onboarding" ? "on" : "off";
      p[k][1] += 1;
      if (t.status !== "pending") p[k][0] += 1;
      progress.set(t.employee_id, p);
    }
    const out = new Map<string, number>();
    for (const a of q.data.assets) out.set(a.employee_id, (out.get(a.employee_id) ?? 0) + 1);
    const names = new Map(q.data.staff.map((s) => [s.id, s.name]));
    return { progress, out, names };
  }, [q.data]);

  if (!canSeeHr(me)) return <p className="text-sm text-slate-600">This page is for HR, Outlet Heads and the Business Head.</p>;

  return (
    <Loaded q={q}>
      {({ staff }) => {
        const { progress, out, names } = derived!;
        // Someone who joined in the last 90 days with no checklist has not started onboarding; older staff
        // with no checklist joined before checklists existed and are not counted.
        const since = new Date(Date.parse(todayIst()) - 90 * 86_400_000).toISOString().slice(0, 10);
        const notStarted = (s: Staff) => s.is_active && !progress.get(s.id)?.on && (s.joining_date ?? "") >= since;
        const onboardingOpen = (s: Staff) => {
          const p = progress.get(s.id)?.on;
          return p ? s.is_active && p[0] < p[1] : notStarted(s);
        };
        const counts = {
          active: staff.filter((s) => s.is_active).length,
          onboarding: staff.filter(onboardingOpen).length,
          nologin: staff.filter((s) => s.is_active && !s.auth_user_id).length,
          left: staff.filter((s) => !s.is_active).length,
          assets: staff.filter((s) => !s.is_active && (out.get(s.id) ?? 0) > 0).length,
        } as Record<string, number>;
        const byStatus = (s: Staff) =>
          status === "left" ? !s.is_active : status === "assets" ? !s.is_active && (out.get(s.id) ?? 0) > 0 : status === "onboarding" ? onboardingOpen(s) : status === "nologin" ? s.is_active && !s.auth_user_id : s.is_active;
        const roles = [...new Set(staff.map((s) => s.roles?.name).filter(Boolean) as string[])].sort();
        const outlets = [...new Map(staff.filter((s) => s.outlet_id).map((s) => [s.outlet_id!, s.outlets?.name ?? ""])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
        const rows = staff.filter(
          (s) =>
            byStatus(s) &&
            (!role || s.roles?.name === role) &&
            (!outlet || s.outlet_id === outlet) &&
            (!dept || s.department === dept) &&
            (!find || s.name.toLowerCase().includes(find) || (s.employee_code ?? "").toLowerCase().includes(find) || (s.phone ?? "").includes(find)),
        );
        return (
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {STATUS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => set("status", s.id === "active" ? "" : s.id)}
                  className={`rounded-full px-3 py-1 text-sm ring-1 ${status === s.id ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}
                >
                  {s.name} <span className={status === s.id ? "text-slate-300" : "text-slate-400"}>{counts[s.id]}</span>
                </button>
              ))}
              {canManageHr(me) && (
                <Link to="/people/new" className="ml-auto rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
                  + Add employee
                </Link>
              )}
            </div>
            <div className="mb-3 flex flex-wrap gap-2">
              <input value={params.get("q") ?? ""} onChange={(e) => set("q", e.target.value)} placeholder="Name, code or mobile" className={`${inputCls} w-56`} />
              <select value={role} onChange={(e) => set("role", e.target.value)} className={inputCls} aria-label="Role">
                <option value="">All roles</option>
                {roles.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
              <select value={outlet} onChange={(e) => set("outlet", e.target.value)} className={inputCls} aria-label="Branch">
                <option value="">All branches</option>
                {outlets.map(([id, n]) => (
                  <option key={id} value={id}>
                    {n}
                  </option>
                ))}
              </select>
              <select value={dept} onChange={(e) => set("dept", e.target.value)} className={inputCls} aria-label="Department">
                <option value="">All departments</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <span className="self-center text-sm text-slate-500">{rows.length} people</span>
            </div>
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <ul className="divide-y divide-slate-100">
                {rows.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">No one matches.</li>}
                {rows.map((s) => {
                  const p = progress.get(s.id);
                  const login = loginState(s);
                  const assets = out.get(s.id) ?? 0;
                  const check = s.is_active ? p?.on : p?.off;
                  return (
                    <li key={s.id}>
                      <Link to={`/people/${s.id}`} className="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                        <Avatar name={s.name} dim={!s.is_active} />
                        <div className="min-w-48 flex-1">
                          <div className="font-medium text-slate-900">
                            {s.name}
                            {s.employee_code && <span className="ml-2 text-xs font-normal text-slate-400">{s.employee_code}</span>}
                          </div>
                          <div className="text-xs text-slate-500">
                            {s.roles?.name ?? "No role"}
                            {s.designation && s.designation !== s.roles?.name ? ` · ${s.designation}` : ""}
                            {s.department ? ` · ${label(DEPARTMENTS, s.department)}` : ""}
                          </div>
                        </div>
                        <div className="w-48 text-sm text-slate-600">
                          {s.outlets?.name?.replace("Rajesh Toyota - ", "") ?? "—"}
                          <div className="text-xs text-slate-400">reports to {s.reports_to_employee_id ? (names.get(s.reports_to_employee_id) ?? "—") : "—"}</div>
                        </div>
                        <div className="w-28 text-xs text-slate-500">{s.is_active ? `Joined ${fmtDate(s.joining_date)}` : `Left ${fmtDate(s.exit_date)}`}</div>
                        <div className="flex w-64 flex-wrap justify-end gap-1">
                          {login.tone !== "emerald" && login.tone !== "slate" && <Chip tone={login.tone}>{login.text}</Chip>}
                          {check && (check[0] < check[1] || !s.is_active) ? (
                            <Chip tone={check[0] < check[1] ? "amber" : "emerald"}>
                              {s.is_active ? "Onboarding" : "Exit"} {check[0]}/{check[1]}
                            </Chip>
                          ) : notStarted(s) ? (
                            <Chip tone="amber">Onboarding not started</Chip>
                          ) : null}
                          {assets > 0 && <Chip tone={s.is_active ? "slate" : "red"}>{assets} asset{assets > 1 ? "s" : ""} out</Chip>}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

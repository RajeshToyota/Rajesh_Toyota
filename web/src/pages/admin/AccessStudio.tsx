import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { startPreview, type AppModule, type MenuGroup, type Right } from "@/lib/rbac";
import { useCurrentEmployee } from "@/lib/auth";
import {
  Card,
  Chip,
  EmptyRow,
  ErrorBox,
  Loaded,
  PageHeader,
  RunButton,
  Select,
  Table,
  Tabs,
  Td,
  fmtDateTime,
  rpc,
} from "@/ui";

const RIGHTS: Right[] = ["view", "create", "edit", "approve", "delete"];

type Role = { id: string; name: string; rank: number; department_code: string | null };
type Employee = { id: string; name: string; role_id: string | null; is_active: boolean; outlet_id: string | null };
type Effective = {
  module_key: string;
  right: Right;
  allowed: boolean;
  source: "admin" | "grant" | "revoke" | "role" | "none";
  role_has: boolean;
  override: "grant" | "revoke" | null;
};
type Named = { id: string; name: string };
type Department = { code: string; name: string };
type ModuleRow = AppModule & { own_only: boolean; hierarchy_scope: "all" | "limited"; scope_departments: string[] };
type Base = {
  groups: MenuGroup[];
  modules: ModuleRow[];
  roles: Role[];
  employees: Employee[];
  outlets: Named[];
  financiers: Named[];
  departments: Department[];
};

// Who can do what (Techwheels' Employee Access Studio): rights per role, personal grants and revokes,
// and switching modules on or off. Only the Admin and the Business Head get here.
export default function AccessStudio() {
  const [tab, setTab] = useState("roles");
  const base = useQuery(async () => {
    const [groups, modules, roles, employees, outlets, financiers, departments] = await Promise.all([
      supabase.from("menu_groups").select("key, title, sort_order").order("sort_order"),
      supabase
        .from("app_modules")
        .select("key, group_key, label, path, sort_order, in_menu, is_active, own_only, hierarchy_scope, scope_departments")
        .order("sort_order"),
      supabase.from("roles").select("id, name, rank, department_code").order("rank").order("name"),
      supabase.from("employees").select("id, name, role_id, is_active, outlet_id").eq("is_active", true).order("name"),
      supabase.from("outlets").select("id, name").order("sort_order").order("name"),
      supabase.from("financiers").select("id, name").eq("is_active", true).order("name"),
      supabase.from("departments").select("code, name").eq("is_active", true).order("sort_order"),
    ]);
    return {
      groups: must(groups) as MenuGroup[],
      modules: must(modules) as ModuleRow[],
      roles: must(roles) as Role[],
      employees: must(employees) as Employee[],
      outlets: must(outlets) as Named[],
      financiers: must(financiers) as Named[],
      departments: must(departments) as Department[],
    } satisfies Base;
  }, []);

  return (
    <div>
      <PageHeader
        title="Access Studio"
        note="Which screens each role sees and what it may do there. A personal grant or revoke beats the role. Which rows people see still follows their branch and reporting line."
      />
      <Tabs
        current={tab}
        onChange={setTab}
        tabs={[
          { id: "roles", label: "Roles" },
          { id: "people", label: "People" },
          { id: "modules", label: "Modules" },
          { id: "log", label: "Change log" },
        ]}
      />
      <Loaded q={base}>
        {(d) =>
          tab === "roles" ? (
            <RolesTab {...d} />
          ) : tab === "people" ? (
            <PeopleTab {...d} />
          ) : tab === "modules" ? (
            <ModulesTab groups={d.groups} modules={d.modules} departments={d.departments} />
          ) : (
            <LogTab {...d} />
          )
        }
      </Loaded>
    </div>
  );
}

function grouped(groups: MenuGroup[], modules: AppModule[]) {
  return groups
    .map((g) => ({ group: g, modules: modules.filter((m) => m.group_key === g.key) }))
    .filter((g) => g.modules.length);
}

const SHORT: Record<Right, string> = { view: "V", create: "C", edit: "E", approve: "A", delete: "D" };

// Every role's rights, loaded once for the matrix and the comparison.
function useAllRights(roleIds: string[]) {
  return useQuery(async () => {
    const rows = must(await supabase.from("role_module_rights").select("role_id, module_key, right").in("role_id", roleIds)) as {
      role_id: string;
      module_key: string;
      right: string;
    }[];
    return new Set(rows.map((r) => `${r.role_id}:${r.module_key}:${r.right}`));
  }, [roleIds.join(",")]);
}

function matches(m: AppModule, groupTitle: string, q: string) {
  const s = q.trim().toLowerCase();
  return !s || m.label.toLowerCase().includes(s) || m.key.toLowerCase().includes(s) || groupTitle.toLowerCase().includes(s);
}

function RolesTab({ groups, modules, roles }: { groups: MenuGroup[]; modules: AppModule[]; roles: Role[] }) {
  const me = useCurrentEmployee();
  const editable = roles.filter((r) => r.rank > 0);
  const [view, setView] = useState<"one" | "all" | "compare">("one");
  const [search, setSearch] = useState("");
  const [roleId, setRoleId] = useState(editable.find((r) => r.rank > 1)?.id ?? "");
  const [a, setA] = useState(editable.find((r) => r.rank > 1)?.id ?? "");
  const [b, setB] = useState(editable.filter((r) => r.rank > 1)[1]?.id ?? "");
  const all = useAllRights(editable.map((r) => r.id));
  const isLocked = (r: Role | undefined) => !r || (r.rank <= 1 && me?.roleRank !== 0);
  const toggle = (rid: string, m: string, r: Right, on: boolean) =>
    rpc("set_role_right", { p_role_id: rid, p_module: m, p_right: r, p_on: on }, { refresh: false })
      .then(() => all.reload())
      .catch((e) => alert(e.message));
  const shownGroups = grouped(groups, modules)
    .map((g) => ({ ...g, modules: g.modules.filter((m) => matches(m, g.group.title, search)) }))
    .filter((g) => g.modules.length);
  const role = roles.find((r) => r.id === roleId);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5" role="group">
          {(
            [
              ["one", "One role"],
              ["all", "All roles"],
              ["compare", "Compare two"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`rounded px-3 py-1 ${view === id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {label}
            </button>
          ))}
        </div>
        <input type="search" placeholder="Find a module" aria-label="Find a module" value={search} onChange={(e) => setSearch(e.target.value)} className="w-56 rounded-md border border-slate-300 px-2 py-1 text-sm" />
        {view === "one" && (
          <>
            <Select value={roleId} onChange={setRoleId} options={editable.map((r) => ({ id: r.id, name: r.name }))} />
            {isLocked(role) && role && <Chip tone="amber">Only the Admin can change this role</Chip>}
          </>
        )}
        {view === "compare" && (
          <>
            <Select value={a} onChange={setA} options={editable.map((r) => ({ id: r.id, name: r.name }))} />
            <span className="text-slate-400">vs</span>
            <Select value={b} onChange={setB} options={editable.map((r) => ({ id: r.id, name: r.name }))} />
          </>
        )}
      </div>
      <Loaded q={all}>
        {(have) =>
          view === "one" ? (
            <RightsMatrix
              groups={shownGroups}
              cell={(m, r) => {
                const on = have.has(`${roleId}:${m.key}:${r}`);
                return <input type="checkbox" aria-label={`${m.label} ${r}`} checked={on} disabled={isLocked(role)} onChange={() => toggle(roleId, m.key, r, !on)} />;
              }}
            />
          ) : view === "all" ? (
            <AllRoles groups={shownGroups} roles={editable} have={have} locked={isLocked} toggle={toggle} />
          ) : (
            <Compare groups={shownGroups} a={roles.find((r) => r.id === a)} b={roles.find((r) => r.id === b)} have={have} locked={isLocked} toggle={toggle} />
          )
        }
      </Loaded>
    </div>
  );
}

// Modules down, roles across; each cell holds the five rights as letters, lit when the role has them.
function AllRoles({
  groups,
  roles,
  have,
  locked,
  toggle,
}: {
  groups: { group: MenuGroup; modules: AppModule[] }[];
  roles: Role[];
  have: Set<string>;
  locked: (r: Role) => boolean;
  toggle: (rid: string, m: string, r: Right, on: boolean) => void;
}) {
  return (
    <Card note="V view · C create · E edit · A approve · D delete. Click a letter to give or take that right.">
      <div className="overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="sticky left-0 z-10 bg-white px-3 py-2 font-medium">Module</th>
              {roles.map((r) => (
                <th key={r.id} className="whitespace-nowrap px-2 py-2 text-center font-medium">
                  {r.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map(({ group, modules }) => [
              <tr key={`g:${group.key}`} className="bg-slate-50">
                <td colSpan={roles.length + 1} className="sticky left-0 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {group.title}
                </td>
              </tr>,
              ...modules.map((m) => (
                <tr key={m.key} className={`border-t border-slate-100 ${m.is_active ? "" : "opacity-50"}`}>
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-1">{m.label}</td>
                  {roles.map((role) => (
                    <td key={role.id} className="px-2 py-1 text-center">
                      <span className="inline-flex gap-px">
                        {RIGHTS.map((r) => {
                          const on = have.has(`${role.id}:${m.key}:${r}`);
                          return (
                            <button
                              key={r}
                              type="button"
                              disabled={locked(role)}
                              title={`${role.name} · ${m.label} · ${r}`}
                              aria-pressed={on}
                              onClick={() => toggle(role.id, m.key, r, !on)}
                              className={`h-5 w-5 rounded text-[10px] font-semibold ${on ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-300"} disabled:cursor-not-allowed`}
                            >
                              {SHORT[r]}
                            </button>
                          );
                        })}
                      </span>
                    </td>
                  ))}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// Only the modules where the two roles differ, with a one-click "make B match A".
function Compare({
  groups,
  a,
  b,
  have,
  locked,
  toggle,
}: {
  groups: { group: MenuGroup; modules: AppModule[] }[];
  a: Role | undefined;
  b: Role | undefined;
  have: Set<string>;
  locked: (r: Role) => boolean;
  toggle: (rid: string, m: string, r: Right, on: boolean) => void;
}) {
  if (!a || !b || a.id === b.id) return <p className="text-sm text-slate-500">Pick two different roles.</p>;
  const rows = groups.flatMap(({ group, modules }) =>
    modules
      .map((m) => ({
        group,
        m,
        diff: RIGHTS.filter((r) => have.has(`${a.id}:${m.key}:${r}`) !== have.has(`${b.id}:${m.key}:${r}`)),
      }))
      .filter((x) => x.diff.length),
  );
  const letters = (role: Role, m: AppModule, diff: Right[]) => (
    <span className="inline-flex gap-px">
      {RIGHTS.map((r) => {
        const on = have.has(`${role.id}:${m.key}:${r}`);
        return (
          <span key={r} title={r} className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-semibold ${on ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-300"} ${diff.includes(r) ? "ring-2 ring-amber-400" : ""}`}>
            {SHORT[r]}
          </span>
        );
      })}
    </span>
  );
  return (
    <Card title={`${a.name} vs ${b.name}`} note={rows.length ? `${rows.length} module(s) differ. Ringed letters are the differences.` : "These two roles have the same rights."}>
      {rows.length > 0 && (
        <Table head={["Module", a.name, b.name, ""]}>
          {rows.map(({ group, m, diff }) => (
            <tr key={m.key}>
              <Td>
                {m.label}
                <div className="text-xs text-slate-400">{group.title}</div>
              </Td>
              <Td>{letters(a, m, diff)}</Td>
              <Td>{letters(b, m, diff)}</Td>
              <Td right>
                {!locked(b) && (
                  <button type="button" className="text-xs text-slate-700 underline" onClick={() => diff.forEach((r) => toggle(b.id, m.key, r, have.has(`${a.id}:${m.key}:${r}`)))}>
                    Give {b.name} the same
                  </button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function PeopleTab({ groups, modules, roles, employees, outlets, financiers }: Base) {
  const [employeeId, setEmployeeId] = useState("");
  const person = employees.find((e) => e.id === employeeId);
  const roleName = (id: string | null) => roles.find((r) => r.id === id)?.name ?? "No role";
  const effective = useQuery(async () => {
    if (!employeeId) return null;
    const rows = must(await supabase.rpc("employee_effective_rights", { p_employee_id: employeeId })) as Effective[];
    return new Map(rows.map((r) => [`${r.module_key}:${r.right}`, r]));
  }, [employeeId]);

  // Click: role decides → grant → revoke → back to the role.
  function cycle(moduleKey: string, right: Right, current: Effective | undefined) {
    const next = current?.source === "grant" ? "revoke" : current?.source === "revoke" ? null : "grant";
    const reason = next ? window.prompt(`Reason for the ${next}?`) ?? "" : null;
    if (next && reason === "") return;
    rpc("set_employee_override", { p_employee_id: employeeId, p_module: moduleKey, p_right: right, p_effect: next, p_reason: reason }).catch((e) =>
      alert(e.message),
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">Employee</span>
        <Select
          value={employeeId}
          onChange={setEmployeeId}
          placeholder="Pick someone"
          options={employees.map((e) => ({ id: e.id, name: `${e.name} · ${roleName(e.role_id)}` }))}
        />
        {person && (
          <RunButton tone="light" label="Preview as this person" run={() => startPreview(person.id, person.name)} />
        )}
        <span className="text-xs text-slate-400">
          Click a cell: <Chip tone="emerald">grant</Chip> → <Chip tone="red">revoke</Chip> → back to the role. A dot means the role gives it.
        </span>
      </div>
      {person && <EmployeeRoles key={person.id} employee={person} roles={roles} outlets={outlets} />}
      {person && <FinancierScope key={`f-${person.id}`} employeeId={person.id} financiers={financiers} />}
      {!employeeId ? (
        <p className="py-6 text-center text-sm text-slate-400">Pick an employee to see what they can do and why.</p>
      ) : (
        <Loaded q={effective}>
          {(map) =>
            map && (
              <RightsMatrix
                groups={grouped(groups, modules)}
                cell={(m, r) => {
                  const e = map.get(`${m.key}:${r}`);
                  const tone = e?.source === "grant" ? "emerald" : e?.source === "revoke" ? "red" : e?.allowed ? "blue" : "slate";
                  return (
                    <button
                      type="button"
                      onClick={() => cycle(m.key, r, e)}
                      title={`role: ${e?.role_has ? "yes" : "no"} · override: ${e?.override ?? "none"} · result: ${e?.allowed ? "allowed" : "not allowed"}`}
                      disabled={e?.source === "admin"}
                    >
                      <Chip tone={tone}>{e?.allowed ? "✓" : "–"}</Chip>
                      {e?.role_has && <span className="ml-0.5 text-slate-400">•</span>}
                    </button>
                  );
                }}
              />
            )
          }
        </Loaded>
      )}
    </div>
  );
}

function RightsMatrix({
  groups,
  cell,
}: {
  groups: { group: MenuGroup; modules: AppModule[] }[];
  cell: (m: AppModule, r: Right) => React.ReactNode;
}) {
  return (
    <Card>
      <Table head={["Module", ...RIGHTS]}>
        {groups.map(({ group, modules }) => [
          <tr key={`g:${group.key}`} className="bg-slate-50">
            <td colSpan={RIGHTS.length + 1} className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {group.title}
            </td>
          </tr>,
          ...modules.map((m) => (
            <tr key={m.key} className={m.is_active ? "" : "opacity-50"}>
              <Td>
                {m.label}
                {!m.is_active && <span className="ml-2 text-xs text-slate-400">(off)</span>}
              </Td>
              {RIGHTS.map((r) => (
                <Td key={r}>{cell(m, r)}</Td>
              ))}
            </tr>
          )),
        ])}
      </Table>
    </Card>
  );
}

function ModulesTab({ groups, modules, departments }: { groups: MenuGroup[]; modules: ModuleRow[]; departments: Department[] }) {
  const byGroup = useMemo(() => grouped(groups, modules) as { group: MenuGroup; modules: ModuleRow[] }[], [groups, modules]);
  return (
    <Card note="Switch a module off to hide it from everyone except the Admin, e.g. a new phase before go-live. Visibility: 'own only' shows people only their own records; a limited scope only records of staff in the chosen departments.">
      <Table head={["Module", "Menu", "Path", "Status", "Visibility", ""]}>
        {byGroup.flatMap(({ group, modules }) =>
          modules.map((m) => (
            <tr key={m.key}>
              <Td>
                {m.label}
                <div className="text-xs text-slate-400">{m.key}</div>
              </Td>
              <Td muted>{group.title}</Td>
              <Td muted>{m.path ?? "—"}</Td>
              <Td>{m.is_active ? <Chip tone="emerald">On</Chip> : <Chip>Off</Chip>}</Td>
              <Td>
                <Visibility module={m} departments={departments} />
              </Td>
              <Td>
                <RunButton
                  tone="light"
                  label={m.is_active ? "Switch off" : "Switch on"}
                  run={() => rpc("set_module", { p_module: m.key, p_is_active: !m.is_active })}
                />
              </Td>
            </tr>
          )),
        )}
      </Table>
    </Card>
  );
}

function LogTab({ roles, employees, modules, financiers, departments }: Base) {
  const [filter, setFilter] = useState("");
  const log = useQuery(async () => {
    const rows = must(
      await supabase
        .from("access_audit_log")
        .select("id, action, detail, created_at, employees(name)")
        .order("created_at", { ascending: false })
        .limit(300),
    );
    return rows as unknown as { id: number; action: string; detail: Record<string, unknown>; created_at: string; employees: { name: string } | null }[];
  }, []);
  const role = (id: unknown) => roles.find((r) => r.id === id)?.name ?? "a role since removed";
  const person = (id: unknown) => employees.find((e) => e.id === id)?.name ?? "someone no longer active";
  const mod = (k: unknown) => modules.find((m) => m.key === k)?.label ?? String(k);
  const list = (v: unknown, f: (x: unknown) => string) => (Array.isArray(v) && v.length ? v.map(f).join(", ") : "none");
  function describe(action: string, d: Record<string, unknown>): string {
    switch (action) {
      case "role_right":
        return `${d.on ? "Gave" : "Took"} ${role(d.role_id)} ${d.on ? "the" : "its"} ${d.right} right on ${mod(d.module)}`;
      case "employee_override":
        return d.effect
          ? `${d.effect === "grant" ? "Granted" : "Revoked"} ${d.right} on ${mod(d.module)} for ${person(d.employee_id)}${d.reason ? ` — “${d.reason}”` : ""}`
          : `${person(d.employee_id)}'s ${d.right} on ${mod(d.module)} follows the role again`;
      case "module":
        return `Switched ${mod(d.module)} ${d.is_active ? "on" : "off"}${d.label ? ` (named “${d.label}”)` : ""}`;
      case "module_visibility":
        return `${mod(d.module)}: ${d.own_only ? "own records only" : "every record"}${d.scope === "limited" ? `, staff of ${list(d.departments, (c) => departments.find((x) => x.code === c)?.name ?? String(c))}` : ""}`;
      case "employee_roles":
        return `Set ${person(d.employee_id)}'s extra roles: ${list(d.roles, (r) => role((r as { role_id?: string })?.role_id ?? r))}`;
      case "financier_scope":
        return `Set ${person(d.employee_id)}'s banks: ${list(d.financiers, (f) => financiers.find((x) => x.id === f)?.name ?? "a bank")}`;
      default:
        return `${action.replace(/_/g, " ")}: ${Object.entries(d)
          .filter(([, v]) => v !== null && v !== "")
          .map(([k, v]) => `${k} ${String(v)}`)
          .join(" · ")}`;
    }
  }
  if (log.error) return <ErrorBox message={log.error} />;
  const rows = (log.data ?? []).map((l) => ({ ...l, text: describe(l.action, l.detail ?? {}) })).filter((l) => !filter || `${l.text} ${l.employees?.name ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div>
      <input type="search" placeholder="Find a role, person or module" aria-label="Find" value={filter} onChange={(e) => setFilter(e.target.value)} className="mb-3 w-72 rounded-md border border-slate-300 px-2 py-1 text-sm" />
      <Card>
        <Table head={["When", "By", "Change"]}>
          {rows.length === 0 ? (
            <EmptyRow cols={3} text={filter ? "Nothing matches." : "No access changes yet."} />
          ) : (
            rows.map((l) => (
              <tr key={l.id}>
                <Td muted className="whitespace-nowrap">
                  {fmtDateTime(l.created_at)}
                </Td>
                <Td className="whitespace-nowrap">{l.employees?.name ?? "—"}</Td>
                <Td>{l.text}</Td>
              </tr>
            ))
          )}
        </Table>
      </Card>
    </div>
  );
}

// Extra roles, each for one branch or every branch (Techwheels' employee_assignments). The first row
// is the primary role, which follows the employee's own branch.
function EmployeeRoles({ employee, roles, outlets }: { employee: Employee; roles: Role[]; outlets: Named[] }) {
  type Row = { role_id: string; outlet_id: string; is_global: boolean };
  const extra = useQuery(
    async () =>
      must(
        await supabase.from("employee_role_assignments").select("role_id, outlet_id, is_global").eq("employee_id", employee.id),
      ) as { role_id: string; outlet_id: string | null; is_global: boolean }[],
    [employee.id],
  );
  const [rows, setRows] = useState<Row[] | null>(null);
  const current: Row[] =
    rows ??
    [
      { role_id: employee.role_id ?? "", outlet_id: "", is_global: false },
      ...(extra.data ?? []).map((a) => ({ role_id: a.role_id, outlet_id: a.outlet_id ?? "", is_global: a.is_global })),
    ];
  const set = (i: number, patch: Partial<Row>) => setRows(current.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const roleOptions = roles.map((r) => ({ id: r.id, name: r.name }));
  const scopeOptions = [{ id: "*", name: "Every branch" }, ...outlets];

  return (
    <Card title="Roles" note="Rights from every role add up. The first role is the primary one (it decides rank and approvals).">
      <div className="space-y-2 px-3 py-2 text-sm">
        {current.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Select value={r.role_id} onChange={(v) => set(i, { role_id: v })} options={roleOptions} placeholder="Role" />
            {i === 0 ? (
              <span className="text-xs text-slate-500">Primary · own branch</span>
            ) : (
              <>
                <Select
                  value={r.is_global ? "*" : r.outlet_id}
                  onChange={(v) => set(i, v === "*" ? { is_global: true, outlet_id: "" } : { is_global: false, outlet_id: v })}
                  options={scopeOptions}
                  placeholder="Branch"
                />
                <button type="button" className="text-xs text-red-600" onClick={() => setRows(current.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </>
            )}
          </div>
        ))}
        <div className="flex gap-2">
          <RunButton tone="light" label="Add role" run={async () => setRows([...current, { role_id: "", outlet_id: "", is_global: true }])} />
          <RunButton
            label="Save roles"
            disabled={!rows}
            run={async () => {
              if (current.some((r, i) => !r.role_id || (i > 0 && !r.is_global && !r.outlet_id))) throw new Error("Pick a role and branch on every row");
              await rpc("set_employee_roles", { p_employee_id: employee.id, p_roles: current });
              setRows(null);
            }}
          />
        </div>
      </div>
    </Card>
  );
}

// Finance executives can be limited to some financiers; none ticked means every financier.
function FinancierScope({ employeeId, financiers }: { employeeId: string; financiers: Named[] }) {
  const scope = useQuery(
    async () =>
      new Set(
        (must(await supabase.from("employee_financier_scope").select("financier_id").eq("employee_id", employeeId)) as { financier_id: string }[]).map(
          (r) => r.financier_id,
        ),
      ),
    [employeeId],
  );
  if (!financiers.length) return null;
  return (
    <Card title="Financiers" note="For finance executives: which financiers' cases they work. None ticked = all.">
      <Loaded q={scope}>
        {(have) => (
          <div className="flex flex-wrap gap-3 px-3 py-2 text-sm">
            {financiers.map((f) => (
              <label key={f.id} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={have.has(f.id)}
                  onChange={() => {
                    const next = new Set(have);
                    if (next.has(f.id)) next.delete(f.id);
                    else next.add(f.id);
                    rpc("set_employee_financier_scope", { p_employee_id: employeeId, p_financier_ids: [...next] }).catch((e) => alert(e.message));
                  }}
                />
                {f.name}
              </label>
            ))}
          </div>
        )}
      </Loaded>
    </Card>
  );
}

function Visibility({ module: m, departments }: { module: ModuleRow; departments: Department[] }) {
  const [open, setOpen] = useState(false);
  const [ownOnly, setOwnOnly] = useState(m.own_only);
  const [limited, setLimited] = useState(m.hierarchy_scope === "limited");
  const [deps, setDeps] = useState<string[]>(m.scope_departments);
  const label = m.own_only ? "Own only" : m.hierarchy_scope === "limited" ? `Only ${m.scope_departments.join(", ")}` : "Team / branch";
  if (!open)
    return (
      <button type="button" className="text-xs text-slate-600 underline decoration-dotted" onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <div className="space-y-1 text-xs">
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={ownOnly} onChange={(e) => setOwnOnly(e.target.checked)} /> Own records only
      </label>
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} /> Limit to departments
      </label>
      {limited && (
        <div className="flex flex-wrap gap-2">
          {departments.map((d) => (
            <label key={d.code} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={deps.includes(d.code)}
                onChange={() => setDeps(deps.includes(d.code) ? deps.filter((x) => x !== d.code) : [...deps, d.code])}
              />
              {d.name}
            </label>
          ))}
        </div>
      )}
      <RunButton
        label="Save"
        run={async () => {
          await rpc("set_module_visibility", {
            p_module: m.key,
            p_own_only: ownOnly,
            p_scope: limited ? "limited" : "all",
            p_departments: limited ? deps : null,
          });
          setOpen(false);
        }}
      />
    </div>
  );
}

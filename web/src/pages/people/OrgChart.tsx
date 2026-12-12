import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCurrentEmployee } from "@/lib/auth";
import { Loaded, inputCls } from "@/ui";
import { canSeeHr } from "./hr";
import { useStaff } from "./Directory";
import { Avatar, type Staff } from "./shared";

// Org chart (docs/ui-briefs/15): who reports to whom, from "reports to" on each employee. Branches can
// be folded; a branch filter keeps the managers above the people shown.

type Node = Staff & { kids: Node[] };

export default function OrgChart() {
  const me = useCurrentEmployee();
  const q = useStaff();
  const [outlet, setOutlet] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => {
    if (!q.data) return null;
    const active = q.data.staff.filter((s) => s.is_active);
    const byId = new Map<string, Node>(active.map((s) => [s.id, { ...s, kids: [] }]));
    const roots: Node[] = [];
    for (const n of byId.values()) {
      const boss = n.reports_to_employee_id ? byId.get(n.reports_to_employee_id) : undefined;
      if (boss && boss.id !== n.id) boss.kids.push(n);
      else roots.push(n);
    }
    const sort = (ns: Node[]) => {
      ns.sort((a, b) => (a.roles?.rank ?? 99) - (b.roles?.rank ?? 99) || b.kids.length - a.kids.length || a.name.localeCompare(b.name));
      ns.forEach((n) => sort(n.kids));
    };
    sort(roots);
    return { roots, outlets: [...new Map(active.filter((s) => s.outlet_id).map((s) => [s.outlet_id!, s.outlets?.name ?? ""])).entries()] };
  }, [q.data]);

  if (!canSeeHr(me)) return <p className="text-sm text-slate-600">This page is for HR, Outlet Heads and the Business Head.</p>;

  // Keep a node if it, or anyone under it, is in the chosen branch.
  const keep = (n: Node): boolean => !outlet || n.outlet_id === outlet || n.kids.some(keep);
  const size = (n: Node): number => n.kids.reduce((a, k) => a + 1 + size(k), 0);

  const render = (n: Node, depth: number) => {
    if (!keep(n)) return null;
    const open = !closed.has(n.id);
    const kids = n.kids.filter(keep);
    return (
      <li key={n.id} className="relative">
        <div className="flex items-center gap-2 py-1" style={{ paddingLeft: depth * 28, backgroundImage: depth ? `linear-gradient(#e2e8f0,#e2e8f0)` : undefined, backgroundSize: "1px 100%", backgroundRepeat: "no-repeat", backgroundPosition: `${depth * 28 - 18}px 0` }}>
          {kids.length > 0 ? (
            <button
              type="button"
              aria-label={open ? "Fold" : "Unfold"}
              onClick={() => setClosed((c) => { const x = new Set(c); if (open) x.add(n.id); else x.delete(n.id); return x; })}
              className="h-5 w-5 rounded text-xs text-slate-500 hover:bg-slate-100"
            >
              {open ? "▾" : "▸"}
            </button>
          ) : (
            <span className="w-5" />
          )}
          <Link to={`/people/${n.id}`} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 hover:border-slate-400 ${outlet && n.outlet_id !== outlet ? "border-dashed border-slate-200 bg-slate-50" : "border-slate-200 bg-white"}`}>
            <Avatar name={n.name} size="sm" />
            <span>
              <span className="block text-sm font-medium text-slate-900">{n.name}</span>
              <span className="block text-xs text-slate-500">
                {n.roles?.name ?? "—"} · {n.outlets?.name?.replace("Rajesh Toyota - ", "") ?? "All branches"}
              </span>
            </span>
          </Link>
          {kids.length > 0 && <span className="text-xs text-slate-400">{size(n)} below</span>}
        </div>
        {open && kids.length > 0 && <ul>{kids.map((k) => render(k, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <Loaded q={q}>
      {() => (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select value={outlet} onChange={(e) => setOutlet(e.target.value)} className={inputCls} aria-label="Branch">
              <option value="">All branches</option>
              {(tree?.outlets ?? []).map(([id, n]) => (
                <option key={id} value={id}>
                  {n}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => setClosed(new Set())} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm text-slate-700">
              Unfold all
            </button>
            <span className="text-xs text-slate-500">From "Reports to" on each person. People with no manager start a new line.</span>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-4">
            <ul>{tree?.roots.map((r) => render(r, 0))}</ul>
          </div>
        </div>
      )}
    </Loaded>
  );
}

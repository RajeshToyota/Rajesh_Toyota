import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { useCurrentEmployee } from "@/lib/auth";
import { stopPreview, usePermissionGate, useRbacStore } from "@/lib/rbac";
import { findActive, useWorkspaces } from "@/lib/workspaces";
import { Sidebar } from "@/components/shell/Sidebar";
import { GlobalSearch } from "@/components/shell/GlobalSearch";
import { Icon } from "@/components/shell/icons";

const COLLAPSE_KEY = "rt.sidebar.collapsed";

// The staff app's frame: the workspace sidebar on the left; on top, where you are, the search box
// and your profile; the page below. See docs/ui-briefs/01-app-shell-and-home.md.
export default function AdminPanel() {
  const workspaces = useWorkspaces();
  const preview = useRbacStore((s) => s.preview);
  const canSearch = usePermissionGate("search_console");
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1");
  const [mobileOpen, setMobileOpen] = useState(false);

  const active = findActive(workspaces, pathname);
  const crumbs = pathname === "/" ? ["My work"] : active ? [active.workspace.label, active.label] : [];

  useEffect(() => {
    document.title = crumbs.length ? `${crumbs[crumbs.length - 1]} · Rajesh Toyota CRM` : "Rajesh Toyota CRM";
  }, [crumbs.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setMobileOpen(false), [pathname]);

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar
        workspaces={workspaces}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 lg:px-6">
          <button type="button" onClick={() => setMobileOpen(true)} className="rounded p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm md:flex">
            {crumbs.map((c, i) => (
              <span key={c + i} className="flex min-w-0 items-center gap-1.5">
                {i > 0 && <Icon name="chevron" className="h-3.5 w-3.5 shrink-0 text-slate-300" />}
                <span className={`truncate ${i === crumbs.length - 1 ? "font-semibold text-slate-900" : "text-slate-500"}`}>{c}</span>
              </span>
            ))}
          </nav>
          <div className="ml-auto flex flex-1 items-center justify-end gap-3">
            {canSearch && <GlobalSearch />}
            <ProfileMenu />
          </div>
        </header>

        {preview && (
          <div className="flex items-center justify-between gap-3 bg-amber-100 px-6 py-1.5 text-sm text-amber-900">
            <span>
              Previewing the menu and buttons as <strong>{preview.name}</strong>. Actions still run with your own access.
            </span>
            <button type="button" onClick={stopPreview} className="rounded border border-amber-400 px-2 py-0.5 text-xs font-medium hover:bg-amber-200">
              Stop preview
            </button>
          </div>
        )}

        <main className="flex-1 px-4 py-6 lg:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function ProfileMenu() {
  const employee = useCurrentEmployee();
  const navigate = useNavigate();
  const canIncentive = usePermissionGate("my_incentive");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [branch, setBranch] = useState<string | null>(null);

  useEffect(() => {
    if (!employee?.outletId) return;
    supabase
      .from("outlets")
      .select("name")
      .eq("id", employee.outletId)
      .maybeSingle()
      .then(({ data }) => setBranch((data?.name as string | undefined)?.replace(/^Rajesh Toyota\s*-\s*/i, "") ?? null));
  }, [employee?.outletId]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const initials = (employee?.name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2.5 rounded-md py-1 pl-1 pr-2 hover:bg-slate-100">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{initials}</span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block max-w-40 truncate text-sm font-medium text-slate-900">{employee?.name}</span>
          <span className="block max-w-40 truncate text-xs text-slate-500">{employee?.roleName ?? "No role assigned"}</span>
        </span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-60 rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          <div className="border-b border-slate-100 px-3 py-2">
            <p className="font-medium text-slate-900">{employee?.name}</p>
            <p className="text-xs text-slate-500">
              {employee?.roleName ?? "No role assigned"}
              {branch ? ` · ${branch}` : ""}
            </p>
            {employee?.email && <p className="truncate text-xs text-slate-400">{employee.email}</p>}
          </div>
          <Link to="/" onClick={() => setOpen(false)} className="block px-3 py-2 text-slate-700 hover:bg-slate-50">
            My work
          </Link>
          {canIncentive && (
            <Link to="/incentives/me" onClick={() => setOpen(false)} className="block px-3 py-2 text-slate-700 hover:bg-slate-50">
              My incentive
            </Link>
          )}
          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              navigate("/login", { replace: true });
            }}
            className="block w-full border-t border-slate-100 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { findActive, type Workspace, type WorkspaceId } from "@/lib/workspaces";
import { Icon } from "./icons";

// Left navigation: one row per workspace (a business process); the open workspace lists its screens
// in sections. Collapsed, it shows the icons only; on a phone it slides in over the page.
export function Sidebar({
  workspaces,
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: {
  workspaces: Workspace[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const { pathname } = useLocation();
  const active = findActive(workspaces, pathname);
  const activeWs: WorkspaceId = pathname === "/" ? "home" : (active?.workspace.id ?? "home");
  const [open, setOpen] = useState<WorkspaceId | null>(activeWs);

  // Follow the page: moving to another workspace's screen opens that workspace.
  useEffect(() => setOpen(activeWs), [activeWs]);

  const narrow = collapsed && !mobileOpen;

  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={onCloseMobile} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-slate-900 text-slate-300 transition-all lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:translate-x-0 ${
          mobileOpen ? "w-72 translate-x-0" : "-translate-x-full"
        } ${narrow ? "lg:w-16" : "lg:w-64"}`}
        aria-label="Main navigation"
      >
        <div className={`flex h-14 shrink-0 items-center gap-2.5 border-b border-white/10 ${narrow ? "justify-center px-2" : "px-4"}`}>
          <Link to="/" onClick={onCloseMobile} className="flex items-center gap-2.5" title="My work">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-red-600 text-sm font-bold text-white">RT</span>
            {!narrow && (
              <span className="leading-tight">
                <span className="block text-sm font-semibold text-white">Rajesh Toyota</span>
                <span className="block text-[11px] text-slate-400">Dealer CRM</span>
              </span>
            )}
          </Link>
          {mobileOpen && (
            <button type="button" onClick={onCloseMobile} className="ml-auto rounded p-1 hover:bg-white/10 lg:hidden" aria-label="Close menu">
              <Icon name="close" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto py-3">
          {workspaces.map((w) => {
            const isActive = activeWs === w.id;
            const isOpen = !narrow && open === w.id;
            const rowCls = `flex w-full items-center gap-3 rounded-md text-sm font-medium ${narrow ? "justify-center px-0 py-2.5" : "px-3 py-2"} ${
              isActive ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"
            }`;
            return (
              <div key={w.id} className="px-2 py-0.5">
                {w.id === "home" ? (
                  <Link to="/" onClick={onCloseMobile} className={rowCls} title={narrow ? w.label : undefined} aria-current={isActive ? "page" : undefined}>
                    <Icon name={w.icon} className="h-5 w-5 shrink-0" />
                    {!narrow && w.label}
                  </Link>
                ) : (
                  <button
                    type="button"
                    title={narrow ? w.label : undefined}
                    aria-expanded={isOpen}
                    onClick={() => {
                      if (narrow) onToggleCollapsed();
                      setOpen(isOpen ? null : w.id);
                    }}
                    className={rowCls}
                  >
                    <Icon name={w.icon} className="h-5 w-5 shrink-0" />
                    {!narrow && (
                      <>
                        <span className="flex-1 text-left">{w.label}</span>
                        <Icon name="chevron" className={`h-4 w-4 text-slate-500 transition-transform ${isOpen ? "rotate-90" : ""}`} />
                      </>
                    )}
                  </button>
                )}

                {isOpen && w.sections.length > 0 && (
                  <div className="mb-2 mt-1 space-y-2 border-l border-white/10 pl-3 ml-5">
                    {w.sections.map((s, i) => (
                      <div key={s.title ?? i}>
                        {s.title && w.sections.length > 1 && (
                          <p className="px-2 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{s.title}</p>
                        )}
                        {s.links.map((l) => {
                          const on = active?.key === l.key;
                          return (
                            <Link
                              key={l.key}
                              to={l.href}
                              onClick={onCloseMobile}
                              aria-current={on ? "page" : undefined}
                              className={`block rounded px-2 py-1.5 text-[13px] ${on ? "bg-red-600 font-medium text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}
                            >
                              {l.label}
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onToggleCollapsed}
          className={`hidden h-10 shrink-0 items-center gap-2 border-t border-white/10 text-xs text-slate-400 hover:text-white lg:flex ${narrow ? "justify-center" : "px-5"}`}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
        >
          <Icon name="collapse" className={`h-4 w-4 transition-transform ${collapsed ? "rotate-180" : ""}`} />
          {!narrow && "Collapse"}
        </button>
      </aside>
    </>
  );
}

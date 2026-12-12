import { useMemo } from "react";
import { useRbacStore, type AppModule } from "@/lib/rbac";
import { entityGroups } from "@/lib/entities";
import { screenModules, tabbedScreens } from "@/lib/tabbed-screens";

// The staff app's navigation, by business process (docs/ui-briefs/01-app-shell-and-home.md).
//
// The database still decides WHAT a person may open (app_modules: label, path, in_menu, is_active, and
// the person's view rights). This file only decides WHERE each screen sits: which workspace and which
// section inside it, in process order. A module the database adds later and this file does not list
// still appears, at the end of the workspace its menu group maps to.

export type NavLink = { href: string; label: string; key: string };
export type NavSection = { title?: string; links: NavLink[] };
export type Workspace = { id: WorkspaceId; label: string; icon: WorkspaceId; sections: NavSection[] };

export type WorkspaceId = "home" | "leads" | "deals" | "finance" | "stock" | "delivery" | "exchange" | "ctdms" | "insights" | "people" | "settings";

type Entry = { key: string; label: string; path: string };
type SectionDef = { title?: string; entries: Entry[] };
type WorkspaceDef = { id: WorkspaceId; label: string; sections: SectionDef[] };

// label / path here are the fallback while the database menu cannot be read; the database's own
// label and path win when it can. Labels marked with `!` are ours on purpose and always win.
const e = (key: string, label: string, path: string): Entry => ({ key, label, path });

// The Reporting "Pipeline" used to be the home page. It now has its own address; "/" is My work.
export const PIPELINE_PATH = "/pipeline";
const PATH_OVERRIDES: Record<string, string> = { pipeline: PIPELINE_PATH };

const WORKSPACES: WorkspaceDef[] = [
  { id: "home", label: "My work", sections: [] },
  {
    id: "leads",
    label: "Leads",
    sections: [
      {
        title: "Capture",
        entries: [
          e("reception", "Reception", "/reception"),
          e("kiosk", "Reception Kiosk", "/kiosk"),
          e("website_leads", "Website Leads", "/website-leads"),
          e("enquiries_new", "New Enquiry", "/enquiries/new"),
        ],
      },
      {
        title: "Work the enquiry",
        entries: [
          e("enquiries", "Enquiries", "/enquiries"),
          e("followups", "Follow-ups", "/followups"),
          e("test_drive", "Test Drives", "/test-drives"),
          e("tasks", "Tasks", "/tasks"),
        ],
      },
    ],
  },
  {
    id: "deals",
    label: "Deals",
    sections: [
      {
        title: "Quote to booking",
        entries: [e("quotes", "Quotes", "/quotes"), e("rpt_approvals", "Approvals", "/reports/approvals"), e("rpt_bookings", "Bookings", "/reports/bookings")],
      },
      { title: "After booking", entries: [e("rm_console", "RM Board", "/rm"), e("booking_docs", "Booking Docs", "/booking-docs")] },
      {
        title: "Hold & cancel",
        entries: [
          e("hold_customers", "!On hold", "/hold-cancel/hold"),
          e("cancellations", "!Cancellation requests", "/hold-cancel/requests"),
          e("refunds", "!Refunds to pay", "/hold-cancel/refunds"),
          e("cancelled_customers", "!Cancelled", "/hold-cancel/closed"),
        ],
      },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    sections: [
      {
        entries: [
          e("finance_cases", "Finance Cases", "/finance"),
          e("finance_emi", "EMI Calculator", "/finance/emi"),
          e("finance_claims", "Month Close", "/finance/claims-payouts"),
          e("finance_banks", "Banks", "/finance/banks"),
        ],
      },
    ],
  },
  {
    id: "stock",
    label: "Stock",
    sections: [
      // Brief 07: the overview (with each variant + colour's queue) and the inbox are where allotment is
      // decided; the lists under "Pool detail" are working views of the same queue.
      { title: "Stock", entries: [e("stock_free", "Stock", "/stock"), e("stock_match", "Allotment Inbox", "/stock/match"), e("stock_allotted", "Waiting for Billing", "/stock/allotted"), e("search_console", "Search", "/search")] },
      {
        title: "Pool detail",
        entries: [
          e("stock_pool", "Allotment Pool", "/stock/pool"),
          e("stock_pool_extras", "Next in Line & Pairs", "/stock/pool/next-in-line"),
          e("stock_finance_queue", "Finance Queue", "/stock/finance-queue"),
          e("stock_vna", "VNA Demand", "/stock/vna"),
          e("price_diff", "Price Difference", "/stock/price-diff"),
          e("stock_control", "Stock Control", "/stock/control"),
        ],
      },
      {
        title: "Yard & planning",
        entries: [
          e("vehicle_location", "Yard & Location", "/stock/yard"),
          e("stock_transfers", "Branch Transfers", "/stock/transfers"),
          e("dealer_transfers", "Dealer Transfers", "/stock/dealer-transfers"),
          e("other_dealers", "Other Dealers", "/stock/other-dealers"),
          e("stock_monitor", "Chassis Monitor", "/stock/monitor"),
          e("stock_planning", "Stock Planning", "/stock/planning"),
        ],
      },
    ],
  },
  {
    id: "delivery",
    label: "Delivery",
    sections: [
      {
        title: "Billing",
        entries: [
          e("ops_billing", "!Delivery pipeline", "/ops-billing"),
          e("ops_receipts", "!Receipts", "/ops-billing/receipts"),
        ],
      },
      {
        title: "Handover",
        entries: [
          e("pdi_board", "!PDI", "/pdi-board"),
          e("delivery_scheduler", "!Delivery Day", "/delivery-scheduler"),
          e("gate_pass", "!Gate", "/ops-billing/gate-pass"),
        ],
      },
    ],
  },
  {
    id: "exchange",
    label: "Exchange",
    sections: [
      {
        entries: [
          e("used_car_exchange", "Exchange", "/used-cars/exchange"),
          e("used_car_stock", "Used Car Stock", "/used-cars/stock"),
          e("rpt_used_cars", "Exchange Summary", "/used-cars/summary"),
        ],
      },
    ],
  },
  {
    id: "ctdms",
    label: "CTDMS",
    sections: [
      {
        entries: [
          e("reception_ctdms", "!Walk-in numbers", "/reception/ctdms-queue"),
        ],
      },
    ],
  },
  {
    id: "insights",
    label: "Insights",
    sections: [
      {
        title: "Sales",
        entries: [
          e("pipeline", "Pipeline", PIPELINE_PATH),
          e("rpt_consultants", "Consultants", "/reports/consultants"),
          e("rpt_sources", "Sources & Reasons", "/reports/sources"),
          e("rpt_walkins", "Walk-in Conversion", "/reports/walkins"),
          e("rpt_followups", "Follow-up Compliance", "/reports/followups"),
          e("rpt_quotes", "Quote Report", "/reports/quotes"),
          e("rpt_margin", "Margin Summary", "/reports/margin"),
        ],
      },
      {
        title: "Lost sales & market",
        entries: [
          e("rpt_lost_sales", "Lost to Competition", "/reports/lost-sales"),
          e("rpt_rto_lost_sales", "RTO Lost Sales", "/reports/rto-lost-sales"),
          e("rpt_rto_pincode", "RTO Pincode Sales", "/reports/rto-pincode-sales"),
        ],
      },
      { title: "Stock", entries: [e("rpt_stock_ageing", "Stock Ageing", "/reports/stock-ageing")] },
    ],
  },
  {
    id: "people",
    label: "People",
    sections: [
      { title: "Staff", entries: [e("hr", "Employees", "/hr"), e("hr_new", "Add Employee", "/hr/new")] },
      {
        title: "Pay",
        entries: [
          e("my_incentive", "My Incentive", "/incentives/me"),
          e("targets", "Targets", "/targets"),
          e("incentives", "Incentive Runs", "/incentives"),
          e("incentive_schemes", "Incentive Schemes", "/incentives/schemes"),
          e("bank_payouts", "Bank Payouts to CA", "/incentives/bank-payouts"),
          e("payroll", "Payroll", "/payroll"),
        ],
      },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    sections: [
      {
        title: "Access",
        entries: [
          e("access_studio", "Access Studio", "/admin/access"),
          e("departments", "Departments", "/admin/departments"),
          e("reporting_hierarchy", "Reporting Hierarchy", "/admin/reporting-hierarchy"),
        ],
      },
    ],
  },
];

// Where a module the list above does not name goes: its database menu group's workspace.
const GROUP_WORKSPACE: Record<string, WorkspaceId> = {
  sales: "deals",
  crm: "leads",
  stock: "stock",
  ops: "delivery",
  used: "exchange",
  people: "people",
  reporting: "insights",
  masters: "settings",
  admin: "settings",
};

// Pricing masters live on tabbed screens (lib/tabbed-screens) that are kept off the flat menu
// (in_menu = false); Settings lists them, each shown to anyone who may open one of its tabs.
const PRICING_SCREENS: { path: string; label: string; modules: string[] }[] = [
  { path: "/masters/catalog", label: "Cars & Variants", modules: screenModules["/masters/catalog"] ?? ["catalog"] },
  { path: "/masters/schemes", label: "Schemes", modules: screenModules["/masters/schemes"] ?? ["schemes"] },
  { path: "/masters/discount-rules", label: "Variant Coupon Cap", modules: ["discount_rules"] },
  { path: "/masters/insurance", label: "Insurance Rates", modules: screenModules["/masters/insurance"] ?? ["insurance_rates"] },
  { path: "/masters/rto", label: "RTO Settings", modules: screenModules["/masters/rto"] ?? ["rto_settings"] },
];

// Brief 04: the enquiry / order sync, stock statement upload and block / unblock to-do are one page, the
// CTDMS centre (/ctdms), added below. Their modules still decide who sees which part of it.
const CTDMS_CENTRE_MODULES = ["crm_sync", "stock_import", "stock_ctdms", "reception_ctdms"];
const KNOWN = new Set([...WORKSPACES.flatMap((w) => w.sections.flatMap((s) => s.entries.map((x) => x.key))), ...CTDMS_CENTRE_MODULES]);

function masterTableSections(canView: (key: string) => boolean): NavSection[] {
  const tabbed = new Set(tabbedScreens.flatMap((s) => s.tabs.flatMap((t) => (t.entity ? [t.entity] : []))));
  const links: NavLink[] = [];
  for (const g of entityGroups) {
    for (const ent of g.entities) {
      // Tables that are a tab of a pricing screen are reached through that screen.
      if (ent.hideInMenu || tabbed.has(ent.slug)) continue;
      if (canView("masters")) links.push({ href: `/admin/${ent.slug}`, label: ent.title, key: `masters:${ent.slug}` });
    }
  }
  if (canView("masters")) links.push({ href: "/admin/price-list/import", label: "Import Price List", key: "masters:price-list-import" });
  links.sort((a, b) => a.label.localeCompare(b.label));
  return links.length ? [{ title: "Master tables", links }] : [];
}

export function buildWorkspaces(opts: { available: boolean; modules: AppModule[]; canView: (key: string) => boolean }): Workspace[] {
  const { available, modules, canView } = opts;
  const byKey = new Map(modules.map((m) => [m.key, m]));

  // A module is listed when it is meant for the menu, switched on, has a page, and the person may
  // open it (for a tabbed screen: any of its tabs).
  const visible = (key: string, fallbackPath: string): NavLink | null => {
    const m = byKey.get(key);
    if (available) {
      if (!m || !m.in_menu || !m.is_active || !m.path) return null;
      const path = PATH_OVERRIDES[key] ?? m.path;
      if (!(screenModules[m.path] ?? [key]).some(canView)) return null;
      return { href: path, label: m.label, key };
    }
    return { href: fallbackPath, label: "", key };
  };

  const result = WORKSPACES.map((w) => {
    const sections: NavSection[] = w.sections
      .map((s) => ({
        title: s.title,
        links: s.entries.flatMap((x) => {
          const link = visible(x.key, x.path);
          if (!link) return [];
          const ours = x.label.startsWith("!");
          const label = ours ? x.label.slice(1) : link.label || x.label;
          return [{ ...link, label }];
        }),
      }))
      .filter((s) => s.links.length > 0);
    return { id: w.id, label: w.label, icon: w.id, sections };
  });

  // Modules added to the database later: at the end of their group's workspace.
  if (available) {
    for (const m of [...modules].sort((a, b) => a.sort_order - b.sort_order)) {
      if (KNOWN.has(m.key)) continue;
      const link = visible(m.key, m.path ?? "");
      const ws = result.find((w) => w.id === (GROUP_WORKSPACE[m.group_key] ?? "settings"));
      if (!link || !ws) continue;
      let other = ws.sections.find((s) => s.title === "More");
      if (!other) ws.sections.push((other = { title: "More", links: [] }));
      other.links.push(link);
    }
  }

  // Leads inbox (brief 02): walk-ins and website requests in one list. A page of its own rather than a
  // module: it shows whatever of the two the person may see.
  const leads = result.find((w) => w.id === "leads")!;
  if (["reception", "website_leads"].some(canView)) {
    const inbox: NavLink = { href: "/leads", label: "Inbox", key: "leads-inbox" };
    if (leads.sections[0]?.title === "Capture") leads.sections[0].links.unshift(inbox);
    else leads.sections.unshift({ title: "Capture", links: [inbox] });
  }
  // Brief 09: one "My desks" link for whoever works any billing desk (the page has a tab per desk).
  const delivery = result.find((w) => w.id === "delivery");
  const deskKeys = ["ops_crm_billing", "ops_accounts", "ops_insurance", "ops_rto", "ops_accessories", "ops_scheme", "ops_scrap"];
  if (delivery && deskKeys.some(canView)) {
    const desks: NavLink = { href: "/ops-billing/desk", label: "My desks", key: "ops-desks" };
    const billing = delivery.sections.find((s) => s.title === "Billing");
    if (billing) billing.links.splice(billing.links[0]?.key === "ops_billing" ? 1 : 0, 0, desks);
    else delivery.sections.unshift({ title: "Billing", links: [desks] });
  }
  // Brief 10: the RM's / consultant's handovers of the day, for whoever books or delivers cars.
  if (delivery && ["rpt_bookings", "delivery_scheduler"].some(canView)) {
    const mine: NavLink = { href: "/handover", label: "My handovers", key: "my-handovers" };
    const hand = delivery.sections.find((s) => s.title === "Handover");
    if (hand) hand.links.unshift(mine);
    else delivery.sections.push({ title: "Handover", links: [mine] });
  }
  // Brief 03: the consultant's day and the Team Leader's board, ahead of the enquiry screens.
  const work = leads.sections.find((s) => s.title === "Work the enquiry");
  const extra: NavLink[] = [
    ...(canView("followups") ? [{ href: "/my-day", label: "My day", key: "my-day" }] : []),
    ...(canView("rpt_followups") ? [{ href: "/team", label: "Team board", key: "team-board" }] : []),
  ];
  if (extra.length) {
    if (work) work.links.unshift(...extra);
    else leads.sections.push({ title: "Work the enquiry", links: extra });
  }

  // Brief 04: the CTDMS centre, first in the CTDMS workspace, for anyone with any part of it.
  if (CTDMS_CENTRE_MODULES.some(canView)) {
    const ctdms = result.find((w) => w.id === "ctdms")!;
    const centre: NavLink = { href: "/ctdms", label: "CTDMS centre", key: "ctdms-centre" };
    if (ctdms.sections[0]) ctdms.sections[0].links.unshift(centre);
    else ctdms.sections.push({ links: [centre] });
  }

  // Settings: pricing screens and the long tail of master tables.
  const settings = result.find((w) => w.id === "settings")!;
  const pricing = PRICING_SCREENS.filter((p) => p.modules.some(canView)).map((p) => ({ href: p.path, label: p.label, key: p.path }));
  if (pricing.length) settings.sections.unshift({ title: "Prices & offers", links: pricing });
  settings.sections.push(...masterTableSections(canView));

  return result.filter((w) => w.id === "home" || w.sections.length > 0);
}

export function useWorkspaces(): Workspace[] {
  const { available, isAdmin, rights, modules } = useRbacStore();
  return useMemo(() => {
    const canView = (key: string) => !available || isAdmin || rights.has(`${key}:view`);
    return buildWorkspaces({ available, modules, canView });
  }, [available, isAdmin, rights, modules]);
}

export const allLinks = (ws: Workspace[]) => ws.flatMap((w) => w.sections.flatMap((s) => s.links.map((l) => ({ ...l, workspace: w }))));

// The menu entry the current address belongs to: the longest link that is the path or a parent of it.
export function findActive(ws: Workspace[], pathname: string) {
  let best: (NavLink & { workspace: Workspace }) | null = null;
  for (const l of allLinks(ws)) {
    const match = pathname === l.href || (l.href !== "/" && pathname.startsWith(`${l.href}/`));
    if (match && (!best || l.href.length > best.href.length)) best = l;
  }
  return best;
}

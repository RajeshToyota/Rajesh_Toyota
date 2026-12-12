import { lazy, type ComponentType } from "react";
import { ported } from "@/compat/ported";

// Screens that hold several tabs (the Masters pages and screens merged under one menu entry).
//
// Every tab is its own route, /<screen path>/<tab id>, with its own lazily loaded code: opening a
// tab downloads only that tab, so a screen does not get heavier as tabs are added, and each tab has
// exactly one address. /<screen path> alone opens the first tab the employee may see.
//
// A tab with `entity` edits that master table (lib/entities). This tab is the table's only page:
// the menu links here and /admin/<slug> only redirects. Other tabs name a `Component`.
//
// scripts/check-modules.mjs reads this file: keep `path: "…"` on screens and build tabs with
// <x>.table("id", …), <x>.tool("id", …) or screen("id", …), in file order.
export type ScreenTab = {
  id: string;
  label: string;
  // Who may open the tab: the view right on any of these modules.
  modules: string[];
  entity?: string;
  Component?: ComponentType;
  // Listed on its own in the Masters menu, under this label (tools that are not a table).
  menuLabel?: string;
};
export type TabbedScreen = {
  path: string;
  module: string;
  title?: string;
  note?: string;
  // Masters menu group (lib/entities) whose flyout lists this screen's tools.
  mastersGroup?: string;
  tabs: ScreenTab[];
};

type Load = () => Promise<{ default: ComponentType }>;

// A master table on a Masters page: open to the page's module or the general "masters" view right.
const table = (module: string) => (id: string, label: string, entity: string): ScreenTab => ({ id, label, entity, modules: [module, "masters"] });
// A custom tool on a Masters page: needs the page's own module.
const tool = (module: string) => (id: string, label: string, load: Load, menuLabel?: string): ScreenTab => ({ id, label, modules: [module], Component: lazy(load), menuLabel });
// A screen merged into a tabbed screen: needs its own module.
const screen = (id: string, label: string, module: string, Component: ComponentType): ScreenTab => ({ id, label, modules: [module], Component });

const catalog = { table: table("catalog"), tool: tool("catalog") };
const insurance = { table: table("insurance_rates"), tool: tool("insurance_rates") };
const rto = { table: table("rto_settings"), tool: tool("rto_settings") };
const schemes = { table: table("schemes"), tool: tool("schemes") };

export const tabbedScreens: TabbedScreen[] = [
  // ---- Masters (Phase 24) ----
  {
    path: "/masters/catalog",
    module: "catalog",
    title: "Cars & Variants",
    note: "Prices come from the TKM price list. Tax data on the variant is used by the RTO formula; content and photos are for the quote and the customer.",
    mastersGroup: "Catalog",
    tabs: [
      catalog.table("models", "Cars", "models"),
      catalog.table("variants", "Variants", "variants"),
      catalog.table("colours", "Colours", "colors"),
      catalog.table("variant-colours", "Variant colours", "variant-colors"),
      catalog.tool("prices", "Price list", () => import("@/pages/masters/catalog/PriceList"), "Price List"),
      catalog.tool("price-update", "Update prices", () => import("@/pages/masters/catalog/PriceList").then((m) => ({ default: m.PriceUpdate })), "Update Prices"),
      catalog.table("price-rows", "Price rows", "price-list"),
      catalog.tool("photos", "Colour photos", () => import("@/pages/masters/catalog/ColourPhotos"), "Colour Photos"),
      catalog.tool("content", "Variant content", () => import("@/pages/masters/catalog/VariantContent"), "Variant Content"),
      catalog.table("accessories", "Accessories", "accessories"),
      catalog.tool("accessory-check", "Accessories by variant", () => import("@/pages/masters/catalog/AccessoriesByVariant"), "Accessories by Variant"),
      catalog.table("ew", "Extended warranty", "ew-prices"),
      catalog.table("ceramic", "TGLOSS", "ceramic-coating"),
    ],
  },
  {
    path: "/masters/insurance",
    module: "insurance_rates",
    title: "Insurance Rates",
    note: "Premium = OD less the highest enabled discount + TP + other charges + add-ons (% of IDV) + 18% GST. When the price list prints an insurance option, that is used instead.",
    mastersGroup: "Insurance",
    tabs: [
      insurance.tool("compare", "Compare insurers", () => import("@/pages/masters/insurance/Compare"), "Compare Insurers"),
      insurance.table("rates", "Variant rates", "insurance-rates"),
      insurance.table("od", "OD discounts", "insurance-od-discounts"),
      insurance.table("addon-rates", "Add-on rates", "insurance-addon-rates"),
      insurance.table("other", "Other charges", "insurance-other-charges"),
      insurance.table("tp", "TP type per variant", "variant-tp-types"),
      insurance.table("providers", "Insurers", "insurance-providers"),
      insurance.table("addons", "Add-ons", "insurance-addons"),
    ],
  },
  {
    path: "/masters/rto",
    module: "rto_settings",
    title: "RTO Settings",
    note: "Normal: the list's fixed charges + MV tax (ex-showroom × the price-list row's rate) + surcharge + the row's green tax and extra charges; a row with no MV tax rate uses the printed figure. BH = ex/(1+GST) × rate ÷ 6 + fixed charges + BH fee. Scrap: 26% of tax + surcharge off, at most ₹1,00,000. Transfer: flat.",
    mastersGroup: "RTO",
    tabs: [
      rto.tool("calc", "Calculator", () => import("@/pages/masters/rto/Calculator"), "RTO Calculator"),
      rto.table("fixed", "Fixed charges", "rto-settings"),
      rto.table("pricing", "RTO price table", "rto-pricing"),
      rto.table("settings", "Rates & caps", "pricing-config"),
    ],
  },
  {
    path: "/masters/schemes",
    module: "schemes",
    title: "Schemes",
    note: "Enter a scheme from its start date: it closes the revision it falls in and runs until the next one. One corporate and one loyalty scheme per deal; exchange and scrappage never together.",
    mastersGroup: "Schemes",
    tabs: [
      schemes.tool("month", "This month", () => import("@/pages/masters/schemes/Month"), "Monthly Schemes"),
      schemes.tool("revisions", "Schemes", () => import("@/pages/masters/schemes/Revisions"), "Scheme Revisions"),
      schemes.tool("bulk", "Bulk entry (CSV)", () => import("@/pages/masters/schemes/Bulk"), "Bulk Scheme Entry"),
      schemes.table("categories", "Categories", "scheme-master"),
      schemes.table("conditions", "Conditions", "scheme-conditions"),
    ],
  },

  // ---- Screens that do one job, behind one menu entry ----
  // Finance Cases: the board of cases by stage (docs/ui-briefs/08) and the list of every bank case.
  {
    path: "/finance",
    module: "finance_cases",
    tabs: [
      screen("pipeline", "Board", "finance_cases", lazy(() => import("@/pages/finance/Board"))),
      screen("desk", "All cases", "finance_desk", lazy(() => import("@/pages/finance/Desk"))),
    ],
  },
  // Payment Receipts: the receipt register and clearance / what customers still owe.
  {
    path: "/ops-billing/receipts",
    module: "ops_receipts",
    tabs: [
      screen("receipts", "Receipts", "ops_receipts", lazy(() => import("@/pages/ops/receipts").then((m) => ({ default: m.ReceiptsPage })))),
      screen("clearance", "Clearance & dues", "payments", lazy(() => import("@/pages/ops/receipts").then((m) => ({ default: m.ClearancePage })))),
    ],
  },
  // Hold & cancel (docs/ui-briefs/11): every queue of a paused or cancelled booking, each behind its own module.
  {
    path: "/hold-cancel",
    module: "hold_customers",
    title: "Hold & cancel",
    note: "Pausing or cancelling a booking, from the request to the refund. Hold or cancel a booking from its page.",
    tabs: [
      screen("hold", "On hold", "hold_customers", lazy(() => import("@/pages/bookings/hold-cancel/Queues").then((m) => ({ default: m.HoldTab })))),
      screen("requests", "Cancellation requests", "cancellations", lazy(() => import("@/pages/bookings/hold-cancel/Queues").then((m) => ({ default: m.RequestsTab })))),
      screen("refunds", "Refunds to pay", "refunds", lazy(() => import("@/pages/bookings/hold-cancel/Queues").then((m) => ({ default: m.RefundsTab })))),
      screen("closed", "Cancelled", "cancelled_customers", lazy(() => import("@/pages/bookings/hold-cancel/Queues").then((m) => ({ default: m.ClosedTab })))),
    ],
  },
  // People (docs/ui-briefs/15): everyone who works here, as a list or as the reporting tree.
  {
    path: "/people",
    module: "hr",
    title: "People",
    note: "Everyone who works here. Open a person for their record, CRM login, documents, onboarding, assets, pay and exit.",
    tabs: [
      screen("directory", "Directory", "hr", lazy(() => import("@/pages/people/Directory"))),
      screen("org-chart", "Org chart", "hr", lazy(() => import("@/pages/people/OrgChart"))),
    ],
  },
  // Pay & incentives (docs/ui-briefs/15): month-end payroll as a stepper, then the incentive and pay set-up.
  {
    path: "/payroll",
    module: "payroll",
    title: "Pay & incentives",
    note: "Month-end payroll step by step, the incentive run, targets and schemes, advances and the pay set-up.",
    tabs: [
      screen("month-end", "Month-end", "payroll", lazy(() => import("@/pages/payroll/MonthEnd"))),
      screen("incentives", "Incentive run", "incentives", lazy(() => import("@/pages/incentives/Runs"))),
      screen("targets", "Targets", "targets", lazy(() => import("@/pages/incentives/Targets"))),
      screen("schemes", "Schemes", "incentive_schemes", lazy(() => import("@/pages/incentives/Schemes"))),
      screen("advances", "Advances", "payroll", lazy(() => import("@/pages/payroll/Payroll").then((m) => ({ default: m.Advances })))),
      screen("setup", "Pay set-up", "payroll", lazy(() => import("@/pages/payroll/Payroll").then((m) => ({ default: m.PaySetup })))),
      screen("bank-payouts", "Bank payouts", "bank_payouts", lazy(() => import("@/pages/incentives/BankPayouts"))),
    ],
  },
  // Insights (docs/ui-briefs/14): the reports, in one template. A tab opens to anyone with any of its reports.
  {
    path: "/insights",
    module: "pipeline",
    title: "Insights",
    note: "How sales, stock and the team are doing, against the period before. Every number is limited to what you may see.",
    tabs: [
      screen("overview", "Overview", "pipeline", lazy(() => import("@/pages/insights/Overview"))),
      { ...screen("sales", "Sales funnel", "rpt_consultants", lazy(() => import("@/pages/insights/Sales"))), modules: ["rpt_consultants", "rpt_sources", "rpt_walkins"] },
      { ...screen("lost", "Lost sales", "rpt_rto_lost_sales", lazy(() => import("@/pages/insights/Lost"))), modules: ["rpt_rto_lost_sales", "rpt_lost_sales"] },
      screen("market", "Market share", "rpt_rto_pincode", lazy(() => import("@/pages/crm/rto/RtoPincodeSalesPage"))),
      { ...screen("operations", "Operations", "rpt_stock_ageing", lazy(() => import("@/pages/insights/Operations"))), modules: ["rpt_stock_ageing", "rpt_followups", "rpt_approvals", "rpt_margin"] },
    ],
  },
  // Yard & stock (docs/ui-briefs/13): where every car is, transfers, what to order, and the exceptions.
  {
    path: "/yard",
    module: "vehicle_location",
    title: "Yard & stock",
    note: "Where every car physically is, moving cars between branches and dealers, what to order from TKM, and what needs fixing.",
    tabs: [
      screen("map", "Yard", "vehicle_location", lazy(() => import("@/pages/yard/YardMap"))),
      screen("transit", "Transit", "vehicle_location", lazy(() => import("@/pages/yard/Transit"))),
      screen("transfers", "Transfers", "stock_transfers", lazy(() => import("@/pages/yard/Transfers"))),
      screen("ordering", "Ordering", "stock_planning", lazy(() => import("@/pages/yard/Ordering"))),
      screen("exceptions", "Exceptions", "stock_monitor", lazy(() => import("@/pages/yard/Exceptions"))),
      screen("other-dealers", "Other dealers", "other_dealers", lazy(() => import("@/pages/yard/OtherDealers"))),
    ],
  },
  // Exchange (docs/ui-briefs/12): one board from the request to the sale; outside cars and the
  // quotes / bookings still to send for evaluation.
  {
    path: "/used-cars/exchange",
    module: "used_car_exchange",
    title: "Exchange",
    note: "Every customer car from the evaluation request to the sale. Open a card for the inspection, the offer and the decision.",
    tabs: [
      screen("board", "Board", "used_car_evaluations", lazy(() => import("@/pages/used/Board"))),
      screen("outside", "Outside cars", "used_car_exchange", lazy(() => import("@/pages/used/Outside"))),
    ],
  },
];

export const tabHref = (s: TabbedScreen, t: ScreenTab) => `${s.path}/${t.id}`;

// Anyone who may open any tab may open the screen (it then shows only those tabs). Keyed by path.
export const screenModules: Record<string, string[]> = Object.fromEntries(
  tabbedScreens.map((s) => [s.path, [...new Set(s.tabs.flatMap((t) => t.modules))]]),
);

// The tab that holds this master table, if one does.
export function masterTabFor(slug: string): { href: string; modules: string[] } | undefined {
  for (const s of tabbedScreens) {
    const t = s.tabs.find((x) => x.entity === slug);
    if (t) return { href: tabHref(s, t), modules: t.modules };
  }
  return undefined;
}

// Old addresses of screens that are now a tab: they only redirect, so bookmarks and old links work.
// (Old ?tab= links on a tabbed screen are redirected by the screen itself.)
export const movedScreens: Record<string, string> = {
  // Brief 16: the price list upload is the catalog's Update prices tab.
  "/admin/price-list/import": "/masters/catalog/price-update",
  // Brief 15: HR is People; targets, incentives and payroll are tabs of Pay & incentives.
  "/hr": "/people/directory",
  "/hr/new": "/people/new",
  "/targets": "/payroll/targets",
  "/incentives": "/payroll/incentives",
  "/incentives/schemes": "/payroll/schemes",
  "/incentives/bank-payouts": "/payroll/bank-payouts",
  // Brief 14: the reports are tabs of /insights.
  "/pipeline": "/insights/overview",
  "/reports/consultants": "/insights/sales",
  "/reports/sources": "/insights/sales",
  "/reports/walkins": "/insights/sales",
  "/reports/lost-sales": "/insights/lost?view=match",
  "/reports/rto-lost-sales": "/insights/lost",
  "/reports/rto-pincode-sales": "/insights/market",
  "/reports/stock-ageing": "/insights/operations",
  "/reports/followups": "/insights/operations?view=followups",
  "/reports/margin": "/insights/operations?view=margin",
  // Brief 13: the yard and stock-planning screens are tabs of /yard.
  "/stock/yard": "/yard/map",
  "/stock/transfers": "/yard/transfers",
  "/stock/dealer-transfers": "/yard/transfers",
  "/stock/monitor": "/yard/exceptions",
  "/stock/planning": "/yard/ordering",
  "/stock/other-dealers": "/yard/other-dealers",
  "/stock/billing": "/ops-billing/desk/billing",
  // Brief 09: the old desk screens are tabs of one desk page now.
  "/ops-billing/crm-billing": "/ops-billing/desk/billing",
  "/ops-billing/crm-billing/crm": "/ops-billing/desk/billing",
  "/ops-billing/crm-billing/invoices": "/ops-billing/desk/billing",
  "/ops-billing/accounts": "/ops-billing/desk/accounts",
  "/ops-billing/insurance": "/ops-billing/desk/insurance",
  "/ops-billing/rto": "/ops-billing/desk/rto",
  "/ops-billing/accessories": "/ops-billing/desk/accessories",
  "/ops-billing/schemes": "/ops-billing/desk/scheme",
  "/ops-billing/scrap": "/ops-billing/desk/scrap",
  "/payments": "/ops-billing/receipts/clearance",
  // Brief 11: the hold, cancellation and refund screens are tabs of Hold & cancel.
  "/hold-customers": "/hold-cancel/hold",
  "/cancellations": "/hold-cancel/requests",
  "/refunds": "/hold-cancel/refunds",
  "/cancelled-customers": "/hold-cancel/closed",
  "/used-cars/evaluations": "/used-cars/exchange/board",
  "/used-cars/exchange/evaluations": "/used-cars/exchange/board",
  "/used-cars/exchange/deals": "/used-cars/exchange/board",
  // Raw table editors replaced by the Schemes tab.
  "/admin/schemes": "/masters/schemes/revisions",
  "/admin/scheme-line-items": "/masters/schemes/revisions",
  ...Object.fromEntries(
    tabbedScreens.flatMap((s) => s.tabs.flatMap((t) => (t.entity ? [[`/admin/${t.entity}`, tabHref(s, t)]] : []))),
  ),
};

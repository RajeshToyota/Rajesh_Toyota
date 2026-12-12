import { lazy, type ComponentType } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";

// Old booking links (/rm/booking/:id, /reports/bookings/:id and its tabs) open the one Booking page.
function ToBooking({ tab }: { tab?: string }) {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const t = tab ?? params.get("tab");
  return <Navigate to={`/bookings/${id}${t ? `?tab=${t}` : ""}`} replace />;
}
const toBooking = (tab?: string) => () => <ToBooking tab={tab} />;

// The old pool page for one variant + colour is now its queue (docs/ui-briefs/07).
function ToQueue() {
  const { variant = "", color = "" } = useParams();
  return <Navigate to={`/stock/queue/${variant}/${color}`} replace />;
}
const StockInbox = lazy(() => import("@/pages/stock/Inbox"));
const ToBilling = () => <StockInbox initial="billing" />;
const OpsDesk = lazy(() => import("@/pages/ops/Desk"));

// Screens added by Phases 18–22, written as plain React pages (no compat layer). Each module key
// is seeded in that phase's migration (app_modules) with its menu label and path.
export const phaseRoutes: { path: string; module?: string; Component: ComponentType }[] = [
  // Phase 18: Ops Billing, PDI, gate pass, delivery slots
  { path: "/ops-billing", module: "ops_billing", Component: lazy(() => import("@/pages/ops/Pipeline")) },
  { path: "/ops-billing/gate-pass", module: "gate_pass", Component: lazy(() => import("@/pages/ops/GatePass")) },
  { path: "/pdi-board", module: "pdi_board", Component: lazy(() => import("@/pages/ops/PdiBoard")) },
  { path: "/delivery-scheduler", module: "delivery_scheduler", Component: lazy(() => import("@/pages/ops/DeliveryScheduler")) },

  // Phase 19: follow-ups, tasks, reception, test drives, RM console
  { path: "/followups", module: "followups", Component: lazy(() => import("@/pages/crm/Followups")) },
  { path: "/tasks", module: "tasks", Component: lazy(() => import("@/pages/crm/Tasks")) },
  { path: "/reception", module: "reception", Component: lazy(() => import("@/pages/crm/Reception")) },
  { path: "/test-drives", module: "test_drive", Component: lazy(() => import("@/pages/crm/TestDrives")) },
  { path: "/website-leads", module: "website_leads", Component: lazy(() => import("@/pages/crm/WebsiteLeads")) },
  // The RM board and the one Booking page (docs/ui-briefs/06). The Booking page has no module of its own:
  // booking_page() decides who may open which booking.
  { path: "/rm", module: "rm_console", Component: lazy(() => import("@/pages/bookings/RmBoard")) },
  { path: "/bookings/:id", Component: lazy(() => import("@/pages/bookings/Booking")) },
  { path: "/rm/booking/:id", Component: toBooking() },
  { path: "/reports/bookings/:id", Component: toBooking() },
  { path: "/reports/bookings/:id/payments", Component: toBooking("payments") },
  { path: "/reports/bookings/:id/insurance-rto", Component: toBooking("car") },
  { path: "/reports/bookings/:id/delivery", Component: toBooking("delivery") },
  { path: "/reports/bookings/:id/hold-cancel", Component: toBooking("delivery") },
  { path: "/reports/walkins", module: "rpt_walkins", Component: lazy(() => import("@/pages/crm/Reports").then((m) => ({ default: m.WalkinReport }))) },
  { path: "/reports/followups", module: "rpt_followups", Component: lazy(() => import("@/pages/crm/Reports").then((m) => ({ default: m.FollowupReport }))) },

  // Phase 20: targets and incentives
  { path: "/targets", module: "targets", Component: lazy(() => import("@/pages/incentives/Targets")) },
  { path: "/incentives", module: "incentives", Component: lazy(() => import("@/pages/incentives/Runs")) },
  { path: "/incentives/schemes", module: "incentive_schemes", Component: lazy(() => import("@/pages/incentives/Schemes")) },
  { path: "/incentives/bank-payouts", module: "bank_payouts", Component: lazy(() => import("@/pages/incentives/BankPayouts")) },
  { path: "/incentives/me", module: "my_incentive", Component: lazy(() => import("@/pages/incentives/MyIncentive")) },

  // Stock and allotment (docs/ui-briefs/07): the variant × colour overview, the queue for one variant +
  // colour, the car page and the allotment inbox. The queue and car page are open to everyone with stock
  // access; stock_queue() and allotment_candidates() decide what each person sees.
  { path: "/stock", module: "stock_free", Component: lazy(() => import("@/pages/stock/Overview")) },
  { path: "/stock/queue/:variant/:color", module: "stock_free", Component: lazy(() => import("@/pages/stock/Queue")) },
  { path: "/stock/pool/:variant/:color", module: "stock_free", Component: ToQueue },
  { path: "/stock/vehicle/:id", module: "stock_free", Component: lazy(() => import("@/pages/stock/Car")) },
  { path: "/stock/match", module: "stock_match", Component: StockInbox },
  { path: "/stock/allotted", module: "stock_allotted", Component: ToBilling },

  // Phase 21: stock extras
  { path: "/stock/price-diff", module: "price_diff", Component: lazy(() => import("@/pages/stockx/PriceDiff")) },
  { path: "/stock/control", module: "stock_control", Component: lazy(() => import("@/pages/stockx/StockControl")) },
  { path: "/stock/transfers", module: "stock_transfers", Component: lazy(() => import("@/pages/stockx/Transfers")) },
  { path: "/stock/yard", module: "vehicle_location", Component: lazy(() => import("@/pages/stockx/Yard")) },
  { path: "/stock/other-dealers", module: "other_dealers", Component: lazy(() => import("@/pages/stockx/OtherDealers")) },
  { path: "/search", module: "search_console", Component: lazy(() => import("@/pages/stockx/Search")) },

  // Phase 22: exchange and used cars
  { path: "/used-cars/stock", module: "used_car_stock", Component: lazy(() => import("@/pages/used/Stock")) },
  { path: "/used-cars/summary", module: "rpt_used_cars", Component: lazy(() => import("@/pages/used/Stock").then((m) => ({ default: m.UsedCarSummary }))) },

  // Phase 23: Access Studio depth
  { path: "/admin/departments", module: "departments", Component: lazy(() => import("@/pages/admin/Departments")) },
  { path: "/admin/reporting-hierarchy", module: "reporting_hierarchy", Component: lazy(() => import("@/pages/admin/ReportingHierarchy")) },

  // Phase 24: catalog and pricing masters (Cars & Variants, Insurance, RTO and Schemes are tabbed
  // screens: lib/tabbed-screens)
  { path: "/masters/discount-rules", module: "discount_rules", Component: lazy(() => import("@/pages/masters/DiscountRules")) },

  // Phase 25: quotes workbench
  { path: "/quotes", module: "quotes", Component: lazy(() => import("@/pages/quotes/Quotes")) },
  { path: "/quotes/:id", module: "quotes", Component: lazy(() => import("@/pages/quotes/QuoteDetail")) },

  // Phase 26: booking documents, cancelled customers, refunds, hold
  { path: "/booking-docs", module: "booking_docs", Component: lazy(() => import("@/pages/bookings/BookingDocs")) },
  { path: "/cancelled-customers", module: "cancelled_customers", Component: lazy(() => import("@/pages/bookings/CancelledCustomers")) },
  { path: "/refunds", module: "refunds", Component: lazy(() => import("@/pages/bookings/Refunds")) },
  { path: "/hold-customers", module: "hold_customers", Component: lazy(() => import("@/pages/bookings/HoldCustomers")) },

  // Phase 27: stock, yard and Form 22
  { path: "/stock/dealer-transfers", module: "dealer_transfers", Component: lazy(() => import("@/pages/stockx/DealerTransfers")) },
  { path: "/stock/monitor", module: "stock_monitor", Component: lazy(() => import("@/pages/stockx/Monitor")) },
  { path: "/stock/planning", module: "stock_planning", Component: lazy(() => import("@/pages/stockx/Planning")) },

  // Phase 28: pool extras
  { path: "/stock/pool/next-in-line", module: "stock_pool_extras", Component: lazy(() => import("@/pages/stockx/PoolExtras")) },

  // Phase 29: finance
  { path: "/finance/banks", module: "finance_banks", Component: lazy(() => import("@/pages/finance/Banks")) },
  // Car finance (docs/ui-briefs/08): the case page, the EMI calculator and month close.
  { path: "/finance/claims-payouts", module: "finance_claims", Component: lazy(() => import("@/pages/finance/MonthClose")) },
  { path: "/finance/emi", module: "finance_emi", Component: lazy(() => import("@/pages/finance/Emi")) },
  { path: "/finance/:id", module: "finance_cases", Component: lazy(() => import("@/pages/finance/Case")) },

  // Brief 10: the handover with the customer (the database checks who may do it) and "My handovers".
  { path: "/handover", Component: lazy(() => import("@/pages/ops/Handover").then((m) => ({ default: m.MyHandovers }))) },
  { path: "/handover/:id", Component: lazy(() => import("@/pages/ops/Handover")) },

  // Brief 09: one desk page for every billing desk (the tabs show the desks a person has); each
  // address carries its desk's module so the rights check stays per desk.
  { path: "/ops-billing/desk", Component: lazy(() => import("@/pages/ops/Desk").then((m) => ({ default: m.DeskIndex }))) },
  { path: "/ops-billing/desk/billing", module: "ops_crm_billing", Component: OpsDesk },
  { path: "/ops-billing/desk/accounts", module: "ops_accounts", Component: OpsDesk },
  { path: "/ops-billing/desk/insurance", module: "ops_insurance", Component: OpsDesk },
  { path: "/ops-billing/desk/rto", module: "ops_rto", Component: OpsDesk },
  { path: "/ops-billing/desk/accessories", module: "ops_accessories", Component: OpsDesk },
  { path: "/ops-billing/desk/scheme", module: "ops_scheme", Component: OpsDesk },
  { path: "/ops-billing/desk/scrap", module: "ops_scrap", Component: OpsDesk },

  // Phase 32: payroll
  { path: "/payroll", module: "payroll", Component: lazy(() => import("@/pages/payroll/Payroll")) },

  // Phase 33: used cars and reception (Exchange is a tabbed screen: lib/tabbed-screens)
  { path: "/kiosk", module: "kiosk", Component: lazy(() => import("@/pages/crm/Kiosk")) },
  { path: "/reception/ctdms-queue", module: "reception_ctdms", Component: lazy(() => import("@/pages/crm/CtdmsQueue")) },

  // Lost to Competition: RTO registration dump matched to the enquiry dump on mobile number
  { path: "/reports/lost-sales", module: "rpt_lost_sales", Component: lazy(() => import("@/pages/crm/LostSales")) },

  // Techwheels' RTO Lost Sales and RTO Pincode Sales, over the same RTO dumps (pages/crm/rto)
  { path: "/reports/rto-lost-sales", module: "rpt_rto_lost_sales", Component: lazy(() => import("@/pages/crm/rto/RtoLostSalesPage")) },
  { path: "/reports/rto-pincode-sales", module: "rpt_rto_pincode", Component: lazy(() => import("@/pages/crm/rto/RtoPincodeSalesPage")) },
];

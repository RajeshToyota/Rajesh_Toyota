import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { useCurrentEmployee } from "@/lib/auth";
import { useQuery } from "@/lib/query";
import { useRbacStore } from "@/lib/rbac";
import { PIPELINE_PATH } from "@/lib/workspaces";
import { rpcRows, todayIst } from "@/ui";

// One row of pipeline_snapshot: what is open right now per branch and person.
type Snapshot = {
  outlet_id: string;
  employee_id: string | null;
  open_enquiries: number;
  quoted_enquiries: number;
  quotes_awaiting_approval: number;
  awaiting_car: number;
  allotted: number;
  with_accounts: number;
  billed_not_delivered: number;
  on_hold: number;
  cancel_requested: number;
};

// "My work": every queue waiting on the signed-in person, by process, each opening the screen where
// the work is done. A queue shows only to someone with the view right on that screen, and every count
// goes through the database's own visibility (own / team / branch / all), so a consultant's numbers
// are their own and an Outlet Head's are their branch's. See docs/ui-briefs/01-app-shell-and-home.md.

type Count = { n: number; urgent?: number };
type Queue = {
  id: string;
  section: "Customers" | "Deals" | "Stock & delivery" | "Back office";
  title: string;
  hint: string;
  href: string;
  module: string;
  // Shown only when this is also true (e.g. back-office rank).
  when?: (ctx: Ctx) => boolean;
  count: (ctx: Ctx) => Promise<Count>;
  // Label of the urgent part, shown in red (e.g. overdue).
  urgentLabel?: string;
};
type Ctx = { today: string; rank: number | null; snapshot: () => Promise<Snapshot[]> };

const head = { count: "exact" as const, head: true };
async function countOf(q: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> {
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}
const sumSnap = async (ctx: Ctx, k: keyof Snapshot) => (await ctx.snapshot()).reduce((s, r) => s + Number(r[k] ?? 0), 0);

const QUEUES: Queue[] = [
  // ---- Customers ----
  {
    id: "followups",
    section: "Customers",
    title: "Follow-up calls",
    hint: "Day 1 / 4 / 7 calls due today",
    href: "/my-day",
    module: "followups",
    urgentLabel: "overdue",
    count: async () => {
      const [today, overdue] = await Promise.all([rpcRows("crm_followups", { p_when: "today" }), rpcRows("crm_followups", { p_when: "overdue" })]);
      // "today" already includes the overdue ones.
      return { n: today.length, urgent: overdue.length };
    },
  },
  {
    id: "walkins",
    section: "Customers",
    title: "Walk-ins waiting",
    hint: "In the showroom now, not yet attended",
    href: "/leads",
    module: "reception",
    count: async (c) => ({ n: (await rpcRows<{ status: string }>("walkin_register", { p_date: c.today })).filter((w) => w.status === "waiting").length }),
  },
  {
    id: "website",
    section: "Customers",
    title: "Website leads to call",
    hint: "New requests from rajeshmotors.in",
    href: "/website-leads",
    module: "website_leads",
    count: async () => ({ n: await countOf(supabase.from("website_leads").select("id", head).eq("status", "new")) }),
  },
  {
    id: "drives",
    section: "Customers",
    title: "Test drives today",
    hint: "Scheduled or out on the road",
    href: "/test-drives",
    module: "test_drive",
    count: async (c) => ({
      n: (await rpcRows<{ status: string }>("test_drive_schedule", { p_date: c.today })).filter((d) => d.status === "scheduled" || d.status === "out").length,
    }),
  },
  {
    id: "tasks",
    section: "Customers",
    title: "Open tasks",
    hint: "To-dos for you and your team",
    href: "/tasks",
    module: "tasks",
    urgentLabel: "overdue",
    count: async () => {
      const rows = await rpcRows<{ due_at: string | null }>("my_tasks", { p_status: "open", p_employee_id: null });
      const now = Date.now();
      return { n: rows.length, urgent: rows.filter((t) => t.due_at && Date.parse(t.due_at) < now).length };
    },
  },

  // ---- Deals ----
  {
    id: "approvals",
    section: "Deals",
    title: "Quote approvals",
    hint: "Schemes and discounts waiting for your decision",
    href: "/quotes?tab=approve",
    module: "quotes",
    // Only the requests this person may decide (rank and line, never their own): approval_inbox().
    count: async () => {
      const rows = await rpcRows<{ created_at: string }>("approval_inbox", {});
      return { n: rows.length, urgent: rows.filter((r) => Date.now() - Date.parse(r.created_at) > 2 * 3_600_000).length };
    },
    urgentLabel: "over 2 hours",
  },
  {
    id: "my_quotes",
    section: "Deals",
    title: "Quotes to move on",
    hint: "Approved, rejected, or saved without asking",
    href: "/quotes",
    module: "quotes",
    count: async () => {
      const me = (await supabase.rpc("current_employee_id")).data as string | null;
      const rows = await rpcRows<{ employee_id: string; stage: string; stage_state: string; billed: boolean }>("quote_list", { p_search: null });
      const mine = rows.filter((r) => r.employee_id === me && r.stage !== "final" && !r.billed && r.stage_state !== "pending");
      return { n: mine.length, urgent: mine.filter((r) => r.stage_state === "rejected").length };
    },
    urgentLabel: "rejected",
  },
  {
    id: "docs",
    section: "Deals",
    title: "Booking documents to review",
    hint: "Uploaded, waiting for approve / reject",
    href: "/booking-docs",
    module: "booking_docs",
    count: async () => ({ n: await countOf(supabase.from("booking_documents").select("id", head).eq("status", "pending")) }),
  },
  {
    id: "finance",
    section: "Deals",
    title: "Finance cases in progress",
    hint: "Loans not yet disbursed",
    href: "/finance",
    module: "finance_cases",
    count: async () => ({ n: await countOf(supabase.from("finance_cases").select("id", head).not("status", "in", "(disbursed,rejected)")) }),
  },
  {
    id: "cancellations",
    section: "Deals",
    title: "Cancellations to approve",
    hint: "Asked by the consultant, waiting for the Outlet Head",
    href: "/hold-cancel/requests",
    module: "cancellations",
    count: async (c) => ({ n: await sumSnap(c, "cancel_requested") }),
  },
  {
    id: "refunds",
    section: "Deals",
    title: "Refunds to pay",
    hint: "Due within 7 working days of cancellation",
    href: "/hold-cancel/refunds",
    module: "refunds",
    urgentLabel: "late",
    count: async (c) => {
      const [n, late] = await Promise.all([
        countOf(supabase.from("refunds").select("id", head).eq("status", "pending")),
        countOf(supabase.from("refunds").select("id", head).eq("status", "pending").lt("due_date", c.today)),
      ]);
      return { n, urgent: late };
    },
  },
  {
    id: "hold",
    section: "Deals",
    title: "Bookings on hold",
    hint: "Win them back: matching free cars are listed",
    href: "/hold-cancel/hold",
    module: "hold_customers",
    count: async (c) => ({ n: await sumSnap(c, "on_hold") }),
  },
  {
    id: "exchange",
    section: "Deals",
    title: "Exchange cars to evaluate",
    hint: "Evaluation requested, not inspected yet",
    href: "/used-cars/exchange/board",
    module: "used_car_evaluations",
    count: async () => ({ n: await countOf(supabase.from("used_car_evaluations").select("id", head).eq("status", "requested")) }),
  },

  // ---- Stock & delivery ----
  {
    id: "awaiting_car",
    section: "Stock & delivery",
    title: "Bookings waiting for a car",
    hint: "Match free stock, oldest booking first",
    href: "/stock/match",
    module: "stock_match",
    count: async (c) => ({ n: await sumSnap(c, "awaiting_car") }),
  },
  {
    id: "allotted",
    section: "Stock & delivery",
    title: "Allotted, not sent for billing",
    hint: "Docket complete? Send for billing",
    href: "/stock/allotted",
    module: "stock_allotted",
    count: async (c) => ({ n: await sumSnap(c, "allotted") }),
  },
  {
    id: "invoices",
    section: "Stock & delivery",
    title: "Invoices to enter",
    hint: "Sent for billing, no invoice yet",
    href: "/ops-billing/desk/billing",
    module: "stock_billing",
    count: async () => ({ n: await countOf(supabase.from("billing_requests").select("id", head).eq("status", "pending")) }),
  },
  {
    id: "receipts",
    section: "Stock & delivery",
    title: "Receipts to clear",
    hint: "Cheques, DDs and transfers pending clearance",
    href: "/ops-billing/receipts/clearance",
    module: "payments",
    count: async () => ({ n: await countOf(supabase.from("payment_receipts").select("id", head).eq("clearance_status", "pending")) }),
  },
  {
    id: "pdi",
    section: "Stock & delivery",
    title: "PDI today",
    hint: "Inspections scheduled for today",
    href: "/pdi-board",
    module: "pdi_board",
    count: async (c) => ({
      n: (await rpcRows<{ kind: string; status: string }>("pdi_board", { p_date: c.today, p_outlet_id: null })).filter((r) => r.kind === "scheduled" && r.status === "scheduled").length,
    }),
  },
  {
    id: "deliveries",
    section: "Stock & delivery",
    title: "Deliveries today",
    hint: "Handover slots booked for today",
    href: "/delivery-scheduler",
    module: "delivery_scheduler",
    count: async (c) => ({ n: (await rpcRows<{ booking_id: string | null }>("delivery_schedule", { p_from: c.today, p_to: c.today, p_outlet_id: null })).filter((r) => r.booking_id).length }),
  },
  {
    id: "old_stock",
    section: "Stock & delivery",
    title: "Cars older than 90 days",
    hint: "Unbilled since the TKM invoice: push these first",
    href: "/reports/stock-ageing",
    module: "rpt_stock_ageing",
    count: async () => {
      const rows = await rpcRows<{ age_band: string; cars: number; free_cars: number }>("stock_ageing", { p_outlet_id: null });
      const old = rows.filter((r) => r.age_band === "90+");
      return { n: old.reduce((s, r) => s + Number(r.cars), 0) };
    },
  },

  // ---- Back office ----
  {
    id: "ctdms_report",
    section: "Back office",
    title: "Today's CTDMS enquiry report",
    hint: "Upload it to match enquiries with CTDMS",
    href: "/ctdms",
    module: "crm_sync",
    // The CTDMS reports are uploaded by the back office (Head Customer Relations, rank 3, and above).
    when: (c) => c.rank != null && c.rank <= 3,
    urgentLabel: "not uploaded",
    count: async (c) => {
      const { data, error } = await supabase.from("crm_import_batches").select("created_at").eq("kind", "enquiry_report").order("created_at", { ascending: false }).limit(1);
      if (error) throw new Error(error.message);
      const last = data?.[0]?.created_at as string | undefined;
      const done = !!last && new Date(Date.parse(last) + 5.5 * 3_600_000).toISOString().slice(0, 10) >= c.today;
      return { n: done ? 0 : 1, urgent: done ? 0 : 1 };
    },
  },
  {
    id: "ctdms_enquiries",
    section: "Back office",
    title: "Enquiries to enter in CTDMS",
    hint: "In our CRM, not yet in Toyota's",
    href: "/ctdms?tab=type",
    module: "crm_sync",
    urgentLabel: "missing in CTDMS",
    count: async () => {
      const [n, miss] = await Promise.all([
        countOf(supabase.from("enquiries").select("id", head).in("crm_sync_status", ["pending_entry", "mismatch"]).neq("stage", "lost")),
        countOf(supabase.from("enquiries").select("id", head).eq("crm_sync_status", "mismatch").neq("stage", "lost")),
      ]);
      return { n, urgent: miss };
    },
  },
  {
    id: "ctdms_bookings",
    section: "Back office",
    title: "Bookings to enter in CTDMS",
    hint: "No CTDMS order number yet",
    href: "/ctdms?tab=type",
    module: "crm_sync",
    count: async () => ({ n: await countOf(supabase.from("bookings").select("id", head).in("crm_sync_status", ["pending_entry", "mismatch"]).neq("status", "cancelled")) }),
  },
  {
    id: "ctdms_blocks",
    section: "Back office",
    title: "Block / unblock in CTDMS",
    hint: "After allotments made in our CRM",
    href: "/ctdms?tab=type",
    module: "stock_ctdms",
    count: async () => ({ n: await countOf(supabase.from("ctdms_block_tasks").select("id", head).eq("status", "pending")) }),
  },
];

const SECTIONS: Queue["section"][] = ["Customers", "Deals", "Stock & delivery", "Back office"];

function greeting() {
  const h = new Date(Date.now() + 5.5 * 3_600_000).getUTCHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function MyWork() {
  const employee = useCurrentEmployee();
  const { available, isAdmin, rights } = useRbacStore();
  const canView = (key: string) => !available || isAdmin || rights.has(`${key}:view`);
  const today = todayIst();

  // One pipeline snapshot shared by every queue that reads from it.
  let snap: Promise<Snapshot[]> | null = null;
  const ctx: Ctx = {
    today,
    rank: employee?.roleRank ?? null,
    snapshot: () => (snap ??= rpcRows<Snapshot>("pipeline_snapshot", { p_outlet_id: null })),
  };

  const mine = QUEUES.filter((q) => canView(q.module) && (!q.when || q.when(ctx)));
  // Load every count together; a queue that fails shows "—" without stopping the others.
  const counts = useQuery(
    async () => {
      const results = await Promise.allSettled(mine.map((q) => q.count(ctx)));
      return Object.fromEntries(mine.map((q, i) => [q.id, results[i].status === "fulfilled" ? (results[i] as PromiseFulfilledResult<Count>).value : null]));
    },
    [mine.map((q) => q.id).join(","), today],
  );

  const dateLabel = new Date(`${today}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const waiting = counts.data ? mine.reduce((s, q) => s + (counts.data![q.id]?.n ?? 0), 0) : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">{dateLabel}</p>
          <h1 className="text-xl font-semibold text-slate-900">
            {greeting()}, {employee?.name?.split(" ")[0] ?? "there"}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {counts.loading && !counts.data
              ? "Checking what is waiting for you…"
              : waiting === 0
                ? "Nothing is waiting on you right now."
                : `${waiting} item${waiting === 1 ? "" : "s"} waiting on you or your team.`}
          </p>
        </div>
        {canView("pipeline") && (
          <Link to={PIPELINE_PATH} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
            Insights →
          </Link>
        )}
      </div>

      {canView("pipeline") && <OpenNow snapshot={ctx.snapshot} />}

      {mine.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">You have no work queues yet.</p>
          <p className="mt-1 text-xs text-slate-400">Your screens are in the menu on the left. Ask your Outlet Head if something you need is missing.</p>
        </div>
      ) : (
        SECTIONS.map((section) => {
          const qs = mine.filter((q) => q.section === section);
          if (qs.length === 0) return null;
          // Queues with work first, keeping their order; empty ones after.
          const sorted = [...qs.filter((q) => (counts.data?.[q.id]?.n ?? 1) > 0), ...qs.filter((q) => counts.data?.[q.id]?.n === 0)];
          return (
            <section key={section}>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{section}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {sorted.map((q) => (
                  <QueueCard key={q.id} q={q} c={counts.data?.[q.id]} loading={counts.loading && !counts.data} />
                ))}
              </div>
            </section>
          );
        })
      )}
      {counts.error && <p className="text-sm text-red-600">Could not load your queues: {counts.error}</p>}
    </div>
  );
}

function QueueCard({ q, c, loading }: { q: Queue; c: Count | null | undefined; loading: boolean }) {
  const empty = c?.n === 0;
  const urgent = c?.urgent ?? 0;
  return (
    <Link
      to={q.href}
      className={`group flex items-start gap-4 rounded-lg border bg-white p-4 transition hover:shadow-sm ${
        urgent > 0 ? "border-red-200 hover:border-red-300" : empty ? "border-slate-200 opacity-70 hover:opacity-100" : "border-slate-200 hover:border-slate-300"
      }`}
    >
      <span
        className={`flex h-11 min-w-11 items-center justify-center rounded-md px-2 text-lg font-semibold tabular-nums ${
          loading ? "animate-pulse bg-slate-100 text-transparent" : urgent > 0 ? "bg-red-50 text-red-700" : empty ? "bg-slate-50 text-slate-400" : "bg-slate-900 text-white"
        }`}
      >
        {loading ? "0" : c == null ? "—" : empty ? "✓" : c.n}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-slate-900 group-hover:underline">{q.title}</span>
        <span className="block text-xs text-slate-500">{empty ? "All clear" : q.hint}</span>
        {urgent > 0 && q.urgentLabel && (
          <span className="mt-1 inline-block rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700">
            {q.id === "ctdms_report" ? "Not uploaded yet" : `${urgent} ${q.urgentLabel}`}
          </span>
        )}
      </span>
    </Link>
  );
}

// For managers: every open booking counted once, at the stage it is in now.
function OpenNow({ snapshot }: { snapshot: () => Promise<Snapshot[]> }) {
  const q = useQuery(snapshot, []);
  if (q.error) return null;
  const s = (k: keyof Snapshot) => (q.data ?? []).reduce((n, r) => n + Number(r[k] ?? 0), 0);
  const steps: { label: string; key: keyof Snapshot; href: string }[] = [
    { label: "Open enquiries", key: "open_enquiries", href: "/enquiries" },
    { label: "Quoted", key: "quoted_enquiries", href: "/quotes" },
    { label: "Waiting for a car", key: "awaiting_car", href: "/stock/match" },
    { label: "Car allotted", key: "allotted", href: "/stock/allotted" },
    { label: "With Accounts", key: "with_accounts", href: "/ops-billing/desk/billing" },
    { label: "Billed, not delivered", key: "billed_not_delivered", href: "/ops-billing" },
    { label: "On hold", key: "on_hold", href: "/hold-cancel/hold" },
  ];
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <p className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Open right now</p>
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 sm:grid-cols-4 lg:grid-cols-7 lg:divide-y-0">
        {steps.map((st) => (
          <Link key={st.key} to={st.href} className="px-4 py-3 hover:bg-slate-50">
            <span className={`block text-xl font-semibold tabular-nums ${q.loading && !q.data ? "animate-pulse text-slate-200" : "text-slate-900"}`}>{q.data ? s(st.key) : "0"}</span>
            <span className="block text-xs text-slate-500">{st.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

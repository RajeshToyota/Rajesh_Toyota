import { Suspense, lazy, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { useQuery } from "@/lib/query";
import { ported } from "@/compat/ported";
import { ActionForm, Chip, Loaded, RunButton, Tabs, fmtDate, fmtDateTime, inr, rpc, rpcRows, str, titleCase } from "@/ui";
import { localDateTime, toIso } from "@/pages/crm/shared";
import { BookingFile } from "./BookingDocs";
import { JourneyStepper, carName, daysLabel, daysSince, type Step } from "./journey";
import { DocketDetails } from "./DocketDetails";

// The Booking page (docs/ui-briefs/06): one page for a booking that the consultant, the RM and the back
// office all use. Header, the journey from Booked to Delivered with who each step waits on, and tabs
// for the detail. Replaces the booking file, Booking 360 and the per-desk views of one booking.

const PaymentsTab = lazy(() => import("@/pages/ops/receipts").then((m) => ({ default: m.BookingPayments })));
const InsuranceRtoTab = ported(() => import("@/pages/staff/reports/bookings/[id]/insurance-rto/page"));
const ReadinessCard = lazy(() => import("@/pages/ops/readiness").then((m) => ({ default: m.ReadinessCard })));
const HoldCancelSheet = lazy(() => import("./hold-cancel/Sheet"));

type Page = {
  booking: {
    id: string;
    customer_name: string;
    mobile: string | null;
    email: string | null;
    order_no: string | null;
    ctdms_order_no: string | null;
    status: string;
    booked_on: string;
    outlet: string;
    outlet_id: string;
    consultant: string | null;
    consultant_phone: string | null;
    rm: string | null;
    rm_employee_id: string | null;
    model: string | null;
    variant: string | null;
    color: string | null;
    interior: string | null;
    is_company_purchase: boolean;
    company_name: string | null;
    total_amount: number | null;
    received_amount: number | null;
    imported_from_ctdms: boolean;
    likely_delivery_date: string | null;
    quote_id: string | null;
    enquiry_id: string | null;
  };
  steps: Step[];
  hold: { reason: string; since: string; expected_resume: string | null; by: string | null } | null;
  cancellation: { status: string; reason: string; requested_at: string } | null;
  account: { deal_amount: number; vehicle_amount: number; accessories_amount: number; cleared: number; pending: number; outstanding: number } | null;
  docket: {
    id: string;
    status: string;
    completed_at: string | null;
    reopened_reason: string | null;
    pdf_storage_path: string | null;
    missing: string[] | null;
  } | null;
  finance: {
    id: string;
    status: string;
    finance_type: string;
    financier: string | null;
    loan_amount: number | null;
    tenure_months: number | null;
    emi: number | null;
    application_no: string | null;
    do_number: string | null;
    do_amount: number | null;
    do_date: string | null;
    disbursed_amount: number | null;
    disbursed_date: string | null;
    assigned_to: string | null;
  } | null;
  vehicle: { vin: string; engine_no: string | null; source: string; location: string | null; allotted_at: string; method: string; yard_outlet: string | null } | null;
  price_difference: { booked_price: number; current_price: number; difference: number; resolved: number } | null;
  billing: { status: string; requested_at: string; invoice_no: string | null; invoice_date: string | null; invoice_amount: number | null } | null;
  slot: { date: string; time: string; bay: number | null } | null;
  requests: { id: string; kind: string; detail: string; status: string; resolution: string | null; created_at: string; created_by: string | null }[];
  tasks: { id: string; title: string; due_at: string | null; status: string; assigned_to: string }[];
  can: { assign_rm: boolean; work: boolean };
};
type Activity = { at: string; kind: string; title: string; detail: string | null; who: string | null };

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "documents", label: "Documents" },
  { id: "payments", label: "Payments" },
  { id: "finance", label: "Finance" },
  { id: "car", label: "Car" },
  { id: "delivery", label: "Delivery" },
  { id: "activity", label: "Activity" },
];

const REQUEST_KINDS = [
  { id: "delivery_date", name: "Delivery date" },
  { id: "accessories", name: "Accessories" },
  { id: "finance", name: "Finance" },
  { id: "documents", name: "Documents" },
  { id: "colour_variant_change", name: "Colour / variant change" },
  { id: "cancellation", name: "Cancellation" },
  { id: "other", name: "Other" },
];

// Where each step is worked on: a tab on this page, or the desk's own screen.
const STEP_TAB: Record<string, string> = {
  docs: "documents",
  finance: "finance",
  car: "car",
  billed: "car",
  accounts: "payments",
  insurance: "car",
  rto: "car",
  accessories: "delivery",
  scheme: "payments",
  scrap: "documents",
  pdi: "delivery",
  slot: "delivery",
  gate_pass: "delivery",
  delivered: "delivery",
};

export default function Booking() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get("tab")) ? params.get("tab")! : "overview";
  const q = useQuery(() => rpc<Page>("booking_page", { p_booking_id: id }, { refresh: false }), [id]);
  const go = (t: string) => setParams(t === "overview" ? {} : { tab: t }, { replace: true });

  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <Header d={d} reload={q.reload} />
          <div className="rounded-lg border border-slate-200 bg-white px-3 pb-2 pt-4">
            <JourneyStepper steps={d.steps} />
          </div>
          <Tabs tabs={TABS} current={tab} onChange={go} />
          {tab === "overview" && <Overview d={d} go={go} />}
          {tab === "documents" && <DocumentsTab d={d} reload={q.reload} />}
          {tab === "payments" && (<Suspense fallback={null}><PaymentsTab /></Suspense>)}
          {tab === "finance" && <FinanceTab d={d} />}
          {tab === "car" && <CarTab d={d} />}
          {tab === "delivery" && <DeliveryPane d={d} />}
          {tab === "activity" && <ActivityTab d={d} />}
        </div>
      )}
    </Loaded>
  );
}

function Fact({ label, children, tone }: { label: string; children: ReactNode; tone?: "amber" | "red" | "emerald" }) {
  const color = tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : tone === "emerald" ? "text-emerald-700" : "text-slate-900";
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`truncate text-sm font-medium ${color}`}>{children}</dd>
    </div>
  );
}

function Header({ d, reload }: { d: Page; reload: () => void }) {
  const b = d.booking;
  const cur = d.steps.find((s) => s.is_current);
  const outstanding = Number(d.account?.outstanding ?? 0);
  const paid = Number(d.account?.cleared ?? 0) || Number(b.received_amount ?? 0);
  const [sheet, setSheet] = useState(false);
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <Link to="/rm" className="text-xs text-slate-500 hover:underline">
            ← Bookings
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-slate-900">
            {b.customer_name}
            {b.status === "delivered" && <Chip tone="emerald">Delivered</Chip>}
            {b.status === "cancelled" && <Chip tone="red">Cancelled</Chip>}
            {d.hold && <Chip tone="amber">On hold</Chip>}
            {d.cancellation?.status === "pending" && <Chip tone="red">Cancellation asked</Chip>}
          </h1>
          <p className="text-sm text-slate-600">
            {carName(b.model, b.variant)} · {b.color}
            {b.interior ? ` / ${b.interior} interior` : ""}
            {d.vehicle && <span className="ml-1 font-mono text-xs text-slate-500">· {d.vehicle.vin}</span>}
          </p>
          <p className="text-xs text-slate-500">
            {[b.mobile, b.email, b.is_company_purchase ? `Company: ${b.company_name ?? "yes"}` : null].filter(Boolean).join(" · ")}
            {b.quote_id && (
              <>
                {" · "}
                <Link to={`/quotes/${b.quote_id}`} className="underline">
                  quote
                </Link>
              </>
            )}
            {b.enquiry_id && (
              <>
                {" · "}
                <Link to={`/enquiries/${b.enquiry_id}`} className="underline">
                  enquiry
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
        {cur && (
          <div className={`rounded-md px-3 py-2 text-sm ${cur.overdue ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
            <p className="font-semibold">
              Now: {cur.label}
              {cur.waiting_on ? ` · ${cur.waiting_on}` : ""}
            </p>
            <p className="text-xs">
              {cur.detail} · {daysLabel(daysSince(cur.since))}
              {cur.overdue ? ` (over the ${cur.sla_days}-day target)` : ""}
            </p>
          </div>
        )}
          {b.status !== "delivered" && (
            <button
              type="button"
              onClick={() => setSheet(true)}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                d.hold ? "border-amber-300 bg-amber-50 text-amber-900" : d.cancellation?.status === "pending" ? "border-red-300 bg-red-50 text-red-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {b.status === "cancelled" ? "Cancellation & refunds" : d.hold ? "On hold: resume or win back" : d.cancellation?.status === "pending" ? "Cancellation waiting" : "Hold / cancel"}
            </button>
          )}
        </div>
      </div>
      {sheet && (
        <Suspense fallback={null}>
          <HoldCancelSheet bookingId={b.id} onClose={() => setSheet(false)} onChanged={reload} />
        </Suspense>
      )}
      {d.hold && (
        <p className="mx-4 mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          On hold since {fmtDate(d.hold.since)}
          {d.hold.by ? ` by ${d.hold.by}` : ""}: {d.hold.reason}
          {d.hold.expected_resume ? `. Expected back ${fmtDate(d.hold.expected_resume)}.` : ""}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-4 sm:grid-cols-4 lg:grid-cols-8">
        <Fact label="Branch">{b.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")}</Fact>
        <Fact label="Consultant">
          {b.consultant ?? "—"}
          {b.consultant_phone && (
            <a href={`tel:${b.consultant_phone}`} className="ml-1 text-xs font-normal text-sky-700">
              call
            </a>
          )}
        </Fact>
        <Fact label="RM">
          <RmPicker d={d} reload={reload} />
        </Fact>
        <Fact label="Booked">{fmtDate(b.booked_on)}</Fact>
        <Fact label="CTDMS order">{b.ctdms_order_no ?? <span className="text-amber-700">Not in CTDMS yet</span>}</Fact>
        <Fact label="Deal value">{inr(d.account?.deal_amount ?? b.total_amount)}</Fact>
        <Fact label="Paid" tone="emerald">
          {inr(paid)}
          {Number(d.account?.pending) > 0 && <span className="ml-1 text-xs font-normal text-slate-500">+{inr(d.account?.pending)} clearing</span>}
        </Fact>
        <Fact label="Outstanding" tone={outstanding > 0 ? "amber" : "emerald"}>
          {inr(outstanding)}
        </Fact>
      </dl>
      {b.imported_from_ctdms && Number(d.account?.cleared ?? 0) === 0 && Number(b.received_amount) > 0 && (
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          Imported from CTDMS: the paid figure is CTDMS's received amount. Receipts recorded here replace it.
        </p>
      )}
    </div>
  );
}

function RmPicker({ d, reload }: { d: Page; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const cands = useQuery(
    () => (open ? rpcRows<{ id: string; name: string; open_bookings: number }>("rm_candidates", { p_outlet_id: d.booking.outlet_id }) : Promise.resolve([])),
    [open],
  );
  if (!d.can.assign_rm) return <>{d.booking.rm ?? "Not assigned"}</>;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={d.booking.rm ? "hover:underline" : "text-amber-700 underline"}>
        {d.booking.rm ?? "Assign"}
      </button>
    );
  return (
    <select
      autoFocus
      className="w-full rounded border border-slate-300 px-1 py-0.5 text-sm font-normal"
      defaultValue={d.booking.rm_employee_id ?? ""}
      onBlur={() => setOpen(false)}
      onChange={async (e) => {
        if (!e.target.value) return;
        try {
          await rpc("rm_assign_booking", { p_booking_id: d.booking.id, p_rm_employee_id: e.target.value }, { refresh: false });
          setOpen(false);
          reload();
        } catch (err) {
          alert(err instanceof Error ? err.message : String(err));
        }
      }}
    >
      <option value="">Pick an RM…</option>
      {(cands.data ?? []).map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} ({c.open_bookings} open)
        </option>
      ))}
    </select>
  );
}

function Panel({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

function Overview({ d, go }: { d: Page; go: (t: string) => void }) {
  const open = d.steps.filter((s) => s.status === "pending");
  const later = d.steps.filter((s) => s.status === "todo");
  const openRequests = d.requests.filter((r) => r.status === "open" || r.status === "in_progress");
  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="space-y-4 lg:col-span-3">
        <Panel title="Next actions" aside={<span className="text-xs text-slate-500">{open.length} open</span>}>
          {open.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">{d.booking.status === "delivered" ? "Delivered. Nothing left to do." : "Nothing waiting right now."}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {open.map((s) => (
                <li key={s.step} className={`flex items-start gap-3 px-4 py-3 ${s.is_current ? (s.overdue ? "bg-red-50/60" : "bg-amber-50/60") : ""}`}>
                  <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${s.overdue ? "bg-red-600" : s.is_current ? "bg-amber-500" : "bg-amber-300"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">
                      {s.label}
                      {s.waiting_on && <span className="font-normal text-slate-500"> · waiting on {s.waiting_on}</span>}
                    </p>
                    <p className="text-sm text-slate-600">{s.detail}</p>
                    {s.is_current && (
                      <p className={`text-xs ${s.overdue ? "font-medium text-red-700" : "text-slate-500"}`}>
                        {daysLabel(daysSince(s.since))} at this step · target {s.sla_days} day{s.sla_days === 1 ? "" : "s"}
                      </p>
                    )}
                  </div>
                  {STEP_TAB[s.step] && (
                    <button type="button" onClick={() => go(STEP_TAB[s.step])} className="shrink-0 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100">
                      Open
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {later.length > 0 && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
              Later: {later.map((s) => s.label).join(", ")}
            </p>
          )}
        </Panel>
        {d.price_difference && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Price changed since booking: booked at {inr(d.price_difference.booked_price)}, now {inr(d.price_difference.current_price)} (
            {inr(d.price_difference.difference)}).
          </p>
        )}
        <Requests d={d} />
      </div>
      <div className="space-y-4 lg:col-span-2">
        <Tasks d={d} />
        <Panel title="Delivery">
          <div className="space-y-1 px-4 py-3 text-sm">
            <p>
              <span className="text-slate-500">Slot:</span>{" "}
              {d.slot ? `${fmtDate(d.slot.date)} ${d.slot.time}${d.slot.bay ? ` · bay ${d.slot.bay}` : ""}` : "Not booked"}
            </p>
            <p>
              <span className="text-slate-500">Likely date:</span> {fmtDate(d.booking.likely_delivery_date)}
            </p>
            {openRequests.length > 0 && <p className="text-amber-800">{openRequests.length} open customer request{openRequests.length > 1 ? "s" : ""}</p>}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Requests({ d }: { d: Page }) {
  return (
    <Panel title="Customer requests">
      <ul className="divide-y divide-slate-100">
        {d.requests.length === 0 && <li className="px-4 py-4 text-center text-sm text-slate-400">No requests.</li>}
        {d.requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-sm">
            <div className="min-w-0">
              <p>
                <span className="font-medium">{REQUEST_KINDS.find((k) => k.id === r.kind)?.name ?? r.kind}</span>{" "}
                <Chip tone={r.status === "done" ? "emerald" : r.status === "rejected" ? "slate" : "amber"}>{titleCase(r.status)}</Chip>
              </p>
              <p className="text-slate-600">{r.detail}</p>
              {r.resolution && <p className="text-xs text-emerald-700">{r.resolution}</p>}
              <p className="text-xs text-slate-400">
                {fmtDateTime(r.created_at)}
                {r.created_by ? ` · ${r.created_by}` : ""}
              </p>
            </div>
            {d.can.work && (r.status === "open" || r.status === "in_progress") && (
              <div className="flex flex-col items-end gap-1">
                {r.status === "open" && <RunButton tone="light" label="Working on it" run={() => rpc("update_customer_request", { p_request_id: r.id, p_status: "in_progress" })} />}
                <ActionForm
                  label="Close"
                  hidden={{}}
                  fields={[{ name: "res", placeholder: "What was done", required: true, width: "w-44" }]}
                  action={async (fd) => {
                    await rpc("update_customer_request", { p_request_id: r.id, p_status: "done", p_resolution: str(fd, "res") });
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {d.can.work && (
        <div className="border-t border-slate-100 px-4 py-2.5">
          <ActionForm
            label="Add request"
            hidden={{}}
            fields={[
              { name: "kind", placeholder: "Type", options: REQUEST_KINDS, required: true, width: "w-40" },
              { name: "detail", placeholder: "What the customer asked", required: true, width: "w-64" },
            ]}
            action={async (fd) => {
              await rpc("raise_customer_request", { p_booking_id: d.booking.id, p_kind: str(fd, "kind"), p_detail: str(fd, "detail") });
            }}
          />
        </div>
      )}
    </Panel>
  );
}

function Tasks({ d }: { d: Page }) {
  return (
    <Panel title="Tasks">
      <ul className="divide-y divide-slate-100">
        {d.tasks.length === 0 && <li className="px-4 py-4 text-center text-sm text-slate-400">No tasks.</li>}
        {d.tasks.map((t) => {
          const late = t.status === "open" && t.due_at && new Date(t.due_at) < new Date();
          return (
            <li key={t.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
              <span className={t.status === "open" ? "" : "text-slate-400 line-through"}>
                {t.title}
                <span className={`block text-xs ${late ? "text-red-600" : "text-slate-400"}`}>
                  {t.assigned_to} · {fmtDateTime(t.due_at)}
                </span>
              </span>
              {t.status === "open" && <RunButton tone="light" label="Done" run={() => rpc("complete_task", { p_task_id: t.id, p_status: "done" })} />}
            </li>
          );
        })}
      </ul>
      {d.can.work && (
        <div className="border-t border-slate-100 px-4 py-2.5">
          <ActionForm
            label="Add task"
            hidden={{}}
            fields={[
              { name: "title", placeholder: "To do", required: true, width: "w-48" },
              { name: "due", placeholder: "Due", type: "datetime-local", initial: localDateTime(new Date(Date.now() + 86_400_000)), width: "w-44" },
            ]}
            action={async (fd) => {
              await rpc("create_task", { p_title: str(fd, "title"), p_due_at: toIso(str(fd, "due")), p_booking_id: d.booking.id });
            }}
          />
        </div>
      )}
    </Panel>
  );
}

function DocumentsTab({ d, reload }: { d: Page; reload: () => void }) {
  const docket = d.docket;
  return (
    <div className="space-y-4">
      <Panel
        title="Welcome Docket"
        aside={
          docket?.pdf_storage_path && (
            <button
              type="button"
              className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
              onClick={async () => {
                const { data } = await supabase.storage.from("booking-documents").createSignedUrl(docket.pdf_storage_path!, 600);
                if (data?.signedUrl) window.open(data.signedUrl, "_blank");
              }}
            >
              Open docket PDF
            </button>
          )
        }
      >
        <div className="px-4 py-3 text-sm">
          {!docket ? (
            <p className="text-amber-800">Not started. The consultant fills it in on the mobile app (Bookings → this booking → Welcome Docket).</p>
          ) : docket.status === "complete" ? (
            <p className="text-emerald-800">Complete since {fmtDateTime(docket.completed_at)}. Billing can go ahead once a car is allotted.</p>
          ) : (
            <>
              <p className="text-amber-800">
                In progress{docket.reopened_reason ? `, reopened: ${docket.reopened_reason}` : ""}. Billing waits until it is complete.
              </p>
              {(docket.missing ?? []).length > 0 && (
                <p className="mt-1 text-slate-600">
                  Still to fill: <span className="text-slate-900">{(docket.missing ?? []).join(", ")}</span>
                </p>
              )}
            </>
          )}
        </div>
        {docket && <DocketDetails bookingId={d.booking.id} />}
      </Panel>
      <Panel title="Documents this deal needs">
        <div className="p-3">
          <BookingFile bookingId={d.booking.id} onChange={reload} />
        </div>
      </Panel>
    </div>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-slate-100 py-1.5 text-sm last:border-0">
      <dt className="text-slate-500">{k}</dt>
      <dd className="text-right text-slate-900">{v === null || v === undefined || v === "" ? "—" : v}</dd>
    </div>
  );
}

function FinanceTab({ d }: { d: Page }) {
  const f = d.finance;
  const step = d.steps.find((s) => s.step === "finance");
  if (!f)
    return (
      <Panel title="Finance">
        <p className="px-4 py-6 text-center text-sm text-slate-500">
          {step?.detail ?? "No loan file on this booking."}{" "}
          <Link to="/finance" className="text-sky-700 underline">
            Finance cases
          </Link>
        </p>
      </Panel>
    );
  return (
    <Panel
      title={`${f.financier ?? "Loan"} · ${titleCase(f.status)}`}
      aside={
        <Link to={`/finance/${f.id}`} className="text-xs text-sky-700 underline">
          Open loan file
        </Link>
      }
    >
      <dl className="grid gap-x-8 px-4 py-2 sm:grid-cols-2">
        <Row k="Type" v={f.finance_type === "own" ? "Customer's own finance" : "In-house"} />
        <Row k="Finance executive" v={f.assigned_to} />
        <Row k="Application no." v={f.application_no} />
        <Row k="Loan" v={f.loan_amount ? `${inr(f.loan_amount)}${f.tenure_months ? ` over ${f.tenure_months} months` : ""}` : null} />
        <Row k="EMI" v={f.emi ? inr(f.emi) : null} />
        <Row k="DO" v={f.do_number ? `${f.do_number} · ${inr(f.do_amount)} · ${fmtDate(f.do_date)}` : null} />
        <Row k="Disbursed" v={f.disbursed_amount ? `${inr(f.disbursed_amount)} · ${fmtDate(f.disbursed_date)}` : null} />
      </dl>
    </Panel>
  );
}

function CarTab({ d }: { d: Page }) {
  const v = d.vehicle;
  const billed = d.steps.find((s) => s.step === "billed");
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Car">
          {v ? (
            <dl className="px-4 py-2">
              <Row k="Chassis (VIN)" v={<span className="font-mono">{v.vin}</span>} />
              <Row k="Engine" v={v.engine_no} />
              <Row k="Where" v={v.source === "physical" ? `${v.yard_outlet ?? ""} ${v.location ? `· ${v.location}` : ""}` : "In transit"} />
              <Row k="Allotted" v={`${fmtDate(v.allotted_at)} · ${titleCase(v.method)}`} />
            </dl>
          ) : (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              No car allotted yet.{" "}
              <Link to="/stock/match" className="text-sky-700 underline">
                Match and allot
              </Link>
            </p>
          )}
        </Panel>
        <Panel title="Billing">
          <dl className="px-4 py-2">
            {d.billing ? (
              <>
                <Row k="Sent for billing" v={fmtDateTime(d.billing.requested_at)} />
                <Row k="Invoice" v={d.billing.invoice_no ? `${d.billing.invoice_no} · ${fmtDate(d.billing.invoice_date)}` : "Waiting for Accounts"} />
                <Row k="Invoice amount" v={d.billing.invoice_amount ? inr(d.billing.invoice_amount) : null} />
              </>
            ) : (
              <Row k="Status" v={billed?.detail ?? "Not sent"} />
            )}
          </dl>
          {!d.billing && billed?.status === "pending" && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs">
              <Link to="/stock/allotted" className="text-sky-700 underline">
                Send for billing from Allotted
              </Link>
            </p>
          )}
        </Panel>
      </div>
      <InsuranceRtoTab />
    </div>
  );
}

function DeliveryPane({ d }: { d: Page }) {
  return (
    <div className="space-y-4">
      <Suspense fallback={null}>
        <ReadinessCard bookingId={d.booking.id} action />
      </Suspense>
    </div>
  );
}

const KIND_DOT: Record<string, string> = {
  status: "bg-slate-900",
  hold: "bg-amber-500",
  note: "bg-sky-500",
  request: "bg-violet-500",
  document: "bg-teal-500",
  payment: "bg-emerald-600",
  car: "bg-indigo-500",
  billing: "bg-indigo-700",
  finance: "bg-cyan-600",
  desk: "bg-slate-500",
  pdi: "bg-orange-500",
  delivery: "bg-emerald-800",
};

function ActivityTab({ d }: { d: Page }) {
  const q = useQuery(() => rpcRows<Activity>("booking_activity", { p_booking_id: d.booking.id }), [d.booking.id]);
  const [kind, setKind] = useState("");
  return (
    <Panel
      title="Activity"
      aside={
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded border border-slate-300 px-1.5 py-0.5 text-xs">
          <option value="">Everything</option>
          <option value="note">Notes and calls</option>
          <option value="request">Customer requests</option>
          <option value="status">Status changes</option>
          <option value="document">Documents</option>
          <option value="payment">Payments</option>
        </select>
      }
    >
      {d.can.work && (
        <div className="border-b border-slate-100 px-4 py-2.5">
          <ActionForm
            label="Add"
            hidden={{}}
            fields={[
              {
                name: "kind",
                placeholder: "Type",
                options: [
                  { id: "call", name: "Call" },
                  { id: "whatsapp", name: "WhatsApp" },
                  { id: "visit", name: "Visit" },
                  { id: "note", name: "Note" },
                ],
                width: "w-28",
              },
              { name: "body", placeholder: "What happened", required: true, width: "w-72" },
            ]}
            action={async (fd) => {
              await rpc("add_booking_note", { p_booking_id: d.booking.id, p_body: str(fd, "body"), p_kind: str(fd, "kind") ?? "note" });
            }}
          />
        </div>
      )}
      <Loaded q={q}>
        {(rows) => {
          const shown = rows.filter((r) => !kind || r.kind === kind || (kind === "status" && r.kind === "hold"));
          return (
            <ol className="px-4 py-3">
              {shown.length === 0 && <li className="py-4 text-center text-sm text-slate-400">Nothing yet.</li>}
              {shown.map((r, i) => (
                <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < shown.length - 1 && <span className="absolute left-[5px] top-3 h-full w-px bg-slate-200" aria-hidden />}
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${KIND_DOT[r.kind] ?? "bg-slate-400"}`} />
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-slate-900">{r.title}</p>
                    {r.detail && <p className="text-slate-600">{r.detail}</p>}
                    <p className="text-xs text-slate-400">
                      {fmtDateTime(r.at)}
                      {r.who ? ` · ${r.who}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          );
        }}
      </Loaded>
    </Panel>
  );
}

import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { ActionForm, Card, Chip, Loaded, fmtDate, fmtDateTime, inr, rpc, rpcRows, str } from "@/ui";
import { carName } from "@/pages/bookings/journey";
import { ageTone, queueHref } from "./shared";

// The car page (docs/ui-briefs/07): what the car is, everything that has happened to it from the first
// stock statement to the gate, who it is allotted to, and who else could take it.

type Named = { id?: string; name: string };
type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

type Vehicle = {
  id: string;
  vin: string;
  source: string;
  status: string;
  engine_no: string | null;
  key_no: string | null;
  ctdms_model: string | null;
  ctdms_suffix_code: string | null;
  ext_color_desc: string | null;
  int_color_desc: string | null;
  days_since_invoice: number | null;
  tkm_invoice_date: string | null;
  tkm_invoice_amount: number | null;
  interest_amount: number | null;
  pds_done: boolean | null;
  location: string | null;
  ctdms_block_status: string | null;
  ctdms_customer_name: string | null;
  ctdms_order_no: string | null;
  ctdms_order_status: string | null;
  ctdms_block_ageing: number | null;
  missing_from_report: boolean;
  report_date: string | null;
  variant_id: string | null;
  color_id: string | null;
  variants: (Named & { models: One<Named>; fuel_types: One<Named> }) | null;
  colors: Named | null;
  outlets: Named | null;
};
type Allotment = {
  id: string;
  method: string;
  override_reason: string | null;
  allotted_at: string;
  released_at: string | null;
  release_reason: string | null;
  bookings: { id: string; customer_name: string | null; ctdms_order_booking_no: string | null } | null;
};
type Event = { at: string; event: string; detail: string | null; by_name: string | null };
type Candidate = {
  booking_id: string;
  customer_name: string | null;
  ctdms_order_no: string | null;
  booking_date: string;
  outlet: string;
  variant_name: string | null;
  color_name: string | null;
  matches: boolean;
};

async function load(id: string) {
  const vehicle = must(
    await supabase
      .from("vehicles")
      .select("*, variants(id, name, models(name), fuel_types(name)), colors(id, name), outlets(name)")
      .eq("id", id)
      .maybeSingle(),
  ) as unknown as Vehicle | null;
  if (!vehicle) throw new Error("This car is not in stock, or you cannot see it.");
  const [history, billing, timeline, candidates] = await Promise.all([
    supabase
      .from("allotments")
      .select("id, method, override_reason, allotted_at, released_at, release_reason, bookings(id, customer_name, ctdms_order_booking_no)")
      .eq("vehicle_id", id)
      .order("allotted_at", { ascending: false })
      .then(must),
    supabase.from("billing_requests").select("status").eq("vehicle_id", id).neq("status", "cancelled").then(must),
    // The timeline needs the Search Console right; without it the allotment history stands in.
    rpcRows<Event>("vehicle_timeline", { p_vehicle_id: id }).catch(() => null),
    // Only the back office sees who else could take the car.
    rpcRows<Candidate>("allotment_candidates", { p_vehicle_id: id }).catch(() => [] as Candidate[]),
  ]);
  const statuses = ((billing ?? []) as { status: string }[]).map((b) => b.status);
  return {
    vehicle,
    history: (history ?? []) as unknown as Allotment[],
    billed: statuses.includes("invoiced"),
    sentForBilling: statuses.includes("pending"),
    timeline,
    candidates,
  };
}

export default function CarPage() {
  const { id = "" } = useParams();
  const q = useQuery(() => load(id), [id]);
  return <Loaded q={q}>{(d) => <CarView {...d} />}</Loaded>;
}

function CarView({ vehicle: v, history, billed, sentForBilling, timeline, candidates }: Awaited<ReturnType<typeof load>>) {
  const me = useCurrentEmployee();
  const canAllot = me?.roleRank != null && me.roleRank <= 2;
  const model = one(v.variants?.models ?? null)?.name ?? v.ctdms_model;
  const age = v.tkm_invoice_date ? Math.floor((Date.now() - Date.parse(v.tkm_invoice_date)) / 86_400_000) : v.days_since_invoice;
  const active = history.find((a) => !a.released_at);
  const booking = active ? one(active.bookings) : null;
  const block = v.ctdms_block_status && v.ctdms_block_status !== "Free" ? v.ctdms_block_status : null;
  const sorted = [...candidates].sort((a, b) => Number(b.matches) - Number(a.matches) || a.booking_date.localeCompare(b.booking_date));
  const options = sorted.map((c) => ({
    id: c.booking_id,
    name: `${c.matches ? "" : "≠ "}${c.customer_name ?? "?"} · ${fmtDate(c.booking_date)} · ${c.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")}`,
  }));
  const events: Event[] =
    timeline ??
    history
      .flatMap((a) => [
        { at: a.allotted_at, event: `Allotted (${a.method})`, detail: one(a.bookings)?.customer_name ?? null, by_name: null },
        ...(a.released_at ? [{ at: a.released_at, event: "Released", detail: a.release_reason, by_name: null }] : []),
      ])
      .sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="space-y-4">
      <div>
        {v.variant_id && v.color_id ? (
          <Link to={queueHref(v.variant_id, v.color_id)} className="text-sm text-slate-500 hover:underline">
            ← Queue for {v.variants?.name} · {v.colors?.name}
          </Link>
        ) : (
          <Link to="/stock" className="text-sm text-slate-500 hover:underline">
            ← Stock
          </Link>
        )}
        <h1 className="mt-1 font-mono text-xl font-semibold text-slate-900">{v.vin}</h1>
        <p className="text-sm text-slate-600">
          {v.variants ? carName(model, v.variants.name) : `${model} · suffix ${v.ctdms_suffix_code} (not in master data)`} · {v.colors?.name ?? `${v.ext_color_desc} (colour to map)`}
          {one(v.variants?.fuel_types ?? null) ? ` · ${one(v.variants?.fuel_types ?? null)?.name}` : ""}
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-1.5">
          {billed ? (
            <Chip>Billed</Chip>
          ) : active ? (
            <Chip tone="amber">Allotted</Chip>
          ) : (
            <Chip tone="emerald">Free</Chip>
          )}
          {v.source === "transit" ? <Chip tone="blue">In transit</Chip> : <Chip>In the yard{v.outlets ? ` · ${v.outlets.name.replace(/^Rajesh Toyota\s*-\s*/i, "")}` : ""}</Chip>}
          <Chip tone={ageTone(age)}>{age == null ? "No invoice date" : `${age} days since TKM invoice`}</Chip>
          {block && <Chip tone="amber">CTDMS {block}</Chip>}
          {v.missing_from_report && <Chip tone="red">Missing from the latest stock statement</Chip>}
          {v.ctdms_order_status === "Invoiced" && !billed && <Chip tone="red">Invoiced in CTDMS</Chip>}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Allotment">
            <div className="space-y-3 px-3 py-3 text-sm">
              {active ? (
                <p>
                  Allotted to{" "}
                  <Link to={`/bookings/${booking?.id}`} className="font-medium text-slate-900 hover:underline">
                    {booking?.customer_name ?? "—"}
                  </Link>{" "}
                  on {fmtDate(active.allotted_at)} ({active.method}){active.override_reason ? ` — ${active.override_reason}` : ""}.
                </p>
              ) : billed ? (
                <p className="text-slate-600">Billed.</p>
              ) : (
                <p className="text-slate-600">
                  Free.{" "}
                  {block
                    ? "Blocked in CTDMS, so it stays out of the pool: allot it here or through Match & Allot."
                    : "In the pool for its variant and colour."}
                </p>
              )}
              {(sentForBilling || billed) && active && (
                <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">Sent for billing: this allotment can no longer be changed.</p>
              )}
              {canAllot && !billed && !sentForBilling && active && (
                <div className="flex flex-wrap gap-4">
                  <ActionForm
                    action={async (fd) => {
                      await rpc("swap_vehicle_customer", { p_vehicle_id: v.id, p_new_booking_id: str(fd, "booking_id"), p_reason: str(fd, "reason") });
                    }}
                    hidden={{}}
                    fields={[
                      { name: "booking_id", placeholder: "Give it to…", options, required: true, width: "w-72" },
                      { name: "reason", placeholder: "Reason", required: true, width: "w-48" },
                    ]}
                    label="Swap customer"
                    tone="light"
                  />
                  <ActionForm
                    action={async (fd) => {
                      await rpc("release_allotment", { p_allotment_id: active.id, p_reason: str(fd, "reason") });
                    }}
                    hidden={{}}
                    fields={[{ name: "reason", placeholder: "Reason for releasing", required: true, width: "w-56" }]}
                    label="Release"
                    tone="danger"
                    confirm="Release this car? The customer goes back to the queue with their booking date."
                  />
                </div>
              )}
              {canAllot && !billed && !active && options.length > 0 && (
                <ActionForm
                  action={async (fd) => {
                    await rpc("allot_vehicle", { p_booking_id: str(fd, "booking_id"), p_vehicle_id: v.id, p_method: "manual", p_reason: str(fd, "reason") });
                  }}
                  hidden={{}}
                  fields={[
                    { name: "booking_id", placeholder: "Booking…", options, required: true, width: "w-80" },
                    { name: "reason", placeholder: "Reason (needed if variant or colour differ)", width: "w-64" },
                  ]}
                  label="Allot"
                />
              )}
            </div>
          </Card>

          <Card title="What has happened to this car" note={timeline ? undefined : "Allotments only; the full timeline needs Search Console access."}>
            <ol className="relative px-3 py-3">
              {events.length === 0 && <li className="text-sm text-slate-400">Nothing yet.</li>}
              {events.map((e, i) => (
                <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
                  <span className="relative flex flex-col items-center">
                    <span className="mt-1.5 h-2 w-2 rounded-full bg-slate-400" />
                    {i < events.length - 1 && <span className="mt-1 w-px flex-1 bg-slate-200" />}
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="font-medium text-slate-900">{e.event}</span>
                    {e.detail && <span className="text-slate-600"> · {e.detail}</span>}
                    <span className="block text-xs text-slate-400">
                      {fmtDateTime(e.at)}
                      {e.by_name ? ` · ${e.by_name}` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Details">
            <dl className="divide-y divide-slate-100 text-sm">
              <Row k="Engine no." v={v.engine_no} mono />
              <Row k="Key no." v={v.key_no} mono />
              <Row k="TKM suffix" v={v.ctdms_suffix_code} mono />
              <Row k="CTDMS colour" v={[v.ext_color_desc, v.int_color_desc].filter(Boolean).join(" / ")} />
              <Row k="TKM invoice" v={v.tkm_invoice_date ? `${fmtDate(v.tkm_invoice_date)} · ${inr(v.tkm_invoice_amount)}` : null} />
              <Row k="Interest so far" v={v.interest_amount ? inr(v.interest_amount) : null} />
              <Row k="Location" v={v.location} />
              <Row k="PDS" v={v.pds_done == null ? null : v.pds_done ? "Done" : "Not done"} />
              <Row
                k="CTDMS order"
                v={
                  v.ctdms_order_no
                    ? `${v.ctdms_order_no}${v.ctdms_customer_name ? ` · ${v.ctdms_customer_name}` : ""}${v.ctdms_order_status ? ` · ${v.ctdms_order_status}` : ""}`
                    : null
                }
              />
              <Row k="Block age" v={v.ctdms_block_ageing != null ? `${v.ctdms_block_ageing} days` : null} />
              <Row k="Stock statement" v={v.report_date ? fmtDate(v.report_date) : null} />
            </dl>
          </Card>

          {candidates.length > 0 && !billed && (
            <Card
              title="Who could take it"
              note={
                <>
                  Open bookings of this model, same variant and colour first, by booking date. Who gets it first is decided in{" "}
                  {v.variant_id && v.color_id ? (
                    <Link to={queueHref(v.variant_id, v.color_id)} className="text-sky-700 hover:underline">
                      the queue
                    </Link>
                  ) : (
                    "the queue"
                  )}
                  .
                </>
              }
            >
              <ul className="divide-y divide-slate-100">
                {sorted.slice(0, 12).map((c) => (
                  <li key={c.booking_id} className="px-3 py-2 text-sm">
                    <Link to={`/bookings/${c.booking_id}`} className="font-medium text-slate-900 hover:underline">
                      {c.customer_name ?? "—"}
                    </Link>
                    {!c.matches && (
                      <span className="ml-1.5">
                        <Chip tone="amber">
                          {c.variant_name} · {c.color_name}
                        </Chip>
                      </span>
                    )}
                    <span className="block text-xs text-slate-500">
                      Booked {fmtDate(c.booking_date)} · {c.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")}
                      {c.ctdms_order_no ? ` · ${c.ctdms_order_no}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
              {sorted.length > 12 && v.variant_id && v.color_id && (
                <p className="border-t border-slate-100 px-3 py-2 text-xs">
                  <Link to={queueHref(v.variant_id, v.color_id)} className="text-sky-700 hover:underline">
                    {sorted.length - 12} more — open the queue
                  </Link>
                </p>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3 px-3 py-1.5">
      <dt className="text-slate-500">{k}</dt>
      <dd className={`text-right text-slate-900 ${mono ? "font-mono text-xs" : ""}`}>{v || <span className="text-slate-300">—</span>}</dd>
    </div>
  );
}

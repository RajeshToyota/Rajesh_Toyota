import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { ActionForm, Card, Chip, Loaded, fmtDate, rpc, str, titleCase } from "@/ui";
import { whatsappHref } from "@/pages/quotes/shared";
import { carName } from "@/pages/bookings/journey";
import { PLACE, ageTone, plural } from "./shared";

// The queue for one variant + colour (docs/ui-briefs/07): the cars on the left, oldest first, and the
// customers on the right in the order they get them, each with what they still need and a plain
// "why here". Allot, swap, hold, fast-track and offering another colour all happen on this page.

type QCar = {
  id: string;
  vin: string;
  source: string;
  location: string | null;
  yard: string | null;
  age: number | null;
  block: string | null;
  in_pool: boolean;
  free: boolean;
  booking_id: string | null;
  customer_name: string | null;
  sent_for_billing: boolean | null;
};

export type QCustomer = {
  booking_id: string;
  customer_name: string;
  customer_mobile: string | null;
  ctdms_order_no: string | null;
  outlet: string | null;
  consultant: string | null;
  booking_date: string | null;
  place: string;
  queue_position: number | null;
  fast_tracked: boolean;
  fast_track_reason: string | null;
  completed_at: string | null;
  win_path: string | null;
  finance_status: string | null;
  financier: string | null;
  do_number: string | null;
  cash_percent: number | null;
  docket_complete: boolean;
  price_diff_blocked: boolean;
  hold_reason: string | null;
  vin: string | null;
  vehicle_id: string | null;
  why: string;
  mine: boolean;
};

type Queue = {
  variant: { id: string; name: string; model: string; model_id: string } | null;
  color: { id: string; name: string } | null;
  pool: { enabled: boolean; free: number; size: number; cash_percent: number };
  cars: QCar[];
  customers: QCustomer[];
  hidden_customers: number;
  other_colors: { color_id: string; color: string; free: number }[];
  can: { see_all: boolean; allot: boolean };
};

export default function StockQueue() {
  const { variant = "", color = "" } = useParams();
  const q = useQuery(() => rpc<Queue>("stock_queue", { p_variant_id: variant, p_color_id: color }, { refresh: false }), [variant, color]);
  return <Loaded q={q}>{(d) => <QueueView d={d} />}</Loaded>;
}

function QueueView({ d }: { d: Queue }) {
  const car = carName(d.variant?.model ?? null, d.variant?.name ?? null);
  const waiting = d.customers.filter((c) => ["winner", "member", "queue"].includes(c.place));
  const allotted = d.customers.filter((c) => c.place === "allotted");
  const held = d.customers.filter((c) => c.place === "hold");
  const freeCars = d.cars.filter((c) => c.free);

  return (
    <div className="space-y-4">
      <div>
        <Link to="/stock" className="text-sm text-slate-500 hover:underline">
          ← Stock
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">
          {car} <span className="font-normal text-slate-500">· {d.color?.name}</span>
        </h1>
        <p className="mt-1 max-w-4xl text-sm text-slate-600">
          {d.pool.enabled ? (
            <>
              <b>{plural(d.pool.free, "free car")}</b>, so the earliest <b>{d.pool.size}</b> bookings by date are in the pool. Whoever in the pool
              completes first — DO received, or {d.pool.cash_percent}% paid — gets the oldest free car. CTDMS-blocked cars stay out of the pool and
              go through Match &amp; Allot.
            </>
          ) : (
            <>The pool is switched off: free cars go to bookings by booking date, through Match &amp; Allot.</>
          )}
        </p>
        {d.other_colors.length > 0 && (
          <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
            Other colours free in this variant:
            {d.other_colors.map((o) => (
              <Link key={o.color_id} to={`/stock/queue/${d.variant?.id}/${o.color_id}`} className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200">
                {o.color} ({o.free})
              </Link>
            ))}
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Card title={`Cars (${d.cars.length})`} note="Free cars oldest first, then the ones already allotted.">
            <ul className="divide-y divide-slate-100">
              {d.cars.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-400">No car of this colour in stock.</li>}
              {d.cars.map((c) => (
                <CarRow key={c.id} c={c} d={d} waiting={waiting} />
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-3">
          <Card
            title={`Customers waiting (${waiting.length})`}
            note={
              d.hidden_customers > 0
                ? `You see your own customers; ${plural(d.hidden_customers, "other booking")} of other consultants share this queue.`
                : "In the order they get a car."
            }
          >
            <ul className="divide-y divide-slate-100">
              {waiting.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-400">Nobody is waiting for this car.</li>}
              {waiting.map((c) => (
                <CustomerRow key={c.booking_id} c={c} d={d} freeCars={freeCars} car={car} />
              ))}
            </ul>
          </Card>
          {allotted.length > 0 && (
            <Card title={`Have a car (${allotted.length})`} note="Not billed yet. Change a car or customer from the car on the left.">
              <ul className="divide-y divide-slate-100">
                {allotted.map((c) => (
                  <li key={c.booking_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      <Link to={`/bookings/${c.booking_id}`} className="font-medium text-slate-900 hover:underline">
                        {c.customer_name}
                      </Link>
                      <span className="text-xs text-slate-500"> · {c.outlet}</span>
                    </span>
                    {c.vehicle_id && (
                      <Link to={`/stock/vehicle/${c.vehicle_id}`} className="font-mono text-xs text-sky-700 hover:underline">
                        {c.vin}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {held.length > 0 && (
            <Card title={`On hold (${held.length})`} note="Out of the queue. When resumed they come back with their booking date.">
              <ul className="divide-y divide-slate-100">
                {held.map((c) => (
                  <li key={c.booking_id} className="px-3 py-2 text-sm">
                    <Link to={`/bookings/${c.booking_id}?tab=delivery`} className="font-medium text-slate-900 hover:underline">
                      {c.customer_name}
                    </Link>
                    <p className="text-xs text-slate-600">{c.why}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function CarRow({ c, d, waiting }: { c: QCar; d: Queue; waiting: QCustomer[] }) {
  const options = waiting.map((w) => ({ id: w.booking_id, name: `#${w.queue_position} ${w.customer_name}` }));
  return (
    <li className="px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to={`/stock/vehicle/${c.id}`} className="font-mono text-sm text-sky-700 hover:underline">
          {c.vin}
        </Link>
        <Chip tone={ageTone(c.age)}>{c.age == null ? "no invoice date" : `${c.age} days`}</Chip>
      </div>
      <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-slate-500">
        {c.source === "transit" ? <Chip tone="blue">In transit</Chip> : <span>{[c.yard, c.location].filter(Boolean).join(" · ") || "In the yard"}</span>}
        {c.block && <Chip tone="amber">CTDMS {c.block} · Match &amp; Allot</Chip>}
      </p>
      {c.booking_id ? (
        <div className="mt-1 text-sm">
          <span className="text-slate-500">Allotted to </span>
          <Link to={`/bookings/${c.booking_id}`} className="font-medium text-slate-900 hover:underline">
            {c.customer_name}
          </Link>
          {c.sent_for_billing && (
            <span className="ml-2">
              <Chip>Sent for billing · locked</Chip>
            </span>
          )}
          {d.can.allot && !c.sent_for_billing && options.length > 0 && (
            <Disclose label="Give to someone else">
              <ActionForm
                action={async (fd) => {
                  await rpc("swap_vehicle_customer", { p_vehicle_id: c.id, p_new_booking_id: str(fd, "booking_id"), p_reason: str(fd, "reason") });
                }}
                hidden={{}}
                fields={[
                  { name: "booking_id", placeholder: "Customer…", options, required: true, width: "w-56" },
                  { name: "reason", placeholder: "Reason", required: true, width: "w-48" },
                ]}
                label="Swap"
                tone="light"
                confirm={`Take ${c.vin} from ${c.customer_name}? They go back to the queue.`}
              />
            </Disclose>
          )}
        </div>
      ) : (
        <p className="mt-1 text-xs">{c.in_pool ? <span className="text-emerald-700">Free · in the pool</span> : <span className="text-slate-500">Free</span>}</p>
      )}
    </li>
  );
}

function Readiness({ c, target }: { c: QCustomer; target: number }) {
  const financed = c.finance_status != null;
  const cash = c.cash_percent ?? 0;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {financed ? (
        <Chip tone={c.do_number ? "emerald" : "amber"}>
          {c.do_number ? "DO received" : `Finance: ${titleCase(c.finance_status)}`}
          {c.financier ? ` · ${c.financier}` : ""}
        </Chip>
      ) : (
        <span className="inline-flex items-center gap-1 text-xs text-slate-600" title={`${cash}% paid; ${target}% wins a car`}>
          <span className="relative inline-block h-1.5 w-16 overflow-hidden rounded bg-slate-200">
            <span className={`absolute inset-y-0 left-0 ${cash >= target ? "bg-emerald-500" : "bg-amber-400"}`} style={{ width: `${Math.min(100, cash)}%` }} />
            <span className="absolute inset-y-0 w-px bg-slate-500" style={{ left: `${target}%` }} />
          </span>
          {cash}% paid
        </span>
      )}
      <Chip tone={c.docket_complete ? "emerald" : "slate"}>{c.docket_complete ? "Docs done" : "Docs pending"}</Chip>
    </span>
  );
}

function CustomerRow({ c, d, freeCars, car }: { c: QCustomer; d: Queue; freeCars: QCar[]; car: string }) {
  const place = PLACE[c.place];
  const carOptions = freeCars.map((v) => ({ id: v.id, name: `${v.vin.slice(-8)} · ${v.age ?? "?"}d${v.source === "transit" ? " · transit" : ""}${v.block ? " · blocked" : ""}` }));
  const oldest = freeCars.find((v) => !v.block) ?? freeCars[0];
  const others = d.other_colors.map((o) => `${o.color} (${o.free} ready)`).join(", ");
  const offer = [
    `Dear ${c.customer_name}, this is Rajesh Toyota about your ${car} in ${d.color?.name}.`,
    `There is a wait for this colour. We have ${others} in stock now.`,
    `Would you like to switch? Reply and we will hold one for you.`,
  ].join("\n");

  return (
    <li className="flex gap-3 px-3 py-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">{c.queue_position}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link to={`/bookings/${c.booking_id}`} className="font-medium text-slate-900 hover:underline">
            {c.customer_name}
          </Link>
          {place && <Chip tone={place.tone}>{place.label}</Chip>}
          {c.fast_tracked && <Chip tone="blue">Fast-tracked</Chip>}
          {c.price_diff_blocked && <Chip tone="red">Price difference due</Chip>}
          {c.mine && d.can.see_all && <Chip tone="blue">Mine</Chip>}
        </div>
        <p className="text-xs text-slate-500">
          Booked {fmtDate(c.booking_date)} · {c.outlet}
          {c.consultant ? ` · ${c.consultant}` : ""}
          {c.ctdms_order_no ? ` · ${c.ctdms_order_no}` : ""}
        </p>
        <div className="mt-1">
          <Readiness c={c} target={d.pool.cash_percent} />
        </div>
        <p className="mt-1 text-xs text-slate-600">
          <span className="font-medium text-slate-700">Why here: </span>
          {c.why}
        </p>
        <div className="mt-1 flex flex-wrap items-start gap-3">
          {d.can.allot && carOptions.length > 0 && (
            <Disclose label="Allot a car">
              <ActionForm
                action={async (fd) => {
                  await rpc("allot_vehicle", { p_booking_id: c.booking_id, p_vehicle_id: str(fd, "vehicle_id"), p_method: "manual", p_reason: str(fd, "reason") });
                }}
                hidden={{}}
                fields={[
                  { name: "vehicle_id", placeholder: "Car…", options: carOptions, required: true, width: "w-52", initial: oldest?.id },
                  { name: "reason", placeholder: c.queue_position === 1 ? "Reason (optional)" : "Why out of turn", required: c.queue_position !== 1, width: "w-48" },
                ]}
                label="Allot"
              />
            </Disclose>
          )}
          {d.can.allot && !c.fast_tracked && c.place !== "winner" && (
            <Disclose label="Fast-track">
              <ActionForm
                action={async (fd) => {
                  await rpc("pool_fast_track", { p_booking_id: c.booking_id, p_reason: str(fd, "reason") });
                }}
                hidden={{}}
                fields={[{ name: "reason", placeholder: "Reason (shown to everyone)", required: true, width: "w-64" }]}
                label="Fast-track"
                tone="light"
              />
            </Disclose>
          )}
          {d.can.allot && (
            <Disclose label="Hold">
              <ActionForm
                action={async (fd) => {
                  await rpc("pool_member_hold", { p_booking_id: c.booking_id, p_reason: str(fd, "reason"), p_expected_resume: str(fd, "resume") });
                }}
                hidden={{}}
                fields={[
                  { name: "reason", placeholder: "Reason", required: true, width: "w-48" },
                  { name: "resume", placeholder: "Expected back", type: "date", width: "w-40" },
                ]}
                label="Put on hold"
                tone="danger"
                confirm={`Put ${c.customer_name} on hold? They leave the queue and keep their booking date.`}
              />
            </Disclose>
          )}
          {others && c.customer_mobile && (
            <a href={whatsappHref(c.customer_mobile, offer)} target="_blank" rel="noreferrer" className="text-xs text-emerald-700 hover:underline">
              Offer another colour on WhatsApp
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

function Disclose({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group text-xs">
      <summary className="cursor-pointer list-none text-sky-700 hover:underline group-open:font-medium">{label}</summary>
      <div className="mt-1">{children}</div>
    </details>
  );
}

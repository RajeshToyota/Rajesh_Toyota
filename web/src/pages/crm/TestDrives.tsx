import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { useCurrentEmployee } from "@/lib/auth";
import { ActionForm, Card, Chip, EmptyRow, ErrorBox, Loaded, RunButton, Table, Td, inputCls, rpc, rpcRows, todayIst } from "@/ui";
import { useModels } from "./shared";

// Test-drive desk (brief 03): the branch's demo cars as columns and the day as rows. Click a free slot
// to book (from an enquiry when opened with ?enquiry=), click a drive to start it (licence + odometer) or
// close it (odometer, rating, feedback). Bookings never overlap on a car; the database checks that too.
type Drive = {
  id: string;
  vehicle_id: string;
  reg_no: string;
  vehicle: string | null;
  customer_name: string;
  mobile: string | null;
  consultant: string;
  scheduled_at: string;
  duration_min: number;
  location: string;
  status: "scheduled" | "out" | "completed" | "cancelled" | "no_show";
  start_km: number | null;
  end_km: number | null;
  rating: number | null;
  feedback: string | null;
  enquiry_id: string | null;
};
type Car = { id: string; reg_no: string; status: string; odometer_km: number | null; outlet_id: string; variants: { name: string } | null; models: { name: string } | null };
type EnquiryInfo = { enquiry: { id: string; model: string | null; outlet_id: string }; customer: { name: string; mobile: string } };

const START = 9; // 9 am
const END = 20; // 8 pm
const ROW = 32; // px per half hour
const SLOTS = (END - START) * 2;
const STATUS = {
  scheduled: { cls: "border-amber-400 bg-amber-50 text-amber-900", name: "Booked" },
  out: { cls: "border-violet-500 bg-violet-100 text-violet-900", name: "Out now" },
  completed: { cls: "border-emerald-400 bg-emerald-50 text-emerald-900", name: "Done" },
  cancelled: { cls: "border-slate-300 bg-slate-50 text-slate-400 line-through", name: "Cancelled" },
  no_show: { cls: "border-red-300 bg-red-50 text-red-700", name: "No show" },
} as const;

const minsOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
const slotTime = (date: string, slot: number) => {
  const d = new Date(`${date}T00:00:00`);
  d.setMinutes(START * 60 + slot * 30);
  return d;
};
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const carName = (c: Car) => `${c.models?.name ?? ""} ${c.variants?.name ?? ""}`.trim();

type Panel = { mode: "book"; carId: string; at: Date } | { mode: "drive"; id: string } | null;

export default function TestDrives() {
  const [params, setParams] = useSearchParams();
  const enquiryId = params.get("enquiry");
  const me = useCurrentEmployee();
  const [date, setDate] = useState(todayIst());
  const [outletId, setOutletId] = useState<string>("");
  const [panel, setPanel] = useState<Panel>(null);
  const canBook = useRightGate("test_drive", "create");
  const isBackOffice = me?.roleRank != null && me.roleRank <= 3;

  const outlets = useQuery(async () => must(await supabase.from("outlets").select("id, name").eq("is_active", true).order("sort_order").order("name")) as { id: string; name: string }[], []);
  const enquiry = useQuery(async () => (enquiryId ? rpc<EnquiryInfo>("enquiry_detail", { p_enquiry_id: enquiryId }, { refresh: false }) : null), [enquiryId]);
  useEffect(() => {
    if (outletId) return;
    const o = enquiry.data?.enquiry.outlet_id ?? me?.outletId;
    if (o) setOutletId(o);
  }, [enquiry.data, me?.outletId, outletId]);

  const fleet = useQuery(
    async () => must(await supabase.from("test_drive_vehicles").select("id, reg_no, status, odometer_km, outlet_id, variants(name), models(name)").neq("status", "retired").order("reg_no")) as unknown as Car[],
    [],
  );
  const drives = useQuery(() => rpcRows<Drive>("test_drive_schedule", { p_date: date, p_outlet_id: outletId || null }), [date, outletId]);
  const cars = useMemo(() => {
    const list = (fleet.data ?? []).filter((c) => !outletId || c.outlet_id === outletId);
    // An enquiry's model first.
    const want = enquiry.data?.enquiry.model;
    return want ? [...list].sort((a, b) => Number(b.models?.name === want) - Number(a.models?.name === want)) : list;
  }, [fleet.data, outletId, enquiry.data]);
  const byCar = useMemo(() => {
    const m = new Map<string, Drive[]>();
    for (const d of drives.data ?? []) m.set(d.vehicle_id, [...(m.get(d.vehicle_id) ?? []), d]);
    return m;
  }, [drives.data]);

  const isToday = date === todayIst();
  const nowTop = ((minsOfDay(new Date()) - START * 60) / 30) * ROW;
  const selected = panel?.mode === "drive" ? (drives.data ?? []).find((d) => d.id === panel.id) : null;
  const busySlot = (carId: string, at: Date) =>
    (byCar.get(carId) ?? []).some((d) => {
      if (d.status === "cancelled" || d.status === "no_show") return false;
      const s = new Date(d.scheduled_at).getTime();
      return at.getTime() < s + d.duration_min * 60_000 && at.getTime() + 30 * 60_000 > s;
    });
  const counts = (drives.data ?? []).reduce((c, d) => ({ ...c, [d.status]: (c[d.status] ?? 0) + 1 }), {} as Record<string, number>);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Test drives</h1>
          <p className="text-sm text-slate-500">
            {counts.scheduled ?? 0} booked · {counts.out ?? 0} out now · {counts.completed ?? 0} done
            {counts.no_show ? ` · ${counts.no_show} no-show` : ""}. Click a free slot to book, a drive to start or close it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={outletId} onChange={(e) => setOutletId(e.target.value)} className={inputCls}>
            <option value="">All branches</option>
            {(outlets.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name.replace(/^Rajesh Toyota\s*-\s*/i, "")}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => setDate(shift(date, -1))} className="rounded-md border border-slate-300 px-2 py-1 text-sm" aria-label="Previous day">
            ‹
          </button>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          <button type="button" onClick={() => setDate(shift(date, 1))} className="rounded-md border border-slate-300 px-2 py-1 text-sm" aria-label="Next day">
            ›
          </button>
          {!isToday && (
            <button type="button" onClick={() => setDate(todayIst())} className="text-xs underline">
              Today
            </button>
          )}
        </div>
      </div>

      {enquiry.data && (
        <p className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
          Booking for <strong>{enquiry.data.customer.name}</strong> ({enquiry.data.enquiry.model ?? "any model"}) — pick a free slot.
          <Link to={`/enquiries/${enquiry.data.enquiry.id}`} className="text-xs underline">
            Back to enquiry
          </Link>
          <button type="button" onClick={() => setParams({})} className="ml-auto text-xs underline">
            Not for this customer
          </button>
        </p>
      )}
      {drives.error && <ErrorBox message={drives.error} />}

      <div className="grid gap-4 xl:grid-cols-[1fr_20rem]">
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          {cars.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-slate-400">{fleet.loading ? "Loading…" : "No demo cars at this branch."}</p>
          ) : (
            <div className="flex min-w-max">
              {/* time axis */}
              <div className="sticky left-0 z-10 w-14 shrink-0 border-r border-slate-200 bg-white">
                <div className="h-12 border-b border-slate-200" />
                {Array.from({ length: SLOTS }, (_, i) => (
                  <div key={i} style={{ height: ROW }} className="pr-1 text-right text-[10px] text-slate-400">
                    {i % 2 === 0 ? slotTime(date, i).toLocaleTimeString("en-IN", { hour: "numeric" }) : ""}
                  </div>
                ))}
              </div>
              {cars.map((c) => (
                <div key={c.id} className="w-40 shrink-0 border-r border-slate-100">
                  <div className={`h-12 border-b border-slate-200 px-2 py-1 ${c.status !== "active" ? "bg-slate-100" : ""}`}>
                    <p className="truncate font-mono text-xs font-semibold text-slate-800">{c.reg_no}</p>
                    <p className="truncate text-[11px] text-slate-500">{c.status === "active" ? carName(c) : "in maintenance"}</p>
                  </div>
                  <div className="relative" style={{ height: SLOTS * ROW }}>
                    {Array.from({ length: SLOTS }, (_, i) => {
                      const at = slotTime(date, i);
                      const past = at.getTime() + 30 * 60_000 < Date.now();
                      const free = canBook && c.status === "active" && !past && !busySlot(c.id, at);
                      return (
                        <button
                          key={i}
                          type="button"
                          disabled={!free}
                          onClick={() => setPanel({ mode: "book", carId: c.id, at })}
                          style={{ height: ROW }}
                          className={`block w-full border-b ${i % 2 ? "border-slate-100" : "border-slate-50"} ${free ? "hover:bg-sky-50" : past || c.status !== "active" ? "bg-slate-50/70" : ""} ${panel?.mode === "book" && panel.carId === c.id && panel.at.getTime() === at.getTime() ? "bg-sky-100" : ""}`}
                          aria-label={free ? `Book ${c.reg_no} at ${at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : undefined}
                        />
                      );
                    })}
                    {(byCar.get(c.id) ?? []).map((d) => {
                      const s = new Date(d.scheduled_at);
                      const top = ((minsOfDay(s) - START * 60) / 30) * ROW;
                      const h = Math.max(ROW, (d.duration_min / 30) * ROW) - 2;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setPanel({ mode: "drive", id: d.id })}
                          style={{ top: Math.max(0, top) + 1, height: h }}
                          className={`absolute inset-x-1 overflow-hidden rounded border-l-4 px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm ${STATUS[d.status].cls} ${selected?.id === d.id ? "ring-2 ring-slate-900" : ""}`}
                        >
                          <span className="font-semibold">{s.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span> {d.customer_name}
                          <span className="block truncate opacity-75">{d.consultant}</span>
                        </button>
                      );
                    })}
                    {isToday && nowTop > 0 && nowTop < SLOTS * ROW && <div className="pointer-events-none absolute inset-x-0 border-t-2 border-red-500" style={{ top: nowTop }} />}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="xl:sticky xl:top-20 xl:self-start">
          {panel?.mode === "book" ? (
            <BookPanel
              key={`${panel.carId}${panel.at.getTime()}`}
              cars={cars.filter((c) => c.status === "active")}
              carId={panel.carId}
              at={panel.at}
              enquiry={enquiry.data ?? null}
              onClose={() => setPanel(null)}
              onBooked={() => {
                setPanel(null);
                if (enquiryId) setParams({});
              }}
            />
          ) : selected ? (
            <DrivePanel key={selected.id} d={selected} car={cars.find((c) => c.id === selected.vehicle_id)} onClose={() => setPanel(null)} />
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
              <p className="font-medium text-slate-700">How it works</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
                <li>Click a free half-hour on a car to book it.</li>
                <li>When the customer arrives, click the drive: note the driving licence number and the odometer, then Start.</li>
                <li>When the car is back, enter the odometer and the customer's feedback. The enquiry is marked "test drive done".</li>
              </ul>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                {Object.entries(STATUS).map(([k, v]) => (
                  <span key={k} className={`rounded border-l-4 px-1.5 py-0.5 ${v.cls}`}>
                    {v.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {isBackOffice && <Fleet cars={fleet.data ?? []} q={fleet} />}
    </div>
  );
}

function shift(d: string, n: number) {
  const x = new Date(`${d}T00:00:00`);
  x.setDate(x.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

const field = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const lbl = "block text-[11px] font-medium uppercase tracking-wide text-slate-500";

function BookPanel({ cars, carId, at, enquiry, onClose, onBooked }: { cars: Car[]; carId: string; at: Date; enquiry: EnquiryInfo | null; onClose: () => void; onBooked: () => void }) {
  const [car, setCar] = useState(carId);
  const [when, setWhen] = useState(localInput(at));
  const [mins, setMins] = useState(30);
  const [where, setWhere] = useState("showroom");
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        rpc("schedule_test_drive", {
          p_vehicle_id: car,
          p_scheduled_at: new Date(when).toISOString(),
          p_enquiry_id: enquiry?.enquiry.id ?? null,
          p_customer_name: enquiry ? null : name.trim(),
          p_mobile: enquiry ? null : mobile.trim() || null,
          p_duration_min: mins,
          p_location: where,
        })
          .then(onBooked)
          .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
          .finally(() => setBusy(false));
      }}
      className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
    >
      <div className="flex items-center justify-between">
        <p className="font-semibold text-slate-900">Book a test drive</p>
        <button type="button" onClick={onClose} className="text-xs text-slate-500 underline">
          Close
        </button>
      </div>
      <label className="block">
        <span className={lbl}>Car</span>
        <select value={car} onChange={(e) => setCar(e.target.value)} className={field}>
          {cars.map((c) => (
            <option key={c.id} value={c.id}>
              {c.reg_no} · {carName(c)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-[1fr_5rem] gap-2">
        <label className="block">
          <span className={lbl}>When</span>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={field} />
        </label>
        <label className="block">
          <span className={lbl}>Minutes</span>
          <select value={mins} onChange={(e) => setMins(Number(e.target.value))} className={field}>
            {[30, 45, 60, 90].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex gap-1.5">
        {[
          ["showroom", "From showroom"],
          ["home", "At home"],
        ].map(([id, n]) => (
          <button key={id} type="button" onClick={() => setWhere(id)} className={`rounded-full border px-3 py-0.5 text-xs ${where === id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700"}`}>
            {n}
          </button>
        ))}
      </div>
      {enquiry ? (
        <p className="rounded-md bg-violet-50 px-3 py-2 text-sm text-violet-900">
          {enquiry.customer.name} · {enquiry.customer.mobile}
        </p>
      ) : (
        <>
          <label className="block">
            <span className={lbl}>Customer name *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className={field} />
          </label>
          <label className="block">
            <span className={lbl}>Mobile</span>
            <input inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} className={field} />
          </label>
          <p className="text-[11px] text-slate-500">Booking for an enquiry? Use "Book test drive" on the enquiry page so the drive is linked to it.</p>
        </>
      )}
      {error && <p className="text-xs text-red-700">{error}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-md bg-slate-900 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40">
        {busy ? "Booking…" : "Book"}
      </button>
    </form>
  );
}

function DrivePanel({ d, car, onClose }: { d: Drive; car?: Car; onClose: () => void }) {
  const [dl, setDl] = useState("");
  const [dlSeen, setDlSeen] = useState(false);
  const [km, setKm] = useState(String(d.status === "out" ? "" : (car?.odometer_km ?? "")));
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState("");
  const s = new Date(d.scheduled_at);
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm">
      <div className="flex items-start justify-between">
        <div>
          <p className="font-semibold text-slate-900">{d.customer_name}</p>
          <p className="text-xs text-slate-500">
            {d.reg_no} · {s.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} · {d.duration_min} min · {d.location === "home" ? "at home" : "from showroom"}
          </p>
          <p className="text-xs text-slate-500">
            {d.consultant}
            {d.mobile && (
              <>
                {" · "}
                <a href={`tel:${d.mobile}`} className="underline">
                  {d.mobile}
                </a>
              </>
            )}
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-xs text-slate-500 underline">
          Close
        </button>
      </div>
      <Chip tone={d.status === "out" ? "blue" : d.status === "completed" ? "emerald" : d.status === "scheduled" ? "amber" : "slate"}>{STATUS[d.status].name}</Chip>
      {d.enquiry_id && (
        <Link to={`/enquiries/${d.enquiry_id}`} className="ml-2 text-xs underline">
          Open enquiry
        </Link>
      )}

      {d.status === "scheduled" && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Start the drive</p>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={dlSeen} onChange={(e) => setDlSeen(e.target.checked)} className="h-4 w-4" />
            I have seen the original driving licence and it is valid
          </label>
          <input value={dl} onChange={(e) => setDl(e.target.value.toUpperCase())} placeholder="Licence number (e.g. RJ14 20190012345)" className={field} />
          <input type="number" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} placeholder="Odometer now (km)" className={field} />
          <RunButton label="Start drive" disabled={!dlSeen || !dl.trim() || !km} run={() => rpc("start_test_drive", { p_id: d.id, p_dl_number: dl.trim(), p_start_km: Number(km) })} />
          <div className="flex gap-1.5">
            <RunButton tone="light" label="No show" confirm="Mark as no show?" run={() => rpc("cancel_test_drive", { p_id: d.id, p_status: "no_show" })} />
            <RunButton tone="danger" label="Cancel" confirm="Cancel this test drive?" run={() => rpc("cancel_test_drive", { p_id: d.id, p_status: "cancelled" })} />
          </div>
        </div>
      )}

      {d.status === "out" && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Car is back</p>
          <p className="text-xs text-slate-500">Started at {d.start_km?.toLocaleString("en-IN")} km</p>
          <input type="number" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} placeholder="Odometer now (km)" className={field} />
          <div className="flex gap-1" role="radiogroup" aria-label="Customer rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n} stars`} className={`text-2xl leading-none ${n <= rating ? "text-amber-500" : "text-slate-300"}`}>
                ★
              </button>
            ))}
          </div>
          <textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="What did the customer say?" className={field} />
          <RunButton label="Close drive" disabled={!km} run={() => rpc("end_test_drive", { p_id: d.id, p_end_km: Number(km), p_rating: rating || null, p_feedback: feedback.trim() || null })} />
        </div>
      )}

      {d.status === "completed" && (
        <p className="text-xs text-slate-600">
          {(d.end_km ?? 0) - (d.start_km ?? 0)} km{d.rating ? ` · ${"★".repeat(d.rating)}` : ""}
          {d.feedback && <span className="block">“{d.feedback}”</span>}
        </p>
      )}
    </div>
  );
}

// The demo fleet, for the branch back office.
function Fleet({ cars, q }: { cars: Car[]; q: { data: Car[] | null; error: string | null; loading: boolean } }) {
  const models = useModels();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-6">
      <button type="button" onClick={() => setOpen(!open)} className="text-sm font-medium text-slate-700 underline">
        {open ? "Hide" : "Manage"} demo fleet ({cars.length} cars)
      </button>
      {open && (
        <Card>
          <Loaded q={q}>
            {(list) => (
              <Table head={["Registration", "Car", "Odometer", "Status", ""]}>
                {list.length === 0 ? (
                  <EmptyRow cols={5} text="No demo cars yet." />
                ) : (
                  list.map((c) => (
                    <tr key={c.id}>
                      <Td>
                        <span className="font-mono">{c.reg_no}</span>
                      </Td>
                      <Td>{carName(c)}</Td>
                      <Td right>{c.odometer_km?.toLocaleString("en-IN") ?? "—"} km</Td>
                      <Td>
                        <Chip tone={c.status === "active" ? "emerald" : "amber"}>{c.status}</Chip>
                      </Td>
                      <Td>
                        <RunButton
                          tone="light"
                          label={c.status === "active" ? "Send for maintenance" : "Back in service"}
                          run={() => rpc("save_test_drive_vehicle", { p_id: c.id, p: { status: c.status === "active" ? "maintenance" : "active" } })}
                        />
                      </Td>
                    </tr>
                  ))
                )}
              </Table>
            )}
          </Loaded>
          <div className="border-t border-slate-100 px-3 py-2">
            <ActionForm
              label="Add demo car"
              hidden={{}}
              fields={[
                { name: "reg_no", placeholder: "Registration no.", required: true, width: "w-36" },
                { name: "vin", placeholder: "VIN", width: "w-44" },
                { name: "model_id", placeholder: "Model", options: models.data ?? [], required: true, width: "w-40" },
                { name: "odometer_km", placeholder: "Odometer", type: "number", width: "w-24" },
              ]}
              action={async (fd) => {
                const p = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
                await rpc("save_test_drive_vehicle", { p_id: null, p });
              }}
            />
          </div>
        </Card>
      )}
    </div>
  );
}

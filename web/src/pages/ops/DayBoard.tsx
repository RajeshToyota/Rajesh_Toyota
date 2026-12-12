import { useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { useCurrentEmployee } from "@/lib/auth";
import { ErrorBox, Loaded, Select, Stat, fmtDate, rpc, rpcRows, todayIst } from "@/ui";
import { STAGE } from "./Flow";
import { Ring } from "./readiness";

// The delivery day board (docs/ui-briefs/10): bays across, times down, one card per car with its
// readiness ring, RM and WhatsApp status. Drag a card to another slot to move it, or drag a car in
// from "To schedule". book_delivery_bay() checks the hours, the slot and each bay's limit.

type Cell = {
  slot_time: string;
  bay_no: number;
  bay: string;
  slot_id: string | null;
  booking_id: string | null;
  customer_name: string | null;
  customer_mobile: string | null;
  car: string | null;
  consultant: string | null;
  rm: string | null;
  open_stages: number | null;
  pdi_stage: string | null;
  gate_pass_no: string | null;
  delivered: boolean | null;
  last_wa_sent: string | null;
  wa_slot_changed: boolean | null;
  ready_done: number | null;
  ready_total: number | null;
};
type Unscheduled = { booking_id: string; customer_name: string; car: string; consultant: string | null; likely_delivery_date: string | null; open_stages: number };

const addDays = (d: string, n: number) => new Date(new Date(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);

export default function DayBoard() {
  const me = useCurrentEmployee();
  const outlets = useQuery(async () => must(await supabase.from("outlets").select("id, name").eq("is_active", true).order("sort_order").order("name")) as { id: string; name: string }[], []);
  const [outlet, setOutlet] = useState("");
  const [date, setDate] = useState(todayIst());
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const canBook = useRightGate("delivery_scheduler", "create");
  const oid = outlet || me?.outletId || outlets.data?.[0]?.id || "";
  const q = useQuery(() => (oid ? rpcRows<Cell>("delivery_day_cards", { p_outlet_id: oid, p_date: date }) : Promise.resolve([] as Cell[])), [oid, date]);
  const todo = useQuery(() => (oid ? rpcRows<Unscheduled>("delivery_unscheduled", { p_outlet_id: oid }) : Promise.resolve([] as Unscheduled[])), [oid]);
  const counts = useQuery(() => rpcRows<{ ftd: number; mtd: number; ltd: number }>("delivered_counts", { p_outlet_id: oid || null }), [oid]);

  const cells = q.data ?? [];
  const times = [...new Set(cells.map((c) => c.slot_time))];
  const bays = [...new Map(cells.map((c) => [c.bay_no, c.bay])).entries()];
  const cars = cells.filter((c) => c.booking_id);
  const ready = cars.filter((c) => !c.delivered && c.ready_total && c.ready_done! >= c.ready_total).length;

  const drop = async (e: DragEvent, time: string, bay: number) => {
    e.preventDefault();
    setOver(null);
    const bookingId = e.dataTransfer.getData("text/booking");
    if (!bookingId || !canBook) return;
    const from = e.dataTransfer.getData("text/from");
    if (from === `${time}|${bay}`) return;
    setError(null);
    try {
      await rpc("book_delivery_bay", { p_booking_id: bookingId, p_date: date, p_time: time, p_bay_no: bay, p_note: null }, { refresh: false });
      q.reload();
      todo.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Delivery Day</h1>
          <p className="text-sm text-slate-500">{canBook ? "Drag a car to a bay and time to book or move its handover." : "The day's handovers by bay."}</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={oid} onChange={setOutlet} options={outlets.data ?? []} />
          <button type="button" onClick={() => setDate(addDays(date, -1))} className="rounded-md border border-slate-300 px-2 py-1 text-sm" aria-label="Previous day">
            ‹
          </button>
          <input type="date" className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={date} onChange={(e) => setDate(e.target.value)} />
          <button type="button" onClick={() => setDate(addDays(date, 1))} className="rounded-md border border-slate-300 px-2 py-1 text-sm" aria-label="Next day">
            ›
          </button>
          {date !== todayIst() && (
            <button type="button" onClick={() => setDate(todayIst())} className="text-sm text-sky-700 underline">
              Today
            </button>
          )}
        </div>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label={`Handovers ${date === todayIst() ? "today" : fmtDate(date)}`} value={cars.length} note={`${ready} ready now`} />
        <Stat label="Delivered today" value={counts.data?.[0]?.ftd ?? "—"} />
        <Stat label="This month" value={counts.data?.[0]?.mtd ?? "—"} />
        <Stat label="To schedule" value={todo.data?.length ?? "—"} tone={todo.data?.length ? "amber" : undefined} />
      </div>
      {error && <ErrorBox message={error} />}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {canBook && (
          <aside className="lg:w-64 lg:shrink-0">
            <div className="rounded-md border border-slate-200 bg-white">
              <h2 className="border-b border-slate-100 px-3 py-2 text-sm font-semibold text-slate-900">To schedule</h2>
              <Loaded q={todo}>
                {(rows) =>
                  rows.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-slate-400">Every billed car has a slot.</p>
                  ) : (
                    <ul className="space-y-2 p-2">
                      {rows.map((u) => (
                        <li
                          key={u.booking_id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/booking", u.booking_id);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          className="cursor-grab rounded border border-dashed border-slate-300 bg-slate-50 px-2 py-1.5 text-xs active:cursor-grabbing"
                        >
                          <p className="font-medium text-slate-900">{u.customer_name}</p>
                          <p className="text-slate-500">{u.car}</p>
                          <p className="text-slate-400">
                            {u.likely_delivery_date ? `Promised ${fmtDate(u.likely_delivery_date)}` : "No date promised"}
                            {u.open_stages > 0 && ` · ${u.open_stages} stages open`}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )
                }
              </Loaded>
            </div>
          </aside>
        )}
        <div className="min-w-0 flex-1 overflow-x-auto rounded-md border border-slate-200 bg-white">
          <Loaded q={q}>
            {() =>
              cells.length === 0 ? (
                <p className="px-3 py-10 text-center text-sm text-slate-400">Set the branch's hours and delivery bays first.</p>
              ) : (
                <table className="w-full table-fixed text-sm" style={{ minWidth: 64 + bays.length * 210 }}>
                  <colgroup>
                    <col className="w-16" />
                    {bays.map(([no]) => (
                      <col key={no} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="w-16 px-2 py-2 text-left text-xs font-medium text-slate-500">Time</th>
                      {bays.map(([no, name]) => (
                        <th key={no} className="px-2 py-2 text-left text-xs font-medium text-slate-500">
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {times.map((t) => (
                      <tr key={t} className="border-t border-slate-100 align-top">
                        <td className="px-2 py-2 text-xs font-medium text-slate-500">{t}</td>
                        {bays.map(([no]) => {
                          const key = `${t}|${no}`;
                          const here = cells.filter((c) => c.slot_time === t && c.bay_no === no && c.booking_id);
                          return (
                            <td
                              key={no}
                              onDragOver={(e) => {
                                if (!canBook) return;
                                e.preventDefault();
                                setOver(key);
                              }}
                              onDragLeave={() => setOver((o) => (o === key ? null : o))}
                              onDrop={(e) => drop(e, t, no)}
                              className={`h-16 px-1.5 py-1.5 ${over === key ? "bg-sky-50 outline-2 -outline-offset-2 outline-sky-400 outline-dashed" : ""}`}
                            >
                              {here.map((c) => (
                                <CarCard key={c.slot_id} c={c} date={date} draggable={canBook && !c.delivered} onSent={q.reload} />
                              ))}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            }
          </Loaded>
        </div>
      </div>
    </div>
  );
}

function CarCard({ c, date, draggable, onSent }: { c: Cell; date: string; draggable: boolean; onSent: () => void }) {
  const text = `Dear ${c.customer_name}, your ${c.car} will be handed over on ${fmtDate(date)} at ${c.slot_time} at Rajesh Toyota. Please carry your ID.`;
  const wa = c.wa_slot_changed ? { tone: "bg-red-50 text-red-700", label: "Slot changed, resend" } : c.last_wa_sent ? { tone: "bg-emerald-50 text-emerald-700", label: `Told ${new Date(c.last_wa_sent).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` } : { tone: "bg-amber-50 text-amber-800", label: "Not told yet" };
  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/booking", c.booking_id!);
        e.dataTransfer.setData("text/from", `${c.slot_time}|${c.bay_no}`);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={`mb-1.5 rounded-md border px-2 py-1.5 text-xs shadow-sm ${c.delivered ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <div className="flex items-start gap-2">
        {c.delivered ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">✓</span>
        ) : (
          <Ring done={c.ready_done ?? 0} total={c.ready_total ?? 0} size={36} />
        )}
        <div className="min-w-0 flex-1">
          <Link to={`/bookings/${c.booking_id}?tab=delivery`} className="block truncate font-medium text-slate-900 hover:underline">
            {c.customer_name}
          </Link>
          <p className="truncate text-slate-500">{c.car}</p>
          <p className="truncate text-slate-400">{c.rm ? `RM ${c.rm}` : c.consultant ? `SC ${c.consultant}` : "No RM"}</p>
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {c.pdi_stage && c.pdi_stage !== "ready" && !c.delivered && <span className="rounded bg-slate-100 px-1.5 text-slate-600">{STAGE[c.pdi_stage]?.label ?? c.pdi_stage}</span>}
        {c.delivered ? (
          <span className="rounded bg-emerald-100 px-1.5 text-emerald-800">Delivered</span>
        ) : (
          <>
            <span className={`rounded px-1.5 ${wa.tone}`}>{wa.label}</span>
            {c.customer_mobile && (
              <a
                className="font-medium text-emerald-700 hover:underline"
                target="_blank"
                rel="noreferrer"
                href={`https://wa.me/91${c.customer_mobile.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(text)}`}
                onClick={() => {
                  supabase.from("whatsapp_send_log").insert({ context: "delivery", booking_id: c.booking_id, mobile: c.customer_mobile, slot_ref: `${date} ${c.slot_time}` }).then(onSent);
                }}
              >
                {c.last_wa_sent ? "Resend" : "WhatsApp"}
              </a>
            )}
          </>
        )}
      </div>
    </div>
  );
}

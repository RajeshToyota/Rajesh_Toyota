import { Link } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { Loaded, rpc } from "@/ui";

// One car's road to handover (docs/ui-briefs/10): everything that must be true, grouped as the
// people who do it see it, from delivery_readiness(). Used on the booking, the handover and the board.

export type ReadyItem = { key: string; group: string; label: string; done: boolean; detail?: string | null; optional?: boolean };
export type Readiness = {
  booking_id: string;
  customer_name: string;
  status: string;
  vin: string | null;
  slot: { date: string; time: string; bay_no: number } | null;
  items: ReadyItem[];
  done: number;
  total: number;
  blockers: string[];
  delivery: {
    handover_photo_path: string | null;
    customer_signature_path: string | null;
    delivered_at: string | null;
    override_reason: string | null;
    outstanding_at_delivery: number | null;
  } | null;
  can_handover: boolean;
  can_override: boolean;
};

export const useReadiness = (bookingId: string | undefined) =>
  useQuery(() => (bookingId ? rpc<Readiness>("delivery_readiness", { p_booking_id: bookingId }, { refresh: false }) : Promise.resolve(null)), [bookingId]);

// A small progress ring: green when complete, amber while items are open.
export function Ring({ done, total, size = 40 }: { done: number; total: number; size?: number }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const frac = total ? Math.min(done / total, 1) : 0;
  const full = total > 0 && done >= total;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0" aria-label={`${done} of ${total} ready`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={4} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={full ? "#059669" : "#d97706"}
        strokeWidth={4}
        strokeDasharray={`${c * frac} ${c}`}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.28} fontWeight={600} fill={full ? "#047857" : "#334155"}>
        {full ? "✓" : `${done}/${total}`}
      </text>
    </svg>
  );
}

const GROUPS = ["Paperwork", "Car", "Handover"] as const;
const GROUP_NOTE: Record<string, string> = { Paperwork: "Back office", Car: "PDI team and yard", Handover: "RM with the customer" };

export function ReadinessList({ r }: { r: Readiness }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {GROUPS.map((g) => {
        const items = r.items.filter((i) => i.group === g);
        return (
          <div key={g}>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</p>
            <p className="mb-1 text-[11px] text-slate-400">{GROUP_NOTE[g]}</p>
            <ul className="space-y-1">
              {items.map((i) => (
                <li key={i.key} className="flex items-start gap-2 text-sm">
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${
                      i.done ? "bg-emerald-600 text-white" : i.optional ? "border border-dashed border-slate-300" : "border border-slate-400"
                    }`}
                  >
                    {i.done ? "✓" : ""}
                  </span>
                  <span className={i.done ? "text-slate-900" : i.optional ? "text-slate-400" : "text-slate-600"}>
                    {i.label}
                    {i.detail && <span className={`block text-xs ${i.done ? "text-slate-500" : "text-amber-700"}`}>{i.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

// The card: ring, slot and what still blocks the handover, then the full list.
export function ReadinessCard({ bookingId, action }: { bookingId: string; action?: boolean }) {
  const q = useReadiness(bookingId);
  return (
    <section className="rounded-md border border-slate-200 bg-white">
      <Loaded q={q}>
        {(r) =>
          r && (
            <>
              <header className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                <Ring done={r.done} total={r.total} size={48} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {r.status === "delivered" ? "Handed over" : r.blockers.length === 0 ? "Ready to hand over" : `${r.blockers.length} thing${r.blockers.length === 1 ? "" : "s"} before handover`}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {r.status === "delivered" && r.delivery?.delivered_at
                      ? new Date(r.delivery.delivered_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
                      : r.slot
                        ? `Handover ${new Date(r.slot.date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })} · ${r.slot.time} · Bay ${r.slot.bay_no}`
                        : "No handover slot booked yet"}
                  </p>
                </div>
                {action && r.can_handover && r.status !== "delivered" && (
                  <Link to={`/handover/${r.booking_id}`} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
                    Open handover
                  </Link>
                )}
              </header>
              {r.delivery?.override_reason && (
                <p className="border-b border-slate-100 bg-amber-50 px-4 py-2 text-xs text-amber-900">
                  Delivered with ₹{Math.round(Number(r.delivery.outstanding_at_delivery ?? 0)).toLocaleString("en-IN")} outstanding: {r.delivery.override_reason}
                </p>
              )}
              <div className="px-4 py-3">
                <ReadinessList r={r} />
              </div>
            </>
          )
        }
      </Loaded>
    </section>
  );
}

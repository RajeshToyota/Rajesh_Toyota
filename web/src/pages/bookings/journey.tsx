import { useEffect, useRef } from "react";

// The booking journey (docs/ui-briefs/06): Booked → Docs → Finance → Car allotted → Billed → Accounts →
// Insurance → RTO → Accessories → PDI → Slot → Gate pass → Delivered. booking_journey() in the database
// works out each step; this draws it.

export type Step = {
  seq: number;
  step: string;
  label: string;
  status: "done" | "pending" | "todo" | "na";
  detail: string | null;
  waiting_on: string | null;
  done_at: string | null;
  since: string | null;
  sla_days: number;
  is_current: boolean;
  overdue: boolean;
};

// Whole days since a time (0 = today).
export const daysSince = (iso: string | null | undefined) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : 0);
export const daysLabel = (d: number) => (d === 0 ? "today" : d === 1 ? "1 day" : `${d} days`);

// Board columns: the steps grouped so a board fits on a screen.
export const BOARD_COLUMNS = [
  { id: "docs", label: "Docs", steps: ["docs"], note: "Docket and documents" },
  { id: "finance", label: "Finance", steps: ["finance"], note: "Loan to DO" },
  { id: "car", label: "Car", steps: ["car"], note: "Waiting for a car" },
  { id: "billing", label: "Billing", steps: ["billed"], note: "Send for billing, invoice" },
  { id: "desks", label: "Desks", steps: ["accounts", "insurance", "rto", "accessories", "scheme", "scrap"], note: "Accounts, insurance, RTO, accessories" },
  { id: "pdi", label: "PDI", steps: ["pdi"], note: "Inspection, wash, bay" },
  { id: "handover", label: "Handover", steps: ["slot", "gate_pass", "delivered"], note: "Slot, gate pass, delivery" },
] as const;
export const columnOf = (step: string | null) => BOARD_COLUMNS.find((c) => (c.steps as readonly string[]).includes(step ?? ""))?.id ?? "docs";

function Dot({ s }: { s: Step }) {
  const base = "relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold";
  if (s.status === "done") return <span className={`${base} bg-emerald-600 text-white`}>✓</span>;
  if (s.status === "na") return <span className={`${base} border-2 border-dashed border-slate-300 bg-white text-slate-400`}>–</span>;
  if (s.is_current)
    return (
      <span className={`${base} ${s.overdue ? "bg-red-600 ring-red-200" : "bg-amber-500 ring-amber-200"} text-white ring-4`}>
        {s.overdue ? "!" : "●"}
      </span>
    );
  if (s.status === "pending") return <span className={`${base} border-2 border-amber-400 bg-amber-50 text-amber-600`}>●</span>;
  return <span className={`${base} border-2 border-slate-200 bg-white text-slate-300`}>○</span>;
}

// "Innova Hycross" + "Innova Hycross ZX(O)" reads "Innova Hycross ZX(O)".
export const carName = (model: string | null, variant: string | null) =>
  variant && model && variant.toLowerCase().startsWith(model.toLowerCase()) ? variant : [model, variant].filter(Boolean).join(" ");

// A horizontal stepper. Scrolls sideways on a phone, starting at the current step; each step says
// done / waiting on whom / not needed.
export function JourneyStepper({ steps }: { steps: Step[] }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const ol = ref.current;
    const cur = ol?.querySelector<HTMLElement>("[data-current]");
    if (ol && cur && ol.scrollWidth > ol.clientWidth) ol.scrollLeft = cur.offsetLeft - ol.clientWidth / 2 + cur.clientWidth / 2;
  }, [steps]);
  return (
    <ol ref={ref} className="-mx-1 flex overflow-x-auto pb-1">
      {steps.map((s, i) => {
        const days = s.is_current ? daysSince(s.since) : 0;
        return (
          <li key={s.step} data-current={s.is_current ? "" : undefined} className="relative flex min-w-[4.75rem] flex-1 flex-col items-center px-1 text-center" title={s.detail ?? ""}>
            {i > 0 && (
              <span className={`absolute right-1/2 top-3.5 h-0.5 w-full ${s.status === "done" || s.status === "na" ? "bg-emerald-300" : "bg-slate-200"}`} aria-hidden />
            )}
            <Dot s={s} />
            <span className={`mt-1 text-xs font-medium leading-tight ${s.is_current ? "text-slate-900" : s.status === "todo" ? "text-slate-400" : "text-slate-700"}`}>
              {s.label}
            </span>
            <span className={`text-[11px] leading-tight ${s.overdue ? "font-medium text-red-700" : "text-slate-500"}`}>
              {s.status === "done"
                ? s.done_at
                  ? new Date(s.done_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
                  : "Done"
                : s.status === "na"
                  ? "Not needed"
                  : s.is_current
                    ? `${s.waiting_on ?? ""}${s.waiting_on ? " · " : ""}${daysLabel(days)}`
                    : s.status === "pending"
                      ? s.waiting_on
                      : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

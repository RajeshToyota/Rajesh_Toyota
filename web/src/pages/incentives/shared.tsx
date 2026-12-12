import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { inputCls, monthIst } from "@/ui";

export const KINDS: Record<string, string> = {
  ca_retail: "CA retail",
  tl_team: "Team Leader",
  gm_sm: "GM / SM",
  prefinance: "Pre-finance",
};
export const HELD: Record<string, string> = { tkm_settlement: "TKM settlement", bank_payment: "Bank payment" };
export const firstOfMonth = (ym: string) => `${ym}-01`;
export const monthLabel = (d: string) => new Date(d).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

// The month a Pay & incentives tab works on, kept in ?month= so a link or a reload opens the same month.
export function useMonthParam() {
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "") ? params.get("month")! : monthIst();
  const setMonth = (m: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (m) n.set("month", m);
        return n;
      },
      { replace: true },
    );
  return [month, setMonth] as const;
}

// The bar at the top of a tab: what it is for, the month (when it has one) and its actions.
export function TabBar({ note, month, onMonth, children }: { note?: ReactNode; month?: string; onMonth?: (m: string) => void; children?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      {month != null && onMonth && <input type="month" aria-label="Month" value={month} onChange={(e) => onMonth(e.target.value)} className={inputCls} />}
      {note && <p className="min-w-0 flex-1 text-sm text-slate-500">{note}</p>}
      {children && <div className="ml-auto flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

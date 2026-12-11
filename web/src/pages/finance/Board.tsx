import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { Chip, Loaded, Select, inr, rpcRows } from "@/ui";
import { OutletPicker } from "@/pages/ops/shared";
import { carName } from "@/pages/bookings/journey";
import { FINANCE_COLUMNS, ageClass, daysText } from "./shared";

// The finance board (docs/ui-briefs/08): every loan case as a card in the column of its stage,
// coloured by how long it has been there against that stage's target, with what it needs next.

export type BoardRow = {
  case_id: string;
  booking_id: string;
  customer_name: string;
  customer_mobile: string | null;
  model: string | null;
  variant: string | null;
  color: string | null;
  outlet_id: string;
  outlet: string | null;
  financier_id: string;
  financier: string;
  executive_id: string | null;
  executive: string | null;
  consultant: string | null;
  finance_type: string;
  applicant_type: string;
  status: string;
  loan_amount: number | null;
  do_amount: number | null;
  emi: number | null;
  since: string;
  days_in_stage: number;
  target_days: number | null;
  overdue: boolean;
  missing: string[];
  next_status: string | null;
  next_gate: string | null;
  is_final: boolean;
  verified: boolean;
  other_banks: number;
};

export default function FinanceBoard() {
  const [outlet, setOutlet] = useState("");
  const [bank, setBank] = useState("");
  const [exec, setExec] = useState("");
  const [closed, setClosed] = useState(false);
  const banks = useQuery(async () => must(await supabase.from("financiers").select("id, name").eq("is_active", true).order("name")) as { id: string; name: string }[], []);
  const q = useQuery(
    () => rpcRows<BoardRow>("finance_board", { p_outlet_id: outlet || null, p_financier_id: bank || null, p_executive_id: exec || null, p_closed_days: 30 }),
    [outlet, bank, exec],
  );
  const execs = useMemo(
    () => [...new Map((q.data ?? []).filter((r) => r.executive_id).map((r) => [r.executive_id!, r.executive!])).entries()].map(([id, name]) => ({ id, name })),
    [q.data],
  );
  const columns = closed ? FINANCE_COLUMNS.filter((c) => c.closed) : FINANCE_COLUMNS.filter((c) => !c.closed);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-500">
          One card per bank case. Red means it has sat at its stage past the target; each card says what the next step needs. A DO wins the customer a car in the pool.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <OutletPicker value={outlet} onChange={setOutlet} />
          <Select value={bank} onChange={setBank} options={banks.data ?? []} placeholder="All banks" />
          <Select value={exec} onChange={setExec} options={execs} placeholder="All executives" />
          <label className="flex items-center gap-1 text-sm text-slate-600">
            <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
            Disbursed &amp; rejected (30 days)
          </label>
          <Link to="/finance/emi" className="text-sm text-sky-700 hover:underline">
            EMI calculator
          </Link>
        </div>
      </div>
      <Loaded q={q}>
        {(rows) => (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {columns.map((col) => {
              const cards = rows.filter((r) => r.status === col.id);
              const late = cards.filter((r) => r.overdue).length;
              return (
                <section key={col.id} className="flex w-72 shrink-0 flex-col rounded-lg bg-slate-100">
                  <h2 className="flex items-center justify-between px-3 py-2 text-sm font-semibold text-slate-800">
                    <span>
                      {col.label} <span className="font-normal text-slate-500">{cards.length}</span>
                    </span>
                    {late > 0 && <span className="text-xs font-medium text-red-700">{late} late</span>}
                  </h2>
                  {col.target && <p className="-mt-1 px-3 pb-2 text-[11px] text-slate-500">Target {col.target}</p>}
                  <ul className="flex flex-col gap-2 px-2 pb-2">
                    {cards.length === 0 && <li className="px-2 py-4 text-center text-xs text-slate-400">None</li>}
                    {cards.map((r) => (
                      <CaseCard key={r.case_id} r={r} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </Loaded>
    </div>
  );
}

function CaseCard({ r }: { r: BoardRow }) {
  const missing = r.missing.length;
  const needs =
    r.status === "docs_pending" && missing
      ? `${missing} document${missing === 1 ? "" : "s"} missing`
      : r.next_gate
        ? r.next_gate.replace(/ first$/, "").replace(/^Enter /, "Needs ")
        : null;
  return (
    <li>
      <Link to={`/finance/${r.case_id}`} className={`block rounded-md border-l-4 bg-white px-3 py-2 shadow-sm hover:shadow ${ageClass(r)}`}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-sm font-medium text-slate-900">{r.customer_name}</span>
          <span className={`shrink-0 text-xs ${r.overdue ? "font-semibold text-red-700" : "text-slate-500"}`}>{daysText(r.days_in_stage)}</span>
        </div>
        <p className="truncate text-xs text-slate-500">
          {carName(r.model, r.variant)}
          {r.color ? ` · ${r.color}` : ""}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-1 text-xs">
          <span className="font-medium text-slate-800">
            {r.is_final ? "★ " : ""}
            {r.financier}
          </span>
          {r.loan_amount ? <span className="text-slate-600">· {inr(r.loan_amount)}</span> : null}
          {r.finance_type === "own" && <Chip>own finance</Chip>}
          {r.other_banks > 0 && <Chip tone="blue">+{r.other_banks} bank{r.other_banks === 1 ? "" : "s"}</Chip>}
          {r.verified && <Chip tone="emerald">verified</Chip>}
        </p>
        {needs && r.status !== "rejected" && <p className="mt-1 text-xs text-amber-800">{needs}</p>}
        <p className="mt-1 truncate text-[11px] text-slate-400">
          {r.executive ?? "No executive"} · {r.consultant ?? "—"} · {(r.outlet ?? "").replace(/^Rajesh Toyota\s*-\s*/i, "")}
        </p>
      </Link>
    </li>
  );
}

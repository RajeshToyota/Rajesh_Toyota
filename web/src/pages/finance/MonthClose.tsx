import { useState } from "react";
import { useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { inr, inputCls, monthIst, rpcRows } from "@/ui";
import Desk from "./Desk";
import { Claims, SpPayouts, type Claim, type Sp } from "./ClaimsPayouts";

// Month close (docs/ui-briefs/08): the month's finance in three steps, each showing how far it has got —
// verify the month's disbursements (verified cases freeze), claim the payout from each bank and track
// its invoice and UTRs, then release the consultants' payout once the bank has paid.

type DeskRow = { case_id: string; verified: boolean; do_amount: number | null; net_disbursement_amount: number | null; disbursed_amount: number | null };

export default function MonthClose() {
  const [month, setMonth] = useState(monthIst());
  const first = `${month}-01`;
  const canVerify = useRightGate("finance_desk", "view");
  const [step, setStep] = useState(canVerify ? "verify" : "claims");
  const q = useQuery(async () => {
    const [cases, claims, sp] = await Promise.all([
      canVerify ? rpcRows<DeskRow>("finance_cases_desk", { p_month: first, p_status: "disbursed" }).catch(() => [] as DeskRow[]) : Promise.resolve([] as DeskRow[]),
      rpcRows<Claim>("finance_claims_summary", { p_month: first }).catch(() => [] as Claim[]),
      rpcRows<Sp>("finance_sp_payouts", { p_month: first }).catch(() => [] as Sp[]),
    ]);
    return { cases, claims, sp };
  }, [first, canVerify]);
  const d = q.data;
  const verified = d?.cases.filter((c) => c.verified).length ?? 0;
  const paid = d?.claims.filter((c) => c.claim_status === "bank_received" || c.claim_status === "settled").length ?? 0;
  const invoiced = d?.claims.filter((c) => c.claim_status && c.claim_status !== "generated").length ?? 0;
  const released = d?.sp.filter((s) => s.released).length ?? 0;

  const steps = [
    ...(canVerify
      ? [
          {
            id: "verify",
            n: 1,
            title: "Verify disbursements",
            done: !!d && d.cases.length > 0 && verified === d.cases.length,
            line: d ? `${verified} of ${d.cases.length} verified` : "…",
            sub: d ? `DO ${inr(d.cases.reduce((s, c) => s + Number(c.net_disbursement_amount ?? c.do_amount ?? c.disbursed_amount ?? 0), 0))}` : "",
          },
        ]
      : []),
    {
      id: "claims",
      n: 2,
      title: "Claim from each bank",
      done: !!d && d.claims.length > 0 && paid === d.claims.length,
      line: d ? `${d.claims.length} bank claim${d.claims.length === 1 ? "" : "s"} · ${invoiced} invoiced · ${paid} paid` : "…",
      sub: d ? `Expected ${inr(d.claims.reduce((s, c) => s + Number(c.expected_invoice ?? 0), 0))}` : "",
    },
    {
      id: "sp",
      n: 3,
      title: "Consultant payout",
      done: !!d && d.sp.length > 0 && released === d.sp.length,
      line: d ? `${released} of ${d.sp.length} released` : "…",
      sub: d ? inr(d.sp.reduce((s, x) => s + Number(x.amount ?? 0), 0)) : "",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Month close</h1>
          <p className="text-sm text-slate-500">Only verified, disbursed in-house cases go into a bank claim. A consultant's payout is released once that bank has paid.</p>
        </div>
        <input type="month" className={inputCls} value={month} onChange={(e) => setMonth(e.target.value)} />
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => setStep(s.id)}
              className={`flex w-full items-start gap-3 rounded-lg border px-3 py-2 text-left ${step === s.id ? "border-slate-900 bg-white ring-1 ring-slate-900" : "border-slate-200 bg-white hover:border-slate-400"}`}
            >
              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${s.done ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"}`}>
                {s.done ? "✓" : s.n}
              </span>
              <span>
                <span className="block text-sm font-medium text-slate-900">{s.title}</span>
                <span className="block text-xs text-slate-600">{s.line}</span>
                <span className="block text-xs text-slate-400">{s.sub}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {step === "verify" && canVerify && <Desk month={first} />}
      {step === "claims" && <Claims month={first} />}
      {step === "sp" && <SpPayouts month={first} />}
    </div>
  );
}

import { Link } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { Chip, inr, rpc } from "@/ui";
import { STAGES } from "./shared";
import { statusLabel } from "@/pages/finance/shared";

// The money on one booking (docs/ui-briefs/09): the deal, what has come in and from where, the loan
// DO still to arrive, what is left, and what still stands between the car and its gate pass. Used on
// the Booking page's Payments tab and inside the Accounts desk.

export type Money = {
  deal: number;
  vehicle: number;
  accessories: number;
  cleared: number;
  pending: number;
  outstanding: number;
  received: { customer: number; finance: number; exchange: number; scrap: number };
  loan: { bank: string; status: string; loan_amount: number | null; do_amount: number | null; disbursed_amount: number | null; expected: number } | null;
  in_ops: boolean;
  gate_pass_no: string | null;
  gate_rule_on: boolean;
  blockers: { stage: string; status: string; detail: string }[];
  can_record: boolean;
};

export const useMoney = (bookingId: string) => useQuery(() => rpc<Money>("booking_money", { p_booking_id: bookingId }, { refresh: false }), [bookingId]);

export function MoneyCard({ m, bookingId, compact }: { m: Money; bookingId?: string; compact?: boolean }) {
  const loanLeft = m.loan?.expected ?? 0;
  const customerLeft = Math.max(0, Number(m.outstanding) - loanLeft);
  const parts: [string, number][] = (
    [
      ["Customer", m.received.customer],
      ["Bank (DO)", m.received.finance],
      ["Exchange car", m.received.exchange],
      ["Scrap certificate", m.received.scrap],
    ] as [string, number][]
  ).filter(([, v]) => Number(v) > 0);
  return (
    <div className="rounded-md border border-slate-200 bg-white">
      <div className={`grid gap-px bg-slate-100 ${compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 lg:grid-cols-4"}`}>
        <Cell label="Deal" value={inr(m.deal)} note={Number(m.accessories) > 0 ? `car ${inr(m.vehicle)} + accessories ${inr(m.accessories)}` : undefined} />
        <Cell
          label="Received"
          value={inr(m.cleared)}
          note={parts.length ? parts.map(([k, v]) => `${k} ${inr(v)}`).join(" · ") : "nothing cleared yet"}
        />
        <Cell label="Awaiting clearance" value={inr(m.pending)} note={Number(m.pending) > 0 ? "cheques / drafts not cleared yet" : undefined} />
        <Cell
          label="Outstanding"
          value={inr(m.outstanding)}
          tone={Number(m.outstanding) > 0 ? "red" : "emerald"}
          note={
            Number(m.outstanding) <= 0
              ? "fully paid"
              : loanLeft > 0
                ? `${inr(Math.min(loanLeft, Number(m.outstanding)))} on the ${m.loan?.bank} DO · ${inr(customerLeft)} from the customer`
                : undefined
          }
        />
      </div>
      {m.loan && (
        <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-600">
          Loan: {m.loan.bank} · {statusLabel(m.loan.status)}
          {m.loan.do_amount ? ` · DO ${inr(m.loan.do_amount)}` : m.loan.loan_amount ? ` · loan ${inr(m.loan.loan_amount)}` : ""}
          {m.loan.disbursed_amount ? ` · disbursed ${inr(m.loan.disbursed_amount)}` : ""}
        </p>
      )}
      {m.in_ops && (
        <div className="flex flex-wrap items-center gap-1 border-t border-slate-100 px-3 py-2 text-xs">
          {m.gate_pass_no ? (
            <Chip tone="emerald">Gate pass {m.gate_pass_no}</Chip>
          ) : m.blockers.length === 0 ? (
            <Chip tone="emerald">Ready for the gate pass</Chip>
          ) : (
            <>
              <span className="mr-1 font-medium text-slate-700">Before the gate pass:</span>
              {m.blockers.map((b) => (
                <span key={b.stage} title={b.detail}>
                  <Chip tone="amber">
                    {STAGES.find((s) => s.id === b.stage)?.label ?? b.stage}: {b.detail}
                  </Chip>
                </span>
              ))}
              {!m.gate_rule_on && <span className="text-slate-400">(not enforced yet)</span>}
            </>
          )}
          {bookingId && compact && (
            <Link to={`/bookings/${bookingId}?tab=payments`} className="ml-auto text-blue-700 hover:underline">
              Receipts
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function Cell({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "red" | "emerald" }) {
  return (
    <div className="bg-white px-3 py-2">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-semibold ${tone === "red" ? "text-red-700" : tone === "emerald" ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
      {note && <p className="text-xs text-slate-500">{note}</p>}
    </div>
  );
}

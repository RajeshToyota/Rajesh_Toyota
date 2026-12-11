import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { Card, Chip, Loaded, inputCls, inr, rpcRows } from "@/ui";
import { whatsappHref } from "@/pages/quotes/shared";

// The EMI comparison a consultant shows the customer (docs/ui-briefs/08): every bank's EMI for each
// tenure at the customer's CIBIL score, cheapest per tenure marked, and each bank's rate by CIBIL band.
// With no bank terms entered yet it works as a plain EMI calculator at a rate you type.

const TENURES = [36, 48, 60, 72, 84];

type Option = {
  financier_id: string;
  financier: string;
  roi_percent: number;
  max_tenure_months: number;
  max_ltv_percent: number;
  loan_allowed: number;
  fee: number;
  emi: number;
  within_limits: boolean;
};
type Slab = { financier_id: string; is_no_score: boolean; cibil_from: number | null; cibil_to: number | null; roi_percent: number; roi_above_5yr_percent: number | null; financiers: { name: string } | null };

// Reducing-balance EMI, as finance_emi() in the database.
export function emi(principal: number, ratePercent: number, months: number) {
  if (!principal || !months) return 0;
  const r = ratePercent / 1200;
  if (r === 0) return Math.round(principal / months);
  return Math.round((principal * r * (1 + r) ** months) / ((1 + r) ** months - 1));
}

const n = (s: string) => Number(s.replace(/[^\d.]/g, "")) || 0;

export default function EmiCalculator() {
  const [price, setPrice] = useState("2000000");
  const [down, setDown] = useState("500000");
  const [cibil, setCibil] = useState("");
  const [manualRate, setManualRate] = useState("9");
  const loan = Math.max(0, n(price) - n(down));
  const grid = useQuery(async () => {
    const all = await Promise.all(
      TENURES.map((m) => rpcRows<Option>("finance_emi_options", { p_vehicle_price: n(price), p_loan: loan, p_months: m, p_cibil: cibil ? n(cibil) : null }).then((rows) => rows.map((r) => ({ ...r, months: m })))),
    );
    return all.flat();
  }, [price, loan, cibil]);
  const slabs = useQuery(
    async () =>
      must(await supabase.from("financier_rate_slabs").select("financier_id, is_no_score, cibil_from, cibil_to, roi_percent, roi_above_5yr_percent, financiers(name)").order("cibil_from")) as unknown as Slab[],
    [],
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">EMI calculator</h1>
        <p className="text-sm text-slate-500">Compare every bank's EMI for the customer. Rates follow the customer's CIBIL score; leave it blank for no score.</p>
      </div>
      <Card>
        <div className="grid grid-cols-2 gap-3 px-3 py-3 sm:grid-cols-4">
          <Field label="On-road price ₹" value={price} onChange={setPrice} />
          <Field label="Down payment ₹" value={down} onChange={setDown} />
          <Field label="CIBIL score" value={cibil} onChange={setCibil} placeholder="No score" />
          <div className="text-xs text-slate-600">
            Loan
            <p className="mt-1 text-xl font-semibold text-slate-900">{inr(loan)}</p>
            <p className="text-[11px] text-slate-400">{n(price) ? Math.round((loan * 100) / n(price)) : 0}% of the price</p>
          </div>
        </div>
      </Card>
      <Loaded q={grid}>
        {(rows) => (rows.length ? <BankGrid rows={rows} loan={loan} /> : <Manual loan={loan} rate={manualRate} setRate={setManualRate} />)}
      </Loaded>
      <Loaded q={slabs}>{(s) => (s.length ? <RateBands slabs={s} /> : null)}</Loaded>
    </div>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="text-xs text-slate-600">
      {label}
      <input inputMode="numeric" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${inputCls} mt-1 block w-full text-base`} />
    </label>
  );
}

function BankGrid({ rows, loan }: { rows: (Option & { months: number })[]; loan: number }) {
  const banks = useMemo(() => [...new Map(rows.map((r) => [r.financier_id, r.financier])).entries()], [rows]);
  const at = new Map(rows.map((r) => [`${r.financier_id}|${r.months}`, r]));
  const best = new Map(TENURES.map((m) => [m, Math.min(...rows.filter((r) => r.months === m && r.within_limits).map((r) => r.emi))]));
  const share = [
    `EMI options for a loan of ${inr(loan)}:`,
    ...TENURES.map((m) => {
      const cheapest = rows.filter((r) => r.months === m && r.within_limits).sort((a, b) => a.emi - b.emi)[0];
      return cheapest ? `${m} months: ${inr(cheapest.emi)} (${cheapest.financier}, ${cheapest.roi_percent}%)` : null;
    }).filter(Boolean),
    "Subject to the bank's approval. — Rajesh Toyota",
  ].join("\n");
  return (
    <Card
      title="EMI by bank and tenure"
      note="Green is the lowest EMI for that tenure. Grey: over the bank's tenure or loan limit."
      aside={
        <a href={whatsappHref(null, share)} target="_blank" rel="noreferrer" className="text-xs text-emerald-700 hover:underline">
          Share on WhatsApp
        </a>
      }
    >
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-left text-xs text-slate-500">
              <th className="sticky left-0 bg-slate-50 px-3 py-2 font-medium">Bank</th>
              {TENURES.map((m) => (
                <th key={m} className="px-3 py-2 text-right font-medium">
                  {m} mo <span className="font-normal text-slate-400">({m / 12} yr)</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {banks.map(([id, name]) => (
              <tr key={id}>
                <td className="sticky left-0 bg-white px-3 py-2 text-slate-900">{name}</td>
                {TENURES.map((m) => {
                  const o = at.get(`${id}|${m}`);
                  if (!o) return <td key={m} className="px-3 py-2 text-right text-slate-300">—</td>;
                  const isBest = o.within_limits && o.emi === best.get(m);
                  return (
                    <td key={m} className={`px-3 py-2 text-right ${isBest ? "bg-emerald-50" : ""}`}>
                      <span className={`font-semibold ${o.within_limits ? (isBest ? "text-emerald-800" : "text-slate-900") : "text-slate-400 line-through"}`}>{inr(o.emi)}</span>
                      <span className="block text-[11px] text-slate-500">
                        {o.roi_percent}%{o.fee ? ` · fee ${inr(o.fee)}` : ""}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Manual({ loan, rate, setRate }: { loan: number; rate: string; setRate: (v: string) => void }) {
  const r = n(rate);
  return (
    <Card
      title="EMI at a rate you enter"
      note={
        <>
          No bank has EMI terms and CIBIL rates entered yet, so this works at one rate. Add them in{" "}
          <Link to="/finance/banks" className="text-sky-700 hover:underline">
            Banks → EMI terms &amp; rates
          </Link>{" "}
          to compare banks here.
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-4 px-3 py-3">
        <label className="text-xs text-slate-600">
          Rate % a year
          <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className={`${inputCls} mt-1 block w-24 text-base`} />
        </label>
        {TENURES.map((m) => (
          <div key={m} className="rounded-md border border-slate-200 px-3 py-2 text-center">
            <p className="text-xs text-slate-500">{m} months</p>
            <p className="text-lg font-semibold text-slate-900">{inr(emi(loan, r, m))}</p>
            <p className="text-[11px] text-slate-400">total {inr(emi(loan, r, m) * m)}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function RateBands({ slabs }: { slabs: Slab[] }) {
  const bands = [...new Set(slabs.map((s) => (s.is_no_score ? "No score" : `${s.cibil_from}–${s.cibil_to}`)))];
  const banks = [...new Map(slabs.map((s) => [s.financier_id, s.financiers?.name ?? "?"])).entries()];
  const rate = (fid: string, band: string) => slabs.find((s) => s.financier_id === fid && (s.is_no_score ? "No score" : `${s.cibil_from}–${s.cibil_to}`) === band);
  return (
    <Card title="Rate by CIBIL score" note="Rate up to 5 years; above 5 years where the bank charges more.">
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-left text-xs text-slate-500">
              <th className="px-3 py-2 font-medium">Bank</th>
              {bands.map((b) => (
                <th key={b} className="px-3 py-2 text-right font-medium">
                  {b}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {banks.map(([id, name]) => (
              <tr key={id}>
                <td className="px-3 py-2">{name}</td>
                {bands.map((b) => {
                  const s = rate(id, b);
                  return (
                    <td key={b} className="px-3 py-2 text-right">
                      {s ? (
                        <>
                          {s.roi_percent}%{s.roi_above_5yr_percent ? <span className="text-xs text-slate-500"> / {s.roi_above_5yr_percent}%</span> : null}
                        </>
                      ) : (
                        <Chip>—</Chip>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

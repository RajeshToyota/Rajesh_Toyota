import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { MODELS } from "./models";
import { CarPhoto, colourPhoto, outletShortName } from "./parts";
import { SITE, telHref } from "./config";

// The quotation a consultant sends the customer (docs/ui-briefs/05): /my-quote/<link>. The car in the
// chosen colour, the on-road price, the offers, an EMI estimate and how long the price holds. Read
// through shared_quote(), which leaves out margins and internal notes. ?print=1 opens the print dialog
// for a PDF.

type Shared = {
  customer_name: string;
  model: string | null;
  variant: string;
  colour: string;
  quantity: number;
  stage: string;
  outlet: string;
  outlet_address: string | null;
  consultant: string;
  consultant_phone: string | null;
  priced_as_of: string | null;
  valid_until: string | null;
  total_amount: number;
  ex_showroom: number | null;
  savings: number;
  line_items: { type: string; label: string; amount: number | null }[];
};

const inr = (n: number | null | undefined) => (n == null ? "—" : `${n < 0 ? "− " : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`);
const day = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "—");
const OFFER_TYPES = ["scheme_discount", "dealer_discount", "coupon", "mr_discount", "foc_item"];

function emi(principal: number, ratePa: number, months: number) {
  const r = ratePa / 1200;
  return r === 0 ? principal / months : (principal * r * (1 + r) ** months) / ((1 + r) ** months - 1);
}

export function SharedQuote() {
  const { token } = useParams();
  const [params] = useSearchParams();
  const [q, setQ] = useState<Shared | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [down, setDown] = useState(20);
  const [months, setMonths] = useState(60);
  const rate = 9;

  useEffect(() => {
    void supabase.rpc("shared_quote", { p_token: token }).then(({ data, error: e }) => {
      if (e || !data) setError("This quotation link is not valid any more. Please ask your Rajesh Toyota consultant for a new one.");
      else setQ(data as Shared);
    });
  }, [token]);
  useEffect(() => {
    document.title = q ? `Your ${q.model ?? ""} quotation · Rajesh Toyota` : "Your quotation · Rajesh Toyota";
    if (q && params.get("print")) setTimeout(() => window.print(), 600);
  }, [q, params]);

  const model = useMemo(() => MODELS.find((m) => q?.model && m.name.toLowerCase() === q.model.toLowerCase()), [q?.model]);
  if (error) return <p className="mx-auto max-w-xl px-4 py-20 text-center text-slate-600">{error}</p>;
  if (!q) return <p className="py-20 text-center text-slate-400">Loading your quotation…</p>;

  const offers = q.line_items.filter((l) => OFFER_TYPES.includes(l.type));
  const others = q.line_items.filter((l) => !OFFER_TYPES.includes(l.type));
  const expired = q.valid_until ? q.valid_until < new Date().toISOString().slice(0, 10) : false;
  const loan = Math.max(0, q.total_amount * (1 - down / 100));
  const monthly = emi(loan, rate, months);
  const first = q.customer_name.split(" ")[0];

  return (
    <div className="bg-slate-50 py-6 print:bg-white print:py-0">
      <article className="mx-auto max-w-3xl overflow-hidden rounded-2xl bg-white shadow-sm print:max-w-none print:rounded-none print:shadow-none">
        <header className="flex items-center justify-between border-b-4 border-red-600 px-6 py-4">
          <div>
            <p className="text-xl font-extrabold tracking-tight text-slate-900">{SITE.brand}</p>
            <p className="text-xs text-slate-500">{outletShortName(q.outlet)}{q.outlet_address ? ` · ${q.outlet_address.replace(/\s*\n\s*/g, " ").slice(0, 120)}` : ""}</p>
          </div>
          <p className="text-right text-xs text-slate-500">
            Quotation
            <br />
            {day(q.priced_as_of)}
          </p>
        </header>

        <section className="grid gap-4 px-6 py-6 sm:grid-cols-[1.1fr_1fr] sm:items-center">
          <div>
            <p className="text-sm text-slate-500">Dear {first},</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {q.model} {q.variant}
            </h1>
            <p className="text-slate-600">
              {q.colour}
              {q.quantity > 1 ? ` · ${q.quantity} cars` : ""}
            </p>
            <p className="mt-4 text-xs uppercase tracking-wide text-slate-500">On-road price{q.quantity > 1 ? " per car" : ""}</p>
            <p className="text-4xl font-extrabold tracking-tight text-slate-900">{inr(q.total_amount)}</p>
            {q.savings > 0 && <p className="mt-2 inline-block rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-800">You save {inr(q.savings)}</p>}
          </div>
          {model ? (
            <CarPhoto slug={model.slug} body={model.body} src={colourPhoto(model.slug, q.colour)} alt={`${q.model} in ${q.colour}`} className="h-48 w-full" artClassName="h-40 w-full text-slate-300" />
          ) : (
            <div />
          )}
        </section>

        {offers.length > 0 && (
          <section className="mx-6 mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <h2 className="text-sm font-semibold text-emerald-900">Your offers</h2>
            <ul className="mt-1 text-sm text-emerald-900">
              {offers.map((o, i) => (
                <li key={i} className="flex justify-between py-0.5">
                  <span>{o.label}</span>
                  <span className="font-medium">{o.type === "foc_item" ? "FREE" : inr(o.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="px-6 pb-6">
          <h2 className="text-sm font-semibold text-slate-900">Price breakdown</h2>
          <table className="mt-2 w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {others.map((l, i) => (
                <tr key={i}>
                  <td className="py-1.5 text-slate-700">{l.label}</td>
                  <td className="py-1.5 text-right">{inr(l.amount)}</td>
                </tr>
              ))}
              {offers.filter((o) => o.type !== "foc_item").map((o, i) => (
                <tr key={`o${i}`}>
                  <td className="py-1.5 text-emerald-800">{o.label}</td>
                  <td className="py-1.5 text-right text-emerald-800">{inr(o.amount)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-900">
                <td className="py-2 font-bold text-slate-900">On-road price</td>
                <td className="py-2 text-right text-lg font-bold">{inr(q.total_amount)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="mx-6 mb-6 rounded-xl bg-slate-50 px-4 py-4 print:break-inside-avoid">
          <h2 className="text-sm font-semibold text-slate-900">EMI estimate</h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm print:hidden">
            <label className="flex items-center gap-2">
              Down payment
              <select value={down} onChange={(e) => setDown(Number(e.target.value))} className="rounded border border-slate-300 px-2 py-1">
                {[10, 15, 20, 25, 30, 40, 50].map((d) => (
                  <option key={d} value={d}>
                    {d}%
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              Tenure
              <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className="rounded border border-slate-300 px-2 py-1">
                {[36, 48, 60, 72, 84].map((m) => (
                  <option key={m} value={m}>
                    {m / 12} years
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-3 text-2xl font-bold text-slate-900">
            {inr(monthly)}
            <span className="text-sm font-normal text-slate-500"> / month</span>
          </p>
          <p className="text-xs text-slate-500">
            {inr(q.total_amount - loan)} down, {inr(loan)} loan over {months / 12} years at an indicative {rate}% a year. Your financier confirms the final rate.
          </p>
        </section>

        <footer className="border-t border-slate-100 px-6 py-4 text-sm">
          <p className={expired ? "font-semibold text-red-700" : "text-slate-700"}>
            {expired ? `This price was valid until ${day(q.valid_until)}. Ask us for an updated quotation.` : `This price is valid until ${day(q.valid_until)}.`}
          </p>
          <p className="mt-1 text-xs text-slate-500">Prices, offers and taxes are as on the date of the quotation and are confirmed at booking. Offers depend on eligibility documents.</p>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-slate-700">
              Your consultant: <b>{q.consultant}</b>
              {q.consultant_phone ? ` · ${q.consultant_phone}` : ""}
            </p>
            <div className="flex gap-2 print:hidden">
              {q.consultant_phone && (
                <a href={telHref(q.consultant_phone)} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white">
                  Call
                </a>
              )}
              <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">
                Save as PDF
              </button>
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
}

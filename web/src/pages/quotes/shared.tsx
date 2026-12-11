import { useState } from "react";
import { Link } from "react-router-dom";
import { inr, rpc } from "@/ui";

// Shared pieces of the quote screens (docs/ui-briefs/05-quotation-approvals.md).

export type Line = { type: string; label: string; amount: number };
export type Priced = {
  total_amount: number;
  line_items: Line[];
  dealer_margin: number;
  margin_available: number | null;
  margin_used: number;
  margin_floor_breached: boolean;
  coupon_cap: number;
  scheme_discount_customer_facing?: number;
  foc_amount?: number;
  dealer_discount?: number;
  ex_showroom_price?: number;
  color_extra_cost?: number;
  priced_as_of?: string;
};

export const STAGES = [
  { id: "basic", label: "Price" },
  { id: "with_schemes", label: "Schemes", who: "Team Leader" },
  { id: "with_dealer_discount", label: "Discount", who: "Outlet Head" },
  { id: "final", label: "Final" },
] as const;
export const STAGE_LABEL: Record<string, string> = { basic: "Price", with_schemes: "Schemes", with_dealer_discount: "Dealer discount", final: "Final" };

// Discounts read "− ₹20,000", not "₹-20,000".
export const money = (n: number | null | undefined) => (n != null && Number(n) < 0 ? `− ${inr(-Number(n))}` : inr(n));

// What the customer saves: schemes, free kits and the dealer discount.
export const savings = (p: Partial<Priced> | null | undefined) =>
  Number(p?.scheme_discount_customer_facing ?? 0) + Number(p?.foc_amount ?? 0) + Number(p?.dealer_discount ?? 0);

// The breakdown grouped the way a customer understands it.
const GROUPS: { id: string; label: string; types: string[] }[] = [
  { id: "car", label: "Ex-showroom", types: ["base_price", "base_price_addon"] },
  { id: "offers", label: "Offers", types: ["scheme_discount", "dealer_discount", "coupon", "mr_discount", "foc_item"] },
  { id: "tax", label: "TCS", types: ["tax"] },
  { id: "rto", label: "Registration", types: ["rto", "scrap", "fastag"] },
  { id: "ins", label: "Insurance", types: ["insurance", "insurance_addon"] },
  { id: "extras", label: "Accessories & care", types: ["accessory", "vas", "ceramic_coating", "extended_warranty"] },
];

export function groupLines(lines: Line[]) {
  const visible = lines.filter((l) => l.type !== "foc");
  const out = GROUPS.map((g) => {
    const items = visible.filter((l) => g.types.includes(l.type));
    return { ...g, items, total: items.reduce((a, l) => a + (l.type === "foc_item" ? 0 : Number(l.amount)), 0) };
  }).filter((g) => g.items.length > 0);
  const known = new Set(GROUPS.flatMap((g) => g.types));
  const other = visible.filter((l) => !known.has(l.type));
  if (other.length) out.push({ id: "other", label: "Other", types: [], items: other, total: other.reduce((a, l) => a + Number(l.amount), 0) });
  return out;
}

// The live price: the on-road total big, the breakdown in groups that open, what the customer saves,
// and (for managers) the margin.
export function PriceCard({ p, quantity = 1, showMargin, footer }: { p: Priced; quantity?: number; showMargin?: boolean; footer?: React.ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const save = savings(p);
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3">
        <p className="text-xs uppercase tracking-wide text-slate-500">On-road price{quantity > 1 ? " per car" : ""}</p>
        <p className="text-3xl font-bold tracking-tight text-slate-900">{inr(p.total_amount)}</p>
        {quantity > 1 && <p className="text-sm text-slate-600">{quantity} cars · {inr(p.total_amount * quantity)}</p>}
        {save > 0 && <p className="mt-1 inline-block rounded bg-emerald-50 px-2 py-0.5 text-sm font-medium text-emerald-800">Customer saves {inr(save)}</p>}
      </div>
      <ul className="divide-y divide-slate-100 text-sm">
        {groupLines(p.line_items).map((g) => (
          <li key={g.id}>
            <button type="button" onClick={() => setOpen(open === g.id ? null : g.id)} className="flex w-full items-center justify-between px-4 py-2 text-left hover:bg-slate-50">
              <span className="text-slate-700">
                <span className="mr-1 inline-block w-3 text-slate-400">{open === g.id ? "▾" : "▸"}</span>
                {g.label}
              </span>
              <span className={g.total < 0 ? "font-medium text-emerald-700" : "text-slate-900"}>{money(g.total)}</span>
            </button>
            {open === g.id && (
              <ul className="bg-slate-50 px-4 pb-2 pl-8 text-xs text-slate-600">
                {g.items.map((l, i) => (
                  <li key={i} className="flex justify-between gap-3 py-0.5">
                    <span>{l.label}</span>
                    <span className={l.type === "foc_item" ? "font-semibold text-emerald-700" : Number(l.amount) < 0 ? "text-emerald-700" : ""}>
                      {l.type === "foc_item" ? "FREE" : money(l.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {showMargin && (
        <div className={`border-t px-4 py-2 text-xs ${p.margin_floor_breached ? "border-amber-200 bg-amber-50 text-amber-900" : "border-slate-100 text-slate-500"}`}>
          Dealer margin after offers <b>{inr(p.dealer_margin)}</b>
          {p.margin_available != null && <> · room for discounts {inr(p.margin_available)}</>}
          {p.margin_floor_breached && <div className="mt-0.5 font-medium">Below the margin floor: the Business Head approves.</div>}
        </div>
      )}
      {footer && <div className="border-t border-slate-100 px-4 py-3">{footer}</div>}
    </div>
  );
}

// Basic → Schemes → Discount → Final, with where the quote is and what it waits for.
export function StageTrack({ stage, state, waitingOn }: { stage: string; state: string; waitingOn?: string | null }) {
  const at = STAGES.findIndex((s) => s.id === stage);
  return (
    <ol className="flex flex-wrap items-center gap-1 text-xs">
      {STAGES.map((s, i) => {
        const done = i < at || (i === at && (state === "cleared" || s.id === "final"));
        const current = i === at && !done;
        const tone = done ? "bg-emerald-600 text-white" : current ? (state === "rejected" ? "bg-red-600 text-white" : "bg-amber-500 text-white") : "bg-slate-200 text-slate-500";
        return (
          <li key={s.id} className="flex items-center gap-1">
            {i > 0 && <span className={`h-px w-4 ${i <= at ? "bg-emerald-500" : "bg-slate-300"}`} />}
            <span className={`rounded-full px-2 py-0.5 font-medium ${tone}`}>
              {done ? "✓ " : ""}
              {s.label}
              {current && state === "pending" && waitingOn ? ` · ${waitingOn}` : ""}
              {current && state === "rejected" ? " · rejected" : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------------------------------
// Share

export const shareUrl = (token: string) => `${window.location.origin}/my-quote/${token}`;

export function whatsappHref(mobile: string | null | undefined, text: string) {
  const digits = (mobile ?? "").replace(/\D/g, "").slice(-10);
  return `https://wa.me/${digits ? `91${digits}` : ""}?text=${encodeURIComponent(text)}`;
}

export function quoteMessage(q: { customer_name: string; car: string; colour: string; total: number | null; save: number; link: string; consultant?: string | null }) {
  return [
    `Dear ${q.customer_name}, thank you for visiting Rajesh Toyota.`,
    ``,
    `*${q.car}* (${q.colour})`,
    `On-road price: *${inr(q.total)}*`,
    ...(q.save > 0 ? [`You save: ${inr(q.save)}`] : []),
    ``,
    `Your quotation with the full breakdown and EMI: ${q.link}`,
    ...(q.consultant ? [``, `— ${q.consultant}, Rajesh Toyota`] : []),
  ].join("\n");
}

// ---------------------------------------------------------------------------------------------------
// The approval request, as the Team Leader / Outlet Head / Business Head sees it: the deal, then
// Approve, Reject (with a reason) or, for a dealer discount, Counter with a smaller amount.

export type InboxRow = {
  approval_id: string;
  created_at: string;
  stage: string;
  required_role: string;
  requested_amount: number;
  request_note: string | null;
  quote_id: string;
  customer_name: string;
  customer_mobile: string | null;
  consultant: string;
  outlet: string;
  car: string;
  colour: string;
  quantity: number;
  total_amount: number | null;
  ex_showroom: number | null;
  dealer_margin: number | null;
  margin_available: number | null;
  margin_used: number | null;
  margin_floor_breached: boolean;
  coupon_cap: number | null;
  coupon_amount: number | null;
  scheme_amount: number | null;
  schemes: { label: string; amount: number; free: boolean }[];
  exchange_interest: boolean;
  previous_total: number | null;
};

export const age = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

export function ApprovalCard({ r, onDone }: { r: InboxRow; onDone?: () => void }) {
  const [mode, setMode] = useState<"idle" | "reject" | "counter">("idle");
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDiscount = r.stage === "with_dealer_discount";
  const go = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="rounded-lg border border-slate-200 bg-white shadow-sm">
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-amber-700">
            {isDiscount ? "Dealer discount" : "Company schemes"} · for {r.required_role}
          </p>
          <Link to={`/quotes/${r.quote_id}`} className="text-base font-semibold text-slate-900 hover:underline">
            {r.customer_name}
          </Link>
          <p className="text-sm text-slate-600">
            {r.car} · {r.colour}
            {r.quantity > 1 ? ` · ${r.quantity} cars` : ""}
          </p>
          <p className="text-xs text-slate-500">
            {r.consultant} · {r.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")} · asked {age(r.created_at)} ago
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500">Asked</p>
          <p className="text-2xl font-bold text-slate-900">{inr(r.requested_amount)}</p>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-slate-500">On-road after this</dt>
          <dd className="font-semibold text-slate-900">{inr(r.total_amount)}</dd>
          {r.previous_total != null && r.previous_total !== r.total_amount && <dd className="text-xs text-slate-500">was {inr(r.previous_total)}</dd>}
        </div>
        <div>
          <dt className="text-xs text-slate-500">Margin after this</dt>
          <dd className={`font-semibold ${r.margin_floor_breached ? "text-red-700" : "text-slate-900"}`}>{inr(r.dealer_margin)}</dd>
          {r.margin_floor_breached && <dd className="text-xs text-red-700">below the floor</dd>}
        </div>
        <div>
          <dt className="text-xs text-slate-500">Room for discounts</dt>
          <dd className="font-semibold text-slate-900">{inr(r.margin_available)}</dd>
          <dd className="text-xs text-slate-500">{inr(r.margin_used)} used</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Coupon cap</dt>
          <dd className="font-semibold text-slate-900">{inr(r.coupon_cap)}</dd>
          {Number(r.coupon_amount) > 0 && <dd className="text-xs text-slate-500">{inr(r.coupon_amount)} coupon given</dd>}
        </div>
      </dl>

      {r.schemes.length > 0 && (
        <div className="border-t border-slate-100 px-4 py-2 text-sm">
          <p className="text-xs text-slate-500">Schemes {isDiscount ? "already approved" : "asked"}</p>
          <ul className="mt-1 flex flex-wrap gap-1">
            {r.schemes.map((s, i) => (
              <li key={i} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                {s.label} {s.free ? "· free" : `· ${inr(Math.abs(s.amount))}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(r.request_note || r.exchange_interest) && (
        <p className="border-t border-slate-100 px-4 py-2 text-sm text-slate-700">
          {r.request_note && <>“{r.request_note}”</>}
          {r.exchange_interest && <span className="ml-1 text-xs text-slate-500">· has a car to exchange</span>}
        </p>
      )}

      <footer className="border-t border-slate-100 px-4 py-3">
        {mode === "idle" && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => go(() => rpc("decide_approval", { p_approval_id: r.approval_id, p_decision: "approved" }))} className="flex-1 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 sm:flex-none">
              Approve
            </button>
            {isDiscount && (
              <button type="button" onClick={() => setMode("counter")} className="flex-1 rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 sm:flex-none">
                Counter
              </button>
            )}
            <button type="button" onClick={() => setMode("reject")} className="flex-1 rounded-md border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 sm:flex-none">
              Reject
            </button>
          </div>
        )}
        {mode === "counter" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-600">Approve at</span>
            <input autoFocus type="number" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`less than ${Math.round(r.requested_amount)}`} className="w-36 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Note (optional)" className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <button type="button" disabled={busy || !(Number(amount) > 0)} onClick={() => go(() => rpc("counter_approval", { p_approval_id: r.approval_id, p_amount: Number(amount), p_comment: text || null }))} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
              Approve {Number(amount) > 0 ? inr(Number(amount)) : ""}
            </button>
            <button type="button" onClick={() => setMode("idle")} className="text-sm text-slate-500 underline">
              Back
            </button>
          </div>
        )}
        {mode === "reject" && (
          <div className="flex flex-wrap items-center gap-2">
            <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Why? The consultant sees this." className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <button type="button" disabled={busy || !text.trim()} onClick={() => go(() => rpc("decide_approval", { p_approval_id: r.approval_id, p_decision: "rejected", p_comment: text }))} className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
              Reject
            </button>
            <button type="button" onClick={() => setMode("idle")} className="text-sm text-slate-500 underline">
              Back
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </footer>
    </article>
  );
}

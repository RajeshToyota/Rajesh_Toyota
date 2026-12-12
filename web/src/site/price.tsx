import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { SITE, telHref } from "./config";
import type { CarModel } from "./models";
import { CarPhoto, carPhoto, colourPhoto, outletShortName, useOutlets } from "./parts";

// On-road price and online booking, as on techwheels.in. The customer gives a mobile number first;
// every number shown comes from the database (website_price_quote → calculate_price), never from
// arithmetic in the browser. Booking goes through the website-booking edge function and Razorpay.

// ---------- types and calls ----------

type Colour = { id: string; name: string; hex: string | null; extra_cost: number };
type Offer = { id: string; label: string; category: string; amount: number; requires_exchange: boolean; requires_scrap: boolean };
type Accessory = { id: string; name: string; price: number; is_pack: boolean };
type Variant = {
  id: string;
  name: string;
  fuel: string | null;
  transmission: string | null;
  ex_showroom: number;
  booking_amount: number;
  insurance_options: Record<string, number>;
  extended_warranty: number | null;
  special_registration: boolean;
  colours: Colour[];
  offers: Offer[];
  accessories: Accessory[];
};
type Catalogue = { model: { id: string; name: string }; as_of: string; variants: Variant[] };
type Line = { type: string; label: string; amount: number };
type Quote = {
  model: string;
  variant: string;
  colour: string;
  as_of: string;
  line_items: Line[];
  offers: { label: string; category: string; amount: number }[];
  savings: number;
  ex_showroom: number;
  total: number;
  booking_amount: number; // by ex-showroom slab, set in the database
};
type Choices = {
  variant_id: string;
  color_id: string;
  rto_type: "NORMAL" | "BH" | "SCRAP";
  insurance_option: string;
  extended_warranty: boolean;
  exchange: boolean;
  corporate: boolean;
  loyalty: boolean;
  accessory_ids: string[];
};

type Session = { token: string; name: string; mobile: string; outletId: string | null; at: number };
const SESSION_KEY = "rt_price_session";
const SESSION_DAYS = 6; // the server keeps a session for 7

function readSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as Session | null;
    return s && Date.now() - s.at < SESSION_DAYS * 86_400_000 ? s : null;
  } catch {
    return null;
  }
}
function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* private mode: the session lasts for this page only */
  }
}

class SessionExpired extends Error {}

function friendly(message: string) {
  if (/fetch|network/i.test(message)) return "Could not connect. Please check your internet and try again.";
  return message;
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (error.hint === "session") throw new SessionExpired(error.message);
    throw new Error(friendly(error.message));
  }
  return data as T;
}

async function bookingCall<T>(body: Record<string, unknown>): Promise<T> {
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/website-booking`;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not connect. Please check your internet and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.code === "SESSION") throw new SessionExpired(data.error);
    throw Object.assign(new Error(data.error || "Something went wrong. Please try again."), { code: data.code as string | undefined });
  }
  return data as T;
}

const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const INSURANCE_LABELS: Record<string, string> = {
  advance: "Advance",
  premium: "Premium",
  premium_3plus3: "Premium 3+3",
  luxury: "Luxury",
};
const insuranceLabel = (k: string) => INSURANCE_LABELS[k] ?? k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100";

// ---------- page ----------

export function PricePage({ m }: { m: CarModel }) {
  const [session, setSession] = useState<Session | null>(() => readSession());
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const expire = useCallback(() => {
    saveSession(null);
    setSession(null);
    setCatalogue(null);
  }, []);

  useEffect(() => {
    if (!session) return;
    let live = true;
    setLoadError(null);
    rpc<Catalogue>("website_price_catalogue", { p_token: session.token, p_model: m.name })
      .then((c) => live && setCatalogue(c))
      .catch((e: Error) => {
        if (!live) return;
        if (e instanceof SessionExpired) expire();
        else setLoadError(e.message);
      });
    return () => {
      live = false;
    };
  }, [session, m.name, expire]);

  if (!session) {
    return (
      <>
      <Progress step={1} />
      <Gate
        m={m}
        onStart={(s) => {
          saveSession(s);
          setSession(s);
        }}
      />
      </>
    );
  }
  if (loadError) return <Notice tone="red">{loadError}</Notice>;
  if (!catalogue) return <p className="py-16 text-center text-slate-500">Loading prices…</p>;
  if (catalogue.variants.length === 0) {
    return (
      <Notice>
        Online prices for the {m.name} are not available right now.{" "}
        {SITE.salesPhone && <a href={telHref(SITE.salesPhone)} className="font-semibold text-red-600">Call {SITE.salesPhone}</a>} for a quote.
      </Notice>
    );
  }
  return (
    <>
      <Progress step={2} name={session.name} onChange={expire} />
      <Builder m={m} catalogue={catalogue} session={session} onExpired={expire} />
    </>
  );
}

// Where the customer is: details → price → book. Once past the details, their name shows with a way
// to start again as someone else.
function Progress({ step, name, onChange }: { step: number; name?: string; onChange?: () => void }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
      <ol className="flex items-center gap-2 text-xs font-medium sm:text-sm">
        {["Your details", "Your price", "Book"].map((t, i) => (
          <li key={t} className="flex items-center gap-2">
            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${i + 1 < step ? "bg-emerald-600 text-white" : i + 1 === step ? "bg-red-600 text-white" : "bg-slate-200 text-slate-500"}`}>
              {i + 1 < step ? "✓" : i + 1}
            </span>
            <span className={i + 1 === step ? "text-slate-900" : "text-slate-500"}>{t}</span>
            {i < 2 && <span className="text-slate-300">—</span>}
          </li>
        ))}
      </ol>
      {name && onChange && (
        <p className="text-xs text-slate-500">
          Price for {name}.{" "}
          <button type="button" onClick={onChange} className="underline hover:text-slate-800">
            Not you?
          </button>
        </p>
      )}
    </div>
  );
}

function Notice({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "red" }) {
  return (
    <div className={`rounded-2xl p-6 text-center text-sm ${tone === "red" ? "bg-red-50 text-red-800" : "bg-slate-50 text-slate-700"}`}>{children}</div>
  );
}

// ---------- step 1: mobile number first ----------

function Gate({ m, onStart }: { m: CarModel; onStart: (s: Session) => void }) {
  const model = m.name;
  const outlets = useOutlets();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get("name") ?? "").trim();
    const mobile = String(fd.get("mobile") ?? "").replace(/\D/g, "").slice(-10);
    const outletId = String(fd.get("outlet") ?? "") || null;
    if (name.length < 2) return setError("Please enter your name.");
    if (!/^[6-9]\d{9}$/.test(mobile)) return setError("Please enter a valid 10-digit mobile number.");
    if (!fd.get("consent")) return setError("Please allow us to contact you about this quote.");
    setError(null);
    setSending(true);
    try {
      const token = await rpc<string>("website_price_start", {
        p_name: name,
        p_mobile: mobile,
        p_model: model,
        p_outlet_id: outletId,
        p_page: window.location.pathname,
      });
      onStart({ token, name, mobile, outletId, at: Date.now() });
    } catch (err) {
      setError((err as Error).message);
      setSending(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid-cols-2">
      <div className="flex flex-col justify-between bg-gradient-to-b from-slate-50 to-slate-100 p-4 lg:p-6">
        <CarPhoto slug={m.slug} body={m.body} alt={model} className="aspect-[16/9] w-full" artClassName="mx-auto w-full max-w-sm text-slate-600" />
        <ol className="mt-6 hidden space-y-3 text-sm text-slate-700 lg:block">
          {[
            ["Tell us who you are", "Just your name and mobile number. No OTP, no spam."],
            ["Pick variant and colour", `Every ${model} variant with its ex-showroom price and today's offers.`],
            ["See the full on-road price", "Registration, insurance and offers worked out. Book online if you like."],
          ].map(([t, n], i) => (
            <li key={t} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-semibold text-white">{i + 1}</span>
              <span><span className="block font-semibold text-slate-900">{t}</span>{n}</span>
            </li>
          ))}
        </ol>
      </div>
    <form onSubmit={submit} className="p-6">
      <h3 className="text-lg font-semibold text-slate-900">See the {model} on-road price now</h3>
      <p className="mt-1 text-sm text-slate-600">
        Takes less than a minute. Your price appears on this page straight away.
      </p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Full name *</span>
          <input name="name" required minLength={2} maxLength={100} autoComplete="name" className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Mobile number *</span>
          <input name="mobile" required inputMode="numeric" autoComplete="tel" placeholder="10-digit mobile" maxLength={14} className={field} />
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-slate-600">Nearest showroom</span>
          <select name="outlet" defaultValue="" className={field}>
            <option value="">Any / not sure</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>{outletShortName(o.name)}{o.city && !o.name.toLowerCase().includes(o.city.toLowerCase()) ? `, ${o.city}` : ""}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="mt-4 flex items-start gap-2 text-xs text-slate-600">
        <input type="checkbox" name="consent" defaultChecked className="mt-0.5 accent-red-600" />
        <span>I agree to be contacted by {SITE.brand} by call, SMS or WhatsApp about this quote.</span>
      </label>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={sending} className="mt-4 w-full rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
        {sending ? "Please wait…" : "Show me the price"}
      </button>
      {SITE.salesPhone && (
        <p className="mt-3 text-center text-xs text-slate-500">
          Prefer to talk? <a href={telHref(SITE.salesPhone)} className="font-semibold text-red-600">Call {SITE.salesPhone}</a>
        </p>
      )}
    </form>
    </div>
  );
}

// ---------- step 2: configure and see the price ----------

function defaultChoices(v: Variant, prev?: Choices): Choices {
  const ins = Object.keys(v.insurance_options);
  const keepColour = prev && v.colours.some((c) => c.id === prev.color_id) ? prev.color_id : v.colours[0]?.id ?? "";
  return {
    variant_id: v.id,
    color_id: keepColour,
    rto_type: prev && (prev.rto_type === "NORMAL" || v.special_registration) ? prev.rto_type : "NORMAL",
    insurance_option: prev && (prev.insurance_option === "none" || ins.includes(prev.insurance_option)) ? prev.insurance_option : ins.includes("premium") ? "premium" : ins[0] ?? "none",
    extended_warranty: Boolean(prev?.extended_warranty && v.extended_warranty),
    exchange: prev?.exchange ?? false,
    corporate: prev?.corporate ?? false,
    loyalty: prev?.loyalty ?? false,
    accessory_ids: (prev?.accessory_ids ?? []).filter((id) => v.accessories.some((a) => a.id === id)),
  };
}

function Builder({ m, catalogue, session, onExpired }: { m: CarModel; catalogue: Catalogue; session: Session; onExpired: () => void }) {
  const variants = catalogue.variants;
  const [choices, setChoices] = useState<Choices>(() => defaultChoices(variants[0]));
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const seq = useRef(0);

  const variant = variants.find((v) => v.id === choices.variant_id) ?? variants[0];
  const fuels = useMemo(() => [...new Set(variants.map((v) => v.fuel ?? "Other"))], [variants]);
  const [fuel, setFuel] = useState<string>(variant.fuel ?? "Other");
  const shown = variants.filter((v) => (v.fuel ?? "Other") === fuel);
  const has = (cat: string) => variant.offers.some((o) => o.category === cat || (cat === "exchange" && o.requires_exchange));

  useEffect(() => {
    const id = ++seq.current;
    setQuoting(true);
    const t = setTimeout(() => {
      rpc<Quote>("website_price_quote", { p_token: session.token, p_sel: choices })
        .then((q) => {
          if (id !== seq.current) return;
          setQuote(q);
          setQuoteError(null);
        })
        .catch((e: Error) => {
          if (id !== seq.current) return;
          if (e instanceof SessionExpired) onExpired();
          else setQuoteError(e.message);
        })
        .finally(() => id === seq.current && setQuoting(false));
    }, 250);
    return () => clearTimeout(t);
  }, [choices, session.token, onExpired]);

  const set = (patch: Partial<Choices>) => setChoices((c) => ({ ...c, ...patch }));
  const pickVariant = (v: Variant) => setChoices((c) => defaultChoices(v, c));
  const colour = variant.colours.find((c) => c.id === choices.color_id);
  const colourPic = colourPhoto(m.slug, colour?.name);
  const photo = colourPic ?? carPhoto(m.slug);
  const summaryRef = useRef<HTMLDivElement>(null);
  const toSummary = () => summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const book = () => {
    setBooking(true);
    setTimeout(toSummary, 50);
  };

  return (
    <div className="grid gap-8 pb-24 lg:grid-cols-5 lg:pb-0">
      <div className="space-y-8 lg:col-span-3">
        <Step n={1} title="Variant">
          {fuels.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {fuels.map((f) => (
                <button key={f} type="button" onClick={() => setFuel(f)}
                  className={`rounded-full border px-3 py-1.5 text-sm ${f === fuel ? "border-red-600 bg-red-600 text-white" : "border-slate-300 text-slate-700 hover:border-red-300"}`}>
                  {f}
                </button>
              ))}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {shown.map((v) => (
              <button key={v.id} type="button" onClick={() => pickVariant(v)}
                className={`rounded-xl border p-4 text-left transition ${v.id === variant.id ? "border-red-600 bg-red-50 ring-1 ring-red-600" : "border-slate-200 hover:border-red-300"}`}>
                <span className="block font-semibold text-slate-900">{v.name}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{[v.fuel, v.transmission].filter(Boolean).join(" · ")}</span>
                <span className="mt-2 block text-sm text-slate-700">Ex-showroom {inr(v.ex_showroom)}</span>
                {v.offers.length > 0 && <span className="mt-1 block text-xs font-semibold text-emerald-700">Offers available</span>}
              </button>
            ))}
          </div>
        </Step>

        <Step n={2} title="Colour" note={colour ? `${colour.name}${Number(colour.extra_cost) > 0 ? `, ${inr(colour.extra_cost)} extra` : ""}` : undefined}>
          <div className="mb-4 flex aspect-[16/9] items-center justify-center rounded-2xl bg-gradient-to-b from-slate-50 to-slate-100 p-2">
            <CarPhoto key={photo ?? "car"} slug={m.slug} body={m.body} src={photo} alt={`${m.name}${colour ? ` in ${colour.name}` : ""}`}
              className="h-full w-full" artClassName="mx-auto w-full max-w-md text-slate-600" />
          </div>
          {photo && !colourPic && <p className="-mt-2 mb-3 text-center text-xs text-slate-500">No photo of this colour yet; the picture shows another colour.</p>}
          <div className="flex flex-wrap gap-2">
            {variant.colours.map((c) => (
              <button key={c.id} type="button" onClick={() => set({ color_id: c.id })}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${c.id === choices.color_id ? "border-red-600 bg-red-50 ring-1 ring-red-600" : "border-slate-300 hover:border-red-300"}`}>
                <span className="h-4 w-4 rounded-full border border-slate-300" style={{ background: c.hex ?? "#e2e8f0" }} />
                {c.name}
                {Number(c.extra_cost) > 0 && <span className="text-xs text-slate-500">+{inr(c.extra_cost)}</span>}
              </button>
            ))}
          </div>
        </Step>

        <Step n={3} title="Offers you qualify for" note={variant.offers.length ? "Tick what applies to you; we apply the best combination you qualify for." : "No offers on this variant today."}>
          {variant.offers.length > 0 && (
            <ul className="mb-4 space-y-1 text-sm text-slate-700">
              {variant.offers.map((o) => (
                <li key={o.id} className="flex justify-between gap-4 rounded-lg bg-emerald-50 px-3 py-2">
                  <span>{o.label}</span>
                  <span className="font-semibold text-emerald-700">{inr(o.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-2">
            {has("exchange") && <Check checked={choices.exchange} onChange={(v) => set({ exchange: v })} label="I have a car to exchange" />}
            {has("corporate") && <Check checked={choices.corporate} onChange={(v) => set({ corporate: v })} label="I work for a company on Toyota's corporate list" />}
            {has("loyalty") && <Check checked={choices.loyalty} onChange={(v) => set({ loyalty: v })} label="I already own a Toyota" />}
          </div>
        </Step>

        <Step n={4} title="Registration">
          <div className="grid gap-2 sm:grid-cols-3">
            <Radio on={choices.rto_type === "NORMAL"} onClick={() => set({ rto_type: "NORMAL" })} title="Normal" note="Rajasthan registration" />
            {variant.special_registration && (
              <>
                <Radio on={choices.rto_type === "BH"} onClick={() => set({ rto_type: "BH" })} title="BH series" note="For eligible employees transferable across states" />
                <Radio on={choices.rto_type === "SCRAP"} onClick={() => set({ rto_type: "SCRAP" })} title="With scrap certificate" note="Tax rebate for scrapping your old vehicle" />
              </>
            )}
          </div>
        </Step>

        <Step n={5} title="Insurance and warranty">
          <select value={choices.insurance_option} onChange={(e) => set({ insurance_option: e.target.value })} className={`${field} sm:w-80`}>
            {Object.entries(variant.insurance_options).map(([k, v]) => (
              <option key={k} value={k}>{insuranceLabel(k)} insurance: {inr(v)}</option>
            ))}
            <option value="none">I will arrange my own insurance</option>
          </select>
          {variant.extended_warranty != null && (
            <div className="mt-3">
              <Check checked={choices.extended_warranty} onChange={(v) => set({ extended_warranty: v })}
                label={`Extended warranty (5th year): ${inr(variant.extended_warranty)}`} />
            </div>
          )}
        </Step>

        {variant.accessories.length > 0 && (
          <Step n={6} title="Accessories" note="Optional. Fitted before delivery.">
            <div className="space-y-2">
              {variant.accessories.map((a) => (
                <Check key={a.id} checked={choices.accessory_ids.includes(a.id)}
                  onChange={(on) => set({ accessory_ids: on ? [...choices.accessory_ids, a.id] : choices.accessory_ids.filter((x) => x !== a.id) })}
                  label={`${a.name}${a.is_pack ? " (pack)" : ""}: ${inr(a.price)}`} />
              ))}
            </div>
          </Step>
        )}
      </div>

      <div className="lg:col-span-2">
        <div ref={summaryRef} className="sticky top-24 scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="-mt-2 mb-3 hidden aspect-[16/9] lg:block">
            <CarPhoto key={photo ?? "car"} slug={m.slug} body={m.body} src={photo} alt="" className="h-full w-full" artClassName="mx-auto h-full text-slate-600" />
          </div>
          <p className="text-sm text-slate-500">On-road price, {catalogue.model.name}</p>
          {quote && <p className="font-semibold text-slate-900">{quote.variant} · {quote.colour}</p>}
          {quoteError && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{quoteError}</p>}
          {quote && (
            <div className={quoting ? "opacity-50 transition" : "transition"}>
              <dl className="mt-4 space-y-2 text-sm">
                {quote.line_items.map((l, i) => (
                  <div key={i} className="flex justify-between gap-4">
                    <dt className="text-slate-600">{l.label}</dt>
                    <dd className={Number(l.amount) < 0 ? "font-medium text-emerald-700" : "text-slate-900"}>
                      {Number(l.amount) < 0 ? `− ${inr(-l.amount)}` : inr(l.amount)}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 flex items-baseline justify-between border-t border-slate-200 pt-4">
                <span className="font-semibold">On-road price</span>
                <span className="text-2xl font-bold text-slate-900">{inr(quote.total)}</span>
              </div>
              {Number(quote.savings) > 0 && <p className="mt-1 text-right text-sm font-semibold text-emerald-700">You save {inr(quote.savings)} with offers</p>}
              <Emi total={quote.total} />
              <p className="mt-3 text-xs text-slate-500">
                Price for Rajasthan as of {new Date(quote.as_of).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.
                Offers are subject to eligibility and documents; the price on the invoice date applies.
              </p>
            </div>
          )}
          {!quote && !quoteError && <p className="py-8 text-center text-sm text-slate-500">Working out your price…</p>}

          {quote && !booking && (
            <div className="mt-5 space-y-2">
              {Number(quote.booking_amount) > 0 && (
                <button type="button" onClick={book} disabled={quoting || Boolean(quoteError)}
                  className="w-full rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                  Book online for {inr(quote.booking_amount)}
                </button>
              )}
              <Link to={`/test-drive?model=${encodeURIComponent(catalogue.model.name)}`}
                className="block w-full rounded-lg border border-slate-300 px-5 py-3 text-center text-sm font-semibold text-slate-800 hover:border-red-300">
                Book a test drive
              </Link>
              <a href={shareLink(quote)} target="_blank" rel="noopener noreferrer"
                className="block w-full rounded-lg border border-emerald-300 px-5 py-3 text-center text-sm font-semibold text-emerald-700 hover:bg-emerald-50">
                Share this price on WhatsApp
              </a>
              {SITE.salesPhone && <a href={telHref(SITE.salesPhone)} className="block text-center text-sm font-semibold text-red-600">Talk to sales: {SITE.salesPhone}</a>}
            </div>
          )}
          {quote && booking && (
            <BookPanel session={session} choices={choices} quote={quote} amount={quote.booking_amount}
              onCancel={() => setBooking(false)} onExpired={onExpired} />
          )}
        </div>
      </div>

      {quote && !booking && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <button type="button" onClick={toSummary} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-xs text-slate-500">{quote.variant} · on-road</span>
              <span className={`block text-lg font-bold text-slate-900 ${quoting ? "opacity-50" : ""}`}>{inr(quote.total)}</span>
              <span className="text-xs font-semibold text-red-600">See breakdown ↓</span>
            </button>
            {Number(quote.booking_amount) > 0 && (
              <button type="button" onClick={book} disabled={quoting || Boolean(quoteError)}
                className="shrink-0 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                Book for {inr(quote.booking_amount)}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// A rough monthly instalment, so the price reads in the terms most buyers think in. The bank sets
// the real one; the finance page lets the customer change the numbers.
const EMI_SHARE = 0.8;
const EMI_RATE = 9; // % a year
const EMI_YEARS = 5;
function Emi({ total }: { total: number }) {
  const loan = Number(total) * EMI_SHARE;
  const r = EMI_RATE / 1200;
  const n = EMI_YEARS * 12;
  const emi = (loan * r * (1 + r) ** n) / ((1 + r) ** n - 1);
  if (!Number.isFinite(emi) || emi <= 0) return null;
  return (
    <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-slate-600">EMI from</span>
        <span className="font-semibold text-slate-900">{inr(emi)}/month</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        On a loan of {inr(loan)} ({EMI_SHARE * 100}% of on-road) for {EMI_YEARS} years at {EMI_RATE}% a year. Indicative only.{" "}
        <Link to="/finance" className="font-semibold text-red-600">Finance options</Link>
      </p>
    </div>
  );
}

function shareLink(q: Quote) {
  const lines = [
    `${q.model} ${q.variant.replace(q.model, "").trim()} (${q.colour})`,
    `On-road price in Rajasthan: ${inr(q.total)}`,
    Number(q.savings) > 0 ? `Including offers of ${inr(q.savings)}` : "",
    `From ${SITE.brand}: ${window.location.origin}${window.location.pathname}`,
  ].filter(Boolean);
  return `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
}

function Step({ n, title, note, children }: { n: number; title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs text-white">{n}</span>
        {title}
      </h3>
      {note && <p className="mt-1 text-sm text-slate-600">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-red-600" />
      <span>{label}</span>
    </label>
  );
}

function Radio({ on, onClick, title, note }: { on: boolean; onClick: () => void; title: string; note: string }) {
  return (
    <button type="button" onClick={onClick}
      className={`rounded-xl border p-3 text-left ${on ? "border-red-600 bg-red-50 ring-1 ring-red-600" : "border-slate-200 hover:border-red-300"}`}>
      <span className="block text-sm font-semibold text-slate-900">{title}</span>
      <span className="mt-0.5 block text-xs text-slate-500">{note}</span>
    </button>
  );
}

// ---------- step 3: book and pay ----------

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCheckout = { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckout;
  }
}

let checkoutScript: Promise<void> | null = null;
function loadCheckout() {
  checkoutScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => {
      checkoutScript = null;
      reject(new Error("Could not load the payment page. Please check your internet and try again."));
    };
    document.body.appendChild(s);
  });
  return checkoutScript;
}

type Order = { key_id: string; order_id: string; amount_paise: number; currency: string; ref: string; name: string; mobile: string; email: string | null; description: string };

// What the customer sees once the booking is paid (or, with online payment off, requested): the
// reference to quote, and exactly what happens next, so nobody has to ring to ask.
function Confirmation({ paid, reference, amount, quote, name, showroom }: { paid: boolean; reference: string | null; amount: number; quote: Quote; name: string; showroom: string | null }) {
  const ref0 = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref0.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const steps = paid
    ? [
        ["Today", `Our sales team calls ${name.split(" ")[0]} to confirm the variant, colour and offers.`],
        ["Within 2 days", "Share KYC (Aadhaar, PAN, a photo) and choose cash or a loan; we arrange the bank."],
        ["Delivery", "We give you a delivery date once the car is allotted, and call before it is ready."],
      ]
    : [
        ["Today", `Our sales team calls ${name.split(" ")[0]} to take the booking amount and confirm the details.`],
        ["Then", "Share KYC (Aadhaar, PAN, a photo) and choose cash or a loan; we arrange the bank."],
      ];
  const text = paid
    ? `I have booked the ${quote.variant} (${quote.colour}) at ${SITE.brand}. Booking reference ${reference}.`
    : `I have asked ${SITE.brand} to book the ${quote.variant} (${quote.colour}), on-road ${inr(quote.total)}.`;
  return (
    <div ref={ref0} className="mt-5 scroll-mt-24 overflow-hidden rounded-2xl border border-emerald-200 bg-white">
      <div className="bg-emerald-600 px-5 py-5 text-white">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-xl">✓</div>
        <p className="mt-3 text-xl font-bold">{paid ? `Your ${quote.model} is booked!` : "We have your booking request"}</p>
        <p className="mt-1 text-sm text-emerald-50">
          {quote.variant} · {quote.colour}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-b border-slate-100 px-5 py-4 text-sm">
        {paid && reference && (
          <div className="col-span-2">
            <dt className="text-xs text-slate-500">Booking reference</dt>
            <dd className="font-mono text-lg font-semibold text-slate-900">{reference}</dd>
          </div>
        )}
        {paid && (
          <div>
            <dt className="text-xs text-slate-500">Paid</dt>
            <dd className="font-semibold text-slate-900">{inr(amount)}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-slate-500">On-road price</dt>
          <dd className="font-semibold text-slate-900">{inr(quote.total)}</dd>
        </div>
        {showroom && (
          <div className={paid ? "col-span-2" : ""}>
            <dt className="text-xs text-slate-500">Showroom</dt>
            <dd className="font-semibold text-slate-900">{showroom}</dd>
          </div>
        )}
      </dl>
      <div className="px-5 py-4">
        <p className="text-sm font-semibold text-slate-900">What happens next</p>
        <ol className="mt-3 space-y-3">
          {steps.map(([when, what], i) => (
            <li key={when} className="flex gap-3 text-sm">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{i + 1}</span>
              <span>
                <span className="block font-semibold text-slate-900">{when}</span>
                <span className="text-slate-600">{what}</span>
              </span>
            </li>
          ))}
        </ol>
        {paid && <p className="mt-4 text-xs text-slate-500">The booking amount is adjusted against the price of the car. A receipt is sent to your email if you gave one. See the <Link to="/booking-terms" className="underline">booking terms</Link>.</p>}
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-emerald-300 px-4 py-2.5 text-center text-sm font-semibold text-emerald-700 hover:bg-emerald-50">
            Share on WhatsApp
          </a>
          {SITE.salesPhone ? (
            <a href={telHref(SITE.salesPhone)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-center text-sm font-semibold text-slate-800">
              Call {SITE.salesPhone}
            </a>
          ) : (
            <Link to="/" className="rounded-lg border border-slate-300 px-4 py-2.5 text-center text-sm font-semibold text-slate-800">Back to home</Link>
          )}
        </div>
      </div>
    </div>
  );
}

function BookPanel({ session, choices, quote, amount, onCancel, onExpired }: {
  session: Session;
  choices: Choices;
  quote: Quote;
  amount: number;
  onCancel: () => void;
  onExpired: () => void;
}) {
  const outlets = useOutlets();
  const [outletId, setOutletId] = useState(session.outletId ?? "");
  const [email, setEmail] = useState("");
  const [agree, setAgree] = useState(false);
  const [state, setState] = useState<"form" | "paying" | "verifying" | "done" | "offline">("form");
  const [error, setError] = useState<string | null>(null);
  const [ref, setRef] = useState<string | null>(null);

  async function requestCall() {
    // Online payment is switched off: hand the booking to sales as a call-back with the quote.
    await supabase.rpc("submit_website_lead", {
      p_kind: "callback",
      p_name: session.name,
      p_mobile: session.mobile,
      p_email: email || null,
      p_model: quote.model,
      p_outlet_id: outletId || null,
      p_message: `Wants to book online: ${quote.variant}, ${quote.colour}. On-road ${inr(quote.total)}.`,
      p_page: window.location.pathname,
    });
    setState("offline");
  }

  async function pay() {
    if (!outletId) return setError("Please choose the showroom you will buy from.");
    if (!agree) return setError("Please accept the booking terms.");
    setError(null);
    setState("paying");
    try {
      const order = await bookingCall<Order>({ action: "create", token: session.token, selections: choices, outlet_id: outletId, email: email || null });
      await loadCheckout();
      if (!window.Razorpay) throw new Error("Could not load the payment page. Please try again.");
      const rzp = new window.Razorpay({
        key: order.key_id,
        order_id: order.order_id,
        amount: order.amount_paise,
        currency: order.currency,
        name: SITE.legalName,
        description: order.description,
        prefill: { name: order.name, contact: `+91${order.mobile}`, email: order.email ?? undefined },
        notes: { booking_ref: order.ref },
        theme: { color: "#dc2626" },
        modal: { ondismiss: () => setState((s) => (s === "paying" ? "form" : s)) },
        handler: async (r: RazorpayResponse) => {
          setState("verifying");
          try {
            const done = await bookingCall<{ ref: string }>({ action: "verify", ...r });
            setRef(done.ref);
            setState("done");
          } catch (e) {
            setError(`${(e as Error).message} Your payment reference is ${r.razorpay_payment_id}.`);
            setState("form");
          }
        },
      });
      rzp.on("payment.failed", (r) => setError(r.error?.description ?? "The payment did not go through. You have not been charged."));
      rzp.open();
    } catch (e) {
      const err = e as Error & { code?: string };
      if (err instanceof SessionExpired) return onExpired();
      if (err.code === "PAYMENT_OFF") return requestCall();
      setError(err.message);
      setState("form");
    }
  }

  const outletName = outlets.find((o) => o.id === outletId)?.name;
  if (state === "done" || state === "offline") {
    return <Confirmation paid={state === "done"} reference={ref} amount={amount} quote={quote} name={session.name} showroom={outletName ? outletShortName(outletName) : null} />;
  }

  return (
    <div className="mt-5 space-y-3 border-t border-slate-200 pt-5">
      <p className="text-sm font-semibold text-slate-900">Book your {quote.variant}</p>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-600">Showroom *</span>
        <select value={outletId} onChange={(e) => setOutletId(e.target.value)} className={field}>
          <option value="">Choose a showroom</option>
          {outlets.map((o) => (
            <option key={o.id} value={o.id}>{outletShortName(o.name)}{o.city && !o.name.toLowerCase().includes(o.city.toLowerCase()) ? `, ${o.city}` : ""}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-600">Email (for the receipt)</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" className={field} />
      </label>
      <label className="flex items-start gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 accent-red-600" />
        <span>
          I am booking the {quote.model} {quote.variant.replace(quote.model, "").trim()} ({quote.colour}) with a booking amount of {inr(amount)}, adjusted against the price of the car.
          The on-road price and offers are confirmed by the showroom at invoicing. See the <Link to="/booking-terms" className="underline">booking terms</Link>.
        </span>
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="button" onClick={pay} disabled={state !== "form"}
        className="w-full rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
        {state === "paying" ? "Opening payment…" : state === "verifying" ? "Confirming payment…" : `Pay ${inr(amount)} and book`}
      </button>
      <button type="button" onClick={onCancel} disabled={state !== "form"} className="w-full text-sm text-slate-600 hover:text-slate-900">
        Back to price
      </button>
    </div>
  );
}

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import type { BodyType, CarModel } from "./models";
import { MODEL_NAMES, MODELS } from "./models";
import { MEDIA } from "./media";
import { carPhoto } from "./photos";

export { carPhoto, colourPhoto } from "./photos";

// ---------- showrooms (live from the outlets master, public fields only) ----------

export type Outlet = { id: string; name: string; city: string | null; state: string | null; address: string | null };

let outletsCache: Promise<Outlet[]> | null = null;
export function useOutlets() {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  useEffect(() => {
    outletsCache ??= Promise.resolve(supabase.rpc("public_outlets")).then(({ data, error }) => {
      if (error) {
        outletsCache = null;
        return [];
      }
      return (data as Outlet[]) ?? [];
    });
    let live = true;
    outletsCache.then((o) => live && setOutlets(o));
    return () => {
      live = false;
    };
  }, []);
  return outlets;
}

// "Rajesh Toyota - Tonk Road" → "Tonk Road"
export const outletShortName = (name: string) => name.replace(/^.*?-\s*/, "");

// ---------- car artwork (simple silhouettes, so the site needs no image files) ----------

const SHAPES: Record<BodyType, string> = {
  Hatchback: "M30 98 L42 70 Q50 56 72 54 L150 50 Q178 50 196 66 L222 82 Q252 86 262 96 L262 108 L30 108 Z",
  Sedan: "M22 100 L34 84 Q60 76 92 60 Q108 52 140 52 L178 54 Q196 56 214 72 L232 82 Q262 86 270 98 L270 110 L22 110 Z",
  SUV: "M22 100 L26 64 Q30 46 52 44 L184 42 Q204 42 218 60 L234 78 Q262 82 270 94 L270 110 L22 110 Z",
  MPV: "M22 100 L24 60 Q28 40 54 38 L176 38 Q198 40 216 58 L238 78 Q264 84 270 96 L270 110 L22 110 Z",
  Pickup: "M20 100 L22 78 L120 76 L124 52 Q128 44 146 44 L190 44 Q206 46 216 62 L234 78 Q262 82 270 94 L270 110 L20 110 Z",
};

export function CarArt({ body, className = "" }: { body: BodyType; className?: string }) {
  return (
    <svg viewBox="0 0 292 130" className={className} aria-hidden>
      <ellipse cx="146" cy="118" rx="128" ry="6" fill="#000" opacity="0.08" />
      <path d={SHAPES[body]} fill="currentColor" />
      <circle cx="78" cy="108" r="17" fill="#1f2937" />
      <circle cx="78" cy="108" r="7" fill="#d1d5db" />
      <circle cx="218" cy="108" r="17" fill="#1f2937" />
      <circle cx="218" cy="108" r="7" fill="#d1d5db" />
    </svg>
  );
}

// ---------- car photos (Toyota's own model and colour pictures, see media.ts) ----------

/** A car photo. Toyota's image servers fail now and then, so each picture is tried twice, then
 *  Toyota's brochure picture of the model, then the drawn silhouette. */
export function CarPhoto({ slug, body, src, alt, className = "", artClassName = "" }: {
  slug: string; body: BodyType; src?: string | null; alt: string; className?: string; artClassName?: string;
}) {
  const tries = useMemo(() => {
    const urls = [...new Set([src ?? carPhoto(slug), MEDIA[slug]?.car].filter((u): u is string => Boolean(u)))];
    return urls.flatMap((u) => [u, `${u}${u.includes("?") ? "&" : "?"}retry=1`]);
  }, [slug, src]);
  const [n, setN] = useState(0);
  const [waiting, setWaiting] = useState(false); // between a failed try and the next: hide the broken-image icon
  useEffect(() => setN(0), [tries]);
  if (n >= tries.length) return <CarArt body={body} className={artClassName || `${className} ${tintFor(slug)}`} />;
  return (
    <img src={tries[n]} alt={alt} decoding="async" className={`object-contain ${waiting ? "invisible" : ""} ${className}`}
      onError={() => {
        setWaiting(true);
        setTimeout(() => {
          setWaiting(false);
          setN((x) => x + 1);
        }, n % 2 === 0 ? 800 : 0);
      }} />
  );
}

const TINTS = ["text-red-600", "text-slate-700", "text-zinc-400", "text-slate-900", "text-red-800", "text-stone-500"];
export const tintFor = (slug: string) => TINTS[[...slug].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];

export function ModelCard({ m }: { m: CarModel }) {
  return (
    <Link
      to={`/cars/${m.slug}`}
      className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:border-red-200 hover:shadow-lg"
    >
      <div className="flex aspect-[16/9] items-center justify-center overflow-hidden rounded-xl bg-gradient-to-b from-slate-50 to-slate-100 px-2">
        <CarPhoto slug={m.slug} body={m.body} alt={m.name} className="h-full w-full transition duration-300 group-hover:scale-105" artClassName={`mx-auto h-24 w-full ${tintFor(m.slug)}`} />
      </div>
      <div className="mt-4 flex items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">{m.name}</h3>
        <span className="text-xs text-slate-500">{m.body}</span>
      </div>
      <p className="mt-1 text-sm text-slate-600">{m.tagline}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {m.fuels.map((f) => (
          <span key={f} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{f}</span>
        ))}
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{m.seats} seats</span>
      </div>
      <div className="mt-4 flex items-center justify-between text-sm font-semibold">
        <span className="text-red-600 group-hover:underline">Explore →</span>
        <span className="text-slate-500">{(MEDIA[m.slug]?.colours.length ?? 0) > 1 ? `${MEDIA[m.slug].colours.length} colours` : ""}</span>
      </div>
    </Link>
  );
}

// ---------- layout bits ----------

export function Section({ id, title, note, children, tone = "white" }: { id?: string; title?: string; note?: ReactNode; children: ReactNode; tone?: "white" | "grey" }) {
  return (
    <section id={id} className={tone === "grey" ? "bg-slate-50" : "bg-white"}>
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        {title && <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</h2>}
        {note && <p className="mt-2 max-w-2xl text-slate-600">{note}</p>}
        <div className={title || note ? "mt-8" : ""}>{children}</div>
      </div>
    </section>
  );
}

export function PageHero({ title, note }: { title: string; note?: string }) {
  return (
    <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-red-900 text-white">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        {note && <p className="mt-3 max-w-2xl text-slate-200">{note}</p>}
      </div>
    </div>
  );
}

// ---------- the lead form (every customer request goes through submit_website_lead) ----------

export type LeadKind = "enquiry" | "test_drive" | "service" | "callback" | "exchange" | "finance";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100";
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

// What happens after each kind of request, said plainly on the thank-you card.
const NEXT: Record<LeadKind, { title: string; note: string }> = {
  enquiry: { title: "Thank you! We will call you.", note: "A sales consultant calls you, usually within an hour in working hours (10 am to 7 pm), with prices, offers and availability." },
  test_drive: { title: "Your test drive request is in.", note: "We call you to confirm the time and the car. Bring your driving licence; we can also come to your home." },
  service: { title: "Your service request is in.", note: "Our service advisor calls you to confirm the slot and the work. Pick-up and drop can be arranged." },
  callback: { title: "Thank you! We will call you back.", note: "Usually within an hour in working hours (10 am to 7 pm)." },
  exchange: { title: "We have your car's details.", note: "Our evaluator calls you to fix a time to see the car. The valuation is free and you are under no obligation." },
  finance: { title: "We have your finance request.", note: "Our finance team calls you with loan options from several banks and the documents needed." },
};

export function LeadForm({
  kind,
  title,
  submitLabel = "Submit",
  model,
  showModel = true,
  showOutlet = true,
  showDate = false,
  dateLabel = "Preferred date",
  showReg = false,
  showMessage = false,
  messageLabel = "Anything we should know?",
  compact = false,
}: {
  kind: LeadKind;
  title?: string;
  submitLabel?: string;
  model?: string;
  showModel?: boolean;
  showOutlet?: boolean;
  showDate?: boolean;
  dateLabel?: string;
  showReg?: boolean;
  showMessage?: boolean;
  messageLabel?: string;
  compact?: boolean;
}) {
  const outlets = useOutlets();
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [sentModel, setSentModel] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const get = (k: string) => ((fd.get(k) as string | null) ?? "").trim() || null;
    const mobile = (get("mobile") ?? "").replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!fd.get("consent")) {
      setError("Please allow us to contact you about this request.");
      return;
    }
    setError(null);
    setState("sending");
    const { error } = await supabase.rpc("submit_website_lead", {
      p_kind: kind,
      p_name: get("name"),
      p_mobile: mobile,
      p_email: get("email"),
      p_model: get("model") ?? model ?? null,
      p_outlet_id: get("outlet"),
      p_city: get("city"),
      p_preferred_date: get("date"),
      p_vehicle_reg: get("reg"),
      p_message: get("message"),
      p_page: window.location.pathname,
    });
    if (error) {
      setState("idle");
      setError(error.message.includes("fetch") ? "Could not send. Please check your connection and try again." : error.message);
      return;
    }
    setSentModel(get("model") ?? model ?? null);
    setState("done");
  }

  if (state === "done") {
    const next = NEXT[kind];
    const sentSlug = MODELS.find((m) => m.name === sentModel)?.slug;
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-lg text-white">✓</div>
        <p className="mt-3 text-lg font-semibold text-emerald-900">{next.title}</p>
        <p className="mt-1 text-sm text-emerald-800">{next.note}</p>
        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          {kind !== "service" && (
            <Link to={sentSlug ? `/cars/${sentSlug}/price` : "/price"} className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">
              See the on-road price meanwhile
            </Link>
          )}
          <button type="button" onClick={() => setState("idle")} className="font-medium text-emerald-900 underline">
            Send another request
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className={`rounded-2xl border border-slate-200 bg-white ${compact ? "p-5" : "p-6 shadow-sm"}`}>
      {title && <h3 className="mb-4 text-lg font-semibold text-slate-900">{title}</h3>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Full name *</span>
          <input name="name" required minLength={2} maxLength={100} autoComplete="name" className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Mobile number *</span>
          <input name="mobile" required inputMode="numeric" autoComplete="tel" placeholder="10-digit mobile" maxLength={14} className={field} />
        </label>
        {!compact && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Email</span>
            <input name="email" type="email" maxLength={200} autoComplete="email" className={field} />
          </label>
        )}
        {showModel && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">{kind === "service" ? "Your car" : "Model"}</span>
            <select name="model" defaultValue={model ?? ""} className={field}>
              <option value="">{kind === "service" ? "Select your Toyota" : "Select a model"}</option>
              {MODEL_NAMES.map((n) => (
                <option key={n}>{n}</option>
              ))}
              {kind === "service" && <option>Other Toyota</option>}
            </select>
          </label>
        )}
        {showOutlet && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Nearest showroom</span>
            <select name="outlet" defaultValue="" className={field}>
              <option value="">Any / not sure</option>
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>{outletShortName(o.name)}{o.city && !o.name.toLowerCase().includes(o.city.toLowerCase()) ? `, ${o.city}` : ""}</option>
              ))}
            </select>
          </label>
        )}
        {!compact && !showOutlet && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">City</span>
            <input name="city" maxLength={100} autoComplete="address-level2" className={field} />
          </label>
        )}
        {showDate && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">{dateLabel}</span>
            <input name="date" type="date" min={today()} className={field} />
          </label>
        )}
        {showReg && (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Registration number</span>
            <input name="reg" maxLength={20} placeholder="RJ14 AB 1234" className={`${field} uppercase`} />
          </label>
        )}
        {showMessage && (
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">{messageLabel}</span>
            <textarea name="message" rows={3} maxLength={1000} className={field} />
          </label>
        )}
      </div>
      <label className="mt-4 flex items-start gap-2 text-xs text-slate-600">
        <input type="checkbox" name="consent" defaultChecked className="mt-0.5 accent-red-600" />
        <span>I agree to be contacted by Rajesh Toyota by call, SMS or WhatsApp about this request.</span>
      </label>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={state === "sending"}
        className="mt-4 w-full rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60 sm:w-auto"
      >
        {state === "sending" ? "Sending…" : submitLabel}
      </button>
    </form>
  );
}

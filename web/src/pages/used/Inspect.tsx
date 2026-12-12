import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { ErrorBox, Loaded, inr, rpc, todayIst } from "@/ui";
import { useAction } from "@/pages/bookings/hold-cancel/shared";
import type { Card } from "./DealPanel";
import { lakh, uploadPhoto, useSigned } from "./shared";

// The evaluator's inspection on the phone (docs/ui-briefs/12): one step at a time, a photo for each
// checkpoint, big finding buttons, red-flag toggles, the RC details and a value next to the guide.
// Drafts save as the evaluator moves between steps, so a lost signal loses nothing.

const CHECKLIST = [
  "Front bumper", "Bonnet", "Front-left fender", "Front-right fender", "Left doors", "Right doors", "Roof", "Boot lid", "Rear bumper",
  "A-pillars", "B-pillars", "C-pillars", "Apron / chassis rails", "Floor & boot floor", "Radiator support", "Engine & gearbox",
  "Suspension & steering", "Electricals & AC",
];
const HINTS: Record<number, string> = {
  1: "Check paint shade and gaps to the headlamps.",
  2: "Open it: look at the hinges and bolt heads for spanner marks.",
  10: "Peel back the door rubber; look for weld spots or filler.",
  11: "Peel back the door rubber; look for weld spots or filler.",
  12: "Open the boot; check the inner panels behind the tail lamps.",
  13: "Look under the bonnet along both rails for ripples.",
  14: "Lift the boot mat; look for rust, water marks or welds.",
  16: "Cold start: smoke, knocks, oil leaks, gear engagement.",
  18: "All windows, lights, AC cooling, infotainment, warning lamps.",
};
const OUTSIDE = ["Front", "Back", "Left side", "Right side"];
const INTERIOR = ["Dashboard & odometer", "Front seats", "Rear seats", "Boot"];
const RED_FLAGS = [
  ["flood_damage", "Flood damage"], ["fire_damage", "Fire damage"], ["chassis_repair", "Chassis repaired"], ["airbag_deployed", "Airbag deployed"],
  ["odometer_tampered", "Odometer tampered"], ["engine_replaced", "Engine replaced"], ["pillar_repair", "Pillar repaired"], ["structural_damage", "Structural damage"],
] as const;
const FINDINGS = [
  { id: "none", label: "OK", cls: "bg-emerald-600 text-white", idle: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  { id: "suspected", label: "Suspected", cls: "bg-amber-500 text-white", idle: "bg-amber-50 text-amber-900 ring-amber-200" },
  { id: "confirmed", label: "Repaired / damaged", cls: "bg-red-600 text-white", idle: "bg-red-50 text-red-800 ring-red-200" },
];

type Item = { finding?: string; note?: string; photo?: string };
type Insp = { checklist: Record<string, Item>; interior: Record<string, Item>; damage: Record<string, Item>; red_flags: string[]; is_draft: boolean; accidental_override: boolean; override_reason: string | null };

const STEPS = ["Car & RC", "Outside", "Checkpoints", "Interior", "Damage", "Red flags", "Value"];

export default function InspectCar() {
  const { id = "" } = useParams();
  const q = useQuery(async () => {
    const [card, insp] = await Promise.all([
      rpc<Card>("exchange_card", { p_id: id }, { refresh: false }),
      supabase.from("used_car_inspections").select("checklist, interior, damage, red_flags, is_draft, accidental_override, override_reason").eq("evaluation_id", id).maybeSingle(),
    ]);
    return { card, insp: must(insp) as Insp | null };
  }, [id]);
  return (
    <div className="mx-auto max-w-md">
      <Loaded q={q}>{({ card, insp }) => <Flow key={id} c={card} saved={insp} />}</Loaded>
    </div>
  );
}

function Flow({ c, saved }: { c: Card; saved: Insp | null }) {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [point, setPoint] = useState(() => {
    const first = CHECKLIST.findIndex((_, i) => !saved?.checklist?.[String(i + 1)]?.finding);
    return first < 0 ? 0 : first;
  });
  const [rc, setRc] = useState({
    variant: c.variant ?? "", fuel: c.fuel ?? "", transmission: c.transmission ?? "", mfg_year: c.mfg_year ? String(c.mfg_year) : "",
    odometer_km: c.odometer_km ? String(c.odometer_km) : "", owners: c.owners ? String(c.owners) : "", colour: c.colour ?? "",
    insurance_valid_till: c.insurance_valid_till ?? "", hypothecated_to: c.hypothecated_to ?? "",
  });
  const [outside, setOutside] = useState<string[]>(c.photo_paths ?? []);
  const [check, setCheck] = useState<Record<string, Item>>(saved?.checklist ?? {});
  const [interior, setInterior] = useState<Record<string, Item>>(saved?.interior ?? {});
  const [damage, setDamage] = useState<Record<string, Item>>(saved?.damage ?? {});
  const [flags, setFlags] = useState<string[]>(saved?.red_flags ?? []);
  const [override, setOverride] = useState(saved?.accidental_override ?? false);
  const [reason, setReason] = useState(saved?.override_reason ?? "");
  const [price, setPrice] = useState(c.evaluator_price ? String(c.evaluator_price) : "");
  const [remarks, setRemarks] = useState(c.remarks ?? "");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const dirty = useRef(false);
  const a = useAction();
  const finalised = saved != null && !saved.is_draft;
  const valueOpen = ["requested", "evaluated", "negotiating"].includes(c.status);

  const answered = CHECKLIST.filter((_, i) => check[String(i + 1)]?.finding).length;
  const findings = Object.values(check).filter((x) => x.finding === "suspected" || x.finding === "confirmed").length;
  const accidental = flags.length > 0 || findings > 0;
  const mark = <T,>(set: (f: (x: T) => T) => void) => (f: (x: T) => T) => {
    dirty.current = true;
    set(f);
  };
  const setC = mark(setCheck);

  const payload = () => ({ checklist: check, interior, damage, red_flags: flags, accidental_override: accidental && override, override_reason: accidental && override ? reason : null });
  const saveDraft = async () => {
    if (!dirty.current || finalised) return;
    await rpc("save_used_car_inspection", { p_id: c.id, p: payload(), p_final: false }, { refresh: false });
    dirty.current = false;
    setSavedAt(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }));
  };
  const go = (n: number) =>
    a.run(async () => {
      await saveDraft();
      setStep(n);
      window.scrollTo({ top: 0 });
    });

  const problems = [
    outside.filter(Boolean).length < 4 && "Take the 4 outside photos",
    answered < 18 && `Answer all 18 checkpoints (${answered} done)`,
    accidental && override && !reason.trim() && "Give the reason for the override",
    valueOpen && !(Number(price) > 0) && "Enter your value",
  ].filter(Boolean) as string[];

  const submit = () =>
    a.run(async () => {
      if (problems.length) throw new Error(problems.join(" · "));
      if (valueOpen) {
        await rpc("record_evaluation", { p_id: c.id, p: { ...rc, evaluator_price: Number(price), remarks, photo_paths: outside.filter(Boolean) } }, { refresh: false });
      }
      if (!finalised || c.can_approve) await rpc("save_used_car_inspection", { p_id: c.id, p: payload(), p_final: true });
      nav(`/used-cars/exchange/board?car=${c.id}`);
    });

  return (
    <div className="pb-28">
      <div className="sticky top-0 z-10 -mx-4 bg-white/95 px-4 pb-2 pt-2 backdrop-blur">
        <div className="flex items-center justify-between">
          <Link to={`/used-cars/exchange/board?car=${c.id}`} className="text-sm text-slate-500">
            ‹ Board
          </Link>
          <span className="text-xs text-slate-500">{savedAt ? `Draft saved ${savedAt}` : finalised ? "Final" : saved ? "Draft" : "New"}</span>
        </div>
        <p className="font-mono text-lg font-semibold text-slate-900">{c.reg_no}</p>
        <p className="-mt-0.5 text-sm text-slate-600">
          {[c.make, c.model].join(" ")} · {c.customer_name}
        </p>
        <div className="mt-2 flex gap-1">
          {STEPS.map((s, i) => (
            <button key={s} type="button" onClick={() => go(i)} className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-slate-700" : i === step ? "bg-blue-600" : "bg-slate-200"}`} aria-label={s} />
          ))}
        </div>
        <p className="mt-1 text-xs font-medium text-slate-700">
          {step + 1}/{STEPS.length} · {STEPS[step]}
        </p>
      </div>
      {finalised && !c.can_approve && <p className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">The inspection is final. The Outlet Head can change it; you can still review it.</p>}

      <div className="mt-3">
        {step === 0 && <RcStep rc={rc} setRc={(f) => { dirty.current = true; setRc(f); }} />}
        {step === 1 && <OutsideStep id={c.id} paths={outside} setPaths={setOutside} />}
        {step === 2 && <PointStep id={c.id} point={point} setPoint={setPoint} check={check} setCheck={setC} answered={answered} />}
        {step === 3 && <PhotoSlots id={c.id} labels={INTERIOR} items={interior} set={mark(setInterior)} help="Four photos inside the car." />}
        {step === 4 && <PhotoSlots id={c.id} labels={Array.from({ length: 8 }, (_, i) => `Damage ${i + 1}`)} items={damage} set={mark(setDamage)} help="Close-ups of any dent, scratch or repair. Skip if the car is clean." withNote />}
        {step === 5 && (
          <FlagsStep flags={flags} setFlags={mark(setFlags)} accidental={accidental} findings={findings} override={override} setOverride={(v) => { dirty.current = true; setOverride(v); }} reason={reason} setReason={(v) => { dirty.current = true; setReason(v); }} />
        )}
        {step === 6 && <ValueStep c={c} price={price} setPrice={setPrice} remarks={remarks} setRemarks={setRemarks} accidental={accidental && !override} problems={problems} valueOpen={valueOpen} />}
      </div>

      {a.error && <div className="mt-3"><ErrorBox message={a.error} /></div>}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-4 py-3 md:sticky md:-mx-4">
        <div className="mx-auto flex max-w-md gap-2">
          <button type="button" disabled={step === 0 || a.busy} onClick={() => go(step - 1)} className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 disabled:opacity-40">
            Back
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" disabled={a.busy} onClick={() => go(step + 1)} className="flex-1 rounded-lg bg-slate-900 py-3 text-sm font-semibold text-white disabled:opacity-50">
              {a.busy ? "Saving…" : `Next: ${STEPS[step + 1]}`}
            </button>
          ) : (
            <button type="button" disabled={a.busy} onClick={submit} className="flex-1 rounded-lg bg-emerald-700 py-3 text-sm font-semibold text-white disabled:opacity-50">
              {a.busy ? "Submitting…" : valueOpen ? "Submit inspection & value" : "Finalise inspection"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- steps ----------

const big = "w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base";

function L({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

type Rc = { variant: string; fuel: string; transmission: string; mfg_year: string; odometer_km: string; owners: string; colour: string; insurance_valid_till: string; hypothecated_to: string };
function RcStep({ rc, setRc }: { rc: Rc; setRc: (f: (x: Rc) => Rc) => void }) {
  const s = (k: keyof Rc) => (e: { target: { value: string } }) => setRc((x) => ({ ...x, [k]: e.target.value }));
  const pills = (k: keyof Rc, opts: string[]) => (
    <div className="flex flex-wrap gap-2">
      {opts.map((o) => (
        <button key={o} type="button" onClick={() => setRc((x) => ({ ...x, [k]: x[k] === o ? "" : o }))} className={`rounded-full px-4 py-2 text-sm ring-1 ${rc[k] === o ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300"}`}>
          {o}
        </button>
      ))}
    </div>
  );
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">From the RC and the car itself.</p>
      <div className="grid grid-cols-2 gap-3">
        <L label="Year (RC)"><input inputMode="numeric" value={rc.mfg_year} onChange={s("mfg_year")} className={big} /></L>
        <L label="Odometer km"><input inputMode="numeric" value={rc.odometer_km} onChange={s("odometer_km")} className={big} /></L>
        <L label="Owners (RC)"><input inputMode="numeric" value={rc.owners} onChange={s("owners")} className={big} /></L>
        <L label="Colour"><input value={rc.colour} onChange={s("colour")} className={big} /></L>
      </div>
      <L label="Variant"><input value={rc.variant} onChange={s("variant")} className={big} placeholder="e.g. 2.4 VX 7S" /></L>
      <L label="Fuel">{pills("fuel", ["Petrol", "Diesel", "CNG", "Hybrid", "Electric"])}</L>
      <L label="Gearbox">{pills("transmission", ["Manual", "Automatic"])}</L>
      <div className="grid grid-cols-2 gap-3">
        <L label="Insurance valid till"><input type="date" value={rc.insurance_valid_till} onChange={s("insurance_valid_till")} className={big} /></L>
        <L label="Loan with (hypothecation)"><input value={rc.hypothecated_to} onChange={s("hypothecated_to")} className={big} placeholder="None" /></L>
      </div>
    </div>
  );
}

function Shot({ id, label, path, onPath, onClear }: { id: string; label: string; path?: string; onPath: (p: string) => void; onClear?: () => void }) {
  const urls = useSigned(path ? [path] : []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <label className={`relative flex aspect-[4/3] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border-2 ${path ? "border-emerald-500" : "border-dashed border-slate-300 bg-slate-50"}`}>
        {path && urls[path] ? <img src={urls[path]} alt={label} className="absolute inset-0 h-full w-full object-cover" /> : <span className="text-2xl text-slate-400">{busy ? "…" : "📷"}</span>}
        {path && <span className="absolute right-1 top-1 rounded-full bg-emerald-600 px-1.5 text-xs text-white">✓</span>}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setBusy(true);
            setErr(null);
            try {
              onPath(await uploadPhoto(id, label.replace(/\W+/g, "-").toLowerCase(), f));
            } catch (x) {
              setErr(x instanceof Error ? x.message : "Upload failed");
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      <div className="mt-1 flex items-center justify-between text-xs">
        <span className="font-medium text-slate-700">{label}</span>
        {path && onClear && (
          <button type="button" onClick={onClear} className="text-slate-500 underline">
            retake
          </button>
        )}
      </div>
      {err && <p className="text-xs text-red-700">{err}</p>}
    </div>
  );
}

function OutsideStep({ id, paths, setPaths }: { id: string; paths: string[]; setPaths: (f: (x: string[]) => string[]) => void }) {
  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">Four photos from the corners, the whole car in frame. These go on the offer.</p>
      <div className="grid grid-cols-2 gap-3">
        {OUTSIDE.map((l, i) => (
          <Shot key={l} id={id} label={l} path={paths[i] || undefined} onPath={(p) => setPaths((x) => { const n = [...x]; n[i] = p; return n; })} onClear={() => setPaths((x) => { const n = [...x]; n[i] = ""; return n; })} />
        ))}
      </div>
    </div>
  );
}

function PointStep({ id, point, setPoint, check, setCheck, answered }: { id: string; point: number; setPoint: (n: number) => void; check: Record<string, Item>; setCheck: (f: (x: Record<string, Item>) => Record<string, Item>) => void; answered: number }) {
  const k = String(point + 1);
  const item = check[k] ?? {};
  const set = (patch: Item) => setCheck((x) => ({ ...x, [k]: { ...x[k], ...patch } }));
  return (
    <div>
      <div className="mb-3 grid grid-cols-9 gap-1">
        {CHECKLIST.map((l, i) => {
          const f = check[String(i + 1)]?.finding;
          const cls = f === "none" ? "bg-emerald-500 text-white" : f === "suspected" ? "bg-amber-400 text-white" : f === "confirmed" ? "bg-red-600 text-white" : "bg-slate-100 text-slate-600";
          return (
            <button key={l} type="button" onClick={() => setPoint(i)} title={l} className={`h-8 rounded text-xs font-semibold ${cls} ${i === point ? "ring-2 ring-blue-600 ring-offset-1" : ""}`}>
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-slate-500">{answered}/18 answered</p>
      <div className="mt-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold text-slate-400">CHECKPOINT {point + 1}</p>
        <h2 className="text-xl font-semibold text-slate-900">{CHECKLIST[point]}</h2>
        {HINTS[point + 1] && <p className="mt-1 text-sm text-slate-600">{HINTS[point + 1]}</p>}
        <div className="mt-4 grid gap-2">
          {FINDINGS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                set({ finding: f.id });
                if (f.id === "none" && point < 17) setTimeout(() => setPoint(point + 1), 150);
              }}
              className={`rounded-lg py-3.5 text-base font-semibold ring-1 ring-inset ${item.finding === f.id ? f.cls : f.idle}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {item.finding && item.finding !== "none" && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Shot id={id} label={`Point ${point + 1}`} path={item.photo} onPath={(p) => set({ photo: p })} onClear={() => set({ photo: undefined })} />
            <textarea value={item.note ?? ""} onChange={(e) => set({ note: e.target.value })} placeholder="What did you see?" className="rounded-lg border border-slate-300 p-2 text-sm" />
          </div>
        )}
      </div>
      <div className="mt-3 flex justify-between text-sm">
        <button type="button" disabled={point === 0} onClick={() => setPoint(point - 1)} className="text-slate-600 disabled:opacity-30">
          ‹ {point > 0 ? CHECKLIST[point - 1] : ""}
        </button>
        <button type="button" disabled={point === 17} onClick={() => setPoint(point + 1)} className="text-slate-600 disabled:opacity-30">
          {point < 17 ? CHECKLIST[point + 1] : ""} ›
        </button>
      </div>
    </div>
  );
}

function PhotoSlots({ id, labels, items, set, help, withNote }: { id: string; labels: string[]; items: Record<string, Item>; set: (f: (x: Record<string, Item>) => Record<string, Item>) => void; help: string; withNote?: boolean }) {
  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">{help}</p>
      <div className="grid grid-cols-2 gap-3">
        {labels.map((l, i) => {
          const k = String(i + 1);
          return (
            <div key={k}>
              <Shot id={id} label={l} path={items[k]?.photo} onPath={(p) => set((x) => ({ ...x, [k]: { ...x[k], photo: p } }))} onClear={() => set((x) => { const n = { ...x }; delete n[k]; return n; })} />
              {withNote && items[k]?.photo && (
                <input value={items[k]?.note ?? ""} onChange={(e) => set((x) => ({ ...x, [k]: { ...x[k], note: e.target.value } }))} placeholder="Where / what" className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-xs" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FlagsStep({ flags, setFlags, accidental, findings, override, setOverride, reason, setReason }: { flags: string[]; setFlags: (f: (x: string[]) => string[]) => void; accidental: boolean; findings: number; override: boolean; setOverride: (v: boolean) => void; reason: string; setReason: (v: string) => void }) {
  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">Tap any that apply. Any red flag, or any suspected or repaired checkpoint, marks the car accidental.</p>
      <div className="grid grid-cols-2 gap-2">
        {RED_FLAGS.map(([id, label]) => {
          const on = flags.includes(id);
          return (
            <button key={id} type="button" onClick={() => setFlags((f) => (on ? f.filter((x) => x !== id) : [...f, id]))} className={`rounded-lg px-3 py-3 text-left text-sm font-medium ring-1 ring-inset ${on ? "bg-red-600 text-white ring-red-600" : "bg-white text-slate-700 ring-slate-300"}`}>
              {on ? "⚑ " : ""}
              {label}
            </button>
          );
        })}
      </div>
      <div className={`mt-4 rounded-lg p-3 ${accidental && !override ? "bg-red-50" : "bg-emerald-50"}`}>
        <p className={`font-semibold ${accidental && !override ? "text-red-800" : "text-emerald-800"}`}>
          {accidental ? (override ? "Accidental — overridden" : "Accidental") : "Not accidental"}
        </p>
        <p className="text-xs text-slate-600">
          {flags.length} red flag{flags.length === 1 ? "" : "s"} · {findings} checkpoint finding{findings === 1 ? "" : "s"}
        </p>
        {accidental && (
          <div className="mt-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} /> Not accidental after all (override)
            </label>
            {override && <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why — e.g. bumper repainted for a scratch only" className="mt-2 w-full rounded-lg border border-slate-300 p-2 text-sm" />}
          </div>
        )}
      </div>
    </div>
  );
}

function ValueStep({ c, price, setPrice, remarks, setRemarks, accidental, problems, valueOpen }: { c: Card; price: string; setPrice: (v: string) => void; remarks: string; setRemarks: (v: string) => void; accidental: boolean; problems: string[]; valueOpen: boolean }) {
  const m = c.market;
  const guide = m.base != null ? m.base - (accidental ? Math.round((m.base * 0.1) / 1000) * 1000 : 0) - (c.refurb_estimate ?? 0) : null;
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-blue-50 p-4">
        <p className="text-xs font-semibold uppercase text-blue-700">Suggested value</p>
        <p className="text-3xl font-semibold text-blue-950">{lakh(guide)}</p>
        <p className="text-xs text-blue-900">
          {m.basis ? <>{m.basis}{accidental && " · less 10% accidental"}{c.refurb_estimate ? ` · less refurbishment ${inr(c.refurb_estimate)}` : ""}</> : "No similar cars bought or sold yet — value from your inspection."}
        </p>
        {m.bought.count > 0 && <p className="mt-1 text-xs text-blue-900">Paid before: {inr(m.bought.low)} – {inr(m.bought.high)}</p>}
        {c.customer_expected != null && <p className="mt-1 text-xs text-blue-900">Customer expects {inr(c.customer_expected)}</p>}
        {guide != null && valueOpen && (
          <button type="button" onClick={() => setPrice(String(guide))} className="mt-2 rounded-md bg-white px-3 py-1 text-xs font-medium text-blue-800 ring-1 ring-blue-200">
            Use {lakh(guide)}
          </button>
        )}
      </div>
      {valueOpen ? (
        <>
          <L label="Your value ₹">
            <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} className={`${big} text-2xl font-semibold`} placeholder="0" />
          </L>
          <p className="-mt-2 text-xs text-slate-500">{Number(price) > 0 && `${inr(Number(price))} · `}offer valid 7 days (till {new Date(Date.parse(todayIst()) + 7 * 86_400_000).toLocaleDateString("en-IN")})</p>
          <L label="Remarks for the consultant">
            <textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} className={`${big} h-20`} />
          </L>
        </>
      ) : (
        <p className="text-sm text-slate-600">Valued at {inr(c.evaluator_price)}; the deal has moved on, so only the inspection can change.</p>
      )}
      {problems.length > 0 && (
        <ul className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {problems.map((p) => (
            <li key={p}>• {p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

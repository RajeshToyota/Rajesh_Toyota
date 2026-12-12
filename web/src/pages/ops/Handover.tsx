import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { useQuery } from "@/lib/query";
import { ErrorBox, Loaded, inputCls, rpc, rpcRows, todayIst } from "@/ui";
import { Ring, ReadinessList, useReadiness, type Readiness } from "./readiness";

// The handover (docs/ui-briefs/10), on a tablet or phone with the customer: the checklist, a photo
// with the customer, their signature, then "Delivered". Each tick saves at once; the readiness card
// ticks with it. The rules stay in the database (save_delivery_checklist, complete_delivery).

const TICKS = [
  ["accessories_fitted", "Accessories fitted and checked against the order"],
  ["fastag_fitted", "FASTag fitted"],
  ["documents_explained", "Documents explained to the customer"],
  ["demo_done", "Vehicle demo done"],
] as const;

const BUCKET = "booking-documents";

async function upload(bookingId: string, name: string, body: Blob, type: string) {
  const path = `${bookingId}/delivery/${name}-${Date.now()}.${type === "image/png" ? "png" : "jpg"}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: type });
  if (error) throw new Error(error.message);
  return path;
}

function useSigned(path: string | null | undefined) {
  return useQuery(async () => {
    if (!path) return null;
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
    return data?.signedUrl ?? null;
  }, [path]);
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-3 flex items-center gap-3 text-base font-semibold text-slate-900">
        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm ${done ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600"}`}>
          {done ? "✓" : n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function Handover() {
  const { id = "" } = useParams();
  const q = useReadiness(id);
  return (
    <div className="mx-auto max-w-3xl">
      <Link to={`/bookings/${id}?tab=delivery`} className="text-sm text-sky-700 hover:underline">
        ← Booking
      </Link>
      <Loaded q={q}>{(r) => r && <HandoverFlow r={r} reload={q.reload} />}</Loaded>
    </div>
  );
}

function HandoverFlow({ r, reload }: { r: Readiness; reload: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const delivered = r.status === "delivered";
  const item = (k: string) => r.items.find((i) => i.key === k);
  const locked = delivered || !r.can_handover;

  const save = async (key: string, p: Record<string, unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await rpc("save_delivery_checklist", { p_booking_id: r.booking_id, p }, { refresh: false });
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const ticks = TICKS.filter(([k]) => item(k)?.done).length;
  const back = r.items.filter((i) => i.group !== "Handover" && !i.optional && !["accessories_fitted", "fastag_fitted"].includes(i.key));
  const backOpen = back.filter((i) => !i.done);
  const onlyMoney = r.blockers.length > 0 && r.blockers.every((b) => b.startsWith("Outstanding"));

  return (
    <div className="mt-2 space-y-3 pb-10">
      <header className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <Ring done={r.done} total={r.total} size={64} />
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-slate-900">{r.customer_name}</h1>
          <p className="text-sm text-slate-500">
            {r.slot ? `${new Date(r.slot.date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })} · ${r.slot.time} · Bay ${r.slot.bay_no}` : "No slot booked"}
            {r.vin && <span className="ml-2 font-mono text-xs">{r.vin}</span>}
          </p>
        </div>
      </header>
      {error && <ErrorBox message={error} />}
      {!r.can_handover && !delivered && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Only the RM or consultant on this booking can do the handover.</p>}

      <Step n={1} title="Before the customer arrives" done={backOpen.length === 0}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {back.map((i) => (
            <li key={i.key} className={`rounded-lg px-3 py-2 text-sm ${i.done ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
              {i.done ? "✓" : "•"} {i.label}
              {i.detail && <span className="block text-xs opacity-80">{i.detail}</span>}
            </li>
          ))}
        </ul>
        {backOpen.length > 0 && <p className="mt-2 text-xs text-slate-500">These are done by the back office and the PDI team; they tick here as they finish.</p>}
      </Step>

      <Step n={2} title="Checklist with the customer" done={ticks === TICKS.length}>
        <div className="grid gap-2">
          {TICKS.map(([k, label]) => {
            const on = !!item(k)?.done;
            return (
              <button
                key={k}
                type="button"
                disabled={locked || busy === k}
                onClick={() => save(k, { [k]: !on })}
                className={`flex min-h-14 items-center gap-3 rounded-lg border px-4 text-left text-base ${
                  on ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-slate-300 bg-white text-slate-700"
                } disabled:opacity-60`}
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 ${on ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-400"}`}>
                  {on ? "✓" : ""}
                </span>
                {label}
              </button>
            );
          })}
        </div>
      </Step>

      <Step n={3} title="Photo with the customer" done={!!r.delivery?.handover_photo_path}>
        <PhotoStep
          r={r}
          locked={locked}
          onFile={async (f) => {
            setBusy("photo");
            try {
              const path = await upload(r.booking_id, "handover", f, f.type || "image/jpeg");
              await save("photo", { handover_photo_path: path });
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
              setBusy(null);
            }
          }}
          busy={busy === "photo"}
        />
      </Step>

      <Step n={4} title="Customer signature" done={!!r.delivery?.customer_signature_path}>
        <SignatureStep
          r={r}
          locked={locked}
          busy={busy === "signature"}
          onSave={async (png) => {
            setBusy("signature");
            try {
              const path = await upload(r.booking_id, "signature", png, "image/png");
              await save("signature", { customer_signature_path: path });
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
              setBusy(null);
            }
          }}
        />
      </Step>

      <Step n={5} title="Hand over the keys" done={delivered}>
        {delivered ? (
          <p className="text-base font-medium text-emerald-800">
            Delivered {r.delivery?.delivered_at ? new Date(r.delivery.delivered_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : ""}. Security can now let the car out.
          </p>
        ) : (
          <Deliver r={r} onlyMoney={onlyMoney} onDone={reload} />
        )}
      </Step>

      <details className="rounded-xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Everything on the readiness list</summary>
        <div className="mt-3">
          <ReadinessList r={r} />
        </div>
      </details>
    </div>
  );
}

function PhotoStep({ r, locked, busy, onFile }: { r: Readiness; locked: boolean; busy: boolean; onFile: (f: File) => void }) {
  const url = useSigned(r.delivery?.handover_photo_path);
  return (
    <div className="flex flex-wrap items-center gap-4">
      {url.data && <img src={url.data} alt="Handover" className="h-40 rounded-lg object-cover" />}
      {!locked && (
        <label className="inline-flex min-h-12 cursor-pointer items-center rounded-lg bg-slate-900 px-5 text-base font-medium text-white">
          {busy ? "Uploading…" : r.delivery?.handover_photo_path ? "Retake photo" : "Take photo"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}

function SignatureStep({ r, locked, busy, onSave }: { r: Readiness; locked: boolean; busy: boolean; onSave: (png: Blob) => void }) {
  const url = useSigned(r.delivery?.customer_signature_path);
  const [again, setAgain] = useState(false);
  if (r.delivery?.customer_signature_path && !again) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        {url.data && <img src={url.data} alt="Signature" className="h-28 rounded-lg border border-slate-200 bg-white" />}
        {!locked && (
          <button type="button" onClick={() => setAgain(true)} className="text-sm text-sky-700 underline">
            Sign again
          </button>
        )}
      </div>
    );
  }
  if (locked) return <p className="text-sm text-slate-400">Not signed.</p>;
  return (
    <SignaturePad
      busy={busy}
      onSave={(b) => {
        setAgain(false);
        onSave(b);
      }}
    />
  );
}

// A finger / stylus pad. Saves a PNG of the strokes on white.
function SignaturePad({ busy, onSave }: { busy: boolean; onSave: (png: Blob) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#0f172a";
  }, []);

  const at = (e: React.PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top] as const;
  };
  const clear = () => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.restore();
    setEmpty(true);
  };

  return (
    <div>
      <canvas
        ref={ref}
        className="h-48 w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
        onPointerDown={(e) => {
          drawing.current = true;
          ref.current!.setPointerCapture(e.pointerId);
          const ctx = ref.current!.getContext("2d")!;
          const [x, y] = at(e);
          ctx.beginPath();
          ctx.moveTo(x, y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = ref.current!.getContext("2d")!;
          const [x, y] = at(e);
          ctx.lineTo(x, y);
          ctx.stroke();
          setEmpty(false);
        }}
        onPointerUp={() => (drawing.current = false)}
      />
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={clear} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm">
          Clear
        </button>
        <button
          type="button"
          disabled={empty || busy}
          onClick={() => ref.current!.toBlob((b) => b && onSave(b), "image/png")}
          className="min-h-11 rounded-lg bg-slate-900 px-5 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "Saving…" : "Save signature"}
        </button>
      </div>
    </div>
  );
}

function Deliver({ r, onlyMoney, onDone }: { r: Readiness; onlyMoney: boolean; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (override: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await rpc("complete_delivery", { p_booking_id: r.booking_id, p_override_reason: override });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {error && <ErrorBox message={error} />}
      {r.blockers.length > 0 && (
        <div>
          <p className="text-sm text-slate-600">Still needed before the keys go:</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-amber-800">
            {r.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      <button
        type="button"
        disabled={busy || r.blockers.length > 0 || !r.can_handover}
        onClick={() => go(null)}
        className="min-h-14 w-full rounded-xl bg-emerald-600 text-lg font-semibold text-white disabled:bg-slate-200 disabled:text-slate-400"
      >
        {busy ? "…" : "Mark delivered"}
      </button>
      {onlyMoney && r.can_override && (
        <div className="flex flex-wrap gap-2 rounded-lg bg-red-50 p-3">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why deliver with money outstanding?" className={`${inputCls} min-w-64 flex-1`} />
          <button type="button" disabled={busy || !reason.trim()} onClick={() => go(reason.trim())} className="rounded-md bg-red-600 px-3 py-1 text-sm font-medium text-white disabled:opacity-40">
            Deliver with outstanding
          </button>
        </div>
      )}
      {onlyMoney && !r.can_override && <p className="text-xs text-slate-500">Only a Business Head can deliver with money outstanding.</p>}
    </div>
  );
}

type Mine = {
  booking_id: string;
  customer_name: string;
  customer_mobile: string | null;
  car: string;
  outlet: string;
  slot_time: string;
  bay_no: number;
  rm: string | null;
  consultant: string | null;
  delivered: boolean;
  ready_done: number;
  ready_total: number;
};

// "My handovers": the cars a person hands over on a day, each with its readiness.
export function MyHandovers() {
  const [date, setDate] = useState(todayIst());
  const q = useQuery(() => rpcRows<Mine>("my_handovers", { p_date: date }), [date]);
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">My handovers</h1>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
      </div>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-400">No handovers on this day.</p>
          ) : (
            <ul className="space-y-2">
              {rows.map((h) => (
                <li key={h.booking_id}>
                  <Link to={`/handover/${h.booking_id}`} className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 hover:border-slate-400">
                    <div className="w-14 text-center">
                      <p className="text-lg font-semibold text-slate-900">{h.slot_time}</p>
                      <p className="text-xs text-slate-500">Bay {h.bay_no}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900">{h.customer_name}</p>
                      <p className="truncate text-sm text-slate-500">{h.car}</p>
                      <p className="text-xs text-slate-400">
                        {h.outlet}
                        {h.rm && ` · RM ${h.rm}`}
                      </p>
                    </div>
                    {h.delivered ? <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800">Delivered</span> : <Ring done={h.ready_done} total={h.ready_total} size={48} />}
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

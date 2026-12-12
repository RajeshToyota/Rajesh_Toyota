import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { Chip, ErrorBox, Loaded, fmtDateTime, inputCls, rpc, rpcRows } from "@/ui";
import { OutletPicker } from "@/pages/ops/shared";
import { Field, useAction } from "@/pages/bookings/hold-cancel/shared";
import { Drawer } from "@/pages/used/shared";

// The yard map (docs/ui-briefs/13): every yard as a card with its fill against capacity and a chip per
// car. Tap a chip, or find / scan a VIN, to record a move, a battery check or a job card.

export type YardCar = {
  vehicle_id: string;
  vin: string;
  car: string;
  outlet: string;
  outlet_id: string;
  status: string;
  location: string | null;
  last_kind: string | null;
  last_moved_at: string | null;
  days_since_move: number;
  last_battery_check: string | null;
  control: string | null;
  customer_name: string | null;
};
type Yard = { id: string; outlet_id: string; name: string; kind: string; capacity: number | null };

export const MOVE_KINDS = [
  { id: "yard_move", name: "Moved in yard" },
  { id: "display", name: "To display" },
  { id: "workshop", name: "To workshop" },
  { id: "pdi", name: "To PDI bay" },
  { id: "wash", name: "Wash" },
  { id: "battery_check", name: "Battery check" },
  { id: "other", name: "Other" },
];

export const batteryDue = (c: YardCar) => !c.last_battery_check || Date.now() - new Date(c.last_battery_check).getTime() > 15 * 86_400_000;

// Read a VIN from a photo of the windscreen or door-pillar barcode, where the browser can (Chrome on Android).
async function vinFromPhoto(file: File): Promise<string> {
  const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: ImageBitmap) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  if (!BD) throw new Error("This phone cannot read barcodes here — type the last digits of the VIN instead.");
  const codes = await new BD({ formats: ["code_39", "code_128", "qr_code", "data_matrix"] }).detect(await createImageBitmap(file));
  const vin = codes.map((c) => c.rawValue.replace(/[^A-Z0-9]/gi, "").toUpperCase()).find((v) => v.length >= 17);
  if (!vin) throw new Error("No VIN barcode found in the photo — try again closer, or type it.");
  return vin.slice(-17);
}

export default function YardMap() {
  const [outlet, setOutlet] = useState("");
  const [params, setParams] = useSearchParams();
  const [find, setFind] = useState(params.get("vin") ?? "");
  const [scanErr, setScanErr] = useState<string | null>(null);
  const [open, setOpen] = useState<YardCar | null>(null);
  const q = useQuery(async () => {
    const [cars, yards] = await Promise.all([
      rpcRows<YardCar>("yard_stock", { p_outlet_id: outlet || null }),
      supabase.from("yards").select("id, outlet_id, name, kind, capacity").eq("is_active", true).neq("kind", "delivered").order("name"),
    ]);
    return { cars, yards: must(yards) as Yard[] };
  }, [outlet]);

  const needle = find.replace(/\s/g, "").toUpperCase();
  const hits = useMemo(() => (needle.length >= 4 ? (q.data?.cars ?? []).filter((c) => c.vin.includes(needle)).slice(0, 6) : []), [q.data, needle]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <OutletPicker value={outlet} onChange={setOutlet} />
        <div className="relative">
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find: last 4+ of VIN" className={`${inputCls} w-56 font-mono`} />
          {hits.length > 0 && (
            <div className="absolute z-20 mt-1 w-80 rounded-md border border-slate-200 bg-white shadow-lg">
              {hits.map((c) => (
                <button key={c.vehicle_id} type="button" onClick={() => { setOpen(c); setFind(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
                  <span className="font-mono text-xs">{c.vin}</span>
                  <div className="text-xs text-slate-500">{c.car} · {c.location ?? "no yard"}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="cursor-pointer rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
          📷 Scan VIN
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setScanErr(null);
              try {
                const vin = await vinFromPhoto(f);
                const car = q.data?.cars.find((c) => c.vin === vin);
                if (car) setOpen(car);
                else setScanErr(`${vin} is not in yard stock here.`);
              } catch (err) {
                setScanErr(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        </label>
        {scanErr && <span className="text-sm text-red-700">{scanErr}</span>}
        <span className="ml-auto flex items-center gap-3 text-xs text-slate-500">
          <Legend cls="bg-blue-100 text-blue-900 ring-blue-200" label="Allotted" />
          <Legend cls="bg-white text-slate-800 ring-slate-300" label="Free" />
          <Legend cls="bg-white text-slate-800 ring-amber-400 ring-2" label="Battery check due" />
          <Legend cls="bg-red-50 text-red-800 ring-red-300" label="Under control" />
        </span>
      </div>
      <Loaded q={q}>{(d) => <YardCards cars={d.cars} yards={d.yards} onOpen={setOpen} />}</Loaded>
      {open && q.data && (
        <MoveDrawer
          car={open}
          yards={q.data.yards.filter((y) => y.outlet_id === open.outlet_id)}
          onClose={() => {
            setOpen(null);
            if (params.get("vin")) setParams({}, { replace: true });
          }}
          onDone={() => {
            setOpen(null);
            q.reload();
          }}
        />
      )}
    </div>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`inline-block h-3 w-5 rounded ring-1 ring-inset ${cls}`} />
      {label}
    </span>
  );
}

function YardCards({ cars, yards, onOpen }: { cars: YardCar[]; yards: Yard[]; onOpen: (c: YardCar) => void }) {
  const outlets = [...new Map(cars.map((c) => [c.outlet_id, c.outlet])).entries()];
  if (!outlets.length) return <p className="py-10 text-center text-sm text-slate-400">No cars in the yard.</p>;
  return (
    <div className="space-y-6">
      {outlets.map(([oid, name]) => {
        const mine = cars.filter((c) => c.outlet_id === oid);
        const ys = yards.filter((y) => y.outlet_id === oid);
        const loose = mine.filter((c) => !ys.some((y) => y.name === c.location));
        return (
          <section key={oid}>
            {outlets.length > 1 && (
              <h2 className="mb-2 text-sm font-semibold text-slate-700">
                {name} <span className="font-normal text-slate-500">· {mine.length} cars</span>
              </h2>
            )}
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {ys.map((y) => (
                <YardCard key={y.id} title={y.name} kind={y.kind} capacity={y.capacity} cars={mine.filter((c) => c.location === y.name)} onOpen={onOpen} />
              ))}
              {loose.length > 0 && <YardCard title="No yard recorded" kind="none" capacity={null} cars={loose} onOpen={onOpen} />}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function YardCard({ title, kind, capacity, cars, onOpen }: { title: string; kind: string; capacity: number | null; cars: YardCar[]; onOpen: (c: YardCar) => void }) {
  const [all, setAll] = useState(false);
  const pct = capacity ? Math.min(100, Math.round((cars.length / capacity) * 100)) : null;
  const allotted = cars.filter((c) => c.customer_name).length;
  const due = cars.filter(batteryDue).length;
  const shown = all ? cars : cars.slice(0, 24);
  const none = kind === "none";
  return (
    <div className={`rounded-lg border bg-white p-3 ${none ? "border-amber-300 bg-amber-50/40" : "border-slate-200"}`}>
      <div className="flex items-start justify-between">
        <div>
          <h3 className="font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">
            {cars.length} cars · {allotted} allotted{due > 0 && <span className="text-amber-700"> · {due} battery due</span>}
          </p>
        </div>
        {kind !== "normal" && !none && <Chip>{kind.replace("_", " ")}</Chip>}
        {capacity != null && (
          <span className={`text-sm font-semibold ${pct! >= 100 ? "text-red-700" : pct! >= 85 ? "text-amber-700" : "text-slate-700"}`}>
            {cars.length}/{capacity}
          </span>
        )}
      </div>
      {capacity != null && (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full ${pct! >= 100 ? "bg-red-500" : pct! >= 85 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      {none && <p className="mt-1 text-xs text-amber-800">Tap a car and choose its yard.</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {shown.map((c) => (
          <button
            key={c.vehicle_id}
            type="button"
            onClick={() => onOpen(c)}
            title={`${c.vin} · ${c.car}${c.customer_name ? ` · for ${c.customer_name}` : ""}`}
            className={`rounded-md px-2 py-1 text-left text-[11px] leading-tight ring-inset hover:shadow ${
              c.control ? "bg-red-50 text-red-800 ring-1 ring-red-300" : c.customer_name ? "bg-blue-100 text-blue-900 ring-1 ring-blue-200" : "bg-white text-slate-800 ring-1 ring-slate-300"
            } ${batteryDue(c) && !c.control ? "!ring-2 !ring-amber-400" : ""}`}
          >
            <span className="font-mono font-semibold">{c.vin.slice(-6)}</span>
            <span className="block max-w-28 truncate text-slate-600">{c.car.split(" · ")[0]}</span>
          </button>
        ))}
        {cars.length > shown.length && (
          <button type="button" onClick={() => setAll(true)} className="rounded-md px-2 py-1 text-xs text-slate-600 underline">
            +{cars.length - shown.length} more
          </button>
        )}
        {cars.length === 0 && <span className="text-xs text-slate-400">Empty</span>}
      </div>
    </div>
  );
}

function MoveDrawer({ car, yards, onClose, onDone }: { car: YardCar; yards: Yard[]; onClose: () => void; onDone: () => void }) {
  const canMove = useRightGate("vehicle_location", "edit");
  const [kind, setKind] = useState("yard_move");
  const [yard, setYard] = useState("");
  const [volts, setVolts] = useState("");
  const [note, setNote] = useState("");
  const [jc, setJc] = useState("");
  const [jcNote, setJcNote] = useState("");
  const a = useAction();
  const big = "rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-inset";
  return (
    <Drawer title={<span className="font-mono">{car.vin}</span>} onClose={onClose}>
      <div className="mb-4 text-sm">
        <p className="font-medium text-slate-900">{car.car}</p>
        <p className="text-slate-600">
          {car.outlet} · {car.location ?? "no yard recorded"} · {car.customer_name ? `allotted to ${car.customer_name}` : "free"}
        </p>
        <p className="text-xs text-slate-500">
          Last: {car.last_kind ? MOVE_KINDS.find((k) => k.id === car.last_kind)?.name ?? car.last_kind : "—"} {car.last_moved_at && fmtDateTime(car.last_moved_at)} · battery{" "}
          {car.last_battery_check ? `checked ${fmtDateTime(car.last_battery_check)}` : "never checked"}
          {batteryDue(car) && <span className="text-amber-700"> — due</span>}
        </p>
        {car.control && <Chip tone="red">Under stock control: {car.control}</Chip>}
      </div>
      {canMove ? (
        <>
          <section className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Record a move</h3>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {MOVE_KINDS.map((k) => (
                <button key={k.id} type="button" onClick={() => setKind(k.id)} className={`${big} ${kind === k.id ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300"}`}>
                  {k.name}
                </button>
              ))}
            </div>
            <Field label="To yard">
              <div className="flex flex-wrap gap-1.5">
                {yards.map((y) => (
                  <button key={y.id} type="button" onClick={() => setYard(yard === y.id ? "" : y.id)} className={`${big} ${yard === y.id ? "bg-blue-600 text-white ring-blue-600" : y.name === car.location ? "bg-slate-100 text-slate-500 ring-slate-200" : "bg-white text-slate-700 ring-slate-300"}`}>
                    {y.name}
                    {y.name === car.location && " (here)"}
                  </button>
                ))}
              </div>
            </Field>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {kind === "battery_check" && (
                <Field label="Battery volts *">
                  <input value={volts} onChange={(e) => setVolts(e.target.value)} inputMode="decimal" className={`${inputCls} w-full`} placeholder="12.6" />
                </Field>
              )}
              <Field label="Note">
                <input value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} w-full`} />
              </Field>
            </div>
            {a.error && <div className="mt-2"><ErrorBox message={a.error} /></div>}
            <button
              type="button"
              disabled={a.busy || (kind === "yard_move" && !yard) || (kind === "battery_check" && !volts)}
              onClick={() => a.run(async () => { await rpc("log_vehicle_movement", { p_vehicle_id: car.vehicle_id, p_kind: kind, p_yard_id: yard || null, p_note: note, p_battery_voltage: volts ? Number(volts) : null }, { refresh: false }); onDone(); })}
              className="mt-3 w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Save
            </button>
          </section>
          <section className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Open a job card</h3>
            <div className="flex gap-2">
              <input value={jc} onChange={(e) => setJc(e.target.value)} placeholder="Job card no." className={`${inputCls} w-32`} />
              <input value={jcNote} onChange={(e) => setJcNote(e.target.value)} placeholder="Work" className={`${inputCls} flex-1`} />
              <button type="button" disabled={!jc.trim() || a.busy} onClick={() => a.run(async () => { await rpc("open_job_card", { p_vehicle_id: car.vehicle_id, p_jc_no: jc, p_note: jcNote }, { refresh: false }); onDone(); })} className="rounded-md border border-slate-300 px-3 text-sm disabled:opacity-40">
                Open
              </button>
            </div>
          </section>
        </>
      ) : (
        <p className="text-sm text-slate-500">You can see the yard but not record moves.</p>
      )}
      <Link to={`/yard/transfers?vehicle=${car.vehicle_id}`} className="text-sm text-blue-700 underline">
        Transfer this car to another branch or dealer
      </Link>
    </Drawer>
  );
}

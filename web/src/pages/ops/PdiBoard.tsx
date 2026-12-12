import { useState } from "react";
import { PdiFlow } from "./Flow";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, ErrorBox, Loaded, Tabs, inputCls, rpc, rpcRows, str, todayIst } from "@/ui";
import { OutletPicker, carLine } from "./shared";

// PDI (docs/ui-briefs/10). The technician's view is made for a tablet in the yard: today's cars as
// big cards, then one car's checklist with large OK / FAIL / N/A buttons and a photo per item.
// One fail fails the PDI and the car goes for rework; a pass ticks PDI on the readiness list.

type BoardRow = {
  kind: "scheduled" | "waiting";
  inspection_id: string | null;
  booking_id: string;
  outlet: string;
  customer_name: string;
  model: string | null;
  variant: string | null;
  color: string | null;
  vin: string | null;
  scheduled_for: string | null;
  slot: string | null;
  status: string;
  remarks: string | null;
  inspected_by: string | null;
};
type Item = { code: string; section: string; label: string; sort_order: number };
type Mark = "ok" | "fail" | "na";

const STATUS: Record<string, { label: string; cls: string }> = {
  scheduled: { label: "To inspect", cls: "bg-amber-100 text-amber-900" },
  passed: { label: "Passed", cls: "bg-emerald-100 text-emerald-800" },
  failed: { label: "Failed", cls: "bg-red-100 text-red-800" },
};

function PdiToday() {
  const [date, setDate] = useState(todayIst());
  const [outlet, setOutlet] = useState("");
  const [open, setOpen] = useState<BoardRow | null>(null);
  const board = useQuery(() => rpcRows<BoardRow>("pdi_board", { p_date: date, p_outlet_id: outlet || null }), [date, outlet]);
  const items = useQuery(async () => must(await supabase.from("pdi_checklist_items").select("code, section, label, sort_order").eq("is_active", true).order("sort_order")) as Item[], []);
  const canSchedule = useRightGate("pdi_board", "create");
  const canRecord = useRightGate("pdi_board", "edit");

  if (open && items.data) {
    return (
      <Inspection
        row={open}
        items={items.data}
        onClose={() => setOpen(null)}
        onDone={() => {
          setOpen(null);
          board.reload();
        }}
      />
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">PDI</h1>
          <p className="text-sm text-slate-500">Tap a car to inspect it. Every item is checked; one fail sends it for rework.</p>
        </div>
        <div className="flex gap-2">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          <OutletPicker value={outlet} onChange={setOutlet} />
        </div>
      </div>
      <Loaded q={board}>
        {(rows) => {
          const scheduled = rows.filter((r) => r.kind === "scheduled");
          const waiting = rows.filter((r) => r.kind === "waiting");
          const left = scheduled.filter((r) => r.status === "scheduled").length;
          return (
            <>
              <h2 className="mb-2 text-sm font-semibold text-slate-700">
                {date === todayIst() ? "Today" : new Date(date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })} · {left} to inspect of {scheduled.length}
              </h2>
              {scheduled.length === 0 ? (
                <p className="mb-6 rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-400">No PDIs booked for this day.</p>
              ) : (
                <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {scheduled.map((r) => {
                    const st = STATUS[r.status] ?? { label: r.status, cls: "bg-slate-100 text-slate-700" };
                    const can = canRecord && r.status === "scheduled";
                    return (
                      <div key={r.inspection_id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-2xl font-semibold text-slate-900">{r.slot ?? "—"}</p>
                          <span className={`rounded-full px-3 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
                        </div>
                        <p className="mt-1 text-base font-medium text-slate-900">{carLine(r)}</p>
                        <p className="font-mono text-sm text-slate-500">{r.vin}</p>
                        <p className="text-sm text-slate-500">
                          {r.customer_name} · {r.outlet}
                        </p>
                        {r.remarks && <p className="mt-1 text-sm text-red-700">{r.remarks}</p>}
                        {r.inspected_by && <p className="text-xs text-slate-400">by {r.inspected_by}</p>}
                        <div className="mt-auto flex items-center gap-2 pt-3">
                          {can && (
                            <button type="button" onClick={() => setOpen(r)} className="min-h-12 flex-1 rounded-lg bg-slate-900 text-base font-medium text-white">
                              Start inspection
                            </button>
                          )}
                          {canSchedule && r.status === "scheduled" && (
                            <ActionForm
                              tone="light"
                              label="Cancel"
                              hidden={{}}
                              fields={[{ name: "reason", placeholder: "Reason", width: "w-28" }]}
                              action={async (fd) => {
                                await rpc("cancel_pdi", { p_inspection_id: r.inspection_id, p_reason: str(fd, "reason") });
                              }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <h2 className="mb-2 text-sm font-semibold text-slate-700">Waiting for a PDI ({waiting.length})</h2>
              <div className="rounded-xl border border-slate-200 bg-white">
                {waiting.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-400">Every allotted yard car has a PDI.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {waiting.map((r) => (
                      <li key={r.booking_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-slate-900">{carLine(r)}</p>
                          <p className="text-sm text-slate-500">
                            <span className="font-mono">{r.vin}</span> · {r.customer_name} · {r.outlet}
                          </p>
                          {r.status === "failed" && <p className="text-sm text-red-700">Last PDI failed: {r.remarks}</p>}
                        </div>
                        {canSchedule && (
                          <ActionForm
                            label="Book PDI"
                            hidden={{}}
                            fields={[
                              { name: "date", placeholder: "Date", type: "date", initial: date, required: true, width: "w-36" },
                              { name: "slot", placeholder: "Time", type: "time", width: "w-28" },
                            ]}
                            action={async (fd) => {
                              await rpc("schedule_pdi", { p_booking_id: r.booking_id, p_date: str(fd, "date"), p_slot: str(fd, "slot") });
                            }}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

const MARK_ON: Record<Mark, string> = { ok: "bg-emerald-600 text-white border-emerald-600", fail: "bg-red-600 text-white border-red-600", na: "bg-slate-600 text-white border-slate-600" };

function Inspection({ row, items, onClose, onDone }: { row: BoardRow; items: Item[]; onClose: () => void; onDone: () => void }) {
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, string[]>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sections = [...new Set(items.map((i) => i.section))];
  const done = items.filter((i) => marks[i.code]).length;
  const fails = items.filter((i) => marks[i.code] === "fail");

  const addPhoto = async (code: string, f: File) => {
    setUploading(code);
    setError(null);
    try {
      const path = `${row.booking_id}/pdi/${row.inspection_id}-${code}-${Date.now()}.jpg`;
      const { error: e } = await supabase.storage.from("booking-documents").upload(path, f, { contentType: f.type || "image/jpeg" });
      if (e) throw new Error(e.message);
      setPhotos((p) => ({ ...p, [code]: [...(p[code] ?? []), path] }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(null);
    }
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const failText = fails.map((i) => `${i.label}${notes[i.code]?.trim() ? `: ${notes[i.code].trim()}` : ""}`).join("; ");
      const all = [failText, remarks.trim()].filter(Boolean).join(". ");
      await rpc("record_pdi_result", {
        p_inspection_id: row.inspection_id,
        p_results: marks,
        p_remarks: all || null,
        p_photo_paths: Object.values(photos).flat(),
      });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <button type="button" onClick={onClose} className="text-sm text-sky-700 hover:underline">
        ← Today's cars
      </button>
      <header className="mt-2 rounded-xl border border-slate-200 bg-white p-4">
        <p className="text-lg font-semibold text-slate-900">{carLine(row)}</p>
        <p className="font-mono text-sm text-slate-500">{row.vin}</p>
        <p className="text-sm text-slate-500">
          {row.customer_name} · {row.outlet} {row.slot && `· ${row.slot}`}
        </p>
      </header>
      <div className="mt-3 flex items-center justify-between">
        <p className="text-sm text-slate-600">
          {done} of {items.length} checked{fails.length > 0 && <span className="text-red-700"> · {fails.length} failed</span>}
        </p>
        <button
          type="button"
          onClick={() => setMarks((m) => Object.fromEntries(items.map((i) => [i.code, m[i.code] ?? "ok"])))}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          Mark the rest OK
        </button>
      </div>
      {sections.map((sec) => (
        <section key={sec} className="mt-3 rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{sec}</h2>
          <ul className="divide-y divide-slate-100">
            {items
              .filter((i) => i.section === sec)
              .map((i) => {
                const m = marks[i.code];
                const n = photos[i.code]?.length ?? 0;
                return (
                  <li key={i.code} className={`px-4 py-3 ${m === "fail" ? "bg-red-50" : ""}`}>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="min-w-40 flex-1 text-base text-slate-900">{i.label}</span>
                      <div className="flex gap-1.5">
                        {(["ok", "fail", "na"] as const).map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setMarks((x) => ({ ...x, [i.code]: v }))}
                            className={`h-12 w-16 rounded-lg border-2 text-sm font-semibold ${m === v ? MARK_ON[v] : "border-slate-200 bg-white text-slate-600"}`}
                          >
                            {v === "na" ? "N/A" : v.toUpperCase()}
                          </button>
                        ))}
                        <label className={`flex h-12 w-14 cursor-pointer items-center justify-center rounded-lg border-2 text-lg ${n ? "border-sky-300 bg-sky-50" : "border-slate-200 bg-white"}`} title="Add a photo">
                          {uploading === i.code ? "…" : n ? <span className="text-sm font-semibold text-sky-800">📷{n}</span> : "📷"}
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) addPhoto(i.code, f);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                    </div>
                    {m === "fail" && (
                      <input
                        value={notes[i.code] ?? ""}
                        onChange={(e) => setNotes((x) => ({ ...x, [i.code]: e.target.value }))}
                        placeholder="What is wrong?"
                        className={`${inputCls} mt-2 w-full py-2 text-base`}
                      />
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      <textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Other remarks" rows={2} className={`${inputCls} mt-3 w-full text-base`} />
      {error && <ErrorBox message={error} />}
      <div className="sticky bottom-0 z-10 -mx-1 mt-3 rounded-t-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
        <div className="flex items-center gap-3">
          <p className="flex-1 text-sm text-slate-600">{done < items.length ? `${items.length - done} items left` : fails.length ? "The car goes for rework" : "Everything checked"}</p>
          <button
            type="button"
            disabled={saving || done < items.length}
            onClick={submit}
            className={`min-h-12 rounded-xl px-6 text-base font-semibold text-white disabled:bg-slate-300 ${fails.length ? "bg-red-600" : "bg-emerald-600"}`}
          >
            {saving ? "Saving…" : fails.length ? `Fail PDI (${fails.length})` : "Pass PDI"}
          </button>
        </div>
      </div>
    </div>
  );
}

// PDI: today's inspections for the technician, and the flow every allotted car goes through
// until it is ready (rework, move to the delivery bay, wash).
export default function PdiBoard() {
  const [tab, setTab] = useState("today");
  return (
    <div>
      <Tabs current={tab} onChange={setTab} tabs={[{ id: "today", label: "Inspections" }, { id: "flow", label: "Car flow" }]} />
      {tab === "today" ? <PdiToday /> : <PdiFlow />}
    </div>
  );
}

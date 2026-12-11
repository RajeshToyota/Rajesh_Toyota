import { useState } from "react";
import { rpc, todayIst } from "@/ui";

// Shared pieces of the follow-up process (docs/ui-briefs/03-enquiry-followup.md): the Day 1 / 4 / 7
// cadence, temperature chips and the log-call sheet used by My day, the enquiry page and the team board.

export const TEMP = { HOT: { name: "Hot", cls: "bg-red-100 text-red-700" }, WRM: { name: "Warm", cls: "bg-amber-100 text-amber-800" }, CLD: { name: "Cold", cls: "bg-sky-100 text-sky-800" } } as const;
export type Temp = keyof typeof TEMP;

export function TempChip({ t }: { t: string }) {
  const v = TEMP[t as Temp] ?? { name: t, cls: "bg-slate-100 text-slate-700" };
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${v.cls}`}>{v.name}</span>;
}

export const shortDate = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00`);
  x.setDate(x.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

// The slot a contact logged now would fill next, given how many are already logged.
export function nextCadence(enquiryDate: string, logged: number): { day: number; due: string } | null {
  const day = [1, 4, 7][logged + 1];
  return day ? { day, due: addDays(enquiryDate, day) } : null;
}

// One D1 · D4 · D7 slot: ticked with its date, or due (bold today, red when missed).
export function CadenceSlot({ day, due, doneAt, current, big }: { day: number; due: string; doneAt: string | null; current: boolean; big?: boolean }) {
  const today = todayIst();
  const missed = !doneAt && due < today;
  const cls = doneAt
    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
    : current && missed
      ? "border-red-300 bg-red-50 text-red-700"
      : current && due === today
        ? "border-amber-300 bg-amber-50 text-amber-900 font-semibold"
        : "border-slate-200 bg-white text-slate-500";
  return (
    <div className={`rounded-md border text-center ${big ? "px-4 py-2" : "px-2 py-1"} ${cls}`}>
      <p className={big ? "text-sm font-semibold" : "text-[11px] font-semibold"}>Day {day}</p>
      <p className={big ? "text-xs" : "text-[10px]"}>{doneAt ? `✓ ${shortDate(doneAt)}` : current && missed ? `missed ${shortDate(due)}` : current && due === today ? "today" : shortDate(due)}</p>
    </div>
  );
}

type Outcome = { id: string; name: string; outcome: string; channel?: string; closes?: "ask" | "always" };
const OUTCOMES: Outcome[] = [
  { id: "interested", name: "Interested", outcome: "interested" },
  { id: "call_back", name: "Call back", outcome: "call_back" },
  { id: "not_reachable", name: "Not reachable", outcome: "not_reachable" },
  { id: "visited", name: "Visited", outcome: "interested", channel: "visit" },
  { id: "booked_elsewhere", name: "Booked elsewhere", outcome: "not_interested", closes: "always" },
  { id: "not_interested", name: "Not interested", outcome: "not_interested", closes: "ask" },
];
const MORE: Outcome[] = [
  { id: "visit_planned", name: "Visit planned", outcome: "visit_planned" },
  { id: "test_drive_planned", name: "Test drive planned", outcome: "test_drive_planned" },
  { id: "quote_sent", name: "Quote sent", outcome: "quote_sent" },
  { id: "negotiating", name: "Negotiating", outcome: "negotiating" },
];
const CHANNELS = [
  { id: "call", name: "Call" },
  { id: "whatsapp", name: "WhatsApp" },
  { id: "visit", name: "Visit" },
  { id: "home_visit", name: "Home visit" },
  { id: "sms", name: "SMS" },
];

function pill(on: boolean, tone = "slate") {
  const onCls = tone === "red" ? "border-red-600 bg-red-600 text-white" : "border-slate-900 bg-slate-900 text-white";
  return `rounded-full border px-3 py-1 text-sm ${on ? onCls : "border-slate-300 bg-white text-slate-700 hover:border-slate-500"}`;
}

// Log a contact: what happened, how keen, a remark and when to call next. "Booked elsewhere" closes the
// enquiry as lost; "Not interested" offers to.
export function LogCallSheet({
  enquiryId,
  temperature,
  enquiryDate,
  logged,
  onDone,
  onCancel,
}: {
  enquiryId: string;
  temperature: string;
  enquiryDate: string;
  logged: number;
  onDone: (msg: string) => void;
  onCancel?: () => void;
}) {
  const [channel, setChannel] = useState("call");
  const [o, setO] = useState<Outcome | null>(null);
  const [temp, setTemp] = useState(temperature);
  const [note, setNote] = useState("");
  const [closeLost, setCloseLost] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const at11 = (d: string) => new Date(`${d}T11:00:00`);
  const tomorrow = at11(addDays(todayIst(), 1));
  const cadence = nextCadence(enquiryDate, logged);
  const later = new Date(now.getTime() + 3 * 3_600_000);
  const quick = [
    ...(now.getHours() < 17 ? [{ id: "later", name: "In 3 hours", at: later }] : []),
    { id: "tomorrow", name: "Tomorrow 11 am", at: tomorrow },
    ...(cadence && at11(cadence.due) > tomorrow ? [{ id: "cadence", name: `Day ${cadence.day} · ${shortDate(cadence.due)}`, at: at11(cadence.due) }] : []),
    { id: "week", name: "In a week", at: at11(addDays(todayIst(), 7)) },
  ];
  // Smart default: unreachable → try again later today; otherwise the next cadence day, at least tomorrow.
  const defaultNext = (x: Outcome | null) =>
    x?.outcome === "not_reachable" && now.getHours() < 17 ? later : cadence && at11(cadence.due) > tomorrow ? at11(cadence.due) : tomorrow;
  const [next, setNext] = useState(localInput(defaultNext(null)));

  const closes = o?.closes === "always" || (o?.closes === "ask" && closeLost);
  const needsReason = o?.outcome === "not_interested";
  const canSave = !!o && !busy && (!needsReason || note.trim().length > 0) && (o.outcome === "not_interested" || !!next);

  async function save() {
    if (!o) return;
    setBusy(true);
    setError(null);
    try {
      const remark = o.id === "booked_elsewhere" ? `Booked elsewhere: ${note.trim()}` : note.trim();
      await rpc(
        "log_followup",
        {
          p_enquiry_id: enquiryId,
          p_channel: o.channel ?? channel,
          p_outcome: o.outcome,
          p_note: remark || null,
          p_next_at: o.outcome === "not_interested" ? null : new Date(next).toISOString(),
          p_temperature: temp,
        },
        { refresh: !closes },
      );
      if (closes) await rpc("mark_enquiry_lost", { p_enquiry_id: enquiryId, p_reason: remark });
      onDone(closes ? "Logged and closed as lost." : `Logged. Next follow-up ${new Date(next).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium uppercase tracking-wide text-slate-500">How</span>
        {CHANNELS.map((c) => (
          <button key={c.id} type="button" onClick={() => setChannel(c.id)} className={`${pill(channel === c.id)} px-2 py-0.5 text-xs`}>
            {c.name}
          </button>
        ))}
      </div>
      <div>
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">What happened</p>
        <div className="flex flex-wrap gap-1.5">
          {OUTCOMES.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={o?.id === x.id}
              onClick={() => {
                setO(x);
                setNext(localInput(defaultNext(x)));
              }}
              className={pill(o?.id === x.id, x.closes ? "red" : "slate")}
            >
              {x.name}
            </button>
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {MORE.map((x) => (
            <button key={x.id} type="button" aria-pressed={o?.id === x.id} onClick={() => setO(x)} className={`${pill(o?.id === x.id)} px-2 py-0.5 text-xs`}>
              {x.name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium uppercase tracking-wide text-slate-500">How keen</span>
        {(Object.keys(TEMP) as Temp[]).map((t) => (
          <button key={t} type="button" onClick={() => setTemp(t)} className={`rounded-full border px-3 py-0.5 text-xs ${temp === t ? `${TEMP[t].cls} border-transparent font-semibold` : "border-slate-300 bg-white text-slate-600"}`}>
            {TEMP[t].name}
          </button>
        ))}
      </div>
      <textarea
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={o?.id === "booked_elsewhere" ? "Which brand / dealer, and why? (required)" : needsReason ? "Why not interested? (required)" : "What was said"}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      {o && o.outcome !== "not_interested" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium uppercase tracking-wide text-slate-500">Next</span>
          {quick.map((q) => (
            <button key={q.id} type="button" onClick={() => setNext(localInput(q.at))} className={`${pill(next === localInput(q.at))} px-2 py-0.5 text-xs`}>
              {q.name}
            </button>
          ))}
          <input type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} className="rounded-md border border-slate-300 px-2 py-0.5 text-xs" />
        </div>
      )}
      {o?.closes === "ask" && (
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={closeLost} onChange={(e) => setCloseLost(e.target.checked)} className="h-4 w-4" />
          Close the enquiry as lost (the remark is the reason)
        </label>
      )}
      {o?.closes === "always" && <p className="text-xs text-red-700">The enquiry will be closed as lost.</p>}
      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={!canSave} onClick={() => void save()} className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40">
          {busy ? "Saving…" : closes ? "Save and close" : "Save"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm text-slate-500 hover:text-slate-800">
            Cancel
          </button>
        )}
        {!o && <span className="text-xs text-slate-400">Pick what happened</span>}
      </div>
    </div>
  );
}

// Call and WhatsApp links for a mobile number.
export function ContactLinks({ mobile, small }: { mobile: string; small?: boolean }) {
  const cls = small ? "rounded-md border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-100" : "rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100";
  return (
    <>
      <a href={`tel:${mobile}`} className={cls}>
        Call
      </a>
      <a href={`https://wa.me/91${mobile}`} target="_blank" rel="noreferrer" className={cls}>
        WhatsApp
      </a>
    </>
  );
}

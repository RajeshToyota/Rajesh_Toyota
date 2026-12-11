import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { useRightGate } from "@/lib/rbac";
import { ErrorBox, rpc, todayIst } from "@/ui";
import { CadenceSlot, ContactLinks, LogCallSheet, TempChip, shortDate } from "./followup";
import { ago } from "./lookup";

// One page per enquiry (brief 03): who the customer is, where the Day 1 / 4 / 7 cadence stands, every
// touch so far, and the next step.
type Detail = {
  enquiry: {
    id: string;
    created_at: string;
    stage: "open" | "quoted" | "booked" | "lost";
    lost_reason: string | null;
    temperature: string;
    purpose: string;
    mode: string;
    source: string | null;
    test_drive_given: boolean;
    notes: string | null;
    next_followup_at: string | null;
    ctdms_enquiry_no: string | null;
    crm_sync_status: string;
    model: string | null;
    fuel: string | null;
    variant: string | null;
    color: string | null;
    outlet: string | null;
    owner_id: string;
    owner: string | null;
  };
  customer: { id: string; name: string; mobile: string; email: string | null; address: string | null; pin: string | null };
  cadence: { day: number; due: string; done_at: string | null }[];
  followups: number;
  can_work: boolean;
  can_reassign: boolean;
  timeline: { at: string; kind: string; title: string; detail: string | null; by_name: string | null; ref: string | null }[];
};

const STAGE = { open: "bg-blue-100 text-blue-700", quoted: "bg-amber-100 text-amber-800", booked: "bg-emerald-100 text-emerald-800", lost: "bg-slate-200 text-slate-600" };
const CRM: Record<string, string> = { pending_entry: "Not yet in Toyota CRM", entered: "Entered, not verified", verified: "Verified in Toyota CRM", missing: "Missing in Toyota CRM" };
const ICON: Record<string, { dot: string; label: string }> = {
  created: { dot: "bg-slate-900", label: "Enquiry" },
  walkin: { dot: "bg-sky-500", label: "Visit" },
  followup: { dot: "bg-slate-500", label: "Follow-up" },
  test_drive: { dot: "bg-violet-500", label: "Test drive" },
  quote: { dot: "bg-amber-500", label: "Quote" },
  booking: { dot: "bg-emerald-600", label: "Booking" },
  website: { dot: "bg-red-500", label: "Website" },
  website_price: { dot: "bg-red-300", label: "Website" },
  task: { dot: "bg-slate-300", label: "Task" },
  ctdms: { dot: "bg-indigo-500", label: "Toyota CRM" },
  lost: { dot: "bg-slate-400", label: "Lost" },
};
const LOST_REASONS = ["Booked another brand", "Bought from another Toyota dealer", "Budget / price", "Finance not approved", "Postponed purchase", "Not reachable for weeks"];
const fmt = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export default function EnquiryPage() {
  const { id = "" } = useParams();
  const q = useQuery(() => rpc<Detail>("enquiry_detail", { p_enquiry_id: id }, { refresh: false }), [id]);
  const [panel, setPanel] = useState<"log" | "lost" | "reassign" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canQuote = useRightGate("quotes", "create");
  const canDrive = useRightGate("test_drive", "create");

  if (q.error) return <ErrorBox message={q.error === "Enquiry not found" ? "This enquiry does not exist, or it is not in your team." : q.error} />;
  if (!q.data) return <p className="py-10 text-center text-sm text-slate-400">Loading…</p>;
  const { enquiry: e, customer: c, cadence, timeline } = q.data;
  const current = cadence.find((s) => !s.done_at)?.day ?? null;
  const enquiryDate = cadence[0].due ? shiftBack(cadence[0].due) : todayIst();
  const done = (msg: string) => {
    setPanel(null);
    setNotice(msg);
    q.reload();
  };

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/enquiries" className="text-xs text-slate-500 hover:text-slate-800">
        ← Enquiries
      </Link>

      {/* Customer header */}
      <div className="mt-2 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-slate-900">
              {c.name} <TempChip t={e.temperature} />
              <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STAGE[e.stage]}`}>{e.stage}</span>
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              {c.mobile}
              {c.email && ` · ${c.email}`}
            </p>
            <p className="mt-1 text-sm text-slate-700">
              <strong>{[e.model, e.fuel, e.variant, e.color].filter(Boolean).join(" · ") || "Model not set"}</strong>
              <span className="text-slate-500"> · {e.purpose.replace(/_/g, " ")}</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              With <strong className="text-slate-700">{e.owner ?? "—"}</strong> · {e.outlet?.replace(/^Rajesh Toyota\s*-\s*/i, "")} · {e.mode}
              {e.source && ` (${e.source})`} · opened {shortDate(e.created_at)} ({ago(e.created_at)}) · {e.ctdms_enquiry_no ? `CTDMS ${e.ctdms_enquiry_no}` : (CRM[e.crm_sync_status] ?? e.crm_sync_status)}
              {e.test_drive_given && " · test drive done"}
            </p>
            {e.stage === "lost" && <p className="mt-1 text-sm text-slate-600">Lost: {e.lost_reason}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <ContactLinks mobile={c.mobile} />
          </div>
        </div>

        {/* Cadence strip */}
        {(e.stage === "open" || e.stage === "quoted") && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="mr-1 text-xs font-medium uppercase tracking-wide text-slate-500">Follow-ups</span>
            {cadence.map((s) => (
              <CadenceSlot key={s.day} day={s.day} due={s.due} doneAt={s.done_at} current={current === s.day} big />
            ))}
            <span className="ml-2 text-xs text-slate-500">
              {current === null && e.next_followup_at ? `Cadence done · next call ${fmt(e.next_followup_at)}` : `${q.data.followups} logged`}
            </span>
          </div>
        )}

        {/* Next steps */}
        {q.data.can_work && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            <button type="button" onClick={() => setPanel(panel === "log" ? null : "log")} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
              {current ? `Log Day ${current} call` : "Log a call"}
            </button>
            {canDrive && (
              <Link to={`/test-drives?enquiry=${e.id}`} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50">
                Book test drive
              </Link>
            )}
            {canQuote && (
              <Link to={`/quotes?tab=create&enquiry=${e.id}`} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50">
                Make quote
              </Link>
            )}
            {q.data.can_reassign && (
              <button type="button" onClick={() => setPanel(panel === "reassign" ? null : "reassign")} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50">
                Reassign
              </button>
            )}
            <button type="button" onClick={() => setPanel(panel === "lost" ? null : "lost")} className="rounded-md px-3 py-1.5 text-sm text-red-700 hover:bg-red-50">
              Mark lost
            </button>
          </div>
        )}
        {notice && <p className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
        {panel === "log" && (
          <div className="mt-3">
            <LogCallSheet enquiryId={e.id} temperature={e.temperature} enquiryDate={enquiryDate} logged={q.data.followups} onDone={done} onCancel={() => setPanel(null)} />
          </div>
        )}
        {panel === "lost" && <MarkLost id={e.id} onDone={done} />}
        {panel === "reassign" && <Reassign id={e.id} ownerId={e.owner_id} onDone={done} />}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_16rem]">
        {/* Timeline */}
        <section>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">History</p>
          <ol className="relative space-y-3 border-l border-slate-200 pl-5">
            {timeline.map((t, i) => (
              <li key={`${t.kind}${t.ref ?? i}${t.at}`} className="relative">
                <span className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-slate-50 ${ICON[t.kind]?.dot ?? "bg-slate-400"}`} />
                <p className="text-sm">
                  <TimelineTitle t={t} />
                </p>
                {t.detail && <p className="text-xs text-slate-600">{t.detail}</p>}
                <p className="text-[11px] text-slate-400">
                  {fmt(t.at)}
                  {t.by_name && ` · ${t.by_name}`}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <aside className="space-y-3 text-sm">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Customer</p>
            <p className="text-slate-800">{c.name}</p>
            <p className="text-slate-600">{c.mobile}</p>
            {c.email && <p className="text-slate-600">{c.email}</p>}
            {(c.address || c.pin) && <p className="text-xs text-slate-500">{[c.address, c.pin].filter(Boolean).join(" ")}</p>}
          </div>
          {e.notes && (
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Notes</p>
              <p className="whitespace-pre-line text-slate-700">{e.notes}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

// cadence[0].due is the enquiry date + 1.
function shiftBack(d: string) {
  const x = new Date(`${d}T00:00:00`);
  x.setDate(x.getDate() - 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

function TimelineTitle({ t }: { t: Detail["timeline"][number] }) {
  const label = <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{ICON[t.kind]?.label}</span>;
  const title = t.title.charAt(0).toUpperCase() + t.title.slice(1);
  if (t.kind === "quote" && t.ref)
    return (
      <>
        {label}
        <Link to={`/quotes/${t.ref}`} className="font-medium text-slate-900 underline">
          {title}
        </Link>
      </>
    );
  if (t.kind === "booking" && t.ref)
    return (
      <>
        {label}
        <Link to={`/reports/bookings/${t.ref}`} className="font-medium text-emerald-800 underline">
          {title}
        </Link>
      </>
    );
  return (
    <>
      {label}
      <span className="font-medium text-slate-900">{title}</span>
    </>
  );
}

function MarkLost({ id, onDone }: { id: string; onDone: (m: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-red-200 bg-red-50/50 p-3">
      <p className="text-sm font-medium text-slate-800">Why was it lost?</p>
      <div className="flex flex-wrap gap-1.5">
        {LOST_REASONS.map((r) => (
          <button key={r} type="button" onClick={() => setReason(r)} className={`rounded-full border px-3 py-0.5 text-xs ${reason === r ? "border-red-600 bg-red-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
            {r}
          </button>
        ))}
      </div>
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or type the reason (brand, dealer, price…)" className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
      {error && <p className="text-xs text-red-700">{error}</p>}
      <button
        type="button"
        disabled={!reason.trim()}
        onClick={() =>
          rpc("mark_enquiry_lost", { p_enquiry_id: id, p_reason: reason.trim() })
            .then(() => onDone("Marked lost."))
            .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
        }
        className="rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
      >
        Mark lost
      </button>
    </div>
  );
}

function Reassign({ id, ownerId, onDone }: { id: string; ownerId: string; onDone: (m: string) => void }) {
  const me = useCurrentEmployee();
  const team = useQuery(async () => {
    const rows = must(await supabase.from("employees").select("id, name, roles(rank)").eq("is_active", true).order("name")) as unknown as { id: string; name: string; roles: { rank: number } | null }[];
    return rows.filter((r) => r.roles && me?.roleRank != null && r.roles.rank >= me.roleRank && r.id !== ownerId);
  }, [me?.roleRank, ownerId]);
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <select value={to} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
        <option value="">Hand to…</option>
        {(team.data ?? []).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!to}
        onClick={() =>
          rpc("reassign_enquiry", { p_enquiry_id: id, p_employee_id: to })
            .then(() => onDone(`Reassigned to ${team.data?.find((t) => t.id === to)?.name}.`))
            .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
        }
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
      >
        Reassign
      </button>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

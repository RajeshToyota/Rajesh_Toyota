import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { usePermissionGate } from "@/lib/rbac";
import { ErrorBox, RunButton, rpc, rpcRows, todayIst } from "@/ui";
import { CadenceSlot, ContactLinks, LogCallSheet, TempChip, clock, shortDate } from "./followup";

// My day (brief 03): everything the consultant has to do today in one list — follow-up calls (the
// Day 1 / 4 / 7 cadence, then their own next dates), test drives and tasks — overdue first, then by time.
type Followup = {
  enquiry_id: string;
  customer_name: string;
  mobile: string;
  model: string | null;
  temperature: string;
  stage: string;
  source: string | null;
  enquiry_date: string;
  d1_due: string;
  d1_done_at: string | null;
  d4_due: string;
  d4_done_at: string | null;
  d7_due: string;
  d7_done_at: string | null;
  current_day: 1 | 4 | 7 | null;
  current_due: string | null;
  next_followup_at: string | null;
  last_outcome: string | null;
  last_note: string | null;
  followups: number;
};
type Drive = { id: string; scheduled_at: string; duration_min: number; status: string; customer_name: string; mobile: string | null; enquiry_id: string | null; location: string; test_drive_vehicles: { reg_no: string } | null };
type Task = { id: string; title: string; detail: string | null; due_at: string | null; priority: string; enquiry_id: string | null; booking_id: string | null; customer_name: string | null; overdue: boolean };

type Item =
  | { kind: "call"; key: string; at: string | null; overdue: boolean; f: Followup }
  | { kind: "drive"; key: string; at: string; overdue: boolean; d: Drive }
  | { kind: "task"; key: string; at: string | null; overdue: boolean; t: Task };

const startOfToday = () => new Date(`${todayIst()}T00:00:00`);
const endOfToday = () => new Date(startOfToday().getTime() + 86_400_000);

export default function MyDay() {
  const me = useCurrentEmployee();
  const seesDrives = usePermissionGate("test_drive");
  const seesTasks = usePermissionGate("tasks");
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "call" | "drive" | "task">("all");

  const q = useQuery(async () => {
    if (!me) return null;
    const today = todayIst();
    const [due, afterCadence, drives, tasks, doneToday] = await Promise.all([
      rpcRows<Followup>("crm_followups", { p_when: "today", p_employee_id: me.id }),
      rpcRows<Followup>("crm_followups", { p_when: "done", p_employee_id: me.id }),
      seesDrives
        ? supabase
            .from("test_drives")
            .select("id, scheduled_at, duration_min, status, customer_name, mobile, enquiry_id, location, test_drive_vehicles(reg_no)")
            .eq("employee_id", me.id)
            .gte("scheduled_at", startOfToday().toISOString())
            .lt("scheduled_at", endOfToday().toISOString())
            .in("status", ["scheduled", "out"])
            .order("scheduled_at")
            .then((r) => must(r) as unknown as Drive[])
        : Promise.resolve([] as Drive[]),
      seesTasks ? rpcRows<Task>("my_tasks", { p_status: "open", p_employee_id: null }) : Promise.resolve([] as Task[]),
      supabase.from("enquiry_followups").select("id", { count: "exact", head: true }).eq("employee_id", me.id).gte("created_at", startOfToday().toISOString()),
    ]);
    const end = endOfToday().getTime();
    const items: Item[] = [];
    for (const f of due) {
      const timed = f.next_followup_at && f.next_followup_at.slice(0, 10) === today ? f.next_followup_at : null;
      items.push({ kind: "call", key: `c${f.enquiry_id}`, at: timed, overdue: !!f.current_due && f.current_due < today, f });
    }
    // After Day 7 the consultant's own next date drives the follow-up.
    for (const f of afterCadence) {
      if (!f.next_followup_at || Date.parse(f.next_followup_at) >= end) continue;
      items.push({ kind: "call", key: `c${f.enquiry_id}`, at: f.next_followup_at, overdue: f.next_followup_at < startOfToday().toISOString(), f });
    }
    for (const d of drives) items.push({ kind: "drive", key: `d${d.id}`, at: d.scheduled_at, overdue: false, d });
    for (const t of tasks) {
      if (t.due_at && Date.parse(t.due_at) >= end) continue;
      items.push({ kind: "task", key: `t${t.id}`, at: t.due_at, overdue: t.overdue, t });
    }
    return { items, doneToday: doneToday.count ?? 0 };
  }, [me?.id, seesDrives, seesTasks]);

  const items = q.data?.items ?? [];
  const shown = items.filter((i) => filter === "all" || i.kind === filter);
  const overdue = shown.filter((i) => i.overdue).sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  const timed = shown.filter((i) => !i.overdue && i.at).sort((a, b) => a.at!.localeCompare(b.at!));
  const anytime = shown.filter((i) => !i.overdue && !i.at).sort((a, b) => hot(b) - hot(a));
  const count = (k: Item["kind"]) => items.filter((i) => i.kind === k).length;
  const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 17 ? "Good afternoon" : "Good evening";

  const row = (i: Item) => (
    <Row
      key={i.key}
      item={i}
      open={open === i.key}
      onToggle={() => setOpen(open === i.key ? null : i.key)}
      onDone={(msg) => {
        setOpen(null);
        setNotice(msg);
      }}
    />
  );

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4">
        <h1 className="text-xl font-semibold text-slate-900">
          {greeting}
          {me ? `, ${me.name.split(" ")[0]}` : ""}
        </h1>
        <p className="text-sm text-slate-500">
          {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
          {q.data && (
            <>
              {" · "}
              <strong className="text-slate-800">{items.length}</strong> to do, <strong className={overdue.length ? "text-red-700" : "text-slate-800"}>{items.filter((i) => i.overdue).length}</strong> overdue,{" "}
              <strong className="text-emerald-700">{q.data.doneToday}</strong> calls logged today
            </>
          )}
        </p>
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {(
          [
            ["all", "All", items.length],
            ["call", "Calls", count("call")],
            ...(seesDrives ? ([["drive", "Test drives", count("drive")]] as const) : []),
            ...(seesTasks ? ([["task", "Tasks", count("task")]] as const) : []),
          ] as const
        ).map(([id, name, n]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            aria-pressed={filter === id}
            className={`rounded-full border px-3 py-1 text-sm ${filter === id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-slate-500"}`}
          >
            {name} <span className="opacity-70">{n}</span>
          </button>
        ))}
      </div>

      {notice && (
        <p className="mb-3 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
            OK
          </button>
        </p>
      )}
      {q.error && <ErrorBox message={q.error} />}
      {!q.data ? (
        <p className="py-10 text-center text-sm text-slate-400">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white py-12 text-center">
          <p className="text-2xl">✓</p>
          <p className="mt-1 text-sm text-slate-600">Nothing left for today.</p>
          <Link to="/followups" className="mt-2 inline-block text-xs text-slate-500 underline">
            See upcoming follow-ups
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {overdue.length > 0 && <Section title="Overdue" tone="text-red-700" items={overdue} row={row} />}
          {timed.length > 0 && <Section title="Today, by time" items={timed} row={row} />}
          {anytime.length > 0 && <Section title="Any time today" note="hot first" items={anytime} row={row} />}
        </div>
      )}
    </div>
  );
}

const hot = (i: Item) => (i.kind === "call" ? { HOT: 2, WRM: 1, CLD: 0 }[i.f.temperature] ?? 0 : i.kind === "task" && i.t.priority === "high" ? 2 : 0);

function Section({ title, note, tone = "text-slate-500", items, row }: { title: string; note?: string; tone?: string; items: Item[]; row: (i: Item) => React.ReactNode }) {
  return (
    <section>
      <p className={`mb-2 text-xs font-semibold uppercase tracking-wider ${tone}`}>
        {title} <span className="font-normal normal-case text-slate-400">{items.length}{note ? ` · ${note}` : ""}</span>
      </p>
      <ul className="space-y-2">{items.map(row)}</ul>
    </section>
  );
}

const KIND = {
  call: { label: "Call", cls: "bg-slate-900 text-white" },
  drive: { label: "Drive", cls: "bg-violet-100 text-violet-800" },
  task: { label: "Task", cls: "bg-slate-100 text-slate-700" },
};

function Row({ item, open, onToggle, onDone }: { item: Item; open: boolean; onToggle: () => void; onDone: (msg: string) => void }) {
  const when = item.at ? clock(item.at) : "";
  return (
    <li className={`rounded-lg border bg-white ${item.overdue ? "border-red-200" : "border-slate-200"}`}>
      <div className="flex gap-3 px-3 py-2.5">
        <div className="w-14 shrink-0 text-center">
          <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${KIND[item.kind].cls}`}>{KIND[item.kind].label}</span>
          <p className={`mt-1 text-xs ${item.overdue ? "font-medium text-red-700" : "text-slate-500"}`}>{when}</p>
        </div>
        <div className="min-w-0 flex-1 text-sm">
          {item.kind === "call" && <CallBody f={item.f} />}
          {item.kind === "drive" && (
            <>
              <p className="font-medium text-slate-900">{item.d.customer_name}</p>
              <p className="text-xs text-slate-500">
                {item.d.test_drive_vehicles?.reg_no} · {item.d.duration_min} min · {item.d.location === "home" ? "at home" : "from showroom"}
                {item.d.status === "out" && <span className="font-medium text-violet-700"> · out now</span>}
              </p>
            </>
          )}
          {item.kind === "task" && (
            <>
              <p className="font-medium text-slate-900">
                {item.t.title} {item.t.priority === "high" && <span className="text-xs text-red-700">high</span>}
              </p>
              <p className="text-xs text-slate-500">{[item.t.customer_name, item.t.detail, item.t.due_at ? `due ${shortDate(item.t.due_at)} ${clock(item.t.due_at)}` : "no due date"].filter(Boolean).join(" · ")}</p>
            </>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {item.kind === "call" && (
              <>
                <ContactLinks mobile={item.f.mobile} small />
                <button type="button" onClick={onToggle} className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-medium text-white hover:bg-slate-800">
                  {open ? "Close" : item.f.current_day ? `Log Day ${item.f.current_day}` : "Log outcome"}
                </button>
                <Link to={`/enquiries/${item.f.enquiry_id}`} className="text-xs text-slate-500 underline">
                  Open
                </Link>
              </>
            )}
            {item.kind === "drive" && (
              <>
                {item.d.mobile && <ContactLinks mobile={item.d.mobile} small />}
                <Link to="/test-drives" className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-medium text-white hover:bg-slate-800">
                  {item.d.status === "out" ? "Close drive" : "Start drive"}
                </Link>
                {item.d.enquiry_id && (
                  <Link to={`/enquiries/${item.d.enquiry_id}`} className="text-xs text-slate-500 underline">
                    Enquiry
                  </Link>
                )}
              </>
            )}
            {item.kind === "task" && (
              <>
                <RunButton label="Done" run={() => rpc("complete_task", { p_task_id: item.t.id, p_status: "done", p_note: null })} />
                {item.t.enquiry_id && (
                  <Link to={`/enquiries/${item.t.enquiry_id}`} className="text-xs text-slate-500 underline">
                    Enquiry
                  </Link>
                )}
                {item.t.booking_id && (
                  <Link to={`/rm/booking/${item.t.booking_id}`} className="text-xs text-slate-500 underline">
                    Booking
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {open && item.kind === "call" && (
        <div className="border-t border-slate-100 p-3">
          <LogCallSheet enquiryId={item.f.enquiry_id} temperature={item.f.temperature} enquiryDate={item.f.enquiry_date} logged={item.f.followups} onDone={onDone} onCancel={onToggle} />
        </div>
      )}
    </li>
  );
}

function CallBody({ f }: { f: Followup }) {
  return (
    <>
      <p>
        <Link to={`/enquiries/${f.enquiry_id}`} className="font-medium text-slate-900 hover:underline">
          {f.customer_name}
        </Link>{" "}
        <TempChip t={f.temperature} /> <span className="text-xs text-slate-500">{f.mobile}</span>
      </p>
      <p className="text-xs text-slate-500">
        {[f.model, f.stage === "quoted" ? "quoted" : null, f.source].filter(Boolean).join(" · ")}
        {f.last_outcome ? ` · last: ${f.last_outcome.replace(/_/g, " ")}${f.last_note ? ` — ${f.last_note}` : ""}` : " · never called"}
      </p>
      <div className="mt-1.5 flex gap-1">
        <CadenceSlot day={1} due={f.d1_due} doneAt={f.d1_done_at} current={f.current_day === 1} />
        <CadenceSlot day={4} due={f.d4_due} doneAt={f.d4_done_at} current={f.current_day === 4} />
        <CadenceSlot day={7} due={f.d7_due} doneAt={f.d7_done_at} current={f.current_day === 7} />
      </div>
    </>
  );
}

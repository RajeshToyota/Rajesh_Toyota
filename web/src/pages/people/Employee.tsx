import { useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { Chip, ErrorBox, Loaded, fmtDate, inputCls, inr, rpc, rpcRows, todayIst } from "@/ui";
import { ASSET_TYPES, DEPARTMENTS, DOCUMENT_KINDS, PRIVATE_INPUTS, SALARY_INPUTS, canManageHr, employeeInputs, label } from "./hr";
import { Avatar, RecordForm, STAFF_SELECT, loginState, offboard, saveEmployee, savePrivate, saveSalary, sendLoginLink, useStaffOptions, type Staff } from "./shared";

// One employee's file (docs/ui-briefs/15): a header that says where they stand, then tabs for profile,
// login, documents, onboarding, assets, pay and exit. HR and the Business Head edit; an Outlet Head
// reads their branch; private details and pay are for HR, the Business Head and the person only.

type Emp = Staff & Record<string, string | null | boolean | object | null>;
type Task = { id: string; kind: string; title: string; status: string; note: string | null; done_at: string | null };
type Asset = { id: string; asset_type: string; description: string | null; serial_no: string | null; issued_on: string; returned_on: string | null; return_condition: string | null };
type Doc = { id: string; kind: string; storage_path: string; uploaded_at: string };
type Handover = { open_enquiries: number; open_quotes: number; open_bookings: number; direct_reports: number; assets_out: number };

const TABS = [
  { id: "profile", label: "Profile" },
  { id: "login", label: "Login & access" },
  { id: "documents", label: "Documents", private: true },
  { id: "onboarding", label: "Onboarding" },
  { id: "assets", label: "Assets" },
  { id: "pay", label: "Pay", private: true },
  { id: "exit", label: "Exit" },
];

export default function Employee() {
  const { id = "" } = useParams();
  const viewer = useCurrentEmployee();
  const manage = canManageHr(viewer);
  const isSelf = viewer?.id === id;
  const seePrivate = manage || isSelf;
  const [params, setParams] = useSearchParams();
  const q = useQuery(async () => {
    const [emp, tasks, assets] = await Promise.all([
      supabase.from("employees").select(`${STAFF_SELECT}, date_of_birth, emergency_contact_name, emergency_contact_phone, ctdms_name, exit_reason, role_id`).eq("id", id).maybeSingle(),
      supabase.from("employee_tasks").select("id, kind, title, status, note, done_at").eq("employee_id", id).order("sort_order"),
      supabase.from("employee_assets").select("id, asset_type, description, serial_no, issued_on, returned_on, return_condition").eq("employee_id", id).order("issued_on", { ascending: false }),
    ]);
    const e = must(emp) as unknown as Emp | null;
    let manager: string | null = null;
    if (e?.reports_to_employee_id) manager = ((await supabase.from("employees").select("name").eq("id", e.reports_to_employee_id).maybeSingle()).data as { name: string } | null)?.name ?? null;
    return { e, manager, tasks: must(tasks) as Task[], assets: must(assets) as Asset[] };
  }, [id]);

  return (
    <Loaded q={q}>
      {({ e, manager, tasks, assets }) => {
        if (!e) return <ErrorBox message="No such employee, or you may not see them." />;
        const topRole = (e.roles?.rank ?? 99) <= 1;
        const canEdit = manage && e.is_active && (!topRole || (viewer?.roleRank ?? 99) <= 1);
        const tabs = TABS.filter((t) => !t.private || seePrivate);
        const tab = tabs.find((t) => t.id === params.get("tab"))?.id ?? "profile";
        const onb = tasks.filter((t) => t.kind === "onboarding");
        const off = tasks.filter((t) => t.kind === "offboarding");
        const out = assets.filter((a) => !a.returned_on);
        const login = loginState(e);
        const done = (l: Task[]) => l.filter((t) => t.status !== "pending").length;
        const badge: Record<string, ReactNode> = {
          onboarding: onb.length ? `${done(onb)}/${onb.length}` : null,
          assets: out.length || null,
          exit: off.length ? `${done(off)}/${off.length}` : null,
        };
        return (
          <div>
            <Link to="/people/directory" className="text-sm text-slate-500 hover:underline">
              ← People
            </Link>
            <div className="mt-2 flex flex-wrap items-center gap-4">
              <Avatar name={e.name} size="lg" dim={!e.is_active} />
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-semibold text-slate-900">
                  {e.name}
                  {e.employee_code && <span className="ml-2 text-sm font-normal text-slate-500">{e.employee_code}</span>}
                </h1>
                <p className="text-sm text-slate-600">
                  {e.roles?.name ?? "No role"}
                  {e.designation && e.designation !== e.roles?.name ? ` · ${e.designation}` : ""} · {e.outlets?.name ?? "No branch"} · reports to {manager ?? "—"}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {e.is_active ? <Chip tone="emerald">Working since {fmtDate(e.joining_date)}</Chip> : <Chip tone="slate">Left {fmtDate(e.exit_date)}</Chip>}
                <Chip tone={login.tone}>{login.text}</Chip>
                {onb.length > 0 && done(onb) < onb.length && <Chip tone="amber">Onboarding {done(onb)}/{onb.length}</Chip>}
                {out.length > 0 && <Chip tone={e.is_active ? "slate" : "red"}>{out.length} asset{out.length > 1 ? "s" : ""} out</Chip>}
              </div>
            </div>
            {!e.is_active && (
              <p className="mt-3 rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">
                Left on {fmtDate(e.exit_date)}
                {e.exit_reason ? `: ${String(e.exit_reason)}` : ""}. Their login no longer opens any data.
              </p>
            )}
            <nav className="mt-4 flex gap-1 overflow-x-auto border-b border-slate-200">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setParams(t.id === "profile" ? {} : { tab: t.id }, { replace: true })}
                  className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === t.id ? "border-slate-900 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                >
                  {t.label}
                  {badge[t.id] != null && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{badge[t.id]}</span>}
                </button>
              ))}
            </nav>
            <div className="mt-4">
              {tab === "profile" && <Profile e={e} canEdit={canEdit} manager={manager} onSaved={q.reload} />}
              {tab === "login" && <Login e={e} manage={manage} />}
              {tab === "documents" && <Documents id={id} manage={manage} />}
              {tab === "onboarding" && <Checklist id={id} kind="onboarding" tasks={onb} manage={manage} active={e.is_active} onChange={q.reload} />}
              {tab === "assets" && <Assets id={id} assets={assets} manage={manage} active={e.is_active} onChange={q.reload} />}
              {tab === "pay" && <Pay e={e} manage={manage} />}
              {tab === "exit" &&
                (e.is_active ? (
                  canEdit && !isSelf ? (
                    <Offboard e={e} manager={manager} assets={out} onDone={q.reload} />
                  ) : (
                    <p className="text-sm text-slate-500">{isSelf ? "You cannot offboard yourself." : "Only HR or the Business Head can offboard someone."}</p>
                  )
                ) : (
                  <Checklist id={id} kind="offboarding" tasks={off} manage={manage} active={false} onChange={q.reload} />
                ))}
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const val = (e: Emp, k: string) => (e[k] == null ? "" : String(e[k]));

function Profile({ e, canEdit, onSaved }: { e: Emp; canEdit: boolean; manager: string | null; onSaved: () => void }) {
  const viewer = useCurrentEmployee();
  const opts = useStaffOptions(viewer);
  const inputs = employeeInputs(opts.data?.roles ?? [], opts.data?.outlets ?? [], (opts.data?.managers ?? []).filter((m) => m.id !== e.id));
  const initial = Object.fromEntries(inputs.map((i) => [i.key, val(e, i.key)]));
  if (canEdit && !opts.data) return <Loaded q={opts}>{() => null}</Loaded>;
  return (
    <Panel title="Details">
      <RecordForm
        key={canEdit ? "edit" : "read"}
        inputs={canEdit ? inputs : inputs.filter((i) => !["role_id", "outlet_id", "reports_to_employee_id", "name"].includes(i.key)).map((i) => (i.key === "department" ? { ...i, options: DEPARTMENTS } : i))}
        initial={initial}
        readOnly={!canEdit}
        submitLabel="Save changes"
        onSave={async (v) => {
          await saveEmployee(e.id, v);
          onSaved();
        }}
      />
    </Panel>
  );
}

function Login({ e, manage }: { e: Emp; manage: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const state = loginState(e);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="CRM login">
        <div className="flex items-center gap-2">
          <Chip tone={state.tone}>{state.text}</Chip>
          <span className="text-sm text-slate-700">
            {!e.is_active
              ? "Closed when they left."
              : e.auth_user_id
                ? `Signs in as ${e.email ?? "—"}.`
                : e.email
                  ? `No login yet. It will be ${e.email} with the starting password RM@12345.`
                  : "No login yet, and no email to sign in with: add one on Profile."}
          </span>
        </div>
        {manage && e.is_active && (
          <div className="mt-3">
            <button
              type="button"
              disabled={busy || !e.email}
              onClick={async () => {
                if (!confirm(e.auth_user_id ? `Email a password-reset link to ${e.email}?` : `Create a login for ${e.email} with the starting password RM@12345? No email is sent.`)) return;
                setBusy(true);
                setErr(null);
                try {
                  await sendLoginLink(e.id);
                  setMsg(e.auth_user_id ? "Sent. The link opens a page to choose a new password." : `Login created. They sign in with ${e.email} and RM@12345.`);
                } catch (x) {
                  setErr(x instanceof Error ? x.message : "Could not send");
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
            >
              {busy ? "Working…" : e.auth_user_id ? "Email password-reset link" : "Create login"}
            </button>
            {msg && <p className="mt-2 text-sm text-emerald-700">{msg}</p>}
            {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
            <p className="mt-2 text-xs text-slate-500">The same email and password work in the mobile app.</p>
          </div>
        )}
      </Panel>
      <Panel title="What they can open">
        <p className="text-sm text-slate-700">
          Access follows the CRM role <b>{e.roles?.name ?? "—"}</b>
          {e.outlets?.name ? ` at ${e.outlets.name}` : ""}: what the role may open is set in Settings → Roles & rights, and the data they see follows the reporting line (their own work, their team's, their branch's).
        </p>
        <p className="mt-2 text-sm text-slate-700">
          Name in CTDMS: <b>{val(e, "ctdms_name") || "not set"}</b>
          {!val(e, "ctdms_name") && e.roles?.name === "Sales Consultant" && <span className="text-amber-700"> — CTDMS enquiries and bookings will not match to them until it is set.</span>}
        </p>
      </Panel>
    </div>
  );
}

function Documents({ id, manage }: { id: string; manage: boolean }) {
  const q = useQuery(async () => {
    const docs = must(await supabase.from("employee_documents").select("id, kind, storage_path, uploaded_at").eq("employee_id", id).order("uploaded_at", { ascending: false })) as Doc[];
    const links = new Map<string, string>();
    if (docs.length) {
      const { data } = await supabase.storage.from("employee-documents").createSignedUrls(docs.map((d) => d.storage_path), 600);
      for (const s of data ?? []) if (s.path && s.signedUrl) links.set(s.path, s.signedUrl);
    }
    return { docs, links };
  }, [id]);
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Panel
      title="Documents"
      aside={
        manage && (
          <div className="flex items-center gap-2 text-sm">
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls} aria-label="Document type">
              <option value="">Document type…</option>
              {DOCUMENT_KINDS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <label className={`rounded-md border border-slate-300 px-3 py-1 ${kind && !busy ? "cursor-pointer bg-white hover:bg-slate-50" : "cursor-not-allowed opacity-50"}`}>
              {busy ? "Uploading…" : "Upload file"}
              <input
                type="file"
                accept="application/pdf,image/*"
                disabled={!kind || busy}
                className="hidden"
                onChange={async (ev) => {
                  const f = ev.target.files?.[0];
                  ev.target.value = "";
                  if (!f || !kind) return;
                  if (f.size > 15 * 1024 * 1024) return setErr("File is larger than 15 MB.");
                  setBusy(true);
                  setErr(null);
                  try {
                    const ext = (f.name.split(".").pop() ?? "pdf").toLowerCase().replace(/[^a-z0-9]/g, "") || "pdf";
                    const path = `${id}/${kind}-${Date.now()}.${ext}`;
                    const up = await supabase.storage.from("employee-documents").upload(path, f, { contentType: f.type || "application/octet-stream" });
                    if (up.error) throw up.error;
                    must(await supabase.from("employee_documents").insert({ employee_id: id, kind, storage_path: path }));
                    setKind("");
                    q.reload();
                  } catch (x) {
                    setErr(x instanceof Error ? x.message : "Could not upload");
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
          </div>
        )
      }
    >
      {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
      <Loaded q={q}>
        {({ docs, links }) => {
          const have = new Set(docs.map((d) => d.kind));
          const expected = ["photo", "pan", "aadhaar", "bank_proof", "offer_letter", "appointment_letter"];
          return (
            <>
              <div className="mb-3 flex flex-wrap gap-1">
                {expected.map((k) => (
                  <Chip key={k} tone={have.has(k) ? "emerald" : "amber"}>
                    {have.has(k) ? "✓" : "○"} {label(DOCUMENT_KINDS, k)}
                  </Chip>
                ))}
              </div>
              <ul className="divide-y divide-slate-100 text-sm">
                {docs.length === 0 && <li className="py-2 text-slate-400">No documents yet.</li>}
                {docs.map((d) => (
                  <li key={d.id} className="flex justify-between py-1.5">
                    {links.get(d.storage_path) ? (
                      <a href={links.get(d.storage_path)} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">
                        {label(DOCUMENT_KINDS, d.kind)}
                      </a>
                    ) : (
                      label(DOCUMENT_KINDS, d.kind)
                    )}
                    <span className="text-xs text-slate-500">{fmtDate(d.uploaded_at)}</span>
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}

function Checklist({ id, kind, tasks, manage, active, onChange }: { id: string; kind: "onboarding" | "offboarding"; tasks: Task[]; manage: boolean; active: boolean; onChange: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const act = (p: Promise<unknown>) => p.then(onChange).catch((x) => setErr(x instanceof Error ? x.message : String(x)));
  const done = tasks.filter((t) => t.status !== "pending").length;
  if (tasks.length === 0)
    return (
      <Panel title={kind === "onboarding" ? "Onboarding" : "Exit checklist"}>
        {manage && active && kind === "onboarding" ? (
          <button type="button" onClick={() => act(rpc("start_employee_checklist", { p_employee_id: id, p_kind: kind }, { refresh: false }))} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white">
            Start onboarding checklist
          </button>
        ) : (
          <p className="text-sm text-slate-400">No checklist.</p>
        )}
      </Panel>
    );
  return (
    <Panel title={kind === "onboarding" ? "Onboarding" : "Exit checklist"} aside={<span className="text-sm text-slate-500">{done} of {tasks.length} done</span>}>
      <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(done / tasks.length) * 100}%` }} />
      </div>
      {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {tasks.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className={`flex items-center gap-2 ${t.status === "pending" ? "text-slate-900" : "text-slate-500"}`}>
              <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs ${t.status === "done" ? "bg-emerald-500 text-white" : t.status === "not_applicable" ? "bg-slate-200 text-slate-500" : "border border-slate-300"}`}>
                {t.status === "done" ? "✓" : t.status === "not_applicable" ? "–" : ""}
              </span>
              {t.title}
              {t.status === "not_applicable" && <span className="text-xs">(not needed)</span>}
              {t.done_at && t.status === "done" && <span className="text-xs text-slate-400">{fmtDate(t.done_at)}</span>}
            </span>
            {manage &&
              (t.status === "pending" ? (
                <span className="flex gap-1">
                  <button type="button" onClick={() => act(rpc("set_employee_task", { p_task_id: t.id, p_status: "done" }, { refresh: false }))} className="rounded-md bg-slate-900 px-2.5 py-1 text-xs text-white">
                    Done
                  </button>
                  <button type="button" onClick={() => act(rpc("set_employee_task", { p_task_id: t.id, p_status: "not_applicable" }, { refresh: false }))} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs">
                    Not needed
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => act(rpc("set_employee_task", { p_task_id: t.id, p_status: "pending" }, { refresh: false }))} className="text-xs text-slate-500 underline">
                  Undo
                </button>
              ))}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Assets({ id, assets, manage, active, onChange }: { id: string; assets: Asset[]; manage: boolean; active: boolean; onChange: () => void }) {
  const [f, setF] = useState({ type: "", desc: "", serial: "", on: todayIst() });
  const [err, setErr] = useState<string | null>(null);
  const act = (p: Promise<unknown>) => p.then(onChange).catch((x) => setErr(x instanceof Error ? x.message : String(x)));
  return (
    <Panel title="Company assets">
      {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {assets.length === 0 && <li className="py-2 text-slate-400">Nothing issued.</li>}
        {assets.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className={a.returned_on ? "text-slate-500" : "text-slate-900"}>
              <b className="font-medium">{label(ASSET_TYPES, a.asset_type)}</b>
              {a.description ? ` — ${a.description}` : ""}
              {a.serial_no ? <span className="font-mono text-xs"> {a.serial_no}</span> : ""}
              <span className="text-xs text-slate-500">
                {" "}
                · issued {fmtDate(a.issued_on)}
                {a.returned_on && ` · returned ${fmtDate(a.returned_on)}${a.return_condition ? `, ${a.return_condition}` : ""}`}
              </span>
            </span>
            {manage && !a.returned_on && (
              <button
                type="button"
                onClick={() => {
                  const cond = prompt("Condition on return (optional)", "Good");
                  if (cond === null) return;
                  act(rpc("return_asset", { p_asset_id: a.id, p_returned_on: todayIst(), p_condition: cond || null }, { refresh: false }));
                }}
                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs"
              >
                Mark returned today
              </button>
            )}
          </li>
        ))}
      </ul>
      {manage && active && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className={inputCls} aria-label="Asset type">
            <option value="">Asset…</option>
            {ASSET_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <input value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} placeholder="Make / model" className={`${inputCls} w-40`} />
          <input value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} placeholder="Serial / SIM no." className={`${inputCls} w-36`} />
          <input type="date" value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} className={inputCls} aria-label="Issued on" />
          <button
            type="button"
            disabled={!f.type}
            onClick={() =>
              act(rpc("issue_asset", { p_employee_id: id, p_asset_type: f.type, p_description: f.desc || null, p_serial_no: f.serial || null, p_issued_on: f.on, p_note: null }, { refresh: false })).then(() =>
                setF({ type: "", desc: "", serial: "", on: todayIst() }),
              )
            }
            className="rounded-md bg-slate-900 px-3 py-1 text-sm text-white disabled:opacity-40"
          >
            Issue
          </button>
        </div>
      )}
    </Panel>
  );
}

type Entry = { month: string; base_salary: number; incentive_release: number; leave_deduction: number; advance_deduction: number; net_payable: number };

function Pay({ e, manage }: { e: Emp; manage: boolean }) {
  const q = useQuery(async () => {
    const [sal, priv, entries] = await Promise.all([
      supabase.from("employee_salary").select("*").eq("employee_id", e.id).maybeSingle(),
      supabase.from("employee_private").select("*").eq("employee_id", e.id).maybeSingle(),
      supabase.from("payroll_entries").select("month, base_salary, incentive_release, leave_deduction, advance_deduction, net_payable").eq("employee_id", e.id).order("month", { ascending: false }).limit(6),
    ]);
    return { sal: (sal.data ?? null) as Record<string, unknown> | null, priv: (priv.data ?? null) as Record<string, unknown> | null, entries: (entries.data ?? []) as Entry[] };
  }, [e.id]);
  const asText = (v: unknown) => (typeof v === "boolean" ? (v ? "yes" : "no") : v == null ? "" : String(v));
  return (
    <Loaded q={q}>
      {({ sal, priv, entries }) => (
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Salary, ESI & PF" aside={<span className="text-xs text-slate-500">HR, Business Head and the employee only</span>}>
            <RecordForm
              inputs={SALARY_INPUTS}
              initial={Object.fromEntries(SALARY_INPUTS.map((i) => [i.key, asText(sal?.[i.key])]))}
              readOnly={!manage || !e.is_active}
              submitLabel="Save salary"
              onSave={(v) => saveSalary(e.id, v).then(q.reload)}
            />
            <p className="mt-2 text-xs text-slate-500">"Fixed" staff are left out of the monthly incentive run. ESI usually applies up to ₹21,000 a month gross.</p>
          </Panel>
          <Panel title="Private details & bank" aside={<span className="text-xs text-slate-500">HR, Business Head and the employee only</span>}>
            <RecordForm inputs={PRIVATE_INPUTS} initial={Object.fromEntries(PRIVATE_INPUTS.map((i) => [i.key, asText(priv?.[i.key])]))} readOnly={!manage} submitLabel="Save private details" onSave={(v) => savePrivate(e.id, v).then(q.reload)} />
          </Panel>
          <div className="xl:col-span-2">
            <Panel title="Recent pay">
              {entries.length === 0 ? (
                <p className="text-sm text-slate-400">No payroll processed yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-1">Month</th>
                      <th className="py-1 text-right">Base</th>
                      <th className="py-1 text-right">Incentive</th>
                      <th className="py-1 text-right">Deductions</th>
                      <th className="py-1 text-right">Net paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {entries.map((r) => (
                      <tr key={r.month}>
                        <td className="py-1.5">{new Date(r.month).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</td>
                        <td className="py-1.5 text-right tabular-nums">{inr(r.base_salary)}</td>
                        <td className="py-1.5 text-right tabular-nums">{inr(r.incentive_release)}</td>
                        <td className="py-1.5 text-right tabular-nums text-slate-500">{Number(r.leave_deduction) + Number(r.advance_deduction) ? `−${inr(Number(r.leave_deduction) + Number(r.advance_deduction))}` : "—"}</td>
                        <td className="py-1.5 text-right font-medium tabular-nums">{inr(r.net_payable)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>
        </div>
      )}
    </Loaded>
  );
}

// ---- Offboarding wizard --------------------------------------------------------------------------

function Offboard({ e, manager, assets, onDone }: { e: Emp; manager: string | null; assets: Asset[]; onDone: () => void }) {
  const viewer = useCurrentEmployee();
  const h = useQuery(async () => (await rpcRows<Handover>("employee_handover", { p_employee_id: e.id }))[0] ?? null, [e.id]);
  const opts = useStaffOptions(viewer);
  const [step, setStep] = useState(0);
  const [to, setTo] = useState("");
  const [date, setDate] = useState(todayIst());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const steps = ["What they hold", "Hand over", "Exit", "Checklist"];
  return (
    <Loaded q={h}>
      {(hv) => {
        const work = hv ? hv.open_enquiries + hv.open_quotes + hv.open_bookings : 0;
        const colleagues = (opts.data?.managers ?? []).filter((m) => m.id !== e.id);
        const toName = colleagues.find((c) => c.id === to)?.name;
        const ready = [true, work === 0 || !!to, !!date && reason.trim().length > 2];
        return (
          <div className="rounded-lg border border-slate-200 bg-white">
            <ol className="flex border-b border-slate-200">
              {steps.map((s, i) => (
                <li key={s} className={`flex flex-1 items-center gap-2 px-4 py-3 text-sm ${i === step ? "font-medium text-slate-900" : i < step ? "text-emerald-700" : "text-slate-400"}`}>
                  <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${i < step ? "bg-emerald-500 text-white" : i === step ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{i < step ? "✓" : i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
            <div className="p-5">
              {step === 0 && (
                <div>
                  <p className="mb-3 text-sm text-slate-600">Everything still in {e.name}'s name. Open work must go to a colleague; their team moves to {manager ?? "their manager"}.</p>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      ["Open enquiries", hv?.open_enquiries ?? 0],
                      ["Open quotes", hv?.open_quotes ?? 0],
                      ["Open bookings", hv?.open_bookings ?? 0],
                      ["Direct reports", hv?.direct_reports ?? 0],
                      ["Assets out", hv?.assets_out ?? 0],
                    ].map(([l, n]) => (
                      <div key={String(l)} className={`rounded-lg border p-3 ${Number(n) ? "border-amber-200 bg-amber-50" : "border-slate-200"}`}>
                        <div className="text-2xl font-semibold tabular-nums text-slate-900">{n}</div>
                        <div className="text-xs text-slate-600">{l}</div>
                      </div>
                    ))}
                  </div>
                  {assets.length > 0 && (
                    <p className="mt-3 text-sm text-slate-600">
                      Assets to collect: {assets.map((a) => `${label(ASSET_TYPES, a.asset_type)}${a.serial_no ? ` (${a.serial_no})` : ""}`).join(", ")}. They stay on the exit checklist until returned.
                    </p>
                  )}
                </div>
              )}
              {step === 1 && (
                <div className="max-w-xl">
                  {work > 0 ? (
                    <>
                      <label className="block text-sm">
                        <span className="text-slate-600">Hand {work} open enquiries, quotes and bookings to *</span>
                        <select value={to} onChange={(x) => setTo(x.target.value)} className={`${inputCls} mt-1 block w-full py-1.5`}>
                          <option value="">Choose a colleague…</option>
                          {colleagues.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="mt-2 text-xs text-slate-500">The customers keep their history; the colleague sees the work in My work straight away.</p>
                    </>
                  ) : (
                    <p className="text-sm text-slate-600">No open enquiries, quotes or bookings to hand over.</p>
                  )}
                  {(hv?.direct_reports ?? 0) > 0 && <p className="mt-3 text-sm text-slate-600">Their {hv?.direct_reports} direct reports will report to {manager ?? "their manager"}.</p>}
                </div>
              )}
              {step === 2 && (
                <div className="max-w-xl space-y-3">
                  <label className="block text-sm">
                    <span className="text-slate-600">Last working day *</span>
                    <input type="date" value={date} onChange={(x) => setDate(x.target.value)} className={`${inputCls} mt-1 block py-1.5`} />
                  </label>
                  <label className="block text-sm">
                    <span className="text-slate-600">Reason for leaving *</span>
                    <input value={reason} onChange={(x) => setReason(x.target.value)} placeholder="e.g. Resigned — moving to Jaipur" className={`${inputCls} mt-1 block w-full py-1.5`} />
                  </label>
                  <div className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">
                    On confirm: {work > 0 ? `open work moves to ${toName ?? "—"}; ` : ""}
                    {(hv?.direct_reports ?? 0) > 0 ? `their team moves to ${manager ?? "their manager"}; ` : ""}their CRM login stops working; the exit checklist starts.
                  </div>
                  {err && <p className="text-sm text-red-600">{err}</p>}
                </div>
              )}
              {step === 3 && <p className="text-sm text-emerald-700">{e.name} has been offboarded. The exit checklist is below.</p>}
            </div>
            {step < 3 && (
              <div className="flex justify-between border-t border-slate-100 px-5 py-3">
                <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)} className="text-sm text-slate-600 disabled:opacity-30">
                  ← Back
                </button>
                {step < 2 ? (
                  <button type="button" disabled={!ready[step]} onClick={() => setStep(step + 1)} className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">
                    Next: {steps[step + 1]}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!ready[2] || busy}
                    onClick={async () => {
                      setBusy(true);
                      setErr(null);
                      try {
                        await offboard(e.id, date, reason.trim(), work > 0 ? to : null);
                        setStep(3);
                        onDone();
                      } catch (x) {
                        setErr(x instanceof Error ? x.message : "Could not offboard");
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-md bg-red-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                  >
                    {busy ? "Offboarding…" : `Offboard ${e.name}`}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

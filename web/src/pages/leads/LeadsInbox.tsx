import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { useRightGate } from "@/lib/rbac";
import { ErrorBox, RunButton, inputCls, rpc, rpcRows, todayIst } from "@/ui";
import { PURPOSES, label, useConsultants, useModels } from "@/pages/crm/shared";
import { LookupPanel, ago, useCustomerLookup } from "./lookup";

// Leads inbox (docs/ui-briefs/02-lead-capture.md): today's walk-ins and the website's open requests in
// one list, oldest-waiting first, each with the one or two things to do next. Reception also sees which
// consultants are free. The kiosk and the full registers stay where they are.
type Walkin = {
  id: string;
  visited_at: string;
  customer_name: string;
  mobile: string;
  visitors: number;
  purpose: string;
  model: string | null;
  source: string | null;
  assigned_to: string | null;
  assigned_employee_id: string | null;
  status: "waiting" | "attended" | "converted" | "left";
  enquiry_id: string | null;
  notes: string | null;
  left_reason: string | null;
  minutes_waiting: number | null;
};
type WebLead = {
  id: string;
  kind: string;
  name: string;
  mobile: string;
  model: string | null;
  outlet: string | null;
  city: string | null;
  preferred_date: string | null;
  message: string | null;
  status: "new" | "contacted" | "converted" | "closed";
  handled_by: string | null;
  created_at: string;
};
type Item = { key: string; at: string; rank: number; done: boolean } & ({ type: "walkin"; w: Walkin } | { type: "web"; l: WebLead });

const KINDS: Record<string, string> = {
  enquiry: "Price enquiry",
  test_drive: "Test drive",
  service: "Service booking",
  callback: "Call back",
  exchange: "Exchange",
  finance: "Finance",
  price: "Saw on-road price",
  booking: "Online booking (paid)",
};
const LEFT_REASONS = ["Did not wait", "Just browsing", "Service customer", "Will come back", "Other"];
const CLOSE_REASONS = ["Not reachable", "Not interested", "Duplicate", "Spam / test", "Service only"];

const btn = "rounded-md px-2 py-1 text-xs font-medium";
const darkBtn = `${btn} bg-slate-900 text-white hover:bg-slate-800`;
const lightBtn = `${btn} border border-slate-300 text-slate-700 hover:bg-slate-100`;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

export default function LeadsInbox() {
  const me = useCurrentEmployee();
  const seesReception = useRightGate("reception", "view");
  const canRecord = useRightGate("reception", "create");
  const seesWeb = useRightGate("website_leads", "view");
  const canEnquire = useRightGate("enquiries_new", "view");
  const [filter, setFilter] = useState<"all" | "walkin" | "web">("all");
  const [showDone, setShowDone] = useState(false);
  const [adding, setAdding] = useState(false);

  const walkins = useQuery(async () => (seesReception ? rpcRows<Walkin>("walkin_register", { p_date: todayIst() }) : []), [seesReception]);
  const web = useQuery(async () => {
    if (!seesWeb) return [] as WebLead[];
    const [fresh, called] = await Promise.all([rpcRows<WebLead>("website_leads_list", { p_status: "new", p_kind: null }), rpcRows<WebLead>("website_leads_list", { p_status: "contacted", p_kind: null })]);
    return [...fresh, ...called];
  }, [seesWeb]);
  const consultants = useConsultants(me?.outletId);
  const models = useModels();

  // Waiting people first (longest wait on top), then new website requests (oldest first), then the rest.
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const w of walkins.data ?? []) {
      const rank = w.status === "waiting" ? 0 : w.status === "attended" ? 3 : 5;
      out.push({ key: `w${w.id}`, type: "walkin", w, at: w.visited_at, rank, done: rank === 5 });
    }
    for (const l of web.data ?? []) out.push({ key: `l${l.id}`, type: "web", l, at: l.created_at, rank: l.status === "new" ? 1 : 4, done: false });
    return out.sort((a, b) => a.rank - b.rank || (a.rank <= 1 ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));
  }, [walkins.data, web.data]);

  if (!seesReception && !seesWeb) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
        <h1 className="mb-1 text-lg font-semibold text-slate-900">Leads inbox</h1>
        The inbox shows walk-ins (Reception) and website requests. Your role has neither; ask an admin if you should.
        {canEnquire && (
          <p className="mt-3">
            <Link to="/enquiries/new" className="font-medium text-slate-900 underline">
              New enquiry
            </Link>
          </p>
        )}
      </div>
    );
  }

  const count = (t: "walkin" | "web") => items.filter((i) => i.type === t && !i.done).length;
  const visible = items.filter((i) => (filter === "all" || i.type === filter) && (showDone || !i.done));
  const doneCount = items.filter((i) => i.done && (filter === "all" || i.type === filter)).length;
  const waiting = (walkins.data ?? []).filter((w) => w.status === "waiting");
  const longest = waiting.reduce((m, w) => Math.max(m, w.minutes_waiting ?? 0), 0);
  const newWeb = (web.data ?? []).filter((l) => l.status === "new").length;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Leads inbox</h1>
          <p className="text-sm text-slate-500">
            {seesReception && (
              <>
                <strong className={waiting.length ? "text-amber-700" : ""}>{waiting.length} waiting</strong>
                {waiting.length > 0 && ` (longest ${longest} min)`}
              </>
            )}
            {seesReception && seesWeb && " · "}
            {seesWeb && (
              <>
                <strong className={newWeb ? "text-red-700" : ""}>{newWeb} new</strong> from the website
              </>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          {canRecord && (
            <button type="button" onClick={() => setAdding((a) => !a)} className={`${btn} border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 hover:bg-slate-50`}>
              {adding ? "Close" : "+ Walk-in"}
            </button>
          )}
          {canEnquire && (
            <Link to="/enquiries/new" className={`${btn} bg-slate-900 px-3 py-2 text-sm text-white hover:bg-slate-800`}>
              + Enquiry
            </Link>
          )}
        </div>
      </div>

      {adding && canRecord && <NewWalkin models={models.data ?? []} consultants={consultants.data ?? []} onDone={() => setAdding(false)} />}

      <div className="grid gap-5 lg:grid-cols-[1fr_16rem]">
        <div>
          {seesReception && seesWeb && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "All", count("walkin") + count("web")],
                  ["walkin", "Walk-ins", count("walkin")],
                  ["web", "Website", count("web")],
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
          )}
          {walkins.error && <ErrorBox message={walkins.error} />}
          {web.error && <ErrorBox message={web.error} />}
          {walkins.data === null && web.data === null ? (
            <p className="py-10 text-center text-sm text-slate-400">Loading…</p>
          ) : visible.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">Nothing waiting. New walk-ins and website requests land here.</p>
          ) : (
            <ul className="space-y-2">
              {visible.map((i) =>
                i.type === "walkin" ? (
                  <WalkinRow key={i.key} w={i.w} meId={me?.id} canRecord={canRecord} canEnquire={canEnquire} consultants={consultants.data ?? []} />
                ) : (
                  <WebRow key={i.key} l={i.l} canEnquire={canEnquire} />
                ),
              )}
            </ul>
          )}
          {doneCount > 0 && (
            <button type="button" onClick={() => setShowDone((s) => !s)} className="mt-3 text-xs text-slate-500 underline">
              {showDone ? "Hide" : "Show"} {doneCount} done today
            </button>
          )}
        </div>

        {seesReception && (
          <aside className="lg:sticky lg:top-20 lg:self-start">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Consultants on the floor</p>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {(consultants.data ?? []).length === 0 && <li className="px-3 py-3 text-sm text-slate-400">{consultants.loading ? "Loading…" : "No consultants at this branch."}</li>}
              {[...(consultants.data ?? [])]
                .sort((a, b) => a.waiting - b.waiting || a.name.localeCompare(b.name))
                .map((c) => (
                  <li key={c.id} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span>
                      <span className={`mr-2 inline-block h-2 w-2 rounded-full ${c.waiting ? "bg-amber-500" : "bg-emerald-500"}`} />
                      {c.name}
                    </span>
                    <span className={`text-xs ${c.waiting ? "text-amber-700" : "text-emerald-700"}`}>{c.waiting ? `${c.waiting} waiting` : "free"}</span>
                  </li>
                ))}
            </ul>
            <Link to="/reception" className="mt-2 block text-xs text-slate-500 underline">
              Full walk-in register
            </Link>
            {seesWeb && (
              <Link to="/website-leads" className="mt-1 block text-xs text-slate-500 underline">
                All website leads
              </Link>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function Row({ badge, tone, children, actions }: { badge: string; tone: string; children: React.ReactNode; actions: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center">
      <span className={`w-20 shrink-0 self-start rounded px-1.5 py-0.5 text-center text-[11px] font-semibold uppercase tracking-wide ${tone}`}>{badge}</span>
      <div className="min-w-0 flex-1 text-sm">{children}</div>
      <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
    </li>
  );
}

function ReasonPicker({ label: text, reasons, onPick }: { label: string; reasons: string[]; onPick: (r: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${btn} text-slate-500 hover:text-slate-800`}>
        {text}
      </button>
    );
  return (
    <span className="inline-flex flex-col">
      <select
        autoFocus
        defaultValue=""
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          if (e.target.value) onPick(e.target.value).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
        }}
        className={`${inputCls} text-xs`}
      >
        <option value="">{text}: why?</option>
        {reasons.map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

function WalkinRow({ w, meId, canRecord, canEnquire, consultants }: { w: Walkin; meId?: string; canRecord: boolean; canEnquire: boolean; consultants: { id: string; name: string; waiting: number }[] }) {
  const mine = !w.assigned_employee_id || w.assigned_employee_id === meId;
  const open = w.status === "waiting" || w.status === "attended";
  const enquiryHref = `/enquiries/new?${new URLSearchParams({ walkin: w.id, mobile: w.mobile, name: w.customer_name, ...(w.model ? { model: w.model } : {}), ...(w.source ? { source: w.source } : {}), ...(w.notes ? { notes: w.notes } : {}) })}`;
  const late = (w.minutes_waiting ?? 0) > 10;
  return (
    <Row badge="Walk-in" tone="bg-sky-100 text-sky-800" actions={
      open ? (
        <>
          {w.status === "waiting" && !w.assigned_employee_id && canRecord && (
            <select
              defaultValue=""
              onChange={(e) => e.target.value && void rpc("assign_walkin", { p_walkin_id: w.id, p_employee_id: e.target.value })}
              className={`${inputCls} text-xs`}
              aria-label="Hand over to"
            >
              <option value="">Hand over to…</option>
              {consultants.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.waiting ? `(${c.waiting} waiting)` : "(free)"}
                </option>
              ))}
            </select>
          )}
          {mine && w.enquiry_id && w.status === "waiting" && <RunButton label="Meet" run={() => rpc("attend_walkin", { p_walkin_id: w.id })} />}
          {mine && !w.enquiry_id && canEnquire && (
            <Link to={enquiryHref} className={darkBtn}>
              Create enquiry
            </Link>
          )}
          <ReasonPicker label="Left" reasons={LEFT_REASONS} onPick={(r) => rpc("close_walkin", { p_walkin_id: w.id, p_reason: r })} />
        </>
      ) : (
        <span className="text-xs text-slate-500">{w.status === "converted" ? "Enquiry created" : `Left${w.left_reason ? `: ${w.left_reason}` : ""}`}</span>
      )
    }>
      <p>
        <span className="font-medium text-slate-900">{w.customer_name}</span> <span className="text-slate-500">{w.mobile}</span>
        {w.visitors > 1 && <span className="text-slate-500"> · {w.visitors} people</span>}
      </p>
      <p className="text-xs text-slate-500">
        {label(PURPOSES, w.purpose)}
        {w.model && ` · ${w.model}`}
        {w.source && ` · ${w.source}`} · in at {time(w.visited_at)}
      </p>
      <p className="text-xs">
        {w.assigned_to ? <span className="text-slate-700">With {w.assigned_to}</span> : <span className="font-medium text-amber-700">Not handed over</span>}
        {w.enquiry_id && w.status === "waiting" && <span className="text-slate-500"> · returning customer, has an open enquiry</span>}
        {w.status === "waiting" && w.minutes_waiting != null && <span className={late ? " font-medium text-red-700" : " text-slate-500"}> · waiting {w.minutes_waiting} min</span>}
      </p>
    </Row>
  );
}

function WebRow({ l, canEnquire }: { l: WebLead; canEnquire: boolean }) {
  const convertHref = `/enquiries/new?${new URLSearchParams({
    lead: l.id,
    mobile: l.mobile,
    name: l.name,
    ...(l.model ? { model: l.model } : {}),
    mode: "Dealer Digital",
    source: "Dealer Website",
    notes: [`Website: ${KINDS[l.kind] ?? l.kind}`, l.message].filter(Boolean).join(" — "),
  })}`;
  const sales = l.kind !== "service";
  return (
    <Row badge="Website" tone={l.status === "new" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"} actions={
      <>
        <a href={`tel:${l.mobile}`} className={lightBtn}>
          Call
        </a>
        {canEnquire && sales && (
          <Link to={convertHref} className={darkBtn}>
            Convert
          </Link>
        )}
        {l.status === "new" && <RunButton tone="light" label="Contacted" run={() => rpc("website_lead_update", { p_id: l.id, p_status: "contacted", p_note: null })} />}
        <ReasonPicker label="Close" reasons={CLOSE_REASONS} onPick={(r) => rpc("website_lead_update", { p_id: l.id, p_status: "closed", p_note: r })} />
      </>
    }>
      <p>
        <span className="font-medium text-slate-900">{l.name}</span> <span className="text-slate-500">{l.mobile}</span>
      </p>
      <p className="text-xs text-slate-500">
        {KINDS[l.kind] ?? l.kind}
        {l.model && ` · ${l.model}`}
        {l.outlet && ` · ${l.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")}`}
        {l.preferred_date && ` · wants ${new Date(l.preferred_date).toLocaleDateString("en-IN")}`} · {ago(l.created_at)}
      </p>
      {l.message && <p className="truncate text-xs text-slate-600">“{l.message}”</p>}
      {l.status === "contacted" && <p className="text-xs text-amber-700">Contacted{l.handled_by ? ` by ${l.handled_by}` : ""}, not yet converted</p>}
    </Row>
  );
}

// Front desk: log a walk-in in a few seconds. The mobile check warns about a returning customer before
// saving; record_walkin then hands them to the consultant who has their enquiry.
function NewWalkin({ models, consultants, onDone }: { models: { id: string; name: string }[]; consultants: { id: string; name: string; waiting: number }[]; onDone: () => void }) {
  const [mobile, setMobile] = useState("");
  const [name, setName] = useState("");
  const [visitors, setVisitors] = useState("1");
  const [purpose, setPurpose] = useState("new_purchase");
  const [model, setModel] = useState("");
  const [source, setSource] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lookup = useCustomerLookup(mobile);
  const known = lookup.data?.customer?.name;
  const returning = lookup.data?.open_enquiries[0];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const [r] = await rpc<{ walkin_id: string; open_enquiry_id: string | null; open_enquiry_owner: string | null }[]>("record_walkin", {
        p: { customer_name: name.trim() || known, mobile: lookup.mobile, visitors, purpose, model_id: model || null, source: source || null, assigned_employee_id: to || null },
      });
      if (r?.open_enquiry_id) setNotice(`Returning customer: handed to ${r.open_enquiry_owner}, who has their enquiry.`);
      else onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const f = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  const l = "block text-[11px] font-medium uppercase tracking-wide text-slate-500";
  if (notice)
    return (
      <div className="mb-4 flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
        {notice}
        <button type="button" onClick={onDone} className={lightBtn}>
          OK
        </button>
      </div>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="mb-5 grid gap-4 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-[1fr_16rem]"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className={l}>Mobile *</span>
          <input autoFocus required value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="tel" className={f} />
        </label>
        <label>
          <span className={l}>Name *</span>
          <input required={!known} value={name} onChange={(e) => setName(e.target.value)} placeholder={known ?? ""} className={f} />
        </label>
        <label>
          <span className={l}>People</span>
          <input type="number" min={1} value={visitors} onChange={(e) => setVisitors(e.target.value)} className={f} />
        </label>
        <label>
          <span className={l}>Purpose</span>
          <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className={f}>
            {PURPOSES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={l}>Model</span>
          <select value={model} onChange={(e) => setModel(e.target.value)} className={f}>
            <option value="">—</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={l}>How they heard of us</span>
          <input value={source} onChange={(e) => setSource(e.target.value)} className={f} />
        </label>
        <label className="sm:col-span-2">
          <span className={l}>Hand to</span>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={f} disabled={!!returning}>
            <option value="">{returning ? `${returning.owner} (has their enquiry)` : "Later"}</option>
            {!returning &&
              [...consultants]
                .sort((a, b) => a.waiting - b.waiting)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.waiting ? `(${c.waiting} waiting)` : "(free)"}
                  </option>
                ))}
          </select>
        </label>
        <div className="flex items-end">
          <button type="submit" disabled={busy || !lookup.mobile || !(name.trim() || known)} className={`${darkBtn} w-full py-2 text-sm disabled:opacity-40`}>
            {busy ? "Saving…" : "Record walk-in"}
          </button>
        </div>
        {error && <p className="text-sm text-red-700 sm:col-span-3">{error}</p>}
      </div>
      <LookupPanel raw={mobile} lookup={lookup} />
    </form>
  );
}

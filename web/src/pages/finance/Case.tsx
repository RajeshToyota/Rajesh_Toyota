import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { imagesToPdf } from "@/lib/images-pdf";
import { refreshPages } from "@/compat/refresh";
import { Card, Chip, Loaded, RunButton, Select, fmtDate, fmtDateTime, inputCls, inr, rpc } from "@/ui";
import { carName } from "@/pages/bookings/journey";
import { APPLICANT, statusLabel, statusTone } from "./shared";

// The finance case page (docs/ui-briefs/08): the stages with what the next one needs, every bank this
// booking is logged with side by side (★ is the bank whose DO came first), the loan terms, the
// documents checklist and everything that happened. Checks live in the database: move_finance_case,
// update_finance_case, set_case_verified.

type Step = { status: string; label: string; done: boolean; current: boolean; gate: string | null; at: string | null };
type Bank = {
  id: string;
  financier: string;
  status: string;
  loan_amount: number | null;
  roi_percent: number | null;
  tenure_months: number | null;
  emi: number | null;
  processing_fee: number | null;
  do_amount: number | null;
  do_date: string | null;
  rejection_reason: string | null;
  this: boolean;
  is_final: boolean;
};
type DocFile = { id: string; storage_path: string | null; label: string | null; on_paper: boolean; at: string };
type DocRow = { type: string; label: string; required: boolean; files: DocFile[] };
type Activity = { at: string; kind: string; from?: string | null; to?: string | null; note: string | null; by: string | null };
type CaseRow = Record<string, string | number | boolean | null> & {
  id: string;
  status: string;
  outlet_id: string;
  financier_id: string;
  financier: string;
  outlet: string | null;
  executive: string | null;
  applicant_type: string;
  finance_type: string;
  verified: boolean;
  verified_by_name: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  is_final: boolean;
  emi: number | null;
};
type PageData = {
  case: CaseRow;
  booking: {
    id: string;
    customer_name: string;
    mobile: string | null;
    order_no: string | null;
    booked_on: string | null;
    total_amount: number | null;
    consultant: string | null;
    model: string | null;
    variant: string | null;
    color: string | null;
  };
  steps: Step[];
  banks: Bank[];
  documents: DocRow[];
  activity: Activity[];
  can: { work: boolean; approve: boolean; open_case: boolean };
};

export default function FinanceCase() {
  const { id = "" } = useParams();
  const q = useQuery(() => rpc<PageData>("finance_case_page", { p_case_id: id }, { refresh: false }), [id]);
  return <Loaded q={q}>{(d) => <CaseView d={d} reload={q.reload} />}</Loaded>;
}

function CaseView({ d, reload }: { d: PageData; reload: () => void }) {
  const c = d.case;
  const b = d.booking;
  const locked = c.verified || c.status === "rejected";
  const canEdit = d.can.work && !locked;
  const next = d.steps.find((s) => !s.done && !s.current && c.status !== "on_hold") ?? null;
  const required = d.documents.filter((x) => x.required);
  const haveRequired = required.filter((x) => x.files.length > 0).length;

  return (
    <div className="space-y-4">
      <div>
        <Link to="/finance" className="text-sm text-slate-500 hover:underline">
          ← Finance board
        </Link>
        <h1 className="mt-1 flex flex-wrap items-center gap-2 text-xl font-semibold text-slate-900">
          {b.customer_name}
          <span className="font-normal text-slate-500">
            · {c.is_final ? "★ " : ""}
            {c.financier}
          </span>
          <Chip tone={statusTone(c.status)}>{statusLabel(c.status)}</Chip>
          {c.verified && <Chip tone="emerald">Verified · locked</Chip>}
        </h1>
        <p className="text-sm text-slate-600">
          {carName(b.model, b.variant)}
          {b.color ? ` · ${b.color}` : ""} · booked price {inr(b.total_amount)} ·{" "}
          <Link to={`/bookings/${b.id}?tab=finance`} className="text-sky-700 hover:underline">
            booking {b.order_no ?? ""}
          </Link>
        </p>
        <p className="text-xs text-slate-500">
          {APPLICANT[c.applicant_type] ?? c.applicant_type} · {c.finance_type === "own" ? "own finance (customer's bank)" : "in-house"} · {c.outlet} · consultant{" "}
          {b.consultant ?? "—"} · executive {c.executive ?? "not assigned"}
          {b.mobile ? ` · ${b.mobile}` : ""}
        </p>
      </div>

      <Card>
        <Stepper steps={d.steps} status={c.status} />
        <div className="border-t border-slate-100 px-4 py-3">
          {c.status === "rejected" ? (
            <p className="text-sm text-red-700">Rejected by the financier{c.rejection_reason ? `: ${c.rejection_reason}` : ""}. Log the booking with another bank below.</p>
          ) : c.verified ? (
            <p className="text-sm text-slate-600">
              Verified by {c.verified_by_name ?? "—"} on {fmtDate(c.verified_at)}. Its disbursement details are frozen; unverifying needs the approve right.
            </p>
          ) : (
            <NextStep c={c} next={next} canWork={d.can.work} />
          )}
        </div>
      </Card>

      <Banks d={d} />

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <Card title="Loan terms" note={locked ? "Locked." : d.can.work ? "Blank fields keep what is saved. EMI is worked out from amount, rate and tenure." : "Only the branch's Finance Executive or Outlet Head can change these."}>
            <TermsForm c={c} disabled={!canEdit} highlight={next?.gate ?? null} onSaved={reload} />
          </Card>
          {c.status === "disbursed" && <Verification c={c} can={d.can} />}
        </div>
        <div className="space-y-4 lg:col-span-2">
          <Card title={`Documents · ${haveRequired} of ${required.length} required`} note={`${APPLICANT[c.applicant_type] ?? ""} checklist. All required ones are needed before login.`}>
            <Documents d={d} onChange={reload} />
          </Card>
          <Card title="Activity">
            <ol className="space-y-2 px-3 py-3">
              {d.activity.map((a, i) => (
                <li key={i} className="text-sm">
                  <span className="text-slate-900">
                    {a.kind === "status"
                      ? a.from
                        ? `${statusLabel(a.from)} → ${statusLabel(a.to)}`
                        : statusLabel(a.to)
                      : a.kind === "verify"
                        ? "Verified"
                        : a.kind === "unverify"
                          ? "Unverified"
                          : "Document added"}
                  </span>
                  {a.note && <span className="text-slate-600"> · {a.note}</span>}
                  <span className="block text-xs text-slate-400">
                    {fmtDateTime(a.at)}
                    {a.by ? ` · ${a.by}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stepper({ steps, status }: { steps: Step[]; status: string }) {
  const off = status === "rejected" || status === "on_hold";
  return (
    <ol className="flex overflow-x-auto px-2 pt-4 pb-3">
      {steps.map((s, i) => (
        <li key={s.status} className="relative flex min-w-[6.5rem] flex-1 flex-col items-center text-center">
          {i > 0 && <span className={`absolute top-3 right-1/2 h-0.5 w-full ${s.done ? "bg-emerald-500" : "bg-slate-200"}`} />}
          <span
            className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
              s.current && !off ? "bg-slate-900 text-white ring-4 ring-slate-200" : s.done ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-500"
            }`}
          >
            {s.done && !s.current ? "✓" : i + 1}
          </span>
          <span className={`mt-1 text-xs ${s.current ? "font-semibold text-slate-900" : s.done ? "text-slate-700" : "text-slate-400"}`}>{s.label}</span>
          {s.at && <span className="text-[10px] text-slate-400">{fmtDate(s.at)}</span>}
        </li>
      ))}
    </ol>
  );
}

const BACK_OPTIONS = ["docs_pending", "logged_in", "credit_review", "sanctioned", "do_received"].map((s) => ({ id: s, name: statusLabel(s) }));

function NextStep({ c, next, canWork }: { c: CaseRow; next: Step | null; canWork: boolean }) {
  const [note, setNote] = useState("");
  const [back, setBack] = useState("");
  const move = (status: string) => rpc("move_finance_case", { p_case_id: c.id, p_status: status, p_note: note.trim() || null }).then(() => setNote(""));
  return (
    <div className="space-y-2">
      {c.status === "on_hold" ? (
        <p className="text-sm text-amber-800">On hold. Move it back to the stage it was at when the bank picks it up again.</p>
      ) : next ? (
        <p className={`text-sm ${next.gate ? "text-amber-800" : "text-emerald-700"}`}>
          <span className="font-medium">Next: {next.label}.</span> {next.gate ? `${next.gate}.` : "Ready to move."}
        </p>
      ) : null}
      {canWork && (
        <div className="flex flex-wrap items-start gap-2">
          {next && c.status !== "on_hold" && <RunButton label={`Move to ${next.label}`} disabled={!!next.gate} run={() => move(next.status)} />}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (needed to go back, hold or reject)" className={`${inputCls} w-72`} />
          <Select value={back} onChange={setBack} options={BACK_OPTIONS.filter((o) => o.id !== c.status)} placeholder="Move to…" />
          {back && <RunButton tone="light" label="Move" run={() => move(back).then(() => setBack(""))} />}
          {c.status !== "on_hold" && <RunButton tone="light" label="On hold" disabled={!note.trim()} run={() => move("on_hold")} />}
          <RunButton tone="danger" label="Rejected by bank" disabled={!note.trim()} confirm="Mark this case rejected by the bank? The booking can then be logged with another bank." run={() => move("rejected")} />
        </div>
      )}
    </div>
  );
}

function Banks({ d }: { d: PageData }) {
  const nav = useNavigate();
  const [bank, setBank] = useState("");
  const banks = useQuery(async () => must(await supabase.from("financiers").select("id, name").eq("is_active", true).order("name")) as { id: string; name: string }[], []);
  const used = new Set(d.banks.filter((x) => x.status !== "rejected").map((x) => x.financier));
  return (
    <Card title={`Banks for this booking (${d.banks.length})`} note="A booking can be logged with several banks; the first DO becomes the final (HPN) bank ★.">
      <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
        {d.banks.map((x) => (
          <Link
            key={x.id}
            to={`/finance/${x.id}`}
            className={`rounded-md border px-3 py-2 text-sm ${x.this ? "border-slate-900 ring-1 ring-slate-900" : "border-slate-200 hover:border-slate-400"} ${x.status === "rejected" ? "opacity-60" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-900">
                {x.is_final ? "★ " : ""}
                {x.financier}
              </span>
              <Chip tone={statusTone(x.status)}>{statusLabel(x.status)}</Chip>
            </div>
            <dl className="mt-1 grid grid-cols-2 gap-x-2 text-xs">
              <dt className="text-slate-500">Loan</dt>
              <dd className="text-right">{inr(x.loan_amount)}</dd>
              <dt className="text-slate-500">Rate · tenure</dt>
              <dd className="text-right">{x.roi_percent != null ? `${x.roi_percent}% · ${x.tenure_months ?? "—"} mo` : "—"}</dd>
              <dt className="text-slate-500">EMI</dt>
              <dd className="text-right font-medium">{inr(x.emi)}</dd>
              <dt className="text-slate-500">DO</dt>
              <dd className="text-right">{x.do_amount ? `${inr(x.do_amount)} · ${fmtDate(x.do_date)}` : "—"}</dd>
            </dl>
            {x.rejection_reason && <p className="mt-1 text-xs text-red-700">{x.rejection_reason}</p>}
          </Link>
        ))}
        {d.can.open_case && (
          <div className="flex flex-col justify-center gap-2 rounded-md border border-dashed border-slate-300 px-3 py-2 text-sm">
            <span className="text-slate-600">Log with another bank</span>
            <Select value={bank} onChange={setBank} options={(banks.data ?? []).filter((x) => !used.has(x.name))} placeholder="Bank…" />
            <RunButton
              label="Open case"
              disabled={!bank}
              run={async () => {
                const id = await rpc<string>("open_finance_case", {
                  p_booking_id: d.booking.id,
                  p_financier_id: bank,
                  p_applicant_type: d.case.applicant_type,
                  p_finance_type: d.case.finance_type,
                });
                setBank("");
                nav(`/finance/${id}`);
              }}
            />
          </div>
        )}
      </div>
    </Card>
  );
}

const GROUPS: { title: string; gate?: RegExp; fields: { key: string; label: string; type?: "number" | "date" | "month" }[] }[] = [
  {
    title: "Login",
    fields: [
      { key: "application_no", label: "Application no." },
      { key: "login_date", label: "Login date", type: "date" },
      { key: "cibil_score", label: "CIBIL score", type: "number" },
    ],
  },
  {
    title: "Sanction",
    gate: /loan amount/,
    fields: [
      { key: "loan_amount", label: "Loan amount ₹", type: "number" },
      { key: "tenure_months", label: "Tenure (months)", type: "number" },
      { key: "roi_percent", label: "Rate %", type: "number" },
      { key: "advance_emis", label: "Advance EMIs", type: "number" },
      { key: "processing_fee", label: "Processing fee ₹", type: "number" },
      { key: "sanction_date", label: "Sanction date", type: "date" },
    ],
  },
  {
    title: "Delivery order (DO)",
    gate: /DO number/,
    fields: [
      { key: "do_number", label: "DO number" },
      { key: "do_amount", label: "DO amount ₹", type: "number" },
      { key: "do_date", label: "DO date", type: "date" },
    ],
  },
  {
    title: "Disbursement",
    gate: /disbursed amount/,
    fields: [
      { key: "disbursed_amount", label: "Disbursed ₹", type: "number" },
      { key: "disbursed_date", label: "Disbursed on", type: "date" },
      { key: "net_disbursement_amount", label: "Net after bank deductions ₹", type: "number" },
      { key: "disbursement_month", label: "Disbursement month", type: "month" },
      { key: "loan_account_no", label: "Loan account no." },
    ],
  },
];

function TermsForm({ c, disabled, highlight, onSaved }: { c: CaseRow; disabled: boolean; highlight: string | null; onSaved: () => void }) {
  const initial = () =>
    Object.fromEntries(
      GROUPS.flatMap((g) => g.fields).map((f) => {
        const v = c[f.key];
        return [f.key, v == null ? "" : f.type === "month" ? String(v).slice(0, 7) : String(v)];
      }),
    ) as Record<string, string>;
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [notes, setNotes] = useState(String(c.notes ?? ""));
  const [saved, setSaved] = useState(false);

  const save = async () => {
    const patch: Record<string, string | number> = {};
    for (const f of GROUPS.flatMap((g) => g.fields)) {
      const raw = values[f.key]?.trim();
      if (!raw) continue;
      if (f.type === "number") {
        const n = Number(raw.replace(/,/g, ""));
        if (!Number.isFinite(n)) throw new Error(`${f.label} must be a number`);
        patch[f.key] = n;
      } else patch[f.key] = f.type === "month" ? `${raw}-01` : raw;
    }
    if (notes.trim() !== String(c.notes ?? "").trim()) patch.notes = notes.trim();
    await rpc("update_finance_case", { p_case_id: c.id, p: patch });
    setSaved(true);
    onSaved();
  };

  return (
    <div className="space-y-4 px-3 py-3">
      {GROUPS.map((g) => {
        const needed = !!(highlight && g.gate?.test(highlight));
        return (
          <fieldset key={g.title} className={needed ? "rounded-md bg-amber-50 p-2 ring-1 ring-amber-200" : ""}>
            <legend className={`mb-1 text-xs font-semibold uppercase tracking-wide ${needed ? "text-amber-800" : "text-slate-400"}`}>
              {g.title}
              {needed ? " · needed for the next step" : ""}
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {g.fields.map((f) => (
                <label key={f.key} className="text-xs text-slate-600">
                  {f.label}
                  <input
                    disabled={disabled}
                    type={f.type === "number" ? "text" : (f.type ?? "text")}
                    inputMode={f.type === "number" ? "decimal" : undefined}
                    value={values[f.key] ?? ""}
                    onChange={(e) => {
                      setSaved(false);
                      setValues((v) => ({ ...v, [f.key]: e.target.value }));
                    }}
                    className={`${inputCls} mt-0.5 block w-full disabled:bg-slate-50 disabled:text-slate-500`}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      <label className="block text-xs text-slate-600">
        Notes
        <textarea disabled={disabled} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={`${inputCls} mt-0.5 block w-full disabled:bg-slate-50`} />
      </label>
      {!disabled && (
        <div className="flex items-center gap-3">
          <RunButton label="Save terms" run={save} />
          {saved && <span className="text-xs text-emerald-700">Saved{c.emi ? ` · EMI ${inr(c.emi)}` : ""}</span>}
        </div>
      )}
    </div>
  );
}

function Verification({ c, can }: { c: CaseRow; can: PageData["can"] }) {
  return (
    <Card title="Month close" note="Verify once the disbursed amount, month and DO are right. It then counts in the month's claim to the bank, and its details freeze.">
      <div className="flex flex-wrap items-center gap-3 px-3 py-3 text-sm">
        {c.verified ? (
          <>
            <Chip tone="emerald">Verified</Chip>
            {can.approve && (
              <RunButton
                tone="light"
                label="Unverify"
                run={async () => {
                  const reason = window.prompt("Why unverify it? This is logged.");
                  if (reason) await rpc("set_case_verified", { p_case_id: c.id, p_verified: false, p_reason: reason });
                }}
              />
            )}
          </>
        ) : can.work ? (
          <RunButton label="Verify disbursement" run={() => rpc("set_case_verified", { p_case_id: c.id, p_verified: true })} />
        ) : (
          <span className="text-slate-500">Not verified yet.</span>
        )}
        <Link to="/finance/claims-payouts" className="text-sky-700 hover:underline">
          Month close →
        </Link>
      </div>
    </Card>
  );
}

function Documents({ d, onChange }: { d: PageData; onChange: () => void }) {
  const c = d.case;
  const canAdd = c.status !== "rejected" && c.status !== "disbursed";
  return (
    <ul className="divide-y divide-slate-100">
      {d.documents.map((doc) => (
        <DocLine key={doc.type} doc={doc} caseId={c.id} bookingId={d.booking.id} canAdd={canAdd} onChange={onChange} />
      ))}
    </ul>
  );
}

function DocLine({ doc, caseId, bookingId, canAdd, onChange }: { doc: DocRow; caseId: string; bookingId: string; canAdd: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const have = doc.files.length > 0;

  const upload = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    setError(null);
    try {
      const images = files.filter((f) => f.type.startsWith("image/"));
      let blobs: { name: string; body: Blob }[] = files.map((f) => ({ name: f.name, body: f }));
      if (images.length > 1 && images.length === files.length) {
        setBusy("Making one PDF…");
        blobs = [{ name: `${doc.type}.pdf`, body: await imagesToPdf(images) }];
      }
      for (const [i, f] of blobs.entries()) {
        setBusy(`Uploading ${i + 1} of ${blobs.length}…`);
        const path = `${bookingId}/finance/${doc.type}-${Date.now()}-${f.name.replace(/[^\w.-]+/g, "_")}`;
        const up = await supabase.storage.from("booking-documents").upload(path, f.body, { contentType: f.body.type || undefined });
        if (up.error) throw new Error(up.error.message);
        must(await supabase.from("finance_documents").insert({ case_id: caseId, doc_type: doc.type, storage_path: path }));
      }
      refreshPages();
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="px-3 py-2 text-sm">
      <div className="flex items-start justify-between gap-2">
        <span className={have ? "text-slate-900" : doc.required ? "text-amber-800" : "text-slate-400"}>
          <span className="mr-1">{have ? "✓" : doc.required ? "○" : "·"}</span>
          {doc.label}
          {doc.required && !have && <span className="ml-1 text-[11px] font-medium">required</span>}
        </span>
        {canAdd && (
          <span className="flex shrink-0 items-center gap-2 text-xs">
            <label className="cursor-pointer text-sky-700 hover:underline">
              {busy ?? "Upload"}
              <input type="file" multiple accept="image/*,application/pdf" capture="environment" className="hidden" disabled={!!busy} onChange={(e) => void upload(e.target.files)} />
            </label>
            {!have && (
              <button
                type="button"
                className="text-slate-500 hover:underline"
                onClick={() =>
                  void supabase
                    .from("finance_documents")
                    .insert({ case_id: caseId, doc_type: doc.type, collected_on_paper: true })
                    .then((r) => (r.error ? setError(r.error.message) : (refreshPages(), onChange())))
                }
              >
                On paper
              </button>
            )}
          </span>
        )}
      </div>
      {have && (
        <div className="mt-0.5 flex flex-wrap gap-2 pl-4 text-xs">
          {doc.files.map((f, i) => (
            <FileLink key={f.id} f={f} n={doc.files.length > 1 ? i + 1 : null} />
          ))}
        </div>
      )}
      {error && <p className="pl-4 text-xs text-red-600">{error}</p>}
    </li>
  );
}

function FileLink({ f, n }: { f: DocFile; n: number | null }): ReactNode {
  if (f.on_paper || !f.storage_path) return <span className="text-slate-500">on paper</span>;
  return (
    <button
      type="button"
      className="text-sky-700 hover:underline"
      onClick={async () => {
        const { data } = await supabase.storage.from("booking-documents").createSignedUrl(f.storage_path!, 600);
        if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noreferrer");
      }}
    >
      View{n ? ` ${n}` : ""}
    </button>
  );
}

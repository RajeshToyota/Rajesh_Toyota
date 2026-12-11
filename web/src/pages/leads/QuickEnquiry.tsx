import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { ASSIGN_MAX_RANK, MODE_OPTIONS, PURPOSE_OPTIONS, SOURCE_OPTIONS } from "@/lib/enquiries";
import { rpc } from "@/ui";
import { LookupPanel, useCustomerLookup, type OpenEnquiry } from "./lookup";

// Quick enquiry (docs/ui-briefs/02-lead-capture.md): mobile first, then we say whether the customer is
// already with us; model, mode and assignment; everything else optional. Under 30 seconds for a walk-in.
//
// Opened from the Leads inbox it is pre-filled from the address:
//   ?mobile=&name=&model=<name or id>&mode=&source=&notes=
//   &lead=<website lead id>   the lead is marked converted once the enquiry is saved
//   &walkin=<walk-in id>      the walk-in is converted (attend_walkin), so it links to the enquiry
type Option = { id: string; name: string };
type Saved = { id: string | null; name: string; assignee: string };

const label = "block text-xs font-medium uppercase tracking-wide text-slate-500";
const field = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none";

function Chips<T extends string>({ options, value, onChange, tone = "slate" }: { options: { id: T; name: string }[]; value: T | ""; onChange: (v: T) => void; tone?: "slate" | "temp" }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value === o.id;
        const tempCls = o.id === "HOT" ? "bg-red-600 border-red-600" : o.id === "WRM" ? "bg-amber-500 border-amber-500" : "bg-sky-600 border-sky-600";
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            aria-pressed={on}
            className={`rounded-full border px-3 py-1 text-sm ${on ? `${tone === "temp" ? tempCls : "border-slate-900 bg-slate-900"} text-white` : "border-slate-300 bg-white text-slate-700 hover:border-slate-500"}`}
          >
            {o.name}
          </button>
        );
      })}
    </div>
  );
}

// Keyed on the location so "Another enquiry" starts from a clean form.
export default function QuickEnquiryPage() {
  const location = useLocation();
  return <QuickEnquiry key={location.key} />;
}

function QuickEnquiry() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const me = useCurrentEmployee();
  const canAssign = me?.roleRank != null && me.roleRank <= ASSIGN_MAX_RANK;
  const leadId = params.get("lead");
  const walkinId = params.get("walkin");
  const back = leadId || walkinId ? "/leads" : "/enquiries";

  const catalog = useQuery(async () => {
    const [models, variants] = await Promise.all([
      supabase.from("models").select("id, name").eq("is_active", true).order("name"),
      supabase.from("variants").select("model_id, fuel_type_id, fuel_types(name)").eq("is_active", true),
    ]);
    const fuels: Record<string, Option[]> = {};
    for (const v of (must(variants) ?? []) as { model_id: string; fuel_type_id: string | null; fuel_types: { name: string } | { name: string }[] | null }[]) {
      const f = Array.isArray(v.fuel_types) ? v.fuel_types[0] : v.fuel_types;
      if (!v.fuel_type_id || !f) continue;
      const list = (fuels[v.model_id] ??= []);
      if (!list.some((x) => x.id === v.fuel_type_id)) list.push({ id: v.fuel_type_id, name: f.name });
    }
    return { models: must(models) as Option[], fuels };
  }, []);

  // Consultants and Team Leaders the caller may assign to (RLS; create_enquiry re-checks the hierarchy).
  const team = useQuery(async () => {
    if (!canAssign) return [] as Option[];
    const rows = must(await supabase.from("employees").select("id, name, outlets(name), roles(rank)").eq("is_active", true).order("name")) as unknown as {
      id: string;
      name: string;
      outlets: { name: string } | null;
      roles: { rank: number } | null;
    }[];
    return rows
      .filter((e) => e.roles && me?.roleRank != null && e.roles.rank >= me.roleRank)
      .map((e) => ({ id: e.id, name: `${e.name}${e.outlets ? ` — ${e.outlets.name.replace(/^Rajesh Toyota\s*-\s*/i, "")}` : ""}` }));
  }, [canAssign, me?.roleRank]);

  const [mobile, setMobile] = useState(params.get("mobile") ?? "");
  const [name, setName] = useState(params.get("name") ?? "");
  const [modelId, setModelId] = useState("");
  const [fuelId, setFuelId] = useState("");
  const [mode, setMode] = useState(params.get("mode") ?? "Walk-in");
  const [source, setSource] = useState(params.get("source") ?? "");
  const [purpose, setPurpose] = useState("new_purchase");
  const [temperature, setTemperature] = useState<"HOT" | "WRM" | "CLD">("WRM");
  const [assignee, setAssignee] = useState("");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState(params.get("notes") ?? "");
  const [testDrive, setTestDrive] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [logged, setLogged] = useState<string | null>(null);

  const lookup = useCustomerLookup(mobile);
  const known = lookup.data?.customer?.name;
  const open = lookup.data?.open_enquiries ?? [];

  // The model from the address may be a name ("Fortuner") or an id; resolve it once the list loads.
  const wantedModel = params.get("model");
  const models = catalog.data?.models ?? [];
  const resolvedModel = useMemo(() => {
    if (!wantedModel) return "";
    const w = wantedModel.trim().toLowerCase();
    return models.find((m) => m.id === wantedModel || m.name.toLowerCase() === w || m.name.toLowerCase().includes(w) || w.includes(m.name.toLowerCase()))?.id ?? "";
  }, [wantedModel, models]);
  const model = modelId || resolvedModel;
  const fuels = catalog.data?.fuels[model] ?? [];

  const blocked = open.length > 0 && !anyway;
  const canSave = !!lookup.mobile && !!(name.trim() || known) && !!model && !blocked && !busy;

  async function save() {
    setError(null);
    setBusy(true);
    const p = {
      mobile: lookup.mobile,
      name: name.trim() || known,
      email: email.trim() || null,
      pin: pin.trim() || null,
      address: address.trim() || null,
      purpose_of_visit: purpose,
      model_id: model,
      fuel_type_id: fuelId || null,
      mode,
      source_desc: source || null,
      temperature,
      test_drive_given: testDrive,
      notes: [notes.trim(), anyway && open.length ? `Created although ${open.map((e) => e.owner).join(", ")} already had an open enquiry.` : ""].filter(Boolean).join("\n") || null,
      assigned_employee_id: assignee || null,
    };
    try {
      let id: string | null;
      if (walkinId) {
        id = await rpc<string | null>("attend_walkin", { p_walkin_id: walkinId, p_enquiry: p });
      } else {
        id = await rpc<string>("create_enquiry", { p });
      }
      if (leadId) await rpc("website_lead_update", { p_id: leadId, p_status: "converted", p_note: `Enquiry created by ${me?.name ?? "staff"}` });
      const who = assignee ? (team.data ?? []).find((t) => t.id === assignee)?.name.split(" — ")[0] : me?.name;
      setSaved({ id, name: p.name ?? "", assignee: who ?? "you" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Log this visit on an enquiry that already exists instead of opening a second one.
  async function logOnExisting(e: OpenEnquiry) {
    setError(null);
    try {
      await rpc("log_followup", { p_enquiry_id: e.id, p_channel: mode === "Walk-in" ? "visit" : "call", p_outcome: "interested", p_note: notes.trim() || "Came back (logged from New Enquiry)", p_temperature: temperature });
      if (leadId) await rpc("website_lead_update", { p_id: leadId, p_status: "converted", p_note: `Logged on ${e.owner}'s open enquiry` });
      if (walkinId) await rpc("attend_walkin", { p_walkin_id: walkinId });
      setLogged(e.owner ?? "the consultant");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (saved || logged) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-emerald-200 bg-white p-6 text-center">
        <p className="text-3xl">✓</p>
        <h1 className="mt-2 text-lg font-semibold text-slate-900">{saved ? "Enquiry saved" : "Visit logged"}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {saved ? (
            <>
              {saved.name} is now with <strong>{saved.assignee}</strong>. The first follow-up call is due tomorrow (Day 1).
            </>
          ) : (
            <>The visit is on {logged}'s open enquiry; no duplicate was created.</>
          )}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => navigate("/enquiries/new")} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
            Another enquiry
          </button>
          <Link to={back} className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
            {back === "/leads" ? "Back to inbox" : "All enquiries"}
          </Link>
          <Link to="/followups" className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
            Follow-ups
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-5">
        <h1 className="text-xl font-semibold text-slate-900">New enquiry</h1>
        <p className="text-sm text-slate-500">
          {leadId ? "From a website lead. " : walkinId ? "From a walk-in. " : ""}Mobile first: we check whether the customer is already with someone.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) void save();
        }}
        className="grid gap-5 lg:grid-cols-[1fr_20rem]"
      >
        <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={label}>Mobile *</span>
              <input
                autoFocus={!mobile}
                value={mobile}
                onChange={(e) => {
                  setMobile(e.target.value);
                  setAnyway(false);
                }}
                inputMode="tel"
                placeholder="98290 12345"
                className={`${field} text-base tracking-wide`}
              />
            </label>
            <label className="block">
              <span className={label}>Name *</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={known ?? "Customer name"} className={field} />
              {known && !name && <span className="mt-1 block text-xs text-slate-500">Leave empty to keep “{known}”.</span>}
            </label>
          </div>

          <div>
            <span className={label}>Model *</span>
            {catalog.loading && !catalog.data ? (
              <p className="mt-1 text-sm text-slate-400">Loading models…</p>
            ) : (
              <Chips
                options={models}
                value={model}
                onChange={(v) => {
                  setModelId(v);
                  setFuelId("");
                }}
              />
            )}
          </div>

          {fuels.length > 1 && (
            <div>
              <span className={label}>Fuel</span>
              <Chips options={[{ id: "", name: "Any" }, ...fuels]} value={fuelId} onChange={setFuelId} />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className={label}>Mode *</span>
              <select value={mode} onChange={(e) => setMode(e.target.value)} className={field} disabled={!!walkinId}>
                {MODE_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={label}>Source</span>
              <select value={source} onChange={(e) => setSource(e.target.value)} className={field}>
                <option value="">—</option>
                {SOURCE_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={label}>Purpose</span>
              <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className={field}>
                {PURPOSE_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className={label}>How keen?</span>
              <Chips
                tone="temp"
                options={[
                  { id: "HOT" as const, name: "Hot" },
                  { id: "WRM" as const, name: "Warm" },
                  { id: "CLD" as const, name: "Cold" },
                ]}
                value={temperature}
                onChange={setTemperature}
              />
            </div>
            {canAssign && !walkinId && (
              <label className="block">
                <span className={label}>Assign to</span>
                <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={field}>
                  <option value="">Me ({me?.name})</option>
                  {(team.data ?? [])
                    .filter((t) => t.id !== me?.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>

          <details className="group rounded-md border border-slate-200 px-3 py-2">
            <summary className="cursor-pointer text-sm text-slate-600">More details (optional)</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className={label}>Email</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
              </label>
              <label className="block">
                <span className={label}>PIN code</span>
                <input inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} className={field} />
              </label>
              <label className="block sm:col-span-2">
                <span className={label}>Address</span>
                <input value={address} onChange={(e) => setAddress(e.target.value)} className={field} />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input type="checkbox" checked={testDrive} onChange={(e) => setTestDrive(e.target.checked)} className="h-4 w-4" />
                Test drive given
              </label>
            </div>
          </details>

          <label className="block">
            <span className={label}>Notes</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Budget, exchange car, when they want to buy…" className={field} />
          </label>

          {error && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button type="submit" disabled={!canSave} className="rounded-md bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40">
              {busy ? "Saving…" : "Save enquiry"}
            </button>
            <Link to={back} className="text-sm text-slate-500 hover:text-slate-700">
              Cancel
            </Link>
            {!canSave && !busy && (
              <span className="text-xs text-slate-400">
                {!lookup.mobile ? "Mobile number needed" : !(name.trim() || known) ? "Name needed" : !model ? "Pick a model" : blocked ? "Decide about the open enquiry →" : ""}
              </span>
            )}
          </div>
        </div>

        <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Customer check</p>
          <LookupPanel raw={mobile} lookup={lookup}>
            {(e) =>
              e.mine ? (
                <button type="button" onClick={() => void logOnExisting(e)} className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                  Log this visit on it
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">Hand the customer to {e.owner?.split(" ")[0] ?? "its owner"}</span>
              )
            }
          </LookupPanel>
          {open.length > 0 && (
            <label className="flex items-start gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} className="mt-0.5 h-4 w-4" />
              <span>Create a new enquiry anyway (e.g. a different car for a family member). The note will say who already had one.</span>
            </label>
          )}
        </aside>
      </form>
    </div>
  );
}

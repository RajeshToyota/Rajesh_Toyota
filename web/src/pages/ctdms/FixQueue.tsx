import { useState } from "react";
import Link from "next/link";
import { refreshPages } from "@/compat/refresh";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { rpc, rpcRows } from "@/ui";
import { Copy, Empty, Group, Td, Th, branch, one, type CtdmsRights } from "./shared";

// "Fix in our CRM": where CTDMS knows something our CRM does not, or the two disagree, and the fix is made
// here: enquiries to create, cars whose CTDMS block disagrees with our allotment, colour names and suffix
// codes to map, and walk-in closure requests to decide.

type MissingRow = { id: string; batch_id: string; ctdms_no: string; dealer_code: string | null; mobile: string | null; data: Record<string, string> };
type Mismatch = {
  kind: string;
  vehicle_id: string;
  vin: string;
  ctdms_block_status: string | null;
  ctdms_order_no: string | null;
  booking_id: string | null;
  booking_order_no: string | null;
  customer_name: string | null;
};
type ToMap = { variantId: string | null; suffix: string | null; desc: string; variant: string | null; n: number };
type Closure = {
  walkin_id: string;
  visited_at: string;
  outlet: string | null;
  customer_name: string | null;
  mobile: string | null;
  consultant: string | null;
  closure_id: string | null;
  closure_reason: string | null;
  closure_note: string | null;
};
type Option = { id: string; name: string };
export type FixData = {
  missing: (MissingRow & { needsEmployee: boolean; needsModel: boolean })[];
  employees: Option[];
  models: Option[];
  mismatches: Mismatch[];
  toMap: ToMap[];
  colors: Option[];
  closures: Closure[];
};

export const MISMATCH_LABELS: Record<string, { text: string; fix: string }> = {
  blocked_in_ctdms_only: { text: "Blocked in CTDMS, free with us", fix: "Allot it here, or unblock it in CTDMS." },
  free_in_ctdms: { text: "Allotted with us, still free in CTDMS", fix: "Block it in CTDMS against the order." },
  different_order: { text: "Blocked in CTDMS for a different order", fix: "Correct the block in CTDMS, or the allotment here." },
  missing_from_report: { text: "Allotted, but missing from the latest report", fix: "Check whether it was invoiced or moved." },
  invoiced_in_ctdms: { text: "Invoiced in CTDMS, not billed with us", fix: "Record the invoice here." },
};

async function loadMissing() {
  const [batches, staff, models, variants] = await Promise.all([
    supabase.from("crm_import_batches").select("id").eq("kind", "enquiry_report").order("created_at", { ascending: false }).limit(30).then(must),
    supabase.from("employees").select("id, name, ctdms_name").eq("is_active", true).order("name").then(must),
    supabase.from("models").select("id, name, tkm_model_code").eq("is_active", true).order("name").then(must),
    supabase.from("variants").select("model_id, tkm_suffix_code").not("tkm_suffix_code", "is", null).then(must),
  ]);
  const order = (batches ?? []).map((b) => b.id as string);
  const raw = order.length
    ? ((must(
        await supabase
          .from("crm_import_rows")
          .select("id, batch_id, ctdms_no, dealer_code, mobile, data")
          .eq("match_status", "missing_in_crm")
          .in("batch_id", order)
          .order("row_no")
          .limit(5000),
      ) ?? []) as unknown as MissingRow[])
    : [];
  // Newest upload first, one line per CTDMS enquiry number, and none that has since been created or matched.
  raw.sort((a, b) => order.indexOf(a.batch_id) - order.indexOf(b.batch_id));
  const seen = new Set<string>();
  const latest = raw.filter((r) => !seen.has(r.ctdms_no) && seen.add(r.ctdms_no));
  const linked = latest.length
    ? new Set(((must(await supabase.from("enquiries").select("ctdms_enquiry_no").in("ctdms_enquiry_no", latest.map((r) => r.ctdms_no))) ?? []) as { ctdms_enquiry_no: string }[]).map((e) => e.ctdms_enquiry_no))
    : new Set<string>();

  // The same resolution create_enquiry_from_ctdms makes, to know which rows need a person to choose.
  const staffByCtdms = new Set((staff ?? []).map((s) => (s.ctdms_name as string | null)?.toUpperCase()).filter(Boolean));
  const suffixes = new Set((variants ?? []).map((v) => v.tkm_suffix_code as string));
  const prefixes = new Set((models ?? []).map((m) => m.tkm_model_code as string | null).filter(Boolean));
  const names = (models ?? []).map((m) => (m.name as string).toUpperCase());
  const modelResolves = (d: Record<string, string>) => {
    const suffix = (d.suffix_code ?? "").toUpperCase();
    if (suffixes.has(suffix) || (suffix && prefixes.has(suffix.slice(0, 3)))) return true;
    const name = (d.model_name ?? "").toUpperCase().replace(/^\s*TOYOTA\s+/, "").trim();
    if (!name) return false;
    return names.includes(name) || names.filter((n) => n.startsWith(name)).length === 1;
  };
  return {
    missing: latest
      .filter((r) => !linked.has(r.ctdms_no))
      .map((r) => ({ ...r, needsEmployee: !staffByCtdms.has((r.data.sales_officer ?? "").toUpperCase()), needsModel: !modelResolves(r.data) })),
    employees: (staff ?? []).map((s) => ({ id: s.id as string, name: s.name as string })),
    models: (models ?? []).map((m) => ({ id: m.id as string, name: m.name as string })),
  };
}

async function loadStock() {
  const [mismatches, unmapped, colors] = await Promise.all([
    rpcRows<Mismatch>("stock_ctdms_mismatches", {}),
    supabase.from("vehicles").select("variant_id, ctdms_suffix_code, ext_color_desc, variants(name)").eq("status", "available").is("color_id", null).limit(500).then(must),
    supabase.from("colors").select("id, name").order("name").then(must),
  ]);
  const toMap = new Map<string, ToMap>();
  for (const v of (unmapped ?? []) as unknown as { variant_id: string | null; ctdms_suffix_code: string | null; ext_color_desc: string | null; variants: { name: string } | null }[]) {
    const key = `${v.variant_id ?? v.ctdms_suffix_code}|${v.ext_color_desc}`;
    const cur = toMap.get(key);
    if (cur) cur.n++;
    else toMap.set(key, { variantId: v.variant_id, suffix: v.ctdms_suffix_code, desc: v.ext_color_desc ?? "", variant: one(v.variants)?.name ?? null, n: 1 });
  }
  return { mismatches, toMap: [...toMap.values()], colors: (colors ?? []) as Option[] };
}

export function useFixQueue(rights: CtdmsRights) {
  return useQuery<FixData>(async () => {
    const [m, s, closures] = await Promise.all([
      rights.sync ? loadMissing() : Promise.resolve({ missing: [], employees: [], models: [] }),
      rights.blocks ? loadStock() : Promise.resolve({ mismatches: [], toMap: [], colors: [] }),
      rights.walkinsDecide ? rpcRows<Closure>("walkin_ctdms_queue", {}).then((rows) => rows.filter((r) => r.closure_id)) : Promise.resolve([] as Closure[]),
    ]);
    return { ...m, ...s, closures };
  }, [rights.sync, rights.blocks, rights.walkinsDecide]);
}

export const fixCount = (d: FixData | null) => (d ? d.missing.length + d.mismatches.length + d.toMap.length + d.closures.length : 0);

export function FixQueue({ data, rights }: { data: FixData; rights: CtdmsRights }) {
  return (
    <div>
      <p className="mb-4 text-sm text-slate-600">CTDMS and our CRM disagree here, and the fix is made in our CRM.</p>
      {rights.sync && <Missing data={data} />}
      {rights.blocks && <Mismatches rows={data.mismatches} />}
      {rights.blocks && <Colours rows={data.toMap} colors={data.colors} />}
      {rights.walkinsDecide && <Closures rows={data.closures} />}
    </div>
  );
}

const sel = "rounded-md border border-slate-300 px-2 py-1 text-xs";

function Missing({ data }: { data: FixData }) {
  const rows = data.missing;
  const ready = rows.filter((r) => r.mobile && !r.needsEmployee && !r.needsModel);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Group
      title="Missing in our CRM"
      count={rows.length}
      note="In the last Enquiry Survey Report, but no enquiry of ours matches the mobile."
      actions={
        <>
          {msg && <span className="text-xs text-slate-600">{msg}</span>}
          {ready.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!confirm(`Create ${ready.length} enquiries, each assigned to its CTDMS Sales Officer?`)) return;
                setBusy(true);
                let ok = 0;
                const failed: string[] = [];
                for (const r of ready) {
                  try {
                    await rpc("create_enquiry_from_ctdms", { p_row_id: r.id, p_assigned_employee_id: null, p_model_id: null }, { refresh: false });
                    ok++;
                  } catch (e) {
                    failed.push(`${r.ctdms_no}: ${e instanceof Error ? e.message : e}`);
                  }
                }
                setBusy(false);
                setMsg(`${ok} created${failed.length ? `; ${failed.length} failed (${failed[0]})` : ""}`);
                refreshPages();
              }}
              className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
            >
              {busy ? "Creating…" : `Create all ready (${ready.length})`}
            </button>
          )}
        </>
      }
    >
      {rows.length > ready.length && (
        <p className="border-b border-slate-100 bg-amber-50 px-4 py-1.5 text-xs text-amber-800">
          {rows.length - ready.length} need a choice first: a consultant or model we could not work out, or no valid mobile.
        </p>
      )}
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th>CTDMS enquiry</Th>
            <Th>Customer</Th>
            <Th>Model</Th>
            <Th>Mode · source</Th>
            <Th>Sales Officer</Th>
            <Th>CTDMS status</Th>
            <Th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={7} text="Nothing in CTDMS is missing from our CRM." />}
          {rows.map((r) => {
            const d = r.data;
            return (
              <tr key={r.id}>
                <Td>
                  <div className="font-mono text-xs font-medium text-slate-900">{r.ctdms_no}</div>
                  <div className="text-xs text-slate-500">
                    {d.enquiry_date} · {r.dealer_code}
                  </div>
                </Td>
                <Td>
                  {d.customer_name}
                  <div className={`text-xs ${r.mobile ? "text-slate-500" : "text-red-600"}`}>{r.mobile ?? `${d.mobile || "no mobile"} (invalid)`}</div>
                </Td>
                <Td>
                  {d.model_name}
                  <div className="text-xs text-slate-500">{[d.suffix_code, d.color_code].filter(Boolean).join(" / ")}</div>
                </Td>
                <Td>
                  {d.mode}
                  {d.source_desc && <div className="text-xs text-slate-500">{d.source_desc}</div>}
                </Td>
                <Td className={r.needsEmployee ? "text-amber-700" : ""}>{d.sales_officer || "—"}</Td>
                <Td>
                  {d.status}
                  {d.test_drive === "YES" ? " · TD" : ""}
                </Td>
                <Td>{r.mobile ? <CreateOne row={r} employees={data.employees} models={data.models} /> : <span className="text-xs text-slate-500">Fix the mobile in CTDMS</span>}</Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Group>
  );
}

function CreateOne({ row, employees, models }: { row: FixData["missing"][number]; employees: Option[]; models: Option[] }) {
  const [emp, setEmp] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = (!row.needsEmployee || emp) && (!row.needsModel || model);
  return (
    <div className="flex flex-col items-start gap-1">
      {row.needsEmployee && (
        <select value={emp} onChange={(e) => setEmp(e.target.value)} className={sel}>
          <option value="">Consultant…</option>
          {employees.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
      {row.needsModel && (
        <select value={model} onChange={(e) => setModel(e.target.value)} className={sel}>
          <option value="">Model…</option>
          {models.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        disabled={!ok || busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          rpc("create_enquiry_from_ctdms", { p_row_id: row.id, p_assigned_employee_id: emp || null, p_model_id: model || null })
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
            .finally(() => setBusy(false));
        }}
        className="rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white disabled:opacity-40"
      >
        {busy ? "…" : "Create"}
      </button>
      {error && <span className="max-w-xs text-xs text-red-600">{error}</span>}
    </div>
  );
}

function Mismatches({ rows }: { rows: Mismatch[] }) {
  return (
    <Group title="Stock disagrees with CTDMS" count={rows.length} note="From the latest stock statements. Fix it, then upload again to clear it.">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th>What · fix</Th>
            <Th>VIN</Th>
            <Th>CTDMS</Th>
            <Th>Ours</Th>
            <Th>Customer</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={5} text="CTDMS and our allotments agree." />}
          {rows.map((m, i) => (
            <tr key={`${m.kind}-${m.vehicle_id}-${i}`}>
              <Td>
                <div className="text-slate-900">{MISMATCH_LABELS[m.kind]?.text ?? m.kind}</div>
                <div className="text-xs text-slate-500">{MISMATCH_LABELS[m.kind]?.fix}</div>
              </Td>
              <Td>
                <div className="flex flex-col items-start gap-1">
                  <Copy value={m.vin} mono label="VIN" />
                  <Link href={`/stock/vehicle/${m.vehicle_id}`} className="text-[11px] text-sky-700 hover:underline">
                    open car
                  </Link>
                </div>
              </Td>
              <Td className="text-xs">
                {m.ctdms_block_status ?? "—"} {m.ctdms_order_no && <span className="font-mono">{m.ctdms_order_no}</span>}
              </Td>
              <Td className="text-xs">{m.booking_id ? <span className="font-mono">{m.booking_order_no ?? "allotted, no order no."}</span> : "free"}</Td>
              <Td>{m.customer_name ?? "—"}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </Group>
  );
}

function Colours({ rows, colors }: { rows: ToMap[]; colors: Option[] }) {
  return (
    <Group
      title="Colours and suffixes to map"
      count={rows.length}
      note={
        <>
          Pick our colour once; it applies to every car with that CTDMS name and variant. A suffix not in master data is added under{" "}
          <Link href="/masters/catalog/variants" className="text-sky-700 hover:underline">
            Variants
          </Link>{" "}
          first.
        </>
      }
    >
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th>Variant</Th>
            <Th>CTDMS colour</Th>
            <Th className="text-right">Cars</Th>
            <Th>Our colour</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={4} text="Every car's colour and suffix is mapped." />}
          {rows.map((m) => (
            <tr key={`${m.variantId ?? m.suffix}|${m.desc}`}>
              <Td>{m.variant ?? <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-700">Suffix {m.suffix} not in master</span>}</Td>
              <Td>{m.desc || "—"}</Td>
              <Td className="text-right">{m.n}</Td>
              <Td>{m.variantId ? <MapColour desc={m.desc} variantId={m.variantId} colors={colors} /> : <span className="text-xs text-slate-400">add the suffix first</span>}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </Group>
  );
}

function MapColour({ desc, variantId, colors }: { desc: string; variantId: string; colors: Option[] }) {
  const [id, setId] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <span className="inline-flex gap-1">
        <select value={id} onChange={(e) => setId(e.target.value)} className={`${sel} w-56`}>
          <option value="">Pick colour…</option>
          {colors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!id}
          onClick={() => void rpc("map_stock_color", { p_description: desc, p_variant_id: variantId, p_color_id: id }).catch((e: Error) => setError(e.message))}
          className="rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white disabled:opacity-40"
        >
          Map
        </button>
      </span>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

function Closures({ rows }: { rows: Closure[] }) {
  return (
    <Group
      title="Walk-in closure requests"
      count={rows.length}
      note="Consultants asking to close a walk-in that will never get a CTDMS enquiry number."
    >
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th>Visit · branch</Th>
            <Th>Customer</Th>
            <Th>Consultant</Th>
            <Th>Reason</Th>
            <Th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={5} text="No closure requests." />}
          {rows.map((r) => (
            <tr key={r.walkin_id}>
              <Td className="whitespace-nowrap">
                {new Date(r.visited_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                <div className="text-xs text-slate-500">{branch(r.outlet)}</div>
              </Td>
              <Td>
                {r.customer_name}
                <div className="text-xs text-slate-500">{r.mobile}</div>
              </Td>
              <Td>{r.consultant}</Td>
              <Td>
                {r.closure_reason?.replace(/_/g, " ")}
                {r.closure_note && <div className="text-xs text-slate-500">{r.closure_note}</div>}
              </Td>
              <Td>
                <Decide closureId={r.closure_id!} />
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </Group>
  );
}

function Decide({ closureId }: { closureId: string }) {
  const [why, setWhy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const go = (approve: boolean) => void rpc("decide_walkin_ctdms_closure", { p_closure_id: closureId, p_approve: approve, p_note: approve ? null : why }).catch((e: Error) => setError(e.message));
  return (
    <span className="inline-flex flex-col gap-1">
      <span className="inline-flex gap-1">
        <button type="button" onClick={() => go(true)} className="rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white">
          Approve
        </button>
        <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why reject" className={`${sel} w-28`} />
        <button type="button" disabled={!why.trim()} onClick={() => go(false)} className="rounded-md border border-red-300 px-2 py-1 text-xs font-medium text-red-700 disabled:opacity-40">
          Reject
        </button>
      </span>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

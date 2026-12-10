"use client";

import { useMemo, useState } from "react";
import { createEnquiriesFromCtdmsBulk, refreshCrmSync, type BulkCreateResult } from "./actions";
import { CreateFromCtdms } from "./queue-actions";

type Option = { id: string; name: string };
export type MissingRow = {
  id: string;
  ctdms_no: string;
  dealer_code: string | null;
  mobile: string | null;
  data: Record<string, string>;
  needsEmployee: boolean;
  needsModel: boolean;
};

const CHUNK = 200;

function Th({ children }: { children?: React.ReactNode }) {
  return <th className="px-3 py-2 text-left font-medium text-slate-600">{children}</th>;
}

// "Missing in our CRM" with checkboxes and a bulk "Create in our CRM". Rows whose Sales Officer or
// model CTDMS can't resolve take the bulk "Assign to" / "Model" choice; the rest keep their own.
export function MissingTable({
  rows,
  employees,
  models,
  error,
}: {
  rows: MissingRow[];
  employees: Option[];
  models: Option[];
  error: string | null;
}) {
  const creatable = useMemo(() => rows.filter((r) => r.mobile), [rows]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [employeeId, setEmployeeId] = useState("");
  const [modelId, setModelId] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<BulkCreateResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const chosen = creatable.filter((r) => selected.has(r.id));
  const needEmp = chosen.filter((r) => r.needsEmployee).length;
  const needModel = chosen.filter((r) => r.needsModel).length;
  const willFail = chosen.filter((r) => (r.needsEmployee && !employeeId) || (r.needsModel && !modelId)).length;

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const selectWhere = (pred: (r: MissingRow) => boolean) => setSelected(new Set(creatable.filter(pred).map((r) => r.id)));
  const allOn = creatable.length > 0 && chosen.length === creatable.length;

  const run = async () => {
    const ids = chosen.map((r) => r.id);
    if (!ids.length) return;
    setRunning(true);
    setResult(null);
    setRunError(null);
    setProgress(0);
    const total: BulkCreateResult = { created: 0, failed: 0, errors: [] };
    try {
      for (let i = 0; i < ids.length; i += CHUNK) {
        const res = await createEnquiriesFromCtdmsBulk(ids.slice(i, i + CHUNK), employeeId || null, modelId || null);
        total.created += res.created;
        total.failed += res.failed;
        total.errors.push(...res.errors);
        setProgress(Math.min(i + CHUNK, ids.length));
      }
    } catch (e) {
      setRunError(e instanceof Error ? e.message : "Something went wrong");
    }
    setResult(total);
    setSelected(new Set(total.errors.map((e) => e.row_id)));
    setRunning(false);
    await refreshCrmSync();
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs">
        <span className="font-medium text-slate-700">Bulk:</span>
        <button onClick={() => selectWhere(() => true)} className="rounded-md border border-slate-300 bg-white px-2 py-1">
          Select all ({creatable.length})
        </button>
        <button
          onClick={() => selectWhere((r) => !r.needsEmployee && !r.needsModel)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1"
        >
          Select ready ({creatable.filter((r) => !r.needsEmployee && !r.needsModel).length})
        </button>
        <button onClick={() => setSelected(new Set())} className="rounded-md border border-slate-300 bg-white px-2 py-1">
          Clear
        </button>
        <span className="mx-1 h-4 w-px bg-slate-300" />
        <select
          value={employeeId}
          onChange={(e) => setEmployeeId(e.target.value)}
          className="rounded-md border border-slate-300 px-2 py-1"
          title="Used only for rows whose CTDMS Sales Officer isn't set up here"
        >
          <option value="">Assign unmapped to…{needEmp ? ` (${needEmp})` : ""}</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <select
          value={modelId}
          onChange={(e) => setModelId(e.target.value)}
          className="rounded-md border border-slate-300 px-2 py-1"
          title="Used only for rows whose CTDMS model isn't in our catalog"
        >
          <option value="">Model for unmapped…{needModel ? ` (${needModel})` : ""}</option>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <button
          disabled={running || chosen.length === 0}
          onClick={run}
          className="rounded-md bg-slate-900 px-3 py-1 font-medium text-white disabled:opacity-50"
        >
          {running ? `Creating… ${progress}/${chosen.length}` : `Create selected in our CRM (${chosen.length})`}
        </button>
        {willFail > 0 && !running && (
          <span className="text-amber-700">{willFail} selected need an assignee or model chosen, or they will be skipped</span>
        )}
      </div>
      {(result || runError) && (
        <div className="border-b border-slate-200 px-3 py-2 text-xs">
          {result && (
            <p className="text-slate-700">
              Created {result.created}
              {result.failed > 0 && <span className="text-red-600"> · {result.failed} failed (left selected)</span>}
            </p>
          )}
          {runError && <p className="text-red-600">Stopped: {runError}</p>}
          {result && result.errors.length > 0 && (
            <ul className="mt-1 max-h-32 overflow-auto text-red-600">
              {result.errors.map((e) => (
                <li key={e.row_id}>
                  {e.ctdms_no ?? e.row_id}: {e.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <th className="w-8 px-3 py-2">
              <input
                type="checkbox"
                checked={allOn}
                onChange={() => (allOn ? setSelected(new Set()) : selectWhere(() => true))}
                aria-label="Select all"
              />
            </th>
            <Th>CTDMS enquiry</Th><Th>Customer</Th><Th>Model</Th><Th>Mode / source</Th><Th>Sales Officer</Th><Th>CTDMS status</Th><Th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {error && (
            <tr>
              <td colSpan={8} className="px-3 py-6 text-center text-slate-400">{error}</td>
            </tr>
          )}
          {rows.map((r) => {
            const d = r.data;
            return (
              <tr key={r.id} className={`align-top ${selected.has(r.id) ? "bg-sky-50" : ""}`}>
                <td className="px-3 py-2">
                  {r.mobile && (
                    <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.ctdms_no}`} />
                  )}
                </td>
                <td className="px-3 py-2">
                  <div className="font-medium text-slate-900">{r.ctdms_no}</div>
                  <div className="text-xs text-slate-500">{d.enquiry_date} · {r.dealer_code}</div>
                </td>
                <td className="px-3 py-2">
                  <div>{d.customer_name}</div>
                  <div className="text-xs text-slate-500">{r.mobile ?? `${d.mobile ?? "no mobile"} (invalid)`}</div>
                </td>
                <td className="px-3 py-2">
                  <div>{d.model_name}</div>
                  <div className="text-xs text-slate-500">{[d.suffix_code, d.color_code].filter(Boolean).join(" / ")}</div>
                </td>
                <td className="px-3 py-2">
                  <div>{d.mode}</div>
                  {d.source_desc && <div className="text-xs text-slate-500">{d.source_desc}</div>}
                </td>
                <td className="px-3 py-2">{d.sales_officer ?? "—"}</td>
                <td className="px-3 py-2">{d.status}{d.test_drive === "YES" ? " · TD" : ""}</td>
                <td className="px-3 py-2">
                  {r.mobile ? (
                    <CreateFromCtdms
                      rowId={r.id}
                      needsEmployee={r.needsEmployee}
                      needsModel={r.needsModel}
                      employees={employees}
                      models={models}
                    />
                  ) : (
                    <span className="text-xs text-slate-500">Fix the mobile in CTDMS first</span>
                  )}
                </td>
              </tr>
            );
          })}
          {!error && rows.length === 0 && (
            <tr>
              <td colSpan={8} className="px-3 py-6 text-center text-slate-400">Nothing in CTDMS is missing from our CRM.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { must } from "@/lib/query";
import { Empty, Td, Th, branch, download, when } from "./shared";

// Past uploads, newest first, with what each found. An enquiry report or order listing can be downloaded
// again with each line's match result; a stock statement keeps only its counts.

export type CrmBatch = {
  id: string;
  kind: "enquiry_report" | "order_listing";
  file_name: string | null;
  dealer_codes: string[];
  report_from: string | null;
  report_to: string | null;
  row_count: number | null;
  summary: Record<string, unknown>;
  created_at: string;
  employees: { name: string } | null;
};
export type StockBatch = {
  id: string;
  outlet_id: string;
  source: "transit" | "physical";
  report_date: string | null;
  file_name: string | null;
  summary: Record<string, unknown>;
  created_at: string;
  outlets: { name: string } | null;
  employees: { name: string } | null;
};

const MATCH: Record<string, string> = {
  matched: "Matched",
  missing_in_crm: "Missing in our CRM",
  imported: "Created here",
  inserted: "New booking",
  updated: "Booking updated",
};
const d = (s: string | null) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "?");

function counts(b: { summary: Record<string, unknown> }, kind: string) {
  const n = (k: string) => Number(b.summary?.[k] ?? 0);
  if (kind === "enquiry_report") return `${n("rows")} read · ${n("matched")} matched · ${n("missing_in_crm")} missing here · ${n("mismatch")} not in CTDMS`;
  if (kind === "order_listing") return `${n("rows")} orders · ${n("inserted")} new · ${n("updated")} updated · ${n("verified")} verified · ${n("mismatch")} not in CTDMS`;
  return `${n("rows")} cars · ${n("inserted")} new · ${n("updated")} updated · ${n("moved_to_physical")} arrived · ${n("missing_from_report")} no longer listed`;
}

export function History({ crm, stock }: { crm: CrmBatch[]; stock: StockBatch[] }) {
  const rows = [
    ...crm.map((b) => ({ id: b.id, at: b.created_at, kind: b.kind as string, b })),
    ...stock.map((b) => ({ id: b.id, at: b.created_at, kind: b.source as string, b })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50">
          <tr>
            <Th>Uploaded</Th>
            <Th>Report</Th>
            <Th>Result</Th>
            <Th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 && <Empty cols={4} text="No uploads yet." />}
          {rows.map((r) => {
            const isCrm = r.kind === "enquiry_report" || r.kind === "order_listing";
            const c = r.b as CrmBatch;
            const s = r.b as StockBatch;
            const title =
              r.kind === "enquiry_report"
                ? "Enquiry Survey Report"
                : r.kind === "order_listing"
                  ? "PO Order Listing"
                  : r.kind === "transit"
                    ? "Stock statement — transit"
                    : "Stock statement — physical";
            const scope = isCrm
              ? `${c.dealer_codes.join(", ")}${c.report_from ? ` · ${d(c.report_from)} – ${d(c.report_to)}` : ""}`
              : `${branch(s.outlets?.name)}${s.report_date ? ` · printed ${d(s.report_date)}` : ""}`;
            return (
              <tr key={r.id}>
                <Td className="whitespace-nowrap">
                  {when(r.at)}
                  <div className="text-xs text-slate-500">{r.b.employees?.name ?? "—"}</div>
                </Td>
                <Td>
                  <div className="text-slate-900">{title}</div>
                  <div className="text-xs text-slate-500">
                    {scope}
                    {r.b.file_name ? ` · ${r.b.file_name}` : ""}
                  </div>
                </Td>
                <Td className="text-xs text-slate-700">{counts(r.b, r.kind)}</Td>
                <Td>
                  {isCrm ? (
                    <DownloadRows batch={c} />
                  ) : (
                    <button
                      type="button"
                      onClick={() => download(`${r.kind}-${s.report_date ?? r.at.slice(0, 10)}.xlsx`, [flatten(s.summary)])}
                      className="text-xs text-sky-700 hover:underline"
                    >
                      Counts (.xlsx)
                    </button>
                  )}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function flatten(s: Record<string, unknown>) {
  const out: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(s ?? {})) out[k] = Array.isArray(v) ? v.join(", ") : typeof v === "object" && v ? JSON.stringify(v) : (v as string | number | null);
  return out;
}

function DownloadRows({ batch }: { batch: CrmBatch }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const rows = (must(
              await supabase.from("crm_import_rows").select("row_no, ctdms_no, dealer_code, mobile, match_status, data").eq("batch_id", batch.id).order("row_no").limit(10000),
            ) ?? []) as { row_no: number; ctdms_no: string; dealer_code: string | null; mobile: string | null; match_status: string; data: Record<string, string> }[];
            download(
              `${batch.kind === "enquiry_report" ? "enquiry-report" : "order-listing"}-${batch.created_at.slice(0, 10)}.xlsx`,
              rows.map((r) => ({ Line: r.row_no, "CTDMS no.": r.ctdms_no, Dealer: r.dealer_code, Mobile: r.mobile, Result: MATCH[r.match_status] ?? r.match_status, ...r.data })),
            );
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
        className="text-xs text-sky-700 hover:underline disabled:opacity-50"
      >
        {busy ? "Preparing…" : "Lines (.xlsx)"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

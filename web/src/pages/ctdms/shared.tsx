import { useState } from "react";
import { useRightGate } from "@/lib/rbac";
import { utils, writeFile } from "@/lib/xlsx-write";

// Shared pieces of the CTDMS centre (docs/ui-briefs/04-ctdms-sync.md).

// Who sees which part: the enquiry / order sync (crm_sync), stock statements (stock_import), the
// block / unblock to-do and stock mismatches (stock_ctdms) and walk-in enquiry numbers (reception_ctdms).
export function useCtdmsRights() {
  return {
    sync: useRightGate("crm_sync", "view"),
    stock: useRightGate("stock_import", "view"),
    blocks: useRightGate("stock_ctdms", "view"),
    walkins: useRightGate("reception_ctdms", "view"),
    walkinsEdit: useRightGate("reception_ctdms", "edit"),
    walkinsDecide: useRightGate("reception_ctdms", "approve"),
  };
}
export type CtdmsRights = ReturnType<typeof useCtdmsRights>;

export const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 10);
export const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const branch = (name: string | null | undefined) => (name ?? "").replace(/^Rajesh Toyota\s*-\s*/i, "");
export const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

// A value to type into CTDMS, with a copy button.
export function Copy({ value, mono, label }: { value: string | null | undefined; mono?: boolean; label?: string }) {
  const [done, setDone] = useState(false);
  if (!value) return <span className="text-slate-300">—</span>;
  return (
    <button
      type="button"
      title={`Copy ${label ?? value}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
      className={`group inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-left text-xs ${done ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-800 hover:border-slate-400"} ${mono ? "font-mono" : ""}`}
    >
      <span className="truncate">{value}</span>
      <span className="shrink-0 text-[10px] text-slate-400 group-hover:text-slate-600">{done ? "✓" : "copy"}</span>
    </button>
  );
}

export function download(fileName: string, rows: Record<string, string | number | null>[]) {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.json_to_sheet(rows.length ? rows : [{ "": "No rows" }]), "Rows");
  writeFile(book, fileName);
}

// "Done" with an optional or required reference typed in (CTDMS enquiry no., order no.).
export function DoneWith({ placeholder, required, run, width = "w-40" }: { placeholder: string; required?: boolean; run: (v: string) => Promise<unknown>; width?: string }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <span className="inline-flex gap-1">
        <input value={v} onChange={(e) => setV(e.target.value.toUpperCase())} placeholder={placeholder} className={`${width} rounded-md border border-slate-300 px-2 py-1 text-xs`} />
        <button
          type="button"
          disabled={busy || (required && !v.trim())}
          onClick={() => {
            setBusy(true);
            setError(null);
            run(v.trim())
              .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
              .finally(() => setBusy(false));
          }}
          className="rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white disabled:opacity-40"
        >
          {busy ? "…" : "Done"}
        </button>
      </span>
      {error && <span className="max-w-xs text-xs text-red-600">{error}</span>}
    </span>
  );
}

export function Group({ title, note, count, actions, children }: { title: string; note?: React.ReactNode; count: number; actions?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="mb-5 rounded-lg border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-2 text-left">
          <span className="text-sm font-semibold text-slate-900">{title}</span>
          <span className={`rounded-full px-2 text-xs font-medium ${count ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{count || "✓"}</span>
        </button>
        {note && <span className="text-xs text-slate-500">{note}</span>}
        <span className="ml-auto flex items-center gap-2">{actions}</span>
      </header>
      {open && <div className="overflow-x-auto">{children}</div>}
    </section>
  );
}

export function Th({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return <th className={`px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500 ${className}`}>{children}</th>;
}
export function Td({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return <td className={`px-3 py-2 align-top ${className}`}>{children}</td>;
}
export function Empty({ cols, text }: { cols: number; text: string }) {
  return (
    <tr>
      <td colSpan={cols} className="px-3 py-5 text-center text-sm text-slate-400">
        {text}
      </td>
    </tr>
  );
}

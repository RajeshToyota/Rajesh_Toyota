import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import type { FieldConfig } from "@/lib/entities";
import { useQuery } from "@/lib/query";
import { Chip, Loaded, fmtDateTime, rpcRows } from "@/ui";

// The change log of one master table, or of one row in it (master_change_log, docs/ui-briefs/16): who
// changed what and when. A deleted row can be put back from here.

type Change = { id: number; row_id: string | null; action: "insert" | "update" | "delete"; changes: Record<string, unknown>; at: string; by_name: string | null };

const HIDDEN = new Set(["id", "created_at", "updated_at"]);

export function MasterHistory({
  table,
  title,
  fields,
  rowId,
  rowLabel,
  canRestore,
  labelFor,
  nameOf,
  onClose,
  onRestored,
}: {
  table: string;
  title: string;
  fields: FieldConfig[];
  rowId: string | null;
  rowLabel: string | null;
  canRestore: boolean;
  labelFor: (f: FieldConfig, v: unknown) => string;
  // The current name of a row, for changes listed table-wide.
  nameOf?: (rowId: string) => string | null;
  onClose: () => void;
  onRestored: () => void;
}) {
  const q = useQuery(() => rpcRows<Change>("master_changes", { p_table: table, p_row_id: rowId, p_limit: 200 }), [table, rowId]);
  const [restored, setRestored] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const field = (k: string) => fields.find((f) => f.key === k);
  const show = (k: string, v: unknown) => {
    const f = field(k);
    if (f) return labelFor(f, v);
    if (v === null || v === undefined || v === "") return "—";
    return typeof v === "object" ? JSON.stringify(v) : String(v);
  };
  const name = (row: Record<string, unknown>) => {
    const f = fields[0];
    return f ? labelFor(f, row[f.key]) : "";
  };

  async function putBack(c: Change) {
    setError(null);
    const row = Object.fromEntries(Object.entries(c.changes).filter(([k]) => k !== "created_at" && k !== "updated_at"));
    const { error: err } = await supabase.from(table).insert(row);
    if (err) return setError(`Could not put it back: ${err.message}`);
    setRestored((s) => new Set(s).add(c.id));
    onRestored();
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onClick={onClose}>
      <aside role="dialog" aria-label="History" className="flex h-full w-full max-w-md flex-col bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{rowLabel ? `History: ${rowLabel}` : `Changes to ${title}`}</h2>
            <p className="text-xs text-slate-500">Every change, newest first, with who made it.</p>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-slate-500 hover:text-slate-900" aria-label="Close">
            ✕
          </button>
        </header>
        {error && <p className="mx-4 mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          <Loaded q={q}>
            {(list) =>
              list.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No changes recorded yet. Changes are kept from the day the log was switched on.</p>
              ) : (
                <ol className="space-y-3">
                  {list.map((c) => {
                    const entries = Object.entries(c.changes).filter(([k]) => !HIDDEN.has(k));
                    return (
                      <li key={c.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                        <div className="flex items-center gap-2">
                          <Chip tone={c.action === "insert" ? "emerald" : c.action === "delete" ? "red" : "blue"}>
                            {c.action === "insert" ? "Added" : c.action === "delete" ? "Deleted" : "Changed"}
                          </Chip>
                          {!rowId && <span className="truncate font-medium text-slate-800">{c.action === "update" ? ((c.row_id && nameOf?.(c.row_id)) ?? "A row since removed") : name(c.changes)}</span>}
                          <span className="ml-auto whitespace-nowrap text-xs text-slate-500">{fmtDateTime(c.at)}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">by {c.by_name ?? "the system"}</div>
                        {c.action === "update" ? (
                          <ul className="mt-1.5 space-y-0.5">
                            {entries.map(([k, v]) => {
                              const [before, after] = v as [unknown, unknown];
                              return (
                                <li key={k} className="text-xs">
                                  <span className="text-slate-500">{field(k)?.label ?? k}:</span>{" "}
                                  <span className="text-slate-400 line-through">{show(k, before)}</span> → <span className="font-medium text-slate-900">{show(k, after)}</span>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <details className="mt-1 text-xs">
                            <summary className="cursor-pointer text-slate-500">{entries.length} values</summary>
                            <ul className="mt-1 space-y-0.5">
                              {entries.map(([k, v]) => (
                                <li key={k}>
                                  <span className="text-slate-500">{field(k)?.label ?? k}:</span> {show(k, v)}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        {c.action === "delete" && canRestore && (
                          <button
                            type="button"
                            disabled={restored.has(c.id)}
                            onClick={() => void putBack(c)}
                            className="mt-2 rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {restored.has(c.id) ? "Put back" : "Put it back"}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )
            }
          </Loaded>
        </div>
      </aside>
    </div>
  );
}

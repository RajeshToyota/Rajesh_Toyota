"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { EntityConfig, FieldConfig } from "@/lib/entities";
import { parseCsv } from "@/lib/csv";
import { MasterHistory } from "@/components/master-history";

type Row = Record<string, unknown>;
// `active` is the referenced row's is_active, when that table has one (variants, interior colours…).
type OptionMap = Record<string, { value: string; label: string; active?: boolean }[]>;
type ActiveFilter = "all" | "yes" | "no";

type SortState = { key: string; dir: "asc" | "desc" } | null;

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const norm = (s: string) => s.trim().toLowerCase();

function parseBool(raw: string): boolean | null {
  const v = norm(raw);
  if (["yes", "y", "true", "1"].includes(v)) return true;
  if (["no", "n", "false", "0"].includes(v)) return false;
  return null;
}

// Accepts YYYY-MM-DD (what Export writes) plus the day-first forms Excel re-saves dates as in an
// Indian locale: DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY (single-digit day/month allowed).
// Returns YYYY-MM-DD, or null if the text is not a real calendar date.
function parseDate(raw: string): string | null {
  let y: number, m: number, d: number;
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (!match) return null;
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function emptyForm(fields: FieldConfig[]): Row {
  const form: Row = {};
  for (const f of fields.filter((x) => !x.readOnly)) {
    form[f.key] = f.type === "boolean" ? false : "";
  }
  return form;
}

export function EntityManager({ config, canWrite }: { config: EntityConfig; canWrite: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [options, setOptions] = useState<OptionMap>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Row>(() => emptyForm(config.fields));
  const [saving, setSaving] = useState(false);
  const [sort, setSort] = useState<SortState>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState("");
  // The cell being edited in place: row key + field.
  const [cell, setCell] = useState<{ id: string; key: string; value: string } | null>(null);
  // History drawer: one row's, or the whole table's (row null).
  const [history, setHistory] = useState<{ row: Row | null } | null>(null);
  const keyCol = config.key ?? "id";
  const rowKey = (r: Row) => String(r[keyCol]);
  // Active filter, remembered per page in this browser.
  const activeKey = `masters-active-filter:${config.slug}`;
  const [activeFilter, setActiveFilterState] = useState<ActiveFilter>("all");
  function setActiveFilter(v: ActiveFilter) {
    setActiveFilterState(v);
    try {
      localStorage.setItem(activeKey, v);
    } catch {
      /* storage unavailable: the filter still works for this visit */
    }
  }
  const fileInput = useRef<HTMLInputElement>(null);
  // Fields people edit; read-only ones are worked out by the database.
  const formFields = useMemo(() => config.fields.filter((f) => !f.readOnly), [config.fields]);

  const fkFields = useMemo(
    () => config.fields.filter((f) => f.type === "foreign_key"),
    [config.fields],
  );

  async function loadRows() {
    setLoading(true);
    setError(null);
    let query = supabase.from(config.table).select("*");
    if (config.orderBy) query = query.order(config.orderBy);
    const { data, error } = await query;
    if (error) setError(error.message);
    setRows(data ?? []);
    setLoading(false);
  }

  async function loadOptions() {
    // Fetch every foreign-key field's options in parallel — this was previously a sequential
    // for-of loop, so a table with N foreign keys paid N round-trips back to back instead of
    // the cost of the slowest one. Especially costly with the app on Vercel and the database on
    // a different Supabase region, where each round-trip carries real cross-region latency.
    const entries = await Promise.all(
      fkFields
        .filter((f) => f.foreignTable)
        .map(async (f) => {
          const labelKey = f.foreignLabelKey ?? "name";
          const { data } = await supabase.from(f.foreignTable!).select("*");
          const options = ((data ?? []) as Record<string, unknown>[]).map((r) => ({
            value: r.id as string,
            label: String(r[labelKey] ?? r.id),
            ...(typeof r.is_active === "boolean" ? { active: r.is_active } : {}),
          }));
          return [f.key, options] as const;
        }),
    );
    setOptions(Object.fromEntries(entries));
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount/change
    setSort(null);
    setNotice(null);
    setShowAll(false);
    setSearch("");
    setCell(null);
    setHistory(null);
    let saved: ActiveFilter = "all";
    try {
      const v = localStorage.getItem(activeKey);
      if (v === "yes" || v === "no") saved = v;
    } catch {
      /* storage unavailable */
    }
    setActiveFilterState(saved);
    void loadRows();
    void loadOptions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.slug]);

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm(config.fields));
    setFormOpen(true);
  }

  function openEdit(row: Row) {
    setEditingId(rowKey(row));
    const next: Row = {};
    for (const f of formFields) {
      next[f.key] = row[f.key] ?? (f.type === "boolean" ? false : "");
    }
    setForm(next);
    setFormOpen(true);
  }

  // Never a silent hard delete: a table with an Active switch is switched off, a dated table is ended
  // today, and only a table with neither deletes, which History keeps so the row can be put back.
  async function update(id: string, patch: Row) {
    const { error } = await supabase.from(config.table).update(patch).eq(keyCol, id);
    if (error) {
      alert(`Could not save: ${error.message}`);
      return false;
    }
    loadRows();
    return true;
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this record? It stays in History, from where it can be put back.")) return;
    const { error } = await supabase.from(config.table).delete().eq(keyCol, id);
    if (error) {
      alert(`Could not delete: ${error.message}`);
      return;
    }
    loadRows();
  }

  // Saves one cell edited in place.
  async function saveCell(field: FieldConfig, id: string, raw: string) {
    setCell(null);
    const row = rows.find((r) => rowKey(r) === id);
    let value: unknown = raw.trim() === "" ? null : raw;
    if (field.type === "number") value = raw.trim() === "" ? null : Number(raw);
    if (field.type === "number" && Number.isNaN(value)) return alert(`${field.label} must be a number.`);
    if (value === null && field.required) return alert(`${field.label} is required.`);
    if (row && String(row[field.key] ?? "") === String(value ?? "")) return;
    await update(id, { [field.key]: value });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const payload: Row = {};
    for (const f of formFields) {
      const v = form[f.key];
      if (f.type === "number") {
        payload[f.key] = v === "" || v === null ? null : Number(v);
      } else if (f.type === "foreign_key") {
        payload[f.key] = v === "" ? null : v;
      } else if (f.type === "date") {
        payload[f.key] = v === "" ? null : v;
      } else if (f.type === "text_array") {
        const parts = String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
        // Empty list, not null: array columns such as accessories.excluded_model_ids are
        // NOT NULL DEFAULT '{}' (same as Import, which already sends []).
        payload[f.key] = parts;
      } else if (f.type === "boolean") {
        payload[f.key] = v;
      } else {
        // A blank text box saves as "no value", same as Import. An empty string would break
        // format checks such as variants.hsn_code (8 digits or nothing).
        payload[f.key] = typeof v === "string" && v.trim() === "" ? null : v;
      }
    }

    const { error } = editingId
      ? await supabase.from(config.table).update(payload).eq(keyCol, editingId)
      : await supabase.from(config.table).insert(payload);

    setSaving(false);

    if (error) {
      setError(error.message);
      return;
    }

    setFormOpen(false);
    loadRows();
  }

  function labelFor(field: FieldConfig, value: unknown): string {
    if (value === null || value === undefined || value === "") return "—";
    if (field.type === "foreign_key") {
      return options[field.key]?.find((o) => o.value === value)?.label ?? String(value);
    }
    if (field.type === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value)) return value.join(", ");
    return String(value);
  }

  const tableFields = config.fields.filter((f) => !f.hideInTable);

  function toggleSort(key: string) {
    setSort((prev) =>
      prev?.key !== key ? { key, dir: "asc" } : { key, dir: prev.dir === "asc" ? "desc" : "asc" },
    );
  }

  // Dated tables (price list) show only today's rows unless "show all" is ticked.
  const today = new Date().toISOString().slice(0, 10);
  const datedRows = useMemo(() => {
    const c = config.currentOnly;
    if (!c || showAll) return rows;
    return rows.filter((r) => {
      const from = r[c.fromKey] as string | null;
      const to = r[c.toKey] as string | null;
      return (!from || from <= today) && (!to || to >= today);
    });
  }, [rows, showAll, config.currentOnly, today]);

  // A row is active when its own Active flag is on (if it has one) and every row it points to that
  // has an Active flag is active too — e.g. a price-list row of an inactive variant counts as
  // inactive, so nobody has to keep prices or colours up to date for cars no longer sold.
  const ownActive = config.fields.some((f) => f.key === "is_active");
  const rowActive = useMemo(() => {
    const fks = config.fields.filter((f) => f.type === "foreign_key" && options[f.key]?.some((o) => o.active !== undefined));
    if (!ownActive && fks.length === 0) return null;
    return (r: Row) => {
      if (ownActive && r.is_active === false) return false;
      return fks.every((f) => r[f.key] == null || options[f.key]?.find((o) => o.value === r[f.key])?.active !== false);
    };
  }, [config.fields, options, ownActive]);

  const visibleRows = useMemo(() => {
    let out = datedRows;
    if (rowActive && activeFilter !== "all") {
      const want = activeFilter === "yes";
      out = out.filter((r) => rowActive(r) === want);
    }
    const q = norm(search);
    if (q) out = out.filter((r) => config.fields.some((f) => norm(labelFor(f, r[f.key])).includes(q)));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datedRows, rowActive, activeFilter, search, options]);

  const sortedRows = useMemo(() => {
    if (!sort) return visibleRows;
    const field = config.fields.find((f) => f.key === sort.key);
    if (!field) return visibleRows;
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const sortValue = (row: Row): string | number | null => {
      const v = row[field.key];
      if (v === null || v === undefined || v === "") return null;
      if (field.type === "number") return Number(v);
      if (field.type === "boolean") return v ? 1 : 0;
      if (field.type === "foreign_key") return labelFor(field, v);
      if (field.type === "select") return field.options?.find((o) => o.value === v)?.label ?? String(v);
      return Array.isArray(v) ? v.join(", ") : String(v);
    };
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...visibleRows].sort((a, b) => {
      const av = sortValue(a);
      const bv = sortValue(b);
      // Blanks always sink to the bottom, whichever direction.
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : collator.compare(String(av), String(bv));
      return cmp * factor;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleRows, sort, options, config.fields]);

  // ---- Export: every field (hidden ones too) plus the row id, so the same file can be edited in
  // Excel and imported back as updates. Foreign keys are written as their readable label.
  function exportValue(field: FieldConfig, value: unknown): string {
    if (value === null || value === undefined) return "";
    if (field.type === "foreign_key") {
      return options[field.key]?.find((o) => o.value === value)?.label ?? String(value);
    }
    if (field.type === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value)) return value.join(", ");
    return String(value);
  }

  function handleExport() {
    const header = ["id", ...config.fields.map((f) => f.label)];
    const lines = [header.map(csvCell).join(",")];
    for (const row of sortedRows) {
      const cells = [String(row[keyCol] ?? ""), ...config.fields.map((f) => exportValue(f, row[f.key]))];
      lines.push(cells.map(csvCell).join(","));
    }
    // BOM so Excel opens UTF-8 correctly.
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${config.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---- Import: rows with an id update that record; rows with a blank id are inserted.
  // Columns are matched by field label or key (case-insensitive); missing columns are left alone.
  async function handleImportFile(file: File) {
    setError(null);
    setNotice(null);
    const text = (await file.text()).replace(/^\uFEFF/, "");
    const grid = parseCsv(text);
    if (grid.length < 2) {
      setError("The file has no data rows.");
      return;
    }
    const header = grid[0].map(norm);
    const idCol = header.indexOf("id");
    const colFor = new Map<string, number>();
    for (const f of formFields) {
      const i = header.findIndex((h) => h === norm(f.label) || h === norm(f.key));
      if (i >= 0) colFor.set(f.key, i);
    }
    if (colFor.size === 0) {
      setError("No column in the file matches this table. Export first to get the right headers.");
      return;
    }

    const existingIds = new Set(rows.map((r) => rowKey(r)));
    const inserts: Row[] = [];
    const updates: Row[] = [];
    const problems: string[] = [];

    grid.slice(1).forEach((cells, idx) => {
      const line = idx + 2;
      const id = idCol >= 0 ? (cells[idCol] ?? "").trim() : "";
      if (id && !existingIds.has(id)) {
        problems.push(`Row ${line}: id ${id} does not exist here (clear the id to add it as new).`);
        return;
      }
      const payload: Row = {};
      for (const f of formFields) {
        const col = colFor.get(f.key);
        if (col === undefined) {
          if (!id && f.required) problems.push(`Row ${line}: column "${f.label}" is required.`);
          continue;
        }
        const raw = (cells[col] ?? "").trim();
        if (raw === "") {
          if (f.required) problems.push(`Row ${line}: "${f.label}" is required.`);
          // Blank cells save as null, same as the form. An empty string would collide on
          // partial unique indexes such as variants.tkm_suffix_code (unique where not null).
          payload[f.key] = f.type === "boolean" ? false : null;
          continue;
        }
        switch (f.type) {
          case "number": {
            const n = Number(raw.replace(/,/g, ""));
            if (Number.isNaN(n)) problems.push(`Row ${line}: "${f.label}" must be a number (got "${raw}").`);
            payload[f.key] = n;
            break;
          }
          case "boolean": {
            const b = parseBool(raw);
            if (b === null) problems.push(`Row ${line}: "${f.label}" must be Yes or No (got "${raw}").`);
            payload[f.key] = b ?? false;
            break;
          }
          case "foreign_key": {
            const match = options[f.key]?.find((o) => norm(o.label) === norm(raw) || o.value === raw);
            if (!match) problems.push(`Row ${line}: "${f.label}" has no match for "${raw}".`);
            payload[f.key] = match?.value ?? null;
            break;
          }
          case "select": {
            const match = f.options?.find((o) => norm(o.value) === norm(raw) || norm(o.label) === norm(raw));
            if (!match) problems.push(`Row ${line}: "${f.label}" has no option "${raw}".`);
            payload[f.key] = match?.value ?? null;
            break;
          }
          case "date": {
            const iso = parseDate(raw);
            if (!iso) problems.push(`Row ${line}: "${f.label}" must be a date as DD-MM-YYYY or YYYY-MM-DD (got "${raw}").`);
            payload[f.key] = iso;
            break;
          }
          case "text_array":
            payload[f.key] = raw.split(",").map((s) => s.trim()).filter(Boolean);
            break;
          default:
            payload[f.key] = raw;
        }
      }
      if (id) updates.push({ [keyCol]: id, ...payload });
      else inserts.push(payload);
    });

    if (problems.length > 0) {
      const shown = problems.slice(0, 15).join("\n");
      const more = problems.length > 15 ? `\n…and ${problems.length - 15} more.` : "";
      setError(`Nothing was imported. Fix these and try again:\n${shown}${more}`);
      return;
    }
    if (inserts.length + updates.length === 0) {
      setError("The file has no data rows.");
      return;
    }
    if (!confirm(`Import ${config.title}: add ${inserts.length} new and update ${updates.length} existing record(s)?`)) {
      return;
    }

    setImporting(true);
    let failed: string | null = null;
    if (inserts.length > 0) {
      const { error } = await supabase.from(config.table).insert(inserts);
      if (error) failed = `Adding new records failed: ${error.message}`;
    }
    if (!failed && updates.length > 0) {
      const { error } = await supabase.from(config.table).upsert(updates, { onConflict: keyCol });
      if (error) failed = `Updating records failed: ${error.message}`;
    }
    setImporting(false);
    if (failed) setError(failed);
    else setNotice(`Imported: ${inserts.length} added, ${updates.length} updated.`);
    loadRows();
  }

  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">{config.title}</h1>
          {config.description && (
            <p className="mt-1 text-sm text-slate-500">{config.description}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => setHistory({ row: null })}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
          >
            Changes
          </button>
          <button
            onClick={handleExport}
            disabled={loading || rows.length === 0}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Export
          </button>
          {canWrite && (
            <>
              <button
                onClick={() => fileInput.current?.click()}
                disabled={loading || importing}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {importing ? "Importing…" : "Import"}
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleImportFile(file);
                }}
              />
              <button
                onClick={openCreate}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                + Add
              </button>
            </>
          )}
        </div>
      </div>

      {error && !formOpen && (
        <p className="mb-3 whitespace-pre-line rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}
      {notice && (
        <p className="mb-3 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p>
      )}
      {config.currentOnly && !loading && rows.length > 0 && (
        <label className="mb-3 inline-flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show expired and future rows ({rows.length - datedRows.length} hidden)
        </label>
      )}
      {rowActive && !loading && rows.length > 0 && (
        <div className="mb-3 ml-4 inline-flex items-center gap-2 text-sm text-slate-600">
          <span>Active:</span>
          {(["all", "yes", "no"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setActiveFilter(v)}
              className={`rounded-md border px-2.5 py-1 ${activeFilter === v ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              {v === "all" ? "All" : v === "yes" ? "Yes" : "No"}
            </button>
          ))}
          {activeFilter !== "all" && <span className="text-slate-400">({datedRows.length - visibleRows.length} hidden)</span>}
        </div>
      )}

      {!loading && rows.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${config.title.toLowerCase()}`}
            aria-label="Search"
            className="w-72 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
          <span className="text-sm text-slate-500">
            {sortedRows.length} of {rows.length}
          </span>
          {canWrite && <span className="text-xs text-slate-400">Click a value to change it.</span>}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No records yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50">
              <tr>
                {tableFields.map((f) => (
                  <th
                    key={f.key}
                    aria-sort={sort?.key === f.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    className="px-3 py-2 text-left font-medium text-slate-600"
                  >
                    <button type="button" onClick={() => toggleSort(f.key)} className="inline-flex items-center gap-1 hover:text-slate-900" title="Sort">
                      {f.label}
                      <span className={sort?.key === f.key ? "text-slate-900" : "text-slate-300"}>{sort?.key === f.key ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
                    </button>
                  </th>
                ))}
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedRows.map((row) => {
                const id = rowKey(row);
                const inactive = rowActive ? !rowActive(row) : false;
                const c = config.currentOnly;
                const ended = c && row[c.toKey] && String(row[c.toKey]) < today;
                const canEnd = c && !ended && (!row[c.fromKey] || String(row[c.fromKey]) <= today) && (!row[c.toKey] || String(row[c.toKey]) > today);
                return (
                  <tr key={id} className={inactive || ended ? "text-slate-400" : ""}>
                    {tableFields.map((f) => {
                      const editingThis = cell?.id === id && cell.key === f.key;
                      const inline = canWrite && !f.readOnly && ["text", "number", "date", "select", "boolean"].includes(f.type);
                      if (editingThis && f.type !== "boolean") {
                        const commit = (v: string) => void saveCell(f, id, v);
                        return (
                          <td key={f.key} className="px-1 py-1">
                            {f.type === "select" ? (
                              <select
                                autoFocus
                                defaultValue={cell.value}
                                onChange={(e) => commit(e.target.value)}
                                onBlur={() => setCell(null)}
                                className="rounded border border-slate-400 px-1 py-0.5 text-sm"
                              >
                                <option value="">—</option>
                                {f.options?.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                autoFocus
                                type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                                step={f.step}
                                defaultValue={cell.value}
                                onBlur={(e) => commit(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
                                  if (e.key === "Escape") setCell(null);
                                }}
                                className="w-full min-w-24 rounded border border-slate-400 px-1.5 py-0.5 text-sm"
                              />
                            )}
                          </td>
                        );
                      }
                      return (
                        <td key={f.key} className="whitespace-nowrap px-3 py-2 text-slate-700">
                          {inline ? (
                            <button
                              type="button"
                              title={f.type === "boolean" ? "Click to switch" : "Click to change"}
                              onClick={() =>
                                f.type === "boolean"
                                  ? void update(id, { [f.key]: !row[f.key] })
                                  : setCell({ id, key: f.key, value: row[f.key] == null ? "" : String(row[f.key]) })
                              }
                              className={`-mx-1 rounded px-1 text-left hover:bg-amber-50 hover:ring-1 hover:ring-amber-200 ${inactive || ended ? "text-slate-400" : ""}`}
                            >
                              {f.type === "select" ? (f.options?.find((o) => o.value === row[f.key])?.label ?? labelFor(f, row[f.key])) : labelFor(f, row[f.key])}
                            </button>
                          ) : (
                            labelFor(f, row[f.key])
                          )}
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap px-3 py-2 text-right text-xs">
                      <button type="button" onClick={() => setHistory({ row })} className="mr-3 text-slate-500 hover:underline">
                        History
                      </button>
                      {canWrite && (
                        <>
                          <button type="button" onClick={() => openEdit(row)} className="mr-3 text-slate-600 hover:underline">
                            Edit
                          </button>
                          {ownActive ? (
                            <button
                              type="button"
                              onClick={() => void update(id, { is_active: row.is_active === false })}
                              className={row.is_active === false ? "text-emerald-700 hover:underline" : "text-amber-700 hover:underline"}
                            >
                              {row.is_active === false ? "Reactivate" : "Deactivate"}
                            </button>
                          ) : c ? (
                            canEnd ? (
                              <button
                                type="button"
                                onClick={() => confirm(`End this row today (${today})? It stays in the history.`) && void update(id, { [c.toKey]: today })}
                                className="text-amber-700 hover:underline"
                              >
                                End today
                              </button>
                            ) : (
                              <span className="text-slate-300">{ended ? "Ended" : "Future"}</span>
                            )
                          ) : (
                            <button type="button" onClick={() => handleDelete(id)} className="text-red-600 hover:underline">
                              Delete
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {sortedRows.length === 0 && (
                <tr>
                  <td colSpan={tableFields.length + 1} className="px-3 py-6 text-center text-slate-500">
                    Nothing matches.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {history && (
        <MasterHistory
          table={config.table}
          title={config.title}
          fields={config.fields}
          rowId={history.row ? rowKey(history.row) : null}
          rowLabel={history.row ? labelFor(config.fields[0], history.row[config.fields[0].key]) : null}
          canRestore={canWrite}
          labelFor={labelFor}
          nameOf={(rid) => {
            const r = rows.find((x) => rowKey(x) === rid);
            return r ? labelFor(config.fields[0], r[config.fields[0].key]) : null;
          }}
          onClose={() => setHistory(null)}
          onRestored={loadRows}
        />
      )}

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
            <h2 className="text-base font-semibold text-slate-900">
              {editingId ? "Edit" : "Add"} {config.title.replace(/s$/, "")}
            </h2>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              {formFields.map((f) => (
                <div key={f.key}>
                  <label className="block text-sm font-medium text-slate-700">
                    {f.label}
                    {f.required && <span className="text-red-500"> *</span>}
                  </label>

                  {f.type === "boolean" ? (
                    <input
                      type="checkbox"
                      checked={Boolean(form[f.key])}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })}
                      className="mt-1.5 h-4 w-4"
                    />
                  ) : f.type === "textarea" ? (
                    <textarea
                      value={String(form[f.key] ?? "")}
                      required={f.required}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
                      rows={3}
                    />
                  ) : f.type === "select" ? (
                    <select
                      value={String(form[f.key] ?? "")}
                      required={f.required}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
                    >
                      <option value="">Select…</option>
                      {f.options?.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : f.type === "foreign_key" ? (
                    <select
                      value={String(form[f.key] ?? "")}
                      required={f.required}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
                    >
                      <option value="">—</option>
                      {options[f.key]?.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                      step={f.step}
                      required={f.required}
                      value={String(form[f.key] ?? "")}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
                    />
                  )}
                </div>
              ))}

              {error && <p className="text-sm text-red-600">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { parseCsv } from "@/lib/csv";
import { readXlsx } from "@/lib/xlsx";
import { readXls } from "@/lib/xls";
import { Card, Chip, ErrorBox, Loaded, Select, fmtDate, inputCls, inr, rpc, todayIst } from "@/ui";
import { useCanWriteMaster } from "../shared";

// The TKM price list (docs/ui-briefs/16): today's list with each variant's history, and the update flow
// (upload → what changed against the prices in force → effective date → publish, in one transaction).

type Variant = { id: string; name: string; model_id: string; tkm_suffix_code: string | null; old_suffix_code: string | null; sales_variant_id: string | null; is_active: boolean; models: { name: string } | null };
type Price = {
  id: string;
  variant_id: string;
  list_type: string;
  state: string;
  effective_from: string;
  effective_to: string | null;
  ex_showroom_price: number;
  tcs_amount: number | null;
  road_tax_registration: number | null;
  on_road_listed: number | null;
  source_file: string | null;
};

const LISTS = [
  { id: "private", name: "Private" },
  { id: "commercial", name: "Commercial" },
  { id: "csd", name: "CSD" },
];
const STATE = "Rajasthan";

function useVariants() {
  return useQuery(
    async () =>
      must(await supabase.from("variants").select("id, name, model_id, tkm_suffix_code, old_suffix_code, sales_variant_id, is_active, models(name)").order("name")) as unknown as Variant[],
    [],
  );
}
const modelOf = (v: Variant | undefined) => v?.models?.name ?? "";
const pct = (a: number, b: number) => `${Math.abs(b ? ((a - b) / b) * 100 : 0).toFixed(1)}%`;
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${inr(Math.abs(n))}`;

// ---- Today's list and history ----------------------------------------------------------------------

export default function PriceListNow() {
  const variants = useVariants();
  const [list, setList] = useState("private");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const prices = useQuery(
    async () =>
      must(
        await supabase
          .from("price_list")
          .select("id, variant_id, list_type, state, effective_from, effective_to, ex_showroom_price, tcs_amount, road_tax_registration, on_road_listed, source_file")
          .eq("list_type", list)
          .order("effective_from", { ascending: false }),
      ) as Price[],
    [list],
  );
  const today = todayIst();
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented value={list} onChange={setList} options={LISTS} />
        <input type="search" className={`${inputCls} w-64`} placeholder="Model, variant or suffix" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
        <span className="text-sm text-slate-500">Prices in force today, {STATE}. Open a row for its history.</span>
      </div>
      <Loaded q={variants}>
        {(vs) => (
          <Loaded q={prices}>
            {(ps) => {
              const now = ps.filter((p) => p.effective_from <= today && (!p.effective_to || p.effective_to >= today));
              const rows = now
                .map((p) => {
                  const v = vs.find((x) => x.id === p.variant_id);
                  const hist = ps.filter((x) => x.variant_id === p.variant_id && x.state === p.state);
                  const prev = hist.find((x) => x.effective_from < p.effective_from);
                  const next = hist.find((x) => x.effective_from > today);
                  return { p, v, hist, prev, next };
                })
                .filter(({ v }) => !search || `${modelOf(v)} ${v?.name} ${v?.tkm_suffix_code}`.toLowerCase().includes(search.toLowerCase()))
                .sort((a, b) => modelOf(a.v).localeCompare(modelOf(b.v)) || a.p.ex_showroom_price - b.p.ex_showroom_price);
              const models = [...new Set(rows.map((r) => modelOf(r.v)))];
              return (
                <Card>
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Variant</th>
                        <th className="px-3 py-2 font-medium">Suffix</th>
                        <th className="px-3 py-2 text-right font-medium">Ex-showroom</th>
                        <th className="px-3 py-2 text-right font-medium">Last change</th>
                        <th className="px-3 py-2 font-medium">Since</th>
                        <th className="px-3 py-2 text-right font-medium">On-road (listed)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                            No {LISTS.find((l) => l.id === list)?.name.toLowerCase()} prices in force.
                          </td>
                        </tr>
                      )}
                      {models.map((m) => [
                        <tr key={m} className="border-t border-slate-200 bg-slate-50/70">
                          <td colSpan={6} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                            {m}
                          </td>
                        </tr>,
                        ...rows
                          .filter((r) => modelOf(r.v) === m)
                          .flatMap(({ p, v, hist, prev, next }) => {
                            const diff = prev ? p.ex_showroom_price - prev.ex_showroom_price : 0;
                            const isOpen = open === p.id;
                            return [
                              <tr key={p.id} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${isOpen ? "bg-slate-50" : ""}`} onClick={() => setOpen(isOpen ? null : p.id)}>
                                <td className="px-3 py-2">
                                  <span className="mr-1 text-slate-400">{isOpen ? "▾" : "▸"}</span>
                                  {v?.name ?? "Unknown variant"}
                                  {next && <Chip tone="blue">New price from {fmtDate(next.effective_from)}</Chip>}
                                </td>
                                <td className="px-3 py-2 font-mono text-xs text-slate-600">{v?.tkm_suffix_code ?? "—"}</td>
                                <td className="px-3 py-2 text-right font-medium tabular-nums">{inr(p.ex_showroom_price)}</td>
                                <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${diff > 0 ? "text-red-700" : diff < 0 ? "text-emerald-700" : "text-slate-400"}`}>
                                  {!prev ? "First price" : diff === 0 ? "No change" : `${signed(diff)} (${pct(p.ex_showroom_price, prev.ex_showroom_price)})`}
                                </td>
                                <td className="px-3 py-2 text-slate-600">{fmtDate(p.effective_from)}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-slate-600">{p.on_road_listed ? inr(p.on_road_listed) : "—"}</td>
                              </tr>,
                              isOpen && (
                                <tr key={`${p.id}-h`} className="bg-slate-50">
                                  <td colSpan={6} className="px-8 pb-3">
                                    <History hist={hist} />
                                  </td>
                                </tr>
                              ),
                            ];
                          }),
                      ])}
                    </tbody>
                  </table>
                </Card>
              );
            }}
          </Loaded>
        )}
      </Loaded>
    </div>
  );
}

function History({ hist }: { hist: Price[] }) {
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-slate-500">
        <tr>
          <th className="py-1 font-medium">From</th>
          <th className="py-1 font-medium">To</th>
          <th className="py-1 text-right font-medium">Ex-showroom</th>
          <th className="py-1 text-right font-medium">Change</th>
          <th className="py-1 pl-4 font-medium">Source</th>
        </tr>
      </thead>
      <tbody>
        {hist.map((h, i) => {
          const before = hist[i + 1];
          const d = before ? h.ex_showroom_price - before.ex_showroom_price : 0;
          return (
            <tr key={h.id} className="border-t border-slate-200">
              <td className="py-1">{fmtDate(h.effective_from)}</td>
              <td className="py-1">{h.effective_to ? fmtDate(h.effective_to) : "Open"}</td>
              <td className="py-1 text-right tabular-nums">{inr(h.ex_showroom_price)}</td>
              <td className={`py-1 text-right tabular-nums ${d > 0 ? "text-red-700" : d < 0 ? "text-emerald-700" : "text-slate-400"}`}>{before && d ? signed(d) : "—"}</td>
              <td className="py-1 pl-4 text-slate-500">{h.source_file ?? "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { id: string; name: string }[] }) {
  return (
    <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-sm" role="group">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)} className={`rounded px-3 py-1 ${value === o.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
          {o.name}
        </button>
      ))}
    </div>
  );
}

// ---- Update flow --------------------------------------------------------------------------------------

// Columns the file may carry. A suffix code or a variant name is needed, and the ex-showroom price.
const COLUMNS = [
  { key: "suffix", label: "Suffix code", guess: /suffix|model\s*code|katashiki/i },
  { key: "variant", label: "Variant name", guess: /variant|grade|description/i },
  { key: "ex_showroom_price", label: "Ex-showroom price", guess: /ex.?show/i, num: true },
  { key: "tcs_amount", label: "TCS", guess: /^tcs/i, num: true },
  { key: "road_tax_registration", label: "Road tax & registration", guess: /road\s*tax|registration/i, num: true },
  { key: "fastag_amount", label: "FASTag", guess: /fastag/i, num: true },
  { key: "on_road_listed", label: "On-road (listed)", guess: /on.?road/i, num: true },
  { key: "dealer_purchase_price", label: "Dealer purchase price", guess: /dealer|purchase|dpp/i, num: true },
] as const;
type ColKey = (typeof COLUMNS)[number]["key"];

type Line = {
  line: number;
  suffix: string;
  variantText: string;
  variant: Variant | null;
  values: Partial<Record<ColKey, number>>;
  current: Price | null;
  kind: "up" | "down" | "same" | "new" | "unknown" | "invalid";
};

const KIND: Record<Line["kind"], { label: string; tone: "red" | "emerald" | "slate" | "blue" | "amber" }> = {
  up: { label: "Up", tone: "red" },
  down: { label: "Down", tone: "emerald" },
  same: { label: "Same", tone: "slate" },
  new: { label: "New", tone: "blue" },
  unknown: { label: "Unknown suffix", tone: "amber" },
  invalid: { label: "No price", tone: "amber" },
};

const num = (s: string | undefined) => {
  const t = (s ?? "").replace(/[₹,\s]/g, "");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};

async function readGrid(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) return readXlsx(await file.arrayBuffer());
  if (name.endsWith(".xls")) return readXls(await file.arrayBuffer());
  return parseCsv((await file.text()).replace(/^﻿/, ""));
}

export function PriceUpdate() {
  const canWrite = useCanWriteMaster("catalog");
  const variants = useVariants();
  const [file, setFile] = useState<File | null>(null);
  const [grid, setGrid] = useState<string[][] | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [map, setMap] = useState<Partial<Record<ColKey, number>>>({});
  const [list, setList] = useState("private");
  const [from, setFrom] = useState(todayIst());
  const [lines, setLines] = useState<Line[] | null>(null);
  const [dropped, setDropped] = useState<{ price: Price; variant: Variant | undefined }[]>([]);
  const [closeDropped, setCloseDropped] = useState(false);
  const [show, setShow] = useState<"changed" | "all" | "problems">("changed");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ added: number; revised: number; unchanged: number; closed: number } | null>(null);
  const step = done ? 3 : lines ? 2 : 1;

  async function load(f: File) {
    setError(null);
    setFile(f);
    try {
      const g = (await readGrid(f)).filter((r) => r.some((c) => String(c ?? "").trim()));
      // The header is the first row that names a suffix or variant and an ex-showroom price.
      const h = Math.max(0, g.findIndex((r) => r.some((c) => /suffix|variant/i.test(c)) && r.some((c) => /ex.?show/i.test(c))));
      const guess: Partial<Record<ColKey, number>> = {};
      for (const c of COLUMNS) {
        const i = (g[h] ?? []).findIndex((cell) => c.guess.test(cell ?? ""));
        if (i >= 0) guess[c.key] = i;
      }
      setGrid(g);
      setHeaderRow(h);
      setMap(guess);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the file");
    }
  }

  async function review() {
    if (!grid || !variants.data) return;
    setError(null);
    setBusy(true);
    try {
      const vs = variants.data;
      const cur = must(
        await supabase
          .from("price_list")
          .select("id, variant_id, list_type, state, effective_from, effective_to, ex_showroom_price, tcs_amount, road_tax_registration, on_road_listed, source_file")
          .eq("list_type", list)
          .eq("state", STATE)
          .lte("effective_from", from)
          .or(`effective_to.is.null,effective_to.gte.${from}`),
      ) as Price[];
      const bySuffix = new Map<string, Variant>();
      for (const v of vs) {
        if (v.tkm_suffix_code) bySuffix.set(v.tkm_suffix_code.toUpperCase(), v);
        if (v.old_suffix_code && !bySuffix.has(v.old_suffix_code.toUpperCase())) bySuffix.set(v.old_suffix_code.toUpperCase(), v);
      }
      const byName = new Map(vs.map((v) => [`${modelOf(v)} ${v.name}`.toLowerCase(), v]));
      const seen = new Set<string>();
      const out: Line[] = [];
      grid.slice(headerRow + 1).forEach((r, i) => {
        const cell = (k: ColKey) => (map[k] != null ? String(r[map[k]!] ?? "").trim() : "");
        const suffix = cell("suffix").toUpperCase();
        const variantText = cell("variant");
        if (!suffix && !variantText) return;
        let v = (suffix && bySuffix.get(suffix)) || byName.get(variantText.toLowerCase()) || vs.find((x) => x.name.toLowerCase() === variantText.toLowerCase()) || null;
        // Stock codes under one sales variant carry their price on the sales variant.
        if (v?.sales_variant_id) v = vs.find((x) => x.id === v!.sales_variant_id) ?? v;
        const values: Partial<Record<ColKey, number>> = {};
        for (const c of COLUMNS) if ("num" in c && c.num && map[c.key] != null) {
          const n = num(cell(c.key));
          if (n != null) values[c.key] = n;
        }
        if (v && seen.has(v.id)) return;
        if (v) seen.add(v.id);
        const current = v ? (cur.find((p) => p.variant_id === v!.id) ?? null) : null;
        const price = values.ex_showroom_price;
        const kind: Line["kind"] = !v ? "unknown" : price == null ? "invalid" : !current ? "new" : price > current.ex_showroom_price ? "up" : price < current.ex_showroom_price ? "down" : "same";
        out.push({ line: headerRow + i + 2, suffix, variantText, variant: v, values, current, kind });
      });
      setLines(out);
      setDropped(cur.filter((p) => !seen.has(p.variant_id)).map((price) => ({ price, variant: vs.find((v) => v.id === price.variant_id) })));
      setShow(out.some((l) => l.kind === "up" || l.kind === "down" || l.kind === "new") ? "changed" : "all");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not compare");
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!lines) return;
    setError(null);
    setBusy(true);
    try {
      const rows = lines
        .filter((l) => l.variant && l.values.ex_showroom_price != null)
        .map((l) => ({ variant_id: l.variant!.id, list_type: list, state: STATE, ...l.values }));
      const res = await rpc<{ added: number; revised: number; unchanged: number; closed: number }>("publish_price_list", {
        p_effective_from: from,
        p_rows: rows,
        p_close: closeDropped ? dropped.map((d) => d.price.id) : [],
        p_source: file?.name ?? null,
      });
      setDone(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not publish");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setFile(null);
    setGrid(null);
    setLines(null);
    setDone(null);
    setDropped([]);
    setCloseDropped(false);
  }

  const count = (k: Line["kind"]) => lines?.filter((l) => l.kind === k).length ?? 0;
  const changed = count("up") + count("down") + count("new");
  const problems = count("unknown") + count("invalid");

  return (
    <div>
      <Steps step={step} labels={["Upload", "Review changes", "Published"]} />
      {error && <ErrorBox message={error} />}

      {step === 1 && (
        <Card title="TKM price list" note="A CSV or Excel file with one row per suffix. The suffix code is matched to the variant; the prices in force on the date below are the comparison.">
          <div className="grid gap-4 p-3 md:grid-cols-3">
            <Field label="List">
              <Segmented value={list} onChange={setList} options={LISTS} />
            </Field>
            <Field label="New prices apply from">
              <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="File">
              <input type="file" accept=".csv,.xlsx,.xls" className="text-sm" onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])} />
            </Field>
          </div>
          {grid && (
            <div className="border-t border-slate-100 p-3">
              <p className="mb-2 text-sm text-slate-600">
                {file?.name}: {Math.max(0, grid.length - headerRow - 1)} rows. Check which column is which:
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {COLUMNS.map((c) => (
                  <label key={c.key} className="text-xs text-slate-500">
                    {c.label}
                    {(c.key === "ex_showroom_price" || c.key === "suffix") && <span className="text-red-600"> *</span>}
                    <Select
                      className="mt-0.5 w-full"
                      value={map[c.key] != null ? String(map[c.key]) : ""}
                      onChange={(v) => setMap((m) => ({ ...m, [c.key]: v === "" ? undefined : Number(v) }))}
                      placeholder="Not in the file"
                      options={(grid[headerRow] ?? []).map((h, i) => ({ id: String(i), name: h || `Column ${i + 1}` }))}
                    />
                  </label>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  disabled={busy || map.ex_showroom_price == null || (map.suffix == null && map.variant == null) || !from}
                  onClick={() => void review()}
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                >
                  {busy ? "Comparing…" : "Compare with current prices →"}
                </button>
                {map.ex_showroom_price == null && <span className="text-xs text-amber-700">Choose the ex-showroom column.</span>}
              </div>
            </div>
          )}
        </Card>
      )}

      {step === 2 && lines && (
        <>
          <div className="mb-3 grid grid-cols-3 gap-2 md:grid-cols-6">
            <Tile label="Price up" value={count("up")} tone="text-red-700" />
            <Tile label="Price down" value={count("down")} tone="text-emerald-700" />
            <Tile label="New suffix" value={count("new")} tone="text-blue-700" />
            <Tile label="Unchanged" value={count("same")} />
            <Tile label="Not matched" value={problems} tone={problems ? "text-amber-700" : undefined} />
            <Tile label="Not in the file" value={dropped.length} tone={dropped.length ? "text-amber-700" : undefined} />
          </div>
          <Card
            title={`${LISTS.find((l) => l.id === list)?.name} list from ${fmtDate(from)}`}
            aside={<Segmented value={show} onChange={(v) => setShow(v as typeof show)} options={[{ id: "changed", name: `Changes (${changed})` }, { id: "problems", name: `Problems (${problems})` }, { id: "all", name: `All (${lines.length})` }]} />}
          >
            <DiffTable lines={lines.filter((l) => (show === "all" ? true : show === "problems" ? l.kind === "unknown" || l.kind === "invalid" : l.kind === "up" || l.kind === "down" || l.kind === "new"))} />
          </Card>
          {dropped.length > 0 && (
            <Card title={`In today's list but not in the file (${dropped.length})`} note="If the file is TKM's complete list, these suffixes are no longer sold at this price: close them the day before the new list.">
              <div className="px-3 py-2 text-sm">
                <p className="mb-2 text-slate-600">{dropped.map((d) => `${modelOf(d.variant)} ${d.variant?.name ?? ""}${d.variant?.tkm_suffix_code ? ` (${d.variant.tkm_suffix_code})` : ""}`).join(" · ")}</p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={closeDropped} onChange={(e) => setCloseDropped(e.target.checked)} /> Close their prices on {fmtDate(new Date(Date.parse(from) - 86_400_000).toISOString().slice(0, 10))}
                </label>
              </div>
            </Card>
          )}
          <div className="mt-4 flex items-center justify-between">
            <button type="button" className="text-sm text-slate-600 underline" onClick={() => setLines(null)}>
              ← Back to the file
            </button>
            <div className="flex items-center gap-3">
              {problems > 0 && <span className="text-xs text-amber-700">{problems} row(s) not matched will be left out.</span>}
              {canWrite ? (
                <button
                  type="button"
                  disabled={busy || (changed === 0 && !(closeDropped && dropped.length))}
                  onClick={() => window.confirm(`Publish ${changed} price change(s) from ${fmtDate(from)}${closeDropped && dropped.length ? ` and close ${dropped.length}` : ""}?`) && void publish()}
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                >
                  {busy ? "Publishing…" : `Publish ${changed} change${changed === 1 ? "" : "s"}`}
                </button>
              ) : (
                <span className="text-sm text-slate-500">Publishing needs Cars & Variants: edit.</span>
              )}
            </div>
          </div>
        </>
      )}

      {step === 3 && done && (
        <Card title="Published">
          <div className="space-y-2 p-3 text-sm">
            <p>
              From {fmtDate(from)}: <b>{done.revised}</b> price{done.revised === 1 ? "" : "s"} revised, <b>{done.added}</b> new, <b>{done.unchanged}</b> unchanged
              {done.closed ? (
                <>
                  , <b>{done.closed}</b> closed
                </>
              ) : null}
              . Each earlier price ends the day before; quotes made from now on use the new list.
            </p>
            <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={reset}>
              Upload another list
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}

function DiffTable({ lines }: { lines: Line[] }) {
  const models = [...new Set(lines.map((l) => (l.variant ? modelOf(l.variant) : "Not matched")))].sort();
  if (!lines.length) return <p className="px-3 py-6 text-center text-sm text-slate-500">Nothing here.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-slate-50 text-left text-xs text-slate-500">
        <tr>
          <th className="px-3 py-2 font-medium">Suffix</th>
          <th className="px-3 py-2 font-medium">Variant</th>
          <th className="px-3 py-2 text-right font-medium">Now</th>
          <th className="px-3 py-2 text-right font-medium">New</th>
          <th className="px-3 py-2 text-right font-medium">Change</th>
          <th className="px-3 py-2 font-medium" />
        </tr>
      </thead>
      <tbody>
        {models.map((m) => [
          <tr key={m} className="border-t border-slate-200 bg-slate-50/70">
            <td colSpan={6} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {m}
            </td>
          </tr>,
          ...lines
            .filter((l) => (l.variant ? modelOf(l.variant) : "Not matched") === m)
            .map((l) => {
              const now = l.current?.ex_showroom_price;
              const nw = l.values.ex_showroom_price;
              const d = now != null && nw != null ? nw - now : null;
              return (
                <tr key={l.line} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 font-mono text-xs">{l.suffix || "—"}</td>
                  <td className="px-3 py-1.5">{l.variant?.name ?? <span className="text-amber-800">{l.variantText || `Row ${l.line}`}: no variant with this suffix</span>}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{now != null ? inr(now) : "—"}</td>
                  <td className="px-3 py-1.5 text-right font-medium tabular-nums">{nw != null ? inr(nw) : "—"}</td>
                  <td className={`whitespace-nowrap px-3 py-1.5 text-right tabular-nums ${d && d > 0 ? "text-red-700" : d && d < 0 ? "text-emerald-700" : "text-slate-400"}`}>
                    {d ? `${signed(d)} (${pct(nw!, now!)})` : d === 0 ? "—" : ""}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Chip tone={KIND[l.kind].tone}>{KIND[l.kind].label}</Chip>
                  </td>
                </tr>
              );
            }),
        ])}
      </tbody>
    </table>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${tone ?? "text-slate-900"}`}>{value}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate-500">{label}</div>
      {children}
    </div>
  );
}

export function Steps({ step, labels }: { step: number; labels: string[] }) {
  return (
    <ol className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      {labels.map((l, i) => {
        const n = i + 1;
        return (
          <li key={l} className="flex items-center gap-2">
            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${n < step ? "bg-emerald-600 text-white" : n === step ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-500"}`}>
              {n < step ? "✓" : n}
            </span>
            <span className={n === step ? "font-medium text-slate-900" : "text-slate-500"}>{l}</span>
            {n < labels.length && <span className="mx-1 text-slate-300">—</span>}
          </li>
        );
      })}
    </ol>
  );
}


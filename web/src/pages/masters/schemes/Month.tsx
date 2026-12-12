import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { Card, Chip, ErrorBox, Loaded, Select, fmtDate, inputCls, inr, rpc } from "@/ui";
import { firstOfMonth, monthLabel, useMonthParam } from "@/pages/incentives/shared";
import { useCanWriteMaster, useVariants, variantLabel } from "../shared";
import { emptyLine, useCategories, useModels, type Line, type Scheme } from "./common";

// The month's scheme letter on one screen (docs/ui-briefs/16): every model's schemes and lines for the
// month, against last month, with a sample quote. Saved in one go: a scheme that starts this month is
// edited in place (its lines keep their conditions); the rest become a revision from the month's start.

type Draft = {
  key: string;
  source: Scheme | null; // the revision in force this month, when there is one
  model_id: string;
  name: string;
  scope: string; // suffix codes, comma separated; empty = every suffix
  lines: Line[];
  dirty: boolean;
};

const lastDay = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const prevMonth = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};
const scopeList = (s: string) => s.split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
const customer = (l: Line) => (l.is_customer_facing ? Number(l.tkm_share || 0) + Number(l.dealer_share || 0) : 0);
const sameScheme = (a: { model_id: string; name: string }, b: { model_id: string; name: string }) => a.model_id === b.model_id && a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
let seq = 0;
const nextKey = () => `n${++seq}`;

const SELECT = "id, name, model_id, suffix_scope_list, valid_from, valid_to, models(name), scheme_line_items(id, line_type, scheme_master_code, tkm_share, dealer_share, prev_my_tkm_share, prev_my_dealer_share, is_customer_facing, is_foc)";

export default function SchemeMonth() {
  const canWrite = useCanWriteMaster("schemes");
  const [month, setMonth] = useMonthParam();
  const from = firstOfMonth(month);
  const to = lastDay(month);
  const last = prevMonth(month);
  const models = useModels();
  const cats = useCategories();
  const variants = useVariants();
  const data = useQuery(async () => {
    const rows = must(await supabase.from("schemes").select(SELECT).lte("valid_from", to).gte("valid_to", firstOfMonth(last)).order("valid_from")) as unknown as Scheme[];
    return {
      now: rows.filter((s) => s.valid_from <= to && s.valid_to >= from),
      before: rows.filter((s) => s.valid_from < from),
    };
  }, [month]);
  const prices = useQuery(
    async () =>
      must(
        await supabase.from("price_list").select("variant_id, ex_showroom_price").eq("list_type", "private").lte("effective_from", from).or(`effective_to.is.null,effective_to.gte.${from}`),
      ) as { variant_id: string; ex_showroom_price: number }[],
    [from],
  );

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [stopped, setStopped] = useState<Scheme[]>([]);
  const [model, setModel] = useState("");
  const [variantId, setVariantId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  // Start from what is in force this month (the latest revision per model and scheme name).
  useEffect(() => {
    if (!data.data) return;
    const latest = new Map<string, Scheme>();
    for (const s of data.data.now) latest.set(`${s.model_id}|${s.name.toLowerCase()}`, s);
    setDrafts(
      [...latest.values()].map((s) => ({
        key: s.id,
        source: s,
        model_id: s.model_id,
        name: s.name,
        scope: (s.suffix_scope_list ?? []).join(", "),
        lines: s.scheme_line_items.map((l) => ({ ...l })),
        dirty: false,
      })),
    );
    setStopped([]);
  }, [data.data]);

  const lastOf = (d: { model_id: string; name: string }) => [...(data.data?.before ?? [])].reverse().find((s) => sameScheme(s, d)) ?? null;
  const modelName = (id: string) => models.data?.find((m) => m.id === id)?.name ?? "Model";
  const shown = drafts.filter((d) => !model || d.model_id === model);
  const byModel = [...new Set(shown.map((d) => d.model_id))].sort((a, b) => modelName(a).localeCompare(modelName(b)));
  const dirty = drafts.filter((d) => d.dirty);
  const missing = (data.data?.before ?? []).filter((s) => s.valid_to >= firstOfMonth(last) && !drafts.some((d) => sameScheme(d, s)) && !stopped.some((x) => x.id === s.id));
  const lastNames = [...new Map(missing.map((s) => [`${s.model_id}|${s.name.toLowerCase()}`, s])).values()];

  const patch = (key: string, f: (d: Draft) => Draft) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...f(d), dirty: true } : d)));
  const setLine = (key: string, i: number, p: Partial<Line>) => patch(key, (d) => ({ ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }));

  function copyLast() {
    setDrafts((ds) => [
      ...ds,
      ...lastNames.map((s) => ({
        key: nextKey(),
        source: null,
        model_id: s.model_id,
        name: s.name,
        scope: (s.suffix_scope_list ?? []).join(", "),
        lines: s.scheme_line_items.map(({ id: _id, ...l }) => ({ ...l, prev_my_tkm_share: l.prev_my_tkm_share, prev_my_dealer_share: l.prev_my_dealer_share })),
        dirty: true,
      })),
    ]);
  }
  function addScheme() {
    const m = model || models.data?.[0]?.id;
    if (!m) return;
    setDrafts((ds) => [...ds, { key: nextKey(), source: null, model_id: m, name: "", scope: "", lines: [emptyLine()], dirty: true }]);
  }
  function remove(d: Draft) {
    if (d.source && !window.confirm(`Stop "${d.name}" for ${modelName(d.model_id)} from ${fmtDate(from)}?`)) return;
    setDrafts((ds) => ds.filter((x) => x.key !== d.key));
    if (d.source) setStopped((s) => [...s, d.source!]);
  }

  async function save() {
    setError(null);
    setSaved(null);
    const bad = dirty.find((d) => !d.name.trim() || d.lines.some((l) => !l.line_type.trim()));
    if (bad) return setError(`${modelName(bad.model_id)}: every scheme needs a name and every line a description.`);
    setBusy(true);
    try {
      const body = (d: Draft) => ({
        name: d.name.trim(),
        suffix_scope_list: scopeList(d.scope).length ? scopeList(d.scope) : null,
        lines: d.lines.map((l) => ({ ...l, tkm_share: Number(l.tkm_share || 0), dealer_share: Number(l.dealer_share || 0) })),
      });
      // Revisions that start this month are corrected in place.
      const inPlace = dirty.filter((d) => d.source && d.source.valid_from >= from);
      for (const d of inPlace) await rpc("update_scheme_revision", { p: { id: d.source!.id, valid_from: d.source!.valid_from, valid_to: d.source!.valid_to, ...body(d) } }, { refresh: false });
      const fresh = dirty.filter((d) => !inPlace.includes(d));
      const n = await rpc<number>("save_scheme_month", {
        p_from: from,
        p_to: to,
        p_revisions: fresh.map((d) => ({ model_id: d.model_id, ...body(d), lines: body(d).lines.map(({ id: _id, ...l }) => l) })),
        p_stop: stopped.map((s) => s.id),
      });
      setSaved(`${inPlace.length + n} scheme${inPlace.length + n === 1 ? "" : "s"} saved${stopped.length ? `, ${stopped.length} stopped` : ""} for ${monthLabel(from)}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  const catOptions = (cats.data ?? []).map((c) => ({ id: c.code, name: c.name }));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} />
        <span className="text-sm text-slate-500">
          {fmtDate(from)} to {fmtDate(to)}
        </span>
        <Select className="w-48" value={model} onChange={setModel} placeholder="Every model" options={models.data ?? []} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canWrite && lastNames.length > 0 && (
            <button type="button" onClick={copyLast} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
              Copy {lastNames.length} from {monthLabel(firstOfMonth(last))}
            </button>
          )}
          {canWrite && (
            <button type="button" onClick={addScheme} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
              + Scheme
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              disabled={busy || (dirty.length === 0 && stopped.length === 0)}
              onClick={() => void save()}
              className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
            >
              {busy ? "Saving…" : dirty.length + stopped.length ? `Save ${dirty.length + stopped.length} change${dirty.length + stopped.length === 1 ? "" : "s"}` : "Saved"}
            </button>
          )}
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      {saved && <p className="mb-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{saved}</p>}

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Loaded q={data}>
          {() => (
            <div className="space-y-4">
              {byModel.length === 0 && (
                <Card>
                  <p className="px-3 py-8 text-center text-sm text-slate-500">
                    No schemes for {monthLabel(from)} yet.{lastNames.length ? " Copy last month's and change what the letter changes." : ""}
                  </p>
                </Card>
              )}
              {byModel.map((m) => (
                <Card key={m} title={modelName(m)} note={`${shown.filter((d) => d.model_id === m).length} scheme(s)`}>
                  <div className="divide-y divide-slate-100">
                    {shown
                      .filter((d) => d.model_id === m)
                      .map((d) => (
                        <SchemeBlock
                          key={d.key}
                          d={d}
                          prev={lastOf(d)}
                          from={from}
                          canWrite={canWrite}
                          catOptions={catOptions}
                          onName={(name) => patch(d.key, (x) => ({ ...x, name }))}
                          onScope={(scope) => patch(d.key, (x) => ({ ...x, scope }))}
                          onLine={(i, p) => setLine(d.key, i, p)}
                          onAddLine={() => patch(d.key, (x) => ({ ...x, lines: [...x.lines, emptyLine()] }))}
                          onRemoveLine={(i) => patch(d.key, (x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}
                          onRemove={() => remove(d)}
                        />
                      ))}
                  </div>
                </Card>
              ))}
              {stopped.length > 0 && (
                <p className="text-sm text-amber-800">
                  Stopping from {fmtDate(from)}: {stopped.map((s) => `${modelName(s.model_id)} · ${s.name}`).join(", ")}.{" "}
                  <button type="button" className="underline" onClick={() => { setDrafts((ds) => [...ds, ...stopped.map((s) => ({ key: s.id, source: s, model_id: s.model_id, name: s.name, scope: (s.suffix_scope_list ?? []).join(", "), lines: s.scheme_line_items, dirty: false }))]); setStopped([]); }}>
                    Undo
                  </button>
                </p>
              )}
            </div>
          )}
        </Loaded>
        <SampleQuote
          variants={variants.data ?? []}
          variantId={variantId}
          onVariant={setVariantId}
          drafts={drafts}
          price={prices.data?.find((p) => p.variant_id === variantId)?.ex_showroom_price ?? null}
          catName={(c) => cats.data?.find((x) => x.code === c)?.name ?? "Other"}
          month={monthLabel(from)}
        />
      </div>
    </div>
  );
}

function SchemeBlock({
  d,
  prev,
  from,
  canWrite,
  catOptions,
  onName,
  onScope,
  onLine,
  onAddLine,
  onRemoveLine,
  onRemove,
}: {
  d: Draft;
  prev: Scheme | null;
  from: string;
  canWrite: boolean;
  catOptions: { id: string; name: string }[];
  onName: (v: string) => void;
  onScope: (v: string) => void;
  onLine: (i: number, p: Partial<Line>) => void;
  onAddLine: () => void;
  onRemoveLine: (i: number) => void;
  onRemove: () => void;
}) {
  const total = d.lines.reduce((s, l) => s + customer(l), 0);
  const lastTotal = prev ? prev.scheme_line_items.reduce((s, l) => s + customer(l), 0) : null;
  const cell = "w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-sm hover:border-slate-300 focus:border-slate-400 focus:bg-white focus:outline-none disabled:hover:border-transparent";
  return (
    <div className="p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input className={`${cell} max-w-xs font-medium`} value={d.name} disabled={!canWrite} placeholder="Scheme name" onChange={(e) => onName(e.target.value)} aria-label="Scheme name" />
        <label className="flex items-center gap-1 text-xs text-slate-500">
          Suffixes
          <input className={`${cell} w-56 font-mono text-xs`} value={d.scope} disabled={!canWrite} placeholder="All suffixes" onChange={(e) => onScope(e.target.value)} />
        </label>
        {d.dirty && <Chip tone="amber">Changed</Chip>}
        {!d.source && <Chip tone="blue">New this month</Chip>}
        {d.source && d.source.valid_from < from && !d.dirty && <span className="text-xs text-slate-400">Running since {fmtDate(d.source.valid_from)}</span>}
        <span className="ml-auto text-sm">
          Customer offer <b className="tabular-nums">{inr(total)}</b>
          {lastTotal != null && lastTotal !== total && <span className={`ml-1 text-xs ${total > lastTotal ? "text-emerald-700" : "text-red-700"}`}>({total > lastTotal ? "+" : "−"}{inr(Math.abs(total - lastTotal))} vs last month)</span>}
        </span>
        {canWrite && (
          <button type="button" onClick={onRemove} className="text-xs text-red-700 hover:underline">
            {d.source ? "Stop" : "Remove"}
          </button>
        )}
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="min-w-44 px-1.5 py-1 font-medium">Line</th>
            <th className="px-1.5 py-1 font-medium">Category</th>
            <th className="px-1.5 py-1 text-right font-medium">TKM</th>
            <th className="px-1.5 py-1 text-right font-medium">Dealer</th>
            <th className="px-1.5 py-1 text-right font-medium">Customer</th>
            <th className="px-1.5 py-1 text-right font-medium">Last month</th>
            <th className="px-1.5 py-1 text-center font-medium" title="Free of cost item">FOC</th>
            <th className="px-1.5 py-1 text-center font-medium" title="Shown to the customer on the quote">On quote</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => {
            const was = prev?.scheme_line_items.find((x) => x.line_type.trim().toLowerCase() === l.line_type.trim().toLowerCase());
            const c = customer(l);
            const wc = was ? customer(was) : null;
            return (
              <tr key={l.id ?? `n${i}`} className="border-t border-slate-100">
                <td className="min-w-44 px-0.5">
                  <input className={cell} value={l.line_type} disabled={!canWrite} placeholder="e.g. Consumer offer" onChange={(e) => onLine(i, { line_type: e.target.value })} />
                </td>
                <td className="w-40 px-0.5">
                  <Select className="w-full text-xs" value={l.scheme_master_code ?? ""} onChange={(v) => onLine(i, { scheme_master_code: v || null })} placeholder="—" options={catOptions} />
                </td>
                <td className="w-28 px-0.5">
                  <input className={`${cell} text-right tabular-nums`} inputMode="numeric" value={l.tkm_share || ""} disabled={!canWrite} placeholder="0" onChange={(e) => onLine(i, { tkm_share: Number(e.target.value.replace(/[^\d.]/g, "")) })} />
                </td>
                <td className="w-28 px-0.5">
                  <input className={`${cell} text-right tabular-nums`} inputMode="numeric" value={l.dealer_share || ""} disabled={!canWrite} placeholder="0" onChange={(e) => onLine(i, { dealer_share: Number(e.target.value.replace(/[^\d.]/g, "")) })} />
                </td>
                <td className="w-28 px-1.5 text-right font-medium tabular-nums">{l.is_customer_facing ? inr(c) : <span className="text-slate-400">Not shown</span>}</td>
                <td className={`w-32 whitespace-nowrap px-1.5 text-right text-xs tabular-nums ${wc == null ? "text-blue-700" : wc === c ? "text-slate-400" : c > wc ? "text-emerald-700" : "text-red-700"}`}>
                  {wc == null ? (prev ? "New line" : "") : wc === c ? inr(wc) : `${inr(wc)} (${c > wc ? "+" : "−"}${inr(Math.abs(c - wc))})`}
                </td>
                <td className="w-14 text-center">
                  <input type="checkbox" checked={l.is_foc} disabled={!canWrite} onChange={(e) => onLine(i, { is_foc: e.target.checked })} aria-label="Free of cost" />
                </td>
                <td className="w-16 text-center">
                  <input type="checkbox" checked={l.is_customer_facing} disabled={!canWrite} onChange={(e) => onLine(i, { is_customer_facing: e.target.checked })} aria-label="On quote" />
                </td>
                <td className="w-8 text-right">
                  {canWrite && (
                    <button type="button" onClick={() => onRemoveLine(i)} className="px-1 text-slate-400 hover:text-red-700" aria-label="Remove line">
                      ×
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {prev && (
            (() => {
              const gone = prev.scheme_line_items.filter((x) => !d.lines.some((l) => l.line_type.trim().toLowerCase() === x.line_type.trim().toLowerCase()));
              return gone.length ? (
                <tr>
                  <td colSpan={9} className="px-1.5 pt-1 text-xs text-slate-500">
                    Last month also had: {gone.map((g) => `${g.line_type} (${inr(customer(g))})`).join(", ")}
                  </td>
                </tr>
              ) : null;
            })()
          )}
        </tbody>
      </table>
      {canWrite && (
        <button type="button" onClick={onAddLine} className="mt-1 text-xs text-slate-600 hover:underline">
          + Line
        </button>
      )}
    </div>
  );
}

function SampleQuote({
  variants,
  variantId,
  onVariant,
  drafts,
  price,
  catName,
  month,
}: {
  variants: { id: string; name: string; model_id: string; tkm_suffix_code: string | null; models: { name: string } | null }[];
  variantId: string;
  onVariant: (v: string) => void;
  drafts: Draft[];
  price: number | null;
  catName: (code: string) => string;
  month: string;
}) {
  const v = variants.find((x) => x.id === variantId);
  const applies = useMemo(
    () =>
      v
        ? drafts.filter((d) => {
            if (d.model_id !== v.model_id) return false;
            const sc = scopeList(d.scope);
            return sc.length === 0 || (!!v.tkm_suffix_code && sc.includes(v.tkm_suffix_code.toUpperCase()));
          })
        : [],
    [v, drafts],
  );
  const byCat = new Map<string, number>();
  for (const d of applies) for (const l of d.lines) if (l.is_customer_facing) byCat.set(l.scheme_master_code ?? "", (byCat.get(l.scheme_master_code ?? "") ?? 0) + customer(l));
  // Exchange and scrappage never go together: the customer gets the larger.
  const exch = byCat.get("exchange") ?? 0;
  const scrap = byCat.get("scrappage") ?? 0;
  const best = [...byCat.entries()].reduce((s, [c, a]) => s + (c === "exchange" || c === "scrappage" ? 0 : a), 0) + Math.max(exch, scrap);
  return (
    <Card title="Sample quote" note={`What a customer is offered in ${month}, as entered (saved or not).`}>
      <div className="space-y-3 p-3 text-sm">
        <Select className="w-full" value={variantId} onChange={onVariant} placeholder="Pick a variant" options={variants.map((x) => ({ id: x.id, name: variantLabel(x) }))} />
        {v && (
          <>
            <div className="flex justify-between">
              <span className="text-slate-500">Ex-showroom</span>
              <span className="tabular-nums">{price != null ? inr(price) : "No price on the 1st"}</span>
            </div>
            {applies.length === 0 ? (
              <p className="text-slate-500">No scheme covers this suffix.</p>
            ) : (
              <>
                <ul className="space-y-1">
                  {[...byCat.entries()].map(([c, a]) => (
                    <li key={c} className="flex justify-between">
                      <span>{c ? catName(c) : "Other"}</span>
                      <span className="tabular-nums text-emerald-700">− {inr(a)}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-between border-t border-slate-200 pt-2 font-medium">
                  <span>Best offer</span>
                  <span className="tabular-nums">{inr(best)}</span>
                </div>
                {exch > 0 && scrap > 0 && <p className="text-xs text-slate-500">Exchange and scrappage never go together; the larger is counted.</p>}
                {price != null && (
                  <div className="flex justify-between text-slate-600">
                    <span>Ex-showroom after offers</span>
                    <span className="tabular-nums">{inr(price - best)}</span>
                  </div>
                )}
                <p className="text-xs text-slate-500">From: {applies.map((d) => d.name || "Unnamed").join(", ")}</p>
              </>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

import { useState } from "react";
import { parseCsv } from "@/lib/csv";
import { readXls } from "@/lib/xls";
import { detectCtdmsReport, type CtdmsReport } from "@/lib/ctdms-import";
import { readStockPdf, type StockStatement } from "@/lib/stock-pdf";
import { normalizeMobile } from "@/pages/leads/lookup";
import { rpc, todayIst } from "@/ui";
import { branch, type CtdmsRights } from "./shared";

// One drop zone for all four CTDMS files: the Enquiry Survey Report (.xls), a branch's PO Order Listing
// (.xls) and the Transit / Physical Stock Statements (PDF). The file is read here, in the browser; it is
// previewed (what it is, how many rows, anything odd) before anything is written; then the database
// matches it and the result says what landed in which queue.
type Outlet = { id: string; name: string; city: string | null; ctdms_dealer_code: string | null };
type Parsed = { kind: "crm"; report: CtdmsReport } | { kind: "stock"; report: StockStatement };
export type Result = { kind: "enquiry_report" | "order_listing" | "transit" | "physical"; summary: Record<string, unknown>; fileName: string };

const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const MAX = 25 * 1024 * 1024;
const fmt = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "?");

export function UploadBox({ rights, outlets, onDone }: { rights: CtdmsRights; outlets: Outlet[]; onDone: (r: Result) => void }) {
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [outletId, setOutletId] = useState("");
  const [busy, setBusy] = useState<"read" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  async function read(file: File) {
    setParsed(null);
    setError(null);
    setFileName(file.name);
    if (file.size > MAX) return setError("This file is too large for a CTDMS export.");
    setBusy("read");
    try {
      const name = file.name.toLowerCase();
      if (name.endsWith(".pdf")) {
        if (!rights.stock) throw new Error("Stock statements are uploaded by the stock back office.");
        const report = await readStockPdf(await file.arrayBuffer());
        const byCode = outlets.find((o) => o.ctdms_dealer_code && o.ctdms_dealer_code === report.dealerCode);
        const byName = outlets.find((o) => {
          const n = report.dealerName?.toUpperCase() ?? "";
          return (o.city && n.includes(o.city.toUpperCase())) || n.includes(o.name.toUpperCase());
        });
        setOutletId((byCode ?? byName)?.id ?? "");
        setParsed({ kind: "stock", report });
      } else {
        if (!rights.sync) throw new Error("Enquiry reports and order listings are uploaded by the CRM back office.");
        const grid = name.endsWith(".csv") ? parseCsv(await file.text()) : readXls(await file.arrayBuffer());
        setParsed({ kind: "crm", report: detectCtdmsReport(grid) });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read this file.");
    } finally {
      setBusy(null);
    }
  }

  async function run() {
    if (!parsed) return;
    setBusy("import");
    setError(null);
    try {
      let summary: Record<string, unknown>;
      let kind: Result["kind"];
      if (parsed.kind === "crm" && parsed.report.kind === "enquiry_report") {
        kind = "enquiry_report";
        summary = await rpc("import_ctdms_enquiry_report", { p_file_name: fileName, p_from: parsed.report.from, p_to: parsed.report.to, p_rows: parsed.report.rows });
      } else if (parsed.kind === "crm" && parsed.report.kind === "order_listing") {
        kind = "order_listing";
        summary = await rpc("import_ctdms_order_listing", { p_file_name: fileName, p_dealer_code: parsed.report.dealerCode, p_rows: parsed.report.rows });
      } else if (parsed.kind === "stock") {
        kind = parsed.report.source;
        summary = await rpc("import_stock_statement", { p_outlet_id: outletId, p_source: parsed.report.source, p_report_date: parsed.report.reportDate, p_file_name: fileName, p_rows: parsed.report.rows });
      } else return;
      setParsed(null);
      onDone({ kind, summary: summary ?? {}, fileName });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const accepts = [rights.sync && ".xls,.csv", rights.stock && ".pdf,application/pdf"].filter(Boolean).join(",");
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      {!parsed ? (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files[0];
            if (f) void read(f);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed px-4 py-6 text-center ${drag ? "border-sky-400 bg-sky-50" : "border-slate-300 hover:border-slate-400"}`}
        >
          <input
            type="file"
            accept={accepts}
            className="sr-only"
            disabled={!!busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void read(f);
            }}
          />
          <span className="text-sm font-medium text-slate-800">{busy === "read" ? `Reading ${fileName}…` : "Drop a CTDMS file here, or click to choose"}</span>
          <span className="mt-1 text-xs text-slate-500">
            {[rights.sync && "Enquiry Survey Report or PO Order Listing (.xls as exported)", rights.stock && "Stock Statement, Transit or Physical (PDF)"].filter(Boolean).join(" · ")}
          </span>
        </label>
      ) : (
        <Preview parsed={parsed} fileName={fileName} outlets={outlets} outletId={outletId} setOutletId={setOutletId} busy={busy === "import"} onImport={() => void run()} onCancel={() => setParsed(null)} />
      )}
      {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

function Fact({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "warn" | "ok" }) {
  return (
    <div className={`rounded-md border px-3 py-2 ${tone === "warn" ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
      <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function Preview({
  parsed,
  fileName,
  outlets,
  outletId,
  setOutletId,
  busy,
  onImport,
  onCancel,
}: {
  parsed: Parsed;
  fileName: string;
  outlets: Outlet[];
  outletId: string;
  setOutletId: (v: string) => void;
  busy: boolean;
  onImport: () => void;
  onCancel: () => void;
}) {
  const today = todayIst();
  const warnings: string[] = [];
  let title = "";
  let facts: { label: string; value: React.ReactNode; tone?: "warn" | "ok" }[] = [];
  let note = "";

  if (parsed.kind === "crm" && parsed.report.kind === "enquiry_report") {
    const r = parsed.report;
    const badMobile = r.rows.filter((x) => !normalizeMobile(x.mobile ?? "")).length;
    const statuses = countBy(r.rows.map((x) => x.status ?? "—"));
    title = "Enquiry Survey Report";
    facts = [
      { label: "Period", value: `${fmt(r.from)} – ${fmt(r.to)}`, tone: r.to && r.to < today ? "warn" : undefined },
      { label: "Branches", value: r.dealerCodes.join(", ") || "none" },
      { label: "Enquiries", value: r.rows.length },
      { label: "Bad mobile numbers", value: badMobile, tone: badMobile ? "warn" : undefined },
      { label: "Status", value: Object.entries(statuses).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(" · ") },
      { label: "Test drives", value: r.rows.filter((x) => x.test_drive === "YES").length },
    ];
    if (r.to && r.to < today) warnings.push(`The report ends on ${fmt(r.to)}, not today. Enquiries entered since then will show as "not in CTDMS".`);
    if (badMobile) warnings.push(`${pl(badMobile, "enquiry has", "enquiries have")} no valid mobile number and cannot be matched; fix them in CTDMS.`);
    note = "Matched on mobile number to our open enquiries. Ours that CTDMS lacks go to “Type into CTDMS”; CTDMS's that we lack go to “Fix in our CRM”.";
  } else if (parsed.kind === "crm" && parsed.report.kind === "order_listing") {
    const r = parsed.report;
    const statuses = countBy(r.rows.map((x) => x.order_status ?? "—"));
    const open = r.rows.filter((x) => /^(booked|accepted)$/i.test(x.order_status ?? "")).length;
    const outlet = outlets.find((o) => o.ctdms_dealer_code === r.dealerCode);
    title = "PO Order Listing";
    facts = [
      { label: "Branch", value: outlet ? `${branch(outlet.name)} (${r.dealerCode})` : `${r.dealerCode} — not one of our branches`, tone: outlet ? undefined : "warn" },
      { label: "Orders", value: r.rows.length },
      { label: "Booked / Accepted", value: open },
      { label: "Status", value: Object.entries(statuses).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(" · ") },
      { label: "With a car (VIN)", value: r.rows.filter((x) => x.vin).length },
    ];
    const openOnly = r.statusFilter?.replace(/\s/g, "").toLowerCase() === "booked,accepted";
    if (!openOnly)
      warnings.push("This export is not filtered to Booked + Accepted. Only those are added as open bookings, and open orders missing from the file are marked closed: check it is the branch's complete open list.");
    note = "Only Booked / Accepted orders become open bookings. Ours without a CTDMS order go to “Type into CTDMS”.";
  } else if (parsed.kind === "stock") {
    const r = parsed.report;
    const blocked = r.rows.filter((x) => x.block_status && x.block_status !== "Free").length;
    title = r.source === "transit" ? "Stock Statement — Transit" : "Stock Statement — Physical";
    facts = [
      { label: "Printed", value: fmt(r.reportDate), tone: r.reportDate && r.reportDate < today ? "warn" : undefined },
      { label: "Dealer", value: `${r.dealerName ?? "not printed"}${r.dealerCode ? ` (${r.dealerCode})` : ""}` },
      { label: "Cars", value: r.totalVehicles !== null && r.totalVehicles !== r.rows.length ? `${r.rows.length} (report says ${r.totalVehicles})` : r.rows.length, tone: r.totalVehicles !== null && r.totalVehicles !== r.rows.length ? "warn" : undefined },
      { label: "Blocked / allotted in CTDMS", value: blocked },
    ];
    warnings.push(...r.warnings);
    if (r.reportDate && r.reportDate < today) warnings.push(`This statement was printed on ${fmt(r.reportDate)}, not today.`);
    note = "Cars are matched on VIN. Cars no longer listed are flagged; CTDMS blocks that disagree with our allotments go to “Fix in our CRM”.";
  }

  const ready = parsed.kind !== "stock" || !!outletId;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-slate-900">
          {title} <span className="text-xs font-normal text-slate-500">{fileName}</span>
        </p>
        <button type="button" onClick={onCancel} className="text-xs text-slate-500 underline">
          Choose another file
        </button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {facts.map((f) => (
          <Fact key={f.label} {...f} />
        ))}
      </div>
      {warnings.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 rounded-md border border-amber-200 bg-amber-50 py-2 pl-8 pr-3 text-xs text-amber-900">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-slate-500">{note}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {parsed.kind === "stock" && (
          <select value={outletId} onChange={(e) => setOutletId(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">Which branch?</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {branch(o.name)}
                {o.ctdms_dealer_code ? ` (${o.ctdms_dealer_code})` : ""}
              </option>
            ))}
          </select>
        )}
        <button type="button" disabled={!ready || busy} onClick={onImport} className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40">
          {busy ? "Importing…" : "Import"}
        </button>
      </div>
    </div>
  );
}

function countBy(xs: string[]) {
  const m: Record<string, number> = {};
  for (const x of xs) m[x] = (m[x] ?? 0) + 1;
  return m;
}

// What an import did, in words, with where to go next.
export function ResultSummary({ r, onGo }: { r: Result; onGo: (tab: "type" | "fix" | "history") => void }) {
  const s = r.summary;
  const n = (k: string) => Number(s[k] ?? 0);
  const list = (k: string) => (Array.isArray(s[k]) ? (s[k] as string[]) : []);
  const link = (tab: "type" | "fix", text: string) => (
    <button type="button" onClick={() => onGo(tab)} className="font-medium underline">
      {text}
    </button>
  );
  let lines: React.ReactNode[] = [];
  if (r.kind === "enquiry_report")
    lines = [
      `${n("rows")} enquiries read, ${n("matched")} matched to ours${n("reverified") ? ` (${n("reverified")} fixed since last time)` : ""}.`,
      n("missing_in_crm") ? <>{pl(n("missing_in_crm"), "is", "are")} in CTDMS but not in our CRM: {link("fix", "create them")}.</> : null,
      n("mismatch") ? <>{pl(n("mismatch"), "we marked as entered is", "we marked as entered are")} not in CTDMS: {link("type", "check and re-enter")}.</> : null,
      list("new_sales_officers").length ? `New Sales Officers added: ${list("new_sales_officers").join(", ")}.` : null,
      list("unknown_sales_officers").length ? `Sales Officers not set up in our CRM yet: ${list("unknown_sales_officers").join(", ")}.` : null,
    ];
  else if (r.kind === "order_listing")
    lines = [
      `${n("rows")} orders: ${n("inserted")} new, ${n("updated")} updated, ${n("verified")} of our bookings verified.`,
      n("mismatch") ? <>{pl(n("mismatch"), "of our bookings is", "of our bookings are")} not in CTDMS: {link("type", "enter them")}.</> : null,
      list("closed_in_ctdms").length ? `No longer open in CTDMS (invoiced or cancelled): ${list("closed_in_ctdms").join(", ")}.` : null,
    ];
  else
    lines = [
      `${n("rows")} cars: ${n("inserted")} new, ${n("updated")} updated, ${n("moved_to_physical")} arrived from transit, ${n("missing_from_report")} no longer listed${n("back_in_report") ? `, ${n("back_in_report")} back` : ""}.`,
      n("ctdms_allotments_to_confirm") ? `${pl(n("ctdms_allotments_to_confirm"), "car is", "cars are")} blocked in CTDMS for our open orders: confirm them under Stock → Match.` : null,
      list("unmapped_variants").length ? <>Suffix codes not in our master data: {list("unmapped_variants").join(", ")} — {link("fix", "see Fix in our CRM")}.</> : null,
      list("unmapped_colors").length ? <>Colours to map: {list("unmapped_colors").join(", ")} — {link("fix", "map them")}.</> : null,
    ];
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
      <p className="font-semibold">Imported {r.fileName}</p>
      <ul className="mt-1 space-y-0.5">
        {lines.filter(Boolean).map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

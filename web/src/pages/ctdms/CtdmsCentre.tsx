import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { todayIst } from "@/ui";
import { FixQueue, fixCount, useFixQueue } from "./FixQueue";
import { History, type CrmBatch, type StockBatch } from "./History";
import { TypeQueue, typeCount, useTypeQueue } from "./TypeQueue";
import { ResultSummary, UploadBox, type Result } from "./Upload";
import { branch, istDay, useCtdmsRights, when } from "./shared";

// The CTDMS centre (docs/ui-briefs/04-ctdms-sync.md): the back office's daily loop with Toyota's
// CTDMS in one place. Today's four uploads at the top, one drop zone for them, then what has to be
// typed into CTDMS, what has to be fixed here, and past uploads.

type Outlet = { id: string; name: string; city: string | null; ctdms_dealer_code: string | null };
type TabId = "type" | "fix" | "history";

export default function CtdmsCentre() {
  const rights = useCtdmsRights();
  const [params, setParams] = useSearchParams();
  const tab: TabId = (["type", "fix", "history"] as const).find((t) => t === params.get("tab")) ?? "type";
  const go = (t: TabId) => setParams({ tab: t }, { replace: true });
  const [result, setResult] = useState<Result | null>(null);

  const canUpload = rights.sync || rights.stock;
  const base = useQuery(async () => {
    const [outlets, crm, stock] = await Promise.all([
      supabase.from("outlets").select("id, name, city, ctdms_dealer_code").eq("is_active", true).order("sort_order").order("name").then(must),
      rights.sync
        ? supabase
            .from("crm_import_batches")
            .select("id, kind, file_name, dealer_codes, report_from, report_to, row_count, summary, created_at, employees(name)")
            .order("created_at", { ascending: false })
            .limit(60)
            .then(must)
        : Promise.resolve([]),
      rights.stock || rights.blocks
        ? supabase
            .from("stock_import_batches")
            .select("id, outlet_id, source, report_date, file_name, summary, created_at, outlets(name), employees(name)")
            .order("created_at", { ascending: false })
            .limit(60)
            .then(must)
        : Promise.resolve([]),
    ]);
    return { outlets: (outlets ?? []) as Outlet[], crm: (crm ?? []) as unknown as CrmBatch[], stock: (stock ?? []) as unknown as StockBatch[] };
  }, [rights.sync, rights.stock, rights.blocks]);
  const type = useTypeQueue(rights);
  const fix = useFixQueue(rights);

  if (!rights.sync && !rights.stock && !rights.blocks && !rights.walkins) {
    return <p className="py-10 text-center text-sm text-slate-500">The CTDMS centre is for the back office (Head Customer Relations and above).</p>;
  }

  const TABS: { id: TabId; label: string; count?: number; loading?: boolean }[] = [
    { id: "type", label: "Type into CTDMS", count: typeCount(type.data), loading: type.loading && !type.data },
    { id: "fix", label: "Fix in our CRM", count: fixCount(fix.data), loading: fix.loading && !fix.data },
    { id: "history", label: "Upload history" },
  ];
  const err = base.error ?? type.error ?? fix.error;

  return (
    <div>
      <div className="mb-4">
        <h1 className="text-lg font-semibold text-slate-900">CTDMS centre</h1>
        <p className="text-sm text-slate-500">Upload today&apos;s CTDMS exports, then clear both lists. Toyota&apos;s CRM and ours should agree by evening.</p>
      </div>

      {base.data && (rights.sync || rights.stock) && <Checklist rights={rights} outlets={base.data.outlets} crm={base.data.crm} stock={base.data.stock} />}

      {canUpload && base.data && (
        <div className="mb-5 space-y-3">
          <UploadBox
            rights={rights}
            outlets={base.data.outlets}
            onDone={(r) => {
              setResult(r);
            }}
          />
          {result && <ResultSummary r={result} onGo={go} />}
        </div>
      )}

      {err && <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}

      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => go(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.id ? "border-slate-900 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
          >
            {t.label}
            {t.count != null && !t.loading && (
              <span className={`ml-1.5 rounded-full px-1.5 text-xs ${t.count ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"}`}>{t.count || "✓"}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "type" && (type.data ? <TypeQueue data={type.data} rights={rights} /> : <Loading />)}
      {tab === "fix" && (fix.data ? <FixQueue data={fix.data} rights={rights} /> : <Loading />)}
      {tab === "history" && (base.data ? <History crm={base.data.crm} stock={base.data.stock} /> : <Loading />)}
    </div>
  );
}

function Loading() {
  return <p className="py-10 text-center text-sm text-slate-400">Loading…</p>;
}

// Today's four uploads, each with when, who and what it found.
function Checklist({ rights, outlets, crm, stock }: { rights: ReturnType<typeof useCtdmsRights>; outlets: Outlet[]; crm: CrmBatch[]; stock: StockBatch[] }) {
  const today = todayIst();
  const coded = outlets.filter((o) => o.ctdms_dealer_code);
  const isToday = (iso: string) => istDay(iso) === today;
  const n = (s: Record<string, unknown>, k: string) => Number(s?.[k] ?? 0);

  const cards: React.ReactNode[] = [];
  if (rights.sync) {
    const enq = crm.find((b) => b.kind === "enquiry_report" && isToday(b.created_at));
    const last = enq ?? crm.find((b) => b.kind === "enquiry_report");
    cards.push(
      <Item
        key="enq"
        title="Enquiry report"
        done={!!enq}
        line={last ? `${enq ? "" : "Last: "}${when(last.created_at)} · ${last.employees?.name ?? "?"}` : "Never uploaded"}
        detail={enq ? `${n(enq.summary, "rows")} read · ${n(enq.summary, "matched")} matched · ${n(enq.summary, "missing_in_crm")} missing here · ${n(enq.summary, "mismatch")} not in CTDMS` : "All branches, period ending today."}
      />,
    );
    const orders = crm.filter((b) => b.kind === "order_listing" && isToday(b.created_at));
    const doneCodes = new Set(orders.flatMap((b) => b.dealer_codes));
    const left = coded.filter((o) => !doneCodes.has(o.ctdms_dealer_code!));
    const lastOrder = orders[0];
    cards.push(
      <Item
        key="ord"
        title="Order listing"
        done={coded.length > 0 && left.length === 0}
        partial={doneCodes.size > 0}
        line={lastOrder ? `${doneCodes.size} of ${coded.length} branches · last ${when(lastOrder.created_at)} · ${lastOrder.employees?.name ?? "?"}` : `0 of ${coded.length} branches`}
        detail={
          left.length
            ? `Still to upload: ${left.map((o) => branch(o.name)).join(", ")}`
            : `${orders.reduce((a, b) => a + n(b.summary, "rows"), 0)} orders · ${orders.reduce((a, b) => a + n(b.summary, "verified"), 0)} verified · ${orders.reduce((a, b) => a + n(b.summary, "mismatch"), 0)} not in CTDMS`
        }
      />,
    );
  }
  if (rights.stock) {
    for (const source of ["transit", "physical"] as const) {
      const todays = stock.filter((b) => b.source === source && isToday(b.created_at));
      const done = new Set(todays.map((b) => b.outlet_id));
      const left = coded.filter((o) => !done.has(o.id));
      const lastS = todays[0];
      cards.push(
        <Item
          key={source}
          title={source === "transit" ? "Stock statement — transit" : "Stock statement — physical"}
          done={coded.length > 0 && left.length === 0}
          partial={done.size > 0}
          line={lastS ? `${done.size} of ${coded.length} branches · last ${when(lastS.created_at)} · ${lastS.employees?.name ?? "?"}` : `0 of ${coded.length} branches`}
          detail={
            left.length
              ? `Still to upload: ${left.map((o) => branch(o.name)).join(", ")}`
              : `${todays.reduce((a, b) => a + n(b.summary, "rows"), 0)} cars · ${todays.reduce((a, b) => a + n(b.summary, "missing_from_report"), 0)} no longer listed`
          }
        />,
      );
    }
  }
  return <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{cards}</div>;
}

function Item({ title, done, partial, line, detail }: { title: string; done: boolean; partial?: boolean; line: string; detail: string }) {
  const tone = done ? "border-emerald-300 bg-emerald-50" : partial ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white";
  return (
    <div className={`rounded-lg border px-3 py-2.5 ${tone}`}>
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <span
          aria-hidden
          className={`flex h-4 w-4 items-center justify-center rounded border text-[11px] ${done ? "border-emerald-600 bg-emerald-600 text-white" : partial ? "border-amber-500 text-amber-600" : "border-slate-400"}`}
        >
          {done ? "✓" : partial ? "–" : ""}
        </span>
        {title}
        <span className="sr-only">{done ? "done today" : "not done today"}</span>
      </p>
      <p className="mt-1 text-xs text-slate-600">{line}</p>
      <p className="mt-0.5 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

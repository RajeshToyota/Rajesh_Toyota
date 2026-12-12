import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { Card, Chip, EmptyRow, Loaded, PageHeader, Stat, Table, Tabs, Td, fmtDate, inputCls, inr, rpcRows, todayIst } from "@/ui";
import { lakh } from "./shared";

// Used Car Stock (docs/ui-briefs/12): every car bought in, from papers and refurbishment to the sale.
// A row opens the car page.

type Car = {
  id: string;
  evaluation_id: string;
  outlet: string;
  reg_no: string;
  car: string;
  mfg_year: number | null;
  odometer_km: number | null;
  status: string;
  procurement_price: number;
  refurbishment_cost: number;
  refurb_estimate: number | null;
  listed_price: number | null;
  sold_price: number | null;
  margin: number | null;
  procured_on: string;
  sold_on: string | null;
  days_in_stock: number;
  buyer_name: string | null;
  sale_type: string | null;
  utrust: boolean;
  from_customer: string;
  is_accidental: boolean | null;
  docs_done: number;
};
type Summary = { outlet: string; requested: number; evaluated: number; procured: number; conversion_pct: number | null; avg_gap_pct: number | null; sold: number; sales_value: number | null; margin: number | null; in_stock: number; stock_value: number | null };

export const STOCK_STATUS: Record<string, { label: string; tone: "amber" | "blue" | "emerald" | "slate" | "red" }> = {
  in_stock: { label: "Bought in", tone: "amber" },
  refurbishing: { label: "Refurbishing", tone: "amber" },
  listed: { label: "Listed", tone: "blue" },
  sold: { label: "Sold", tone: "emerald" },
  returned: { label: "Returned", tone: "slate" },
};

export function Papers({ done }: { done: number }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={`${done} of 9 papers`}>
      <span className="flex gap-px">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className={`h-3 w-1.5 rounded-sm ${i < done ? "bg-emerald-500" : "bg-slate-200"}`} />
        ))}
      </span>
      <span className="text-xs text-slate-600">{done}/9</span>
    </span>
  );
}

export default function Stock() {
  const [status, setStatus] = useState("in_stock_all");
  const q = useQuery(() => rpcRows<Car>("used_car_stock_list", { p_status: status === "all" ? null : status }), [status]);
  const nav = useNavigate();
  const rows = q.data ?? [];
  const inStock = rows.filter((c) => !["sold", "returned"].includes(c.status));
  const sold = rows.filter((c) => c.status === "sold");
  const cost = inStock.reduce((a, c) => a + Number(c.procurement_price) + Number(c.refurbishment_cost), 0);
  const aged = inStock.filter((c) => c.days_in_stock > 45).length;
  return (
    <div>
      <PageHeader title="Used Car Stock" note="Profit = sale − purchase − refurbishment. Open a car for its papers, refurbishment, listing and sale." />
      <Tabs current={status} onChange={setStatus} tabs={[{ id: "in_stock_all", label: "In stock" }, { id: "sold", label: "Sold" }, { id: "all", label: "All" }]} />
      {status !== "sold" && (
        <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          <Stat label="Cars in stock" value={inStock.length} note={`${inStock.filter((c) => c.status === "listed").length} listed`} />
          <Stat label="Money in stock" value={lakh(cost)} note="purchase + refurbishment" />
          <Stat label="Papers incomplete" value={inStock.filter((c) => c.docs_done < 9).length} tone={inStock.some((c) => c.docs_done < 9) ? "amber" : undefined} />
          <Stat label="Over 45 days" value={aged} tone={aged ? "red" : undefined} />
        </div>
      )}
      {status === "sold" && (
        <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          <Stat label="Sold" value={sold.length} />
          <Stat label="Sales" value={lakh(sold.reduce((a, c) => a + Number(c.sold_price ?? 0), 0))} />
          <Stat label="Profit" value={lakh(sold.reduce((a, c) => a + Number(c.margin ?? 0), 0))} />
          <Stat label="Average days to sell" value={sold.length ? Math.round(sold.reduce((a, c) => a + c.days_in_stock, 0) / sold.length) : "—"} />
        </div>
      )}
      <Card>
        <Loaded q={q}>
          {() => (
            <Table head={["Car", "Status", "Papers", "Bought", "Refurbishment", "Listed / sold", "Profit", "Days"]}>
              {rows.length === 0 ? (
                <EmptyRow cols={8} text="No cars." />
              ) : (
                rows.map((c) => (
                  <tr key={c.id} onClick={() => nav(`/used-cars/stock/${c.id}`)} className="cursor-pointer hover:bg-slate-50">
                    <Td>
                      <span className="font-mono text-xs font-semibold">{c.reg_no}</span> {c.utrust && <Chip tone="emerald">U Trust</Chip>} {c.is_accidental && <Chip tone="red">Accidental</Chip>}
                      <div>{c.car}</div>
                      <div className="text-xs text-slate-500">{[c.mfg_year, c.odometer_km != null && `${c.odometer_km.toLocaleString("en-IN")} km`, `from ${c.from_customer}`, c.outlet].filter(Boolean).join(" · ")}</div>
                    </Td>
                    <Td>
                      <Chip tone={STOCK_STATUS[c.status]?.tone}>{STOCK_STATUS[c.status]?.label ?? c.status}</Chip>
                      {c.buyer_name && <div className="text-xs text-slate-500">{c.buyer_name} · {c.sale_type}</div>}
                    </Td>
                    <Td><Papers done={c.docs_done} /></Td>
                    <Td right>
                      {inr(c.procurement_price)}
                      <div className="text-xs text-slate-500">{fmtDate(c.procured_on)}</div>
                    </Td>
                    <Td right>
                      {inr(c.refurbishment_cost)}
                      {c.refurb_estimate ? <div className={`text-xs ${c.refurbishment_cost > c.refurb_estimate ? "text-red-700" : "text-slate-500"}`}>est. {inr(c.refurb_estimate)}</div> : null}
                    </Td>
                    <Td right>{c.sold_price != null ? inr(c.sold_price) : c.listed_price != null ? <span className="text-blue-800">{inr(c.listed_price)}</span> : <span className="text-slate-400">not listed</span>}</Td>
                    <Td right>
                      {c.margin != null ? (
                        <span className={Number(c.margin) >= 0 ? "font-medium text-emerald-700" : "font-medium text-red-700"}>{inr(c.margin)}</span>
                      ) : c.listed_price != null ? (
                        <span className="text-xs text-slate-500">if sold at list {inr(c.listed_price - c.procurement_price - c.refurbishment_cost)}</span>
                      ) : (
                        "—"
                      )}
                    </Td>
                    <Td right><span className={c.status !== "sold" && c.days_in_stock > 45 ? "font-semibold text-red-700" : ""}>{c.days_in_stock}</span></Td>
                  </tr>
                ))
              )}
            </Table>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

export function UsedCarSummary() {
  const today = todayIst();
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [to, setTo] = useState(today);
  const q = useQuery(() => rpcRows<Summary>("used_car_summary", { p_from: from, p_to: to }), [from, to]);
  return (
    <div>
      <PageHeader
        title="Exchange Summary"
        note="Evaluations, how many became purchases, how far customers' asks were from our valuation, and used-car sales."
        actions={
          <>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} />
          </>
        }
      />
      <Loaded q={q}>
        {(rows) => (
          <>
            <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Evaluated" value={rows.reduce((a, r) => a + r.evaluated, 0)} />
              <Stat label="Bought in" value={rows.reduce((a, r) => a + r.procured, 0)} />
              <Stat label="Sold" value={rows.reduce((a, r) => a + r.sold, 0)} note={inr(rows.reduce((a, r) => a + Number(r.sales_value ?? 0), 0))} />
              <Stat label="Margin" value={inr(rows.reduce((a, r) => a + Number(r.margin ?? 0), 0))} />
            </div>
            <Card>
              <Table head={["Branch", "Requested", "Evaluated", "Bought", "Conversion", "Ask over value", "Sold", "Margin", "In stock"]}>
                {rows.map((r) => (
                  <tr key={r.outlet}>
                    <Td>{r.outlet}</Td>
                    <Td right>{r.requested}</Td>
                    <Td right>{r.evaluated}</Td>
                    <Td right>{r.procured}</Td>
                    <Td right>{r.conversion_pct != null ? `${r.conversion_pct}%` : "—"}</Td>
                    <Td right>{r.avg_gap_pct != null ? `${r.avg_gap_pct}%` : "—"}</Td>
                    <Td right>{r.sold}</Td>
                    <Td right>{inr(r.margin)}</Td>
                    <Td right>
                      {r.in_stock}
                      <div className="text-xs text-slate-500">{inr(r.stock_value)}</div>
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          </>
        )}
      </Loaded>
    </div>
  );
}

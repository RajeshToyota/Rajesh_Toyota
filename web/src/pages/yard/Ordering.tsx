import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, Card, EmptyRow, Loaded, RunButton, Stat, Table, Td, fmtDate, rpcRows, todayIst } from "@/ui";
import { OutletPicker } from "@/pages/ops/shared";

// The ordering assistant (docs/ui-briefs/13): every variant and colour, sorted by what to order now,
// with the sum behind each number written out, a quantity to adjust, and a CSV for the TKM order.

type Plan = {
  variant_id: string;
  color_id: string;
  model: string;
  variant: string;
  suffix: string | null;
  color: string;
  sales_m1: number;
  sales_m2: number;
  sales_m3: number;
  weighted_sales: number;
  vna: number;
  free: number;
  open_orders: number;
  need: number;
  order_qty: number;
  excess: number;
  status: string;
};
type OpenOrder = { id: string; quantity: number; order_ref: string | null; ordered_on: string; expected_on: string | null; variants: { name: string } | null; colors: { name: string } | null; outlets: { name: string } | null };

const STATUS = {
  "ORDER NOW": { label: "Order now", cls: "bg-red-100 text-red-800" },
  MONITOR: { label: "Watch", cls: "bg-amber-100 text-amber-900" },
  COVERED: { label: "Covered", cls: "bg-emerald-100 text-emerald-800" },
} as Record<string, { label: string; cls: string }>;

const key = (r: Plan) => `${r.variant_id}:${r.color_id}`;

export default function Ordering() {
  const [outlet, setOutlet] = useState("");
  const [show, setShow] = useState("order");
  const [qty, setQty] = useState<Record<string, number>>({});
  const q = useQuery(() => rpcRows<Plan>("stock_planning", { p_outlet_id: outlet || null }), [outlet]);
  const rows = q.data ?? [];
  const qtyOf = (r: Plan) => qty[key(r)] ?? r.order_qty;
  const shown = useMemo(
    () => rows.filter((r) => (show === "order" ? r.status !== "COVERED" : show === "excess" ? r.excess > 0 : true)),
    [rows, show],
  );
  const toOrder = rows.filter((r) => qtyOf(r) > 0);
  const totalQty = toOrder.reduce((a, r) => a + qtyOf(r), 0);

  const exportCsv = () => {
    const lines = [["Model", "Variant", "Suffix", "Colour", "Quantity"], ...toOrder.map((r) => [r.model, r.variant, r.suffix ?? "", r.color, String(qtyOf(r))])];
    const csv = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const el = document.createElement("a");
    el.href = url;
    el.download = `tkm-order-${todayIst()}.csv`;
    el.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <OutletPicker value={outlet} onChange={setOutlet} />
        {[["order", "To order or watch"], ["excess", "Over-ordered"], ["all", "Everything"]].map(([id, l]) => (
          <button key={id} type="button" onClick={() => setShow(id)} className={`rounded-full px-3 py-1 text-xs font-medium ${show === id ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>
            {l}
          </button>
        ))}
        <div className="flex-1" />
        <button type="button" disabled={!totalQty} onClick={exportCsv} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">
          Export TKM order ({totalQty} cars)
        </button>
      </div>
      <Loaded q={q}>
        {() => (
          <>
            <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Order now" value={rows.filter((r) => r.status === "ORDER NOW").length} note={`${rows.reduce((a, r) => a + r.order_qty, 0)} cars suggested`} tone="red" />
              <Stat label="Watch" value={rows.filter((r) => r.status === "MONITOR").length} note="more customers waiting than free cars" tone="amber" />
              <Stat label="Covered" value={rows.filter((r) => r.status === "COVERED").length} />
              <Stat label="Over-ordered" value={rows.reduce((a, r) => a + r.excess, 0)} note="cars on order beyond need" />
            </div>
            <Card>
              <Table head={["Car", "Why", "Sales 30/60/90", "Waiting", "Free", "On order", "Order", ""]}>
                {shown.length === 0 ? (
                  <EmptyRow cols={8} text="Nothing to order." />
                ) : (
                  shown.map((r) => {
                    const need = Math.ceil(Number(r.need));
                    const s = STATUS[r.status] ?? STATUS.COVERED;
                    return (
                      <tr key={key(r)} className={qtyOf(r) > 0 ? "bg-red-50/40" : ""}>
                        <Td>
                          <span className="font-medium">{r.model} {r.variant}</span>
                          <div className="text-xs text-slate-500">{[r.suffix, r.color].filter(Boolean).join(" · ")}</div>
                        </Td>
                        <Td className="max-w-md text-xs text-slate-600">
                          Sells ~{Number(r.weighted_sales).toLocaleString("en-IN")}/month{r.vna > Number(r.weighted_sales) && `, but ${r.vna} are waiting`} → need <b>{need}</b>. Have {r.free} free + {r.open_orders} on order = {r.free + r.open_orders}.{" "}
                          {r.order_qty > 0 ? <b className="text-red-700">Short by {r.order_qty}.</b> : r.excess > 0 ? <b className="text-amber-700">{r.excess} more on order than needed.</b> : r.vna > r.free ? "Orders will cover the waiting customers when they land." : "Enough."}
                        </Td>
                        <Td muted>{r.sales_m1} / {r.sales_m2} / {r.sales_m3}</Td>
                        <Td right>{r.vna}</Td>
                        <Td right>{r.free}</Td>
                        <Td right>{r.open_orders}</Td>
                        <Td right>
                          <input
                            type="number"
                            min={0}
                            value={qtyOf(r) || ""}
                            placeholder="0"
                            onChange={(e) => setQty((x) => ({ ...x, [key(r)]: Math.max(0, Number(e.target.value) || 0) }))}
                            className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-right text-sm"
                          />
                        </Td>
                        <Td>
                          <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>
                        </Td>
                      </tr>
                    );
                  })
                )}
              </Table>
            </Card>
            <p className="mb-6 mt-2 text-xs text-slate-500">
              Monthly sales = 0.5 × bookings in the last 30 days + 0.3 × the 30 before + 0.2 × the 30 before that. Need = the larger of monthly sales and customers waiting. Order = need − (free + on order). Change any quantity before exporting.
            </p>
          </>
        )}
      </Loaded>
      <h2 className="mb-2 text-sm font-semibold text-slate-700">Orders placed with TKM</h2>
      <OpenOrders outlet={outlet} />
    </div>
  );
}

function OpenOrders({ outlet }: { outlet: string }) {
  const canEdit = useRightGate("stock_planning", "edit");
  const outlets = useQuery(async () => must(await supabase.from("outlets").select("id, name").eq("is_active", true).order("sort_order").order("name")) as { id: string; name: string }[], []);
  const variants = useQuery(async () => must(await supabase.from("variants").select("id, name, tkm_suffix_code").eq("is_active", true).order("name")) as { id: string; name: string; tkm_suffix_code: string | null }[], []);
  const colors = useQuery(async () => must(await supabase.from("colors").select("id, name").order("name")) as { id: string; name: string }[], []);
  const q = useQuery(async () => {
    let query = supabase.from("open_orders").select("id, quantity, order_ref, ordered_on, expected_on, variants(name), colors(name), outlets(name)").eq("status", "open");
    if (outlet) query = query.eq("outlet_id", outlet);
    return must(await query.order("ordered_on", { ascending: false })) as unknown as OpenOrder[];
  }, [outlet]);
  return (
    <>
      {canEdit && (
        <Card title="Add an order placed with TKM">
          <div className="px-3 py-2">
            <ActionForm
              label="Add"
              hidden={{}}
              fields={[
                { name: "outlet", placeholder: "Branch", options: outlets.data ?? [], required: true, width: "w-36", initial: outlet },
                { name: "variant", placeholder: "Variant", options: (variants.data ?? []).map((v) => ({ id: v.id, name: `${v.name} ${v.tkm_suffix_code ?? ""}` })), required: true, width: "w-48" },
                { name: "color", placeholder: "Colour", options: colors.data ?? [], required: true, width: "w-36" },
                { name: "qty", placeholder: "Qty", type: "number", required: true, width: "w-16" },
                { name: "ref", placeholder: "Order ref", width: "w-28" },
                { name: "eta", placeholder: "Expected", type: "date", width: "w-36" },
              ]}
              action={async (fd) => {
                must(
                  await supabase.from("open_orders").insert({
                    outlet_id: fd.get("outlet"),
                    variant_id: fd.get("variant"),
                    color_id: fd.get("color"),
                    quantity: Number(fd.get("qty")),
                    order_ref: fd.get("ref") || null,
                    expected_on: fd.get("eta") || null,
                  }),
                );
                q.reload();
              }}
            />
          </div>
        </Card>
      )}
      <Card>
        <Loaded q={q}>
          {(rows) => (
            <Table head={["Branch", "Car", "Qty", "Ordered", "Expected", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={6} text="No open orders." />
              ) : (
                rows.map((o) => (
                  <tr key={o.id}>
                    <Td muted>{o.outlets?.name}</Td>
                    <Td>
                      {o.variants?.name} · {o.colors?.name}
                      {o.order_ref && <div className="text-xs text-slate-500">{o.order_ref}</div>}
                    </Td>
                    <Td right>{o.quantity}</Td>
                    <Td muted>{fmtDate(o.ordered_on)}</Td>
                    <Td muted>{fmtDate(o.expected_on)}</Td>
                    <Td>
                      {canEdit && (
                        <div className="flex gap-1">
                          <RunButton tone="light" label="Received" run={async () => { must(await supabase.from("open_orders").update({ status: "received" }).eq("id", o.id)); q.reload(); }} />
                          <RunButton tone="danger" label="Cancel" run={async () => { must(await supabase.from("open_orders").update({ status: "cancelled" }).eq("id", o.id)); q.reload(); }} />
                        </div>
                      )}
                    </Td>
                  </tr>
                ))
              )}
            </Table>
          )}
        </Loaded>
      </Card>
    </>
  );
}

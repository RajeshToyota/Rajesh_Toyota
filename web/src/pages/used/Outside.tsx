import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, Card, Chip, EmptyRow, Loaded, Table, Td, fmtDate, inr, rpc, rpcRows, str } from "@/ui";
import { LEAD_SOURCES } from "./shared";

// Exchange › Outside cars (docs/ui-briefs/12): cars offered to us by people who are not buying a new
// car. Each lead goes to the evaluator on the board; it is bought only after the purchase is approved.
// Below: open quotes and bookings with no exchange car yet, to send for evaluation.

type Lead = { id: string; lead_source: string; seller_name: string; seller_mobile: string | null; reg_no: string; make: string; model: string; mfg_year: number | null; odometer_km: number | null; expected_price: number | null; status: string; lost_reason: string | null; evaluation_id: string | null; approved_price: number | null; created_at: string };
type Backfill = { kind: "quote" | "booking"; id: string; customer_name: string; customer_mobile: string | null; car: string | null; consultant: string | null; created_at: string };

const LEAD_STATUS: Record<string, { label: string; tone: "amber" | "blue" | "emerald" | "red" | "slate" }> = {
  not_evaluated: { label: "Waiting for evaluator", tone: "amber" },
  evaluated: { label: "Valued", tone: "blue" },
  under_negotiation: { label: "Negotiating", tone: "blue" },
  purchase_approved: { label: "Purchase approved", tone: "emerald" },
  purchased: { label: "Bought", tone: "emerald" },
  lost: { label: "Lost", tone: "red" },
};

export default function OutsideCars() {
  const canCreate = useRightGate("used_car_exchange", "create");
  const [show, setShow] = useState<"open" | "all">("open");
  const q = useQuery(async () => must(await supabase.from("used_car_outside_leads").select("*").order("created_at", { ascending: false }).limit(200)) as Lead[], []);
  const leads = (q.data ?? []).filter((l) => show === "all" || !["purchased", "lost"].includes(l.status));
  return (
    <div>
      {canCreate && (
        <Card title="Add an outside car" note="Someone selling a car without buying a new one: a referral, a portal lead, a broker. It goes to the evaluator straight away.">
          <div className="px-3 py-2">
            <ActionForm
              label="Send to evaluator"
              hidden={{}}
              fields={[
                { name: "src", placeholder: "Source", options: LEAD_SOURCES, required: true, width: "w-36" },
                { name: "seller", placeholder: "Seller", required: true, width: "w-36" },
                { name: "mobile", placeholder: "Mobile", width: "w-28" },
                { name: "reg", placeholder: "Reg. no.", required: true, width: "w-28" },
                { name: "make", placeholder: "Make", width: "w-20" },
                { name: "model", placeholder: "Model", required: true, width: "w-28" },
                { name: "year", placeholder: "Year", type: "number", width: "w-20" },
                { name: "km", placeholder: "km", type: "number", width: "w-24" },
                { name: "price", placeholder: "Expects ₹", type: "number", width: "w-28" },
              ]}
              action={async (fd) => {
                await rpc("create_outside_lead", {
                  p: { lead_source: str(fd, "src"), seller_name: str(fd, "seller"), seller_mobile: str(fd, "mobile"), reg_no: str(fd, "reg"), make: str(fd, "make"), model: str(fd, "model"), mfg_year: str(fd, "year"), odometer_km: str(fd, "km"), expected_price: str(fd, "price") },
                });
                q.reload();
              }}
            />
          </div>
        </Card>
      )}
      <Card
        title="Outside cars"
        aside={
          <button type="button" className="text-xs underline" onClick={() => setShow(show === "open" ? "all" : "open")}>
            {show === "open" ? "Show bought and lost" : "Open only"}
          </button>
        }
      >
        <Loaded q={q}>
          {() => (
            <Table head={["Car", "Seller", "Expects", "Status", ""]}>
              {leads.length === 0 ? (
                <EmptyRow cols={5} text="No outside cars." />
              ) : (
                leads.map((l) => (
                  <tr key={l.id}>
                    <Td>
                      <span className="font-mono text-xs">{l.reg_no}</span>
                      <div>{[l.make, l.model, l.mfg_year].filter(Boolean).join(" ")}</div>
                    </Td>
                    <Td>
                      {l.seller_name}
                      <div className="text-xs text-slate-500">{[l.seller_mobile, LEAD_SOURCES.find((s) => s.id === l.lead_source)?.name, fmtDate(l.created_at)].filter(Boolean).join(" · ")}</div>
                    </Td>
                    <Td right>
                      {inr(l.expected_price)}
                      {l.approved_price != null && <div className="text-xs text-emerald-700">approved {inr(l.approved_price)}</div>}
                    </Td>
                    <Td>
                      <Chip tone={LEAD_STATUS[l.status]?.tone}>{LEAD_STATUS[l.status]?.label ?? l.status}</Chip>
                      {l.lost_reason && <div className="text-xs text-slate-500">{l.lost_reason.replace(/_/g, " ")}</div>}
                    </Td>
                    <Td>
                      {l.evaluation_id && (
                        <Link to={`/used-cars/exchange/board?car=${l.evaluation_id}`} className="text-xs text-blue-700 underline">
                          Open on the board
                        </Link>
                      )}
                    </Td>
                  </tr>
                ))
              )}
            </Table>
          )}
        </Loaded>
      </Card>
      <NotSent />
    </div>
  );
}

function NotSent() {
  const q = useQuery(() => rpcRows<Backfill>("exchange_business", { p_tab: "enable" }), []);
  const canRequest = useRightGate("used_car_evaluations", "create");
  if (!canRequest) return null;
  return (
    <Card title="Quotes and bookings without an exchange car" note="Quotes from the last 60 days and open bookings. If the customer has a car to exchange, enter it to send it to the evaluator.">
      <Loaded q={q}>
        {(rows) => (
          <Table head={["", "Customer", "New car", "Consultant", "Their car"]}>
            {rows.length === 0 ? (
              <EmptyRow cols={5} text="Nothing to send." />
            ) : (
              rows.slice(0, 50).map((r) => (
                <tr key={`${r.kind}-${r.id}`}>
                  <Td>
                    <Chip tone={r.kind === "booking" ? "emerald" : "blue"}>{r.kind === "booking" ? "Booking" : "Quote"}</Chip>
                    <div className="text-xs text-slate-500">{fmtDate(r.created_at)}</div>
                  </Td>
                  <Td>
                    {r.kind === "booking" ? <Link to={`/bookings/${r.id}`} className="hover:underline">{r.customer_name}</Link> : r.customer_name}
                    <div className="text-xs text-slate-500">{r.customer_mobile}</div>
                  </Td>
                  <Td>{r.car}</Td>
                  <Td muted>{r.consultant}</Td>
                  <Td>
                    <ActionForm
                      tone="light"
                      label="Send for evaluation"
                      hidden={{}}
                      fields={[
                        { name: "reg", placeholder: "Reg. no.", required: true, width: "w-28" },
                        { name: "model", placeholder: "Model", required: true, width: "w-24" },
                        { name: "year", placeholder: "Year", type: "number", width: "w-16" },
                      ]}
                      action={async (fd) => {
                        await rpc("enable_exchange", { p_kind: r.kind, p_id: r.id, p_car: { reg_no: str(fd, "reg"), make: "Toyota", model: str(fd, "model"), mfg_year: str(fd, "year") } });
                        q.reload();
                      }}
                    />
                  </Td>
                </tr>
              ))
            )}
          </Table>
        )}
      </Loaded>
    </Card>
  );
}

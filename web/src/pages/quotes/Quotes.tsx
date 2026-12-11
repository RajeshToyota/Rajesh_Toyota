import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { useCurrentEmployee } from "@/lib/auth";
import { useRightGate } from "@/lib/rbac";
import { Loaded, inr, rpcRows } from "@/ui";
import QuoteBuilder from "./QuoteBuilder";
import { ApprovalCard, STAGE_LABEL, StageTrack, age, type InboxRow } from "./shared";

// Quotes (docs/ui-briefs/05): approvals waiting on me as cards, every quote by where it stands and
// whom it waits on, and the one-screen builder.

export type QuoteRow = {
  quote_id: string;
  created_at: string;
  customer_name: string;
  customer_mobile: string | null;
  consultant: string;
  employee_id: string;
  outlet: string;
  car: string;
  colour: string;
  stage: string;
  stage_state: string;
  total_amount: number | null;
  quantity: number;
  bookings: number;
  billed: boolean;
  enquiry_id: string | null;
  pending_approval_id: string | null;
  waiting_on: string | null;
  waiting_since: string | null;
  requested_amount: number | null;
  can_decide: boolean;
  planned_dealer_discount: number;
  last_comment: string | null;
  status: string;
};

export const stageTitle = (s: string) => STAGE_LABEL[s] ?? s;

// Where a quote stands, in the words of the person who has to act next.
export function standing(r: Pick<QuoteRow, "stage" | "stage_state" | "waiting_on" | "bookings" | "quantity" | "billed" | "planned_dealer_discount">) {
  if (r.billed) return { key: "booked", text: "Invoiced", tone: "blue" as const };
  if (r.stage === "final") {
    if (r.bookings >= r.quantity) return { key: "booked", text: r.quantity > 1 ? "All booked" : "Booked", tone: "emerald" as const };
    return { key: "book", text: r.bookings ? `${r.bookings} of ${r.quantity} booked` : "Final — book it", tone: "emerald" as const };
  }
  if (r.stage_state === "pending") return { key: "waiting", text: `With ${r.waiting_on ?? "approver"}${r.planned_dealer_discount > 0 ? ", then discount" : ""}`, tone: "amber" as const };
  if (r.stage_state === "rejected") return { key: "you", text: "Rejected — change and ask again", tone: "red" as const };
  if (r.stage === "basic") return { key: "you", text: "Saved — ask for offers or make final", tone: "slate" as const };
  return { key: "you", text: "Approved — make final", tone: "emerald" as const };
}

const FILTERS = [
  { id: "all", label: "All" },
  { id: "you", label: "Next step is ours" },
  { id: "waiting", label: "Waiting for approval" },
  { id: "book", label: "To book" },
  { id: "booked", label: "Booked" },
];
const TONE = { slate: "bg-slate-100 text-slate-700", amber: "bg-amber-100 text-amber-800", red: "bg-red-100 text-red-700", emerald: "bg-emerald-100 text-emerald-800", blue: "bg-blue-100 text-blue-800" };

export default function Quotes() {
  const canCreate = useRightGate("quotes", "create");
  const me = useCurrentEmployee();
  const [params, setParams] = useSearchParams();
  const enquiryId = params.get("enquiry");
  const tab = params.get("tab") === "create" && canCreate ? "create" : params.get("tab") === "approve" ? "approve" : "list";
  const go = (t: string) => setParams(t === "list" ? {} : { tab: t }, { replace: true });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const inbox = useQuery(() => rpcRows<InboxRow>("approval_inbox", {}), []);
  const rows = useQuery(() => rpcRows<QuoteRow>("quote_list", { p_search: search || null }), [search]);
  const approver = (me?.roleRank ?? 99) <= 4;
  const pendingMine = inbox.data?.length ?? 0;

  const tabs = [
    ...(approver || pendingMine ? [{ id: "approve", label: "To approve", n: pendingMine }] : []),
    { id: "list", label: "Quotes" },
    ...(canCreate ? [{ id: "create", label: "+ New quote" }] : []),
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Quotes</h1>
          <p className="text-sm text-slate-500">Price → schemes (Team Leader) → dealer discount (Outlet Head; Business Head above ₹25,000 or below the margin floor) → final → booking.</p>
        </div>
      </div>
      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => go(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.id ? "border-slate-900 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
          >
            {t.label}
            {"n" in t && t.n ? <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-xs text-amber-800">{t.n}</span> : null}
          </button>
        ))}
      </div>

      {tab === "create" && <QuoteBuilder enquiryId={enquiryId} onSaved={() => undefined} />}

      {tab === "approve" && (
        <Loaded q={inbox}>
          {(list) =>
            list.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">Nothing waiting for your approval.</p>
            ) : (
              <div className="grid max-w-3xl gap-4">
                {list.map((r) => (
                  <ApprovalCard key={r.approval_id} r={r} />
                ))}
              </div>
            )
          }
        </Loaded>
      )}

      {tab === "list" && (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {FILTERS.map((x) => {
              const n = rows.data?.filter((r) => x.id === "all" || standing(r).key === x.id).length;
              return (
                <button
                  key={x.id}
                  type="button"
                  onClick={() => setFilter(x.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === x.id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700"}`}
                >
                  {x.label}
                  {n != null && <span className="ml-1 opacity-70">{n}</span>}
                </button>
              );
            })}
            <input className="ml-auto w-56 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm" placeholder="Customer or mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Loaded q={rows}>
            {(list) => {
              const shown = list.filter((r) => filter === "all" || standing(r).key === filter);
              return (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                  {shown.length === 0 && <p className="py-10 text-center text-sm text-slate-400">No quotes here.</p>}
                  <ul className="divide-y divide-slate-100">
                    {shown.map((r) => {
                      const s = standing(r);
                      return (
                        <li key={r.quote_id}>
                          <Link to={`/quotes/${r.quote_id}`} className="grid gap-2 px-4 py-3 hover:bg-slate-50 md:grid-cols-[1.3fr_1.2fr_auto_1.4fr] md:items-center">
                            <div>
                              <p className="font-medium text-slate-900">{r.customer_name}</p>
                              <p className="text-xs text-slate-500">
                                {r.consultant} · {r.outlet.replace(/^Rajesh Toyota\s*-\s*/i, "")} · {age(r.created_at)} ago
                              </p>
                            </div>
                            <div className="text-sm text-slate-700">
                              {r.car}
                              <span className="block text-xs text-slate-500">
                                {r.colour}
                                {r.quantity > 1 ? ` · ${r.quantity} cars` : ""}
                              </span>
                            </div>
                            <div className="text-right text-sm font-semibold text-slate-900">{inr(r.total_amount)}</div>
                            <div className="flex flex-col items-start gap-1 md:items-end">
                              <StageTrack stage={r.stage} state={r.stage_state} waitingOn={r.waiting_on} />
                              <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${TONE[s.tone]}`}>
                                {s.text}
                                {r.waiting_since && r.stage_state === "pending" ? ` · ${age(r.waiting_since)}` : ""}
                              </span>
                              {r.stage_state === "rejected" && r.last_comment && <span className="text-xs text-red-700">“{r.last_comment}”</span>}
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            }}
          </Loaded>
        </div>
      )}
    </div>
  );
}

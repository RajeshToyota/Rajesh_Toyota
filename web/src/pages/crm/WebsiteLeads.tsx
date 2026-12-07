import { useState } from "react";
import { Card, Chip, EmptyRow, Loaded, PageHeader, RunButton, Table, Tabs, Td, fmtDate, fmtDateTime, inputCls, rpc, rpcRows } from "@/ui";
import { useQuery } from "@/lib/query";

type Lead = {
  id: string;
  kind: string;
  name: string;
  mobile: string;
  email: string | null;
  model: string | null;
  outlet: string | null;
  city: string | null;
  preferred_date: string | null;
  vehicle_reg: string | null;
  message: string | null;
  page: string | null;
  status: string;
  staff_note: string | null;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
  quote: Quote | null;
  quote_at: string | null;
  booking: { ref: string; amount: number; status: string; paid_at: string | null; payment_id: string | null; on_road_total: number } | null;
};

// The last on-road price the customer saw on the website (website_price_quote).
type Quote = {
  variant: string;
  colour: string;
  total: number;
  savings: number;
  registration: string;
  insurance_option: string | null;
  offers: { label: string; amount: number }[];
  line_items: { label: string; amount: number }[];
};

const inr = (v: number) => `₹${Math.round(Number(v)).toLocaleString("en-IN")}`;

const KINDS: Record<string, string> = {
  enquiry: "Price / enquiry",
  test_drive: "Test drive",
  service: "Service booking",
  callback: "Call back",
  exchange: "Exchange",
  finance: "Finance",
  price: "On-road price seen",
  booking: "Online booking (paid)",
};
const STATUS_TONE = { new: "red", contacted: "amber", converted: "emerald", closed: "slate" } as const;

// Requests sent from the public website (rajeshmotors.in). Call the customer, then mark the lead.
export default function WebsiteLeads() {
  const [status, setStatus] = useState("new");
  const [kind, setKind] = useState("");
  const q = useQuery(
    () => rpcRows<Lead>("website_leads_list", { p_status: status || null, p_kind: kind || null }),
    [status, kind],
  );

  return (
    <div>
      <PageHeader
        title="Website Leads"
        note="Enquiries, on-road prices seen, online bookings, test-drive requests, service bookings and call-back requests from rajeshmotors.in. Call the customer, then mark the lead."
        actions={
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
            <option value="">All request types</option>
            {Object.entries(KINDS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        }
      />
      <Tabs
        current={status}
        onChange={setStatus}
        tabs={[
          { id: "new", label: "New" },
          { id: "contacted", label: "Contacted" },
          { id: "converted", label: "Converted" },
          { id: "closed", label: "Closed" },
          { id: "", label: "All" },
        ]}
      />
      <Card>
        <Loaded q={q}>
          {(rows) => (
            <Table head={["Received", "Customer", "Request", "Details", "Status", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={6} text="No leads here." />
              ) : (
                rows.map((r) => <LeadRow key={r.id} r={r} />)
              )}
            </Table>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

function LeadRow({ r }: { r: Lead }) {
  const [note, setNote] = useState("");
  const mark = (s: string) => rpc("website_lead_update", { p_id: r.id, p_status: s, p_note: note || null });
  return (
    <tr className="align-top">
      <Td muted>{fmtDateTime(r.created_at)}</Td>
      <Td>
        <span className="font-medium">{r.name}</span>
        <div className="text-xs text-slate-500">
          <a href={`tel:${r.mobile}`} className="hover:underline">{r.mobile}</a>
          {r.email && <> · {r.email}</>}
        </div>
        {r.city && <div className="text-xs text-slate-500">{r.city}</div>}
      </Td>
      <Td>
        {KINDS[r.kind] ?? r.kind}
        {r.model && <div className="text-xs text-slate-500">{r.model}</div>}
      </Td>
      <Td className="max-w-xs text-xs text-slate-600">
        {r.outlet && <div>Showroom: {r.outlet}</div>}
        {r.preferred_date && <div>Preferred date: {fmtDate(r.preferred_date)}</div>}
        {r.vehicle_reg && <div>Vehicle: {r.vehicle_reg}</div>}
        {r.message && <div className="mt-1 whitespace-pre-wrap">“{r.message}”</div>}
        {r.booking && (
          <div className="mt-1 rounded bg-emerald-50 px-2 py-1 text-emerald-800">
            Paid {inr(r.booking.amount)} online · ref {r.booking.ref}
            {r.booking.payment_id && <> · Razorpay {r.booking.payment_id}</>}
            {r.booking.paid_at && <> · {fmtDateTime(r.booking.paid_at)}</>}
          </div>
        )}
        {r.quote && <QuoteSummary q={r.quote} at={r.quote_at} />}
        {r.staff_note && <div className="mt-1 text-slate-800">Note: {r.staff_note}</div>}
      </Td>
      <Td>
        <Chip tone={STATUS_TONE[r.status as keyof typeof STATUS_TONE] ?? "slate"}>{r.status}</Chip>
        {r.handled_by && (
          <div className="mt-1 text-xs text-slate-500">
            {r.handled_by}, {fmtDateTime(r.handled_at)}
          </div>
        )}
      </Td>
      <Td>
        <div className="flex flex-col gap-1">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className={`${inputCls} w-44 text-xs`} />
          <div className="flex flex-wrap gap-1">
            {r.status !== "contacted" && <RunButton tone="light" label="Contacted" run={() => mark("contacted")} />}
            {r.status !== "converted" && <RunButton tone="light" label="Converted" run={() => mark("converted")} />}
            {r.status !== "closed" && <RunButton tone="light" label="Close" run={() => mark("closed")} />}
          </div>
        </div>
      </Td>
    </tr>
  );
}

function QuoteSummary({ q, at }: { q: Quote; at: string | null }) {
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-slate-800">
        {q.variant}, {q.colour}: <span className="font-semibold">{inr(q.total)}</span> on-road
        {Number(q.savings) > 0 && <> (offers {inr(q.savings)})</>}
      </summary>
      <div className="mt-1 space-y-0.5 rounded bg-slate-50 p-2">
        {q.line_items.map((l, i) => (
          <div key={i} className="flex justify-between gap-3">
            <span>{l.label}</span>
            <span>{inr(l.amount)}</span>
          </div>
        ))}
        <div className="pt-1 text-slate-500">Registration {q.registration}{at && <>, priced {fmtDateTime(at)}</>}</div>
      </div>
    </details>
  );
}

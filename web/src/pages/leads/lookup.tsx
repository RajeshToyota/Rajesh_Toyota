import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { rpc } from "@/ui";

// What the database knows about a mobile number before anyone creates an enquiry or logs a walk-in
// (lookup_customer_by_mobile): the customer's name, every open enquiry with its consultant and branch,
// and live bookings. `mine` says whether the signed-in person may open that enquiry.
export type OpenEnquiry = { id: string; stage: string; created_at: string; model: string | null; owner: string | null; owner_id: string; branch: string | null; mine: boolean };
export type Lookup = { mobile: string | null; customer: { name: string } | null; open_enquiries: OpenEnquiry[]; bookings: number };

// India mobile numbers as staff type them: "+91 98290 12345", "098290-12345" → "9829012345".
export function normalizeMobile(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function useCustomerLookup(raw: string) {
  const mobile = normalizeMobile(raw);
  const [state, setState] = useState<{ data: Lookup | null; loading: boolean; error: string | null }>({ data: null, loading: false, error: null });
  useEffect(() => {
    if (!mobile) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    let stale = false;
    setState({ data: null, loading: true, error: null });
    rpc<Lookup>("lookup_customer_by_mobile", { p_mobile: mobile }, { refresh: false })
      .then((data) => !stale && setState({ data, loading: false, error: null }))
      .catch((e: unknown) => !stale && setState({ data: null, loading: false, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      stale = true;
    };
  }, [mobile]);
  return { mobile, ...state };
}

export const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
};

// The panel beside a mobile field: new customer, known customer, or open enquiries already held.
export function LookupPanel({ raw, lookup, children }: { raw: string; lookup: ReturnType<typeof useCustomerLookup>; children?: (e: OpenEnquiry) => React.ReactNode }) {
  if (!raw.trim()) return <p className="text-sm text-slate-400">Type the customer's mobile number to check whether we already know them.</p>;
  if (!lookup.mobile) return <p className="text-sm text-slate-500">Enter a 10-digit mobile number.</p>;
  if (lookup.loading) return <p className="animate-pulse text-sm text-slate-400">Checking {lookup.mobile}…</p>;
  if (lookup.error) return <p className="text-sm text-slate-500">Could not check this number ({lookup.error}). You can still save.</p>;
  const d = lookup.data;
  if (!d) return null;
  if (!d.customer) {
    return (
      <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
        <p className="font-medium">New customer</p>
        <p className="text-xs">No one with this number in our CRM yet.</p>
      </div>
    );
  }
  const open = d.open_enquiries;
  return (
    <div className={`rounded-md border px-3 py-2 text-sm ${open.length ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
      <p className="font-medium">
        {d.customer.name} <span className="font-normal text-xs">is already in our CRM</span>
      </p>
      <p className="text-xs">
        {open.length === 0 ? "No open enquiry." : `${open.length} open enquir${open.length === 1 ? "y" : "ies"}:`}
        {d.bookings > 0 && ` · ${d.bookings} live booking${d.bookings === 1 ? "" : "s"}`}
      </p>
      {open.length > 0 && (
        <ul className="mt-2 space-y-2">
          {open.map((e) => (
            <li key={e.id} className="rounded border border-amber-200 bg-white px-2 py-1.5 text-xs text-slate-700">
              {e.mine ? (
                <Link to={`/enquiries/${e.id}`} className="font-medium text-slate-900 underline">
                  {e.model ?? "Model not set"}
                </Link>
              ) : (
                <span className="font-medium text-slate-900">{e.model ?? "Model not set"}</span>
              )} · {e.stage} · with <span className="font-medium">{e.owner ?? "nobody"}</span>
              {e.branch && <> ({e.branch.replace(/^Rajesh Toyota\s*-\s*/i, "")})</>} · {ago(e.created_at)}
              {children && <div className="mt-1">{children(e)}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

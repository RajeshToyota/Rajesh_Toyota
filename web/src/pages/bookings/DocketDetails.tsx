import { useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { Loaded, inr } from "@/ui";

// What the consultant filled in the Welcome Docket on the mobile app: contact, registration and
// delivery, the documents photographed in the docket, accessories ordered, programmes and referrals,
// signatures. Folded away by default on the Booking page's Documents tab.

const DOC_LABELS: Record<string, string> = {
  photo: "Passport size photograph",
  aadhaar: "Aadhaar card",
  pan_or_voter_id: "PAN card / Voter ID",
  passport_or_driving_licence: "Passport / Driving licence",
  telephone_bill: "Telephone bill",
  salary_slips: "Latest 3 months' salary slips",
  form_16: "Form 16",
  bank_statement: "Bank statement (6 months)",
  it_returns: "IT returns (2 years)",
  balance_sheet: "Audited balance sheet / banker's verification / passbook",
  signature_verification: "Signature verification / down payment receipt / employer's certificate / board resolution",
  memorandum: "Memorandum of article / loan statement / proposal form",
  partnership_deed: "Partnership deed",
  partner_authority_letter: "Partner's authority letter",
  ncb_certificate: "NCB certificate",
  employment_letter: "Letter of employment",
  other: "Other",
};

const LABELS: Record<string, string> = {
  in_house: "In house",
  by_party: "By party",
  permanent: "Permanent",
  temporary: "Temporary",
  private: "Private",
  commercial: "Commercial",
  state: "State permit",
  all_india: "All India permit",
  residence: "Residence",
  office: "Office",
  cash: "Cash",
  card: "Credit card",
};
const label = (v: string | null | undefined) => (v ? (LABELS[v] ?? v) : null);

type Docket = Record<string, unknown> & {
  id: string;
  accessory_order_items: { accessory_id: string; name: string; part_no: string | null; qty: number; amount: number }[] | null;
  referrals: { name?: string; phone?: string; occupation?: string; car_owned?: string }[] | null;
};
type Doc = { id: string; doc_type: string; label: string | null; storage_path: string | null; collected_on_paper: boolean };

function D({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 border-b border-slate-100 py-1.5 text-sm last:border-0">
      <dt className="text-slate-500">{k}</dt>
      <dd className="col-span-2 text-slate-900">{v === null || v === undefined || v === "" ? "—" : v}</dd>
    </div>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-md border border-slate-200 p-3">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

export function DocketDetails({ bookingId }: { bookingId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-slate-100">
      <button type="button" onClick={() => setOpen(!open)} className="w-full px-4 py-2 text-left text-sm text-sky-700 hover:bg-slate-50">
        {open ? "▾ Hide what was filled in" : "▸ Show what was filled in"}
      </button>
      {open && <Details bookingId={bookingId} />}
    </div>
  );
}

function Details({ bookingId }: { bookingId: string }) {
  const q = useQuery(async () => {
    const docket = must(await supabase.from("welcome_dockets").select("*").eq("booking_id", bookingId).maybeSingle()) as Docket | null;
    const docs = docket
      ? (must(
          await supabase.from("docket_documents").select("id, doc_type, label, storage_path, collected_on_paper").eq("docket_id", docket.id).order("created_at"),
        ) as Doc[])
      : [];
    return { docket, docs };
  }, [bookingId]);

  const view = async (path: string) => {
    const { data } = await supabase.storage.from("booking-documents").createSignedUrl(path, 600);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
  };

  return (
    <Loaded q={q}>
      {({ docket: w, docs }) => {
        if (!w) return <p className="px-4 pb-3 text-sm text-slate-500">No docket yet.</p>;
        const s = (k: string) => (w[k] as string | null) ?? null;
        const items = w.accessory_order_items ?? [];
        return (
          <div className="grid gap-3 px-4 pb-4 lg:grid-cols-2">
            <Box title="Contact">
              <dl>
                <D k="Mobile" v={s("mobile")} />
                <D k="Phone" v={s("alt_phone")} />
                <D k="Email" v={s("email")} />
                <D k="Address" v={s("communication_address") ? `${s("communication_address")}${s("address_type") ? ` (${label(s("address_type"))})` : ""}` : null} />
                <D k="PIN" v={s("pin")} />
              </dl>
            </Box>
            <Box title="Registration and delivery">
              <dl>
                <D k="Father / husband" v={s("father_or_husband_name")} />
                <D k="Registration address" v={s("registration_address")} />
                <D k="Hypothecated to" v={s("hypothecated_to")} />
                <D k="Insurance" v={label(s("insurance_coverage"))} />
                <D k="Registration" v={[label(s("registration_period")), label(s("registration_use")), label(s("permit_type"))].filter(Boolean).join(" · ")} />
                <D k="RTO" v={s("rto_location")} />
                <D k="Special number" v={s("special_registration_number")} />
                <D k="Delivery" v={[s("delivery_at") ? new Date(s("delivery_at")!).toLocaleString("en-IN") : null, s("delivery_place")].filter(Boolean).join(" · ")} />
              </dl>
            </Box>
            <Box title="Documents in the docket">
              {docs.length === 0 ? (
                <p className="text-sm text-slate-400">None.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {docs.map((d) => (
                    <li key={d.id} className="flex justify-between gap-2">
                      <span>
                        {DOC_LABELS[d.doc_type] ?? d.doc_type}
                        {d.label ? ` — ${d.label}` : ""}
                      </span>
                      {d.storage_path ? (
                        <button type="button" className="text-sky-700 underline" onClick={() => view(d.storage_path!)}>
                          View
                        </button>
                      ) : (
                        <span className="text-slate-500">{d.collected_on_paper ? "On paper" : "—"}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Box>
            <Box title="Accessories ordered">
              {items.length === 0 ? (
                <p className="text-sm text-slate-400">None.</p>
              ) : (
                <table className="w-full text-sm">
                  <tbody>
                    {items.map((a) => (
                      <tr key={a.accessory_id} className="border-b border-slate-100">
                        <td className="py-1">
                          {a.name} <span className="text-xs text-slate-400">{a.part_no}</span>
                        </td>
                        <td className="py-1 text-right">× {a.qty}</td>
                        <td className="py-1 text-right">{inr(a.amount)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td className="py-1 font-medium">Total · advance {inr(w.accessories_advance as number)}</td>
                      <td />
                      <td className="py-1 text-right font-medium">{inr(w.accessories_total as number)}</td>
                    </tr>
                  </tbody>
                </table>
              )}
            </Box>
            <Box title="Programmes and referrals">
              <dl>
                <D
                  k="Interested in"
                  v={[w.utrust_interest && "U Trust", w.tconnect_interest && "T-Connect", w.extended_warranty_interest && "Extended warranty", w.smiles_interest && "Smiles Plus"]
                    .filter(Boolean)
                    .join(", ")}
                />
                {(w.referrals ?? []).map((r, i) => (
                  <D key={i} k={`Referral ${i + 1}`} v={[r.name, r.phone, r.occupation, r.car_owned].filter(Boolean).join(" · ")} />
                ))}
              </dl>
            </Box>
            <Box title="Terms and signatures">
              <dl>
                <D k="Order terms" v={w.terms_accepted ? "Accepted" : "Not yet"} />
                <D k="RTO terms" v={w.rto_terms_accepted ? "Accepted" : "Not yet"} />
                <D k="Customer signature" v={w.customer_signature_path ? "Signed" : "Not yet"} />
                <D k="Consultant signature" v={w.consultant_signature_path ? "Signed" : "Not yet"} />
              </dl>
            </Box>
          </div>
        );
      }}
    </Loaded>
  );
}

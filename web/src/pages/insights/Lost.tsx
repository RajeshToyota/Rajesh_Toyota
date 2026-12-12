import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { can } from "@/lib/rbac";
import { Loading } from "@/ui";
import { Segmented } from "./report";

// Lost sales explorer (docs/ui-briefs/14): the RTO and lost-to-competition reports in one place.
// "Bought elsewhere" lists everyone who touched us in the 12 months before registering a car from
// another dealer or brand, by consultant and model, with each customer's journey. "Enquiry match"
// is where the RTO and CTDMS dumps are uploaded and matched on mobile number.
const RtoLost = lazy(() => import("@/pages/crm/rto/RtoLostSalesPage"));
const Match = lazy(() => import("@/pages/crm/LostSales"));

export default function Lost() {
  const [params, setParams] = useSearchParams();
  const views = [
    ...(can("rpt_rto_lost_sales")
      ? [{ id: "rto" as const, label: "Bought elsewhere after touching us" }]
      : []),
    ...(can("rpt_lost_sales")
      ? [{ id: "match" as const, label: "Enquiry match & RTO uploads" }]
      : []),
  ];
  const view =
    views.find((v) => v.id === params.get("view"))?.id ?? views[0]?.id;
  if (!view)
    return (
      <p className="text-sm text-slate-500">You have no lost-sales reports.</p>
    );
  return (
    <div>
      {views.length > 1 && (
        <div className="mb-3">
          <Segmented
            value={view}
            onChange={(v) =>
              setParams(v === views[0].id ? {} : { view: v }, { replace: true })
            }
            options={views}
          />
        </div>
      )}
      <Suspense fallback={<Loading />}>
        {view === "rto" ? <RtoLost /> : <Match />}
      </Suspense>
    </div>
  );
}

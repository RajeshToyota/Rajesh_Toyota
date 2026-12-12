import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, Card, Chip, EmptyRow, Loaded, Table, Td, fmtDate, rpc, str, todayIst } from "@/ui";
import { OutletPicker } from "@/pages/ops/shared";

// Yard › Transit (docs/ui-briefs/13): cars TKM has invoiced that are still on the road, with the
// trailer, transporter and ETA from the dispatch file, and receiving each into a yard.

export default function Transit() {
  const [outlet, setOutlet] = useState("");
  return (
    <div>
      <div className="mb-3">
        <OutletPicker value={outlet} onChange={setOutlet} />
      </div>
      <TransitTab outlet={outlet} />
    </div>
  );
}

type TransitCar = {
  id: string;
  vin: string;
  outlet_id: string;
  location: string | null;
  tkm_invoice_date: string | null;
  outlets: { name: string } | null;
};
type TransitDetail = { vin: string; trailer_no: string | null; transporter: string | null; current_location: string | null; expected_arrival: string | null };

// Cars in transit with the dispatch details, and receiving them into a yard.
function TransitTab({ outlet }: { outlet: string }) {
  const canEdit = useRightGate("vehicle_location", "edit");
  const q = useQuery(async () => {
    let query = supabase.from("vehicles").select("id, vin, outlet_id, location, tkm_invoice_date, outlets(name)").eq("source", "transit").neq("status", "billed").eq("missing_from_report", false);
    if (outlet) query = query.eq("outlet_id", outlet);
    const cars = must(await query.order("tkm_invoice_date")) as unknown as TransitCar[];
    const details = cars.length
      ? (must(await supabase.from("vehicle_transit_details").select("vin, trailer_no, transporter, current_location, expected_arrival").in("vin", cars.map((c) => c.vin))) as TransitDetail[])
      : [];
    const yards = must(await supabase.from("yards").select("id, outlet_id, name").eq("is_active", true).neq("kind", "delivered").order("name")) as { id: string; outlet_id: string; name: string }[];
    return { cars, details: new Map(details.map((d) => [d.vin, d])), yards };
  }, [outlet]);
  const [file, setFile] = useState<string | null>(null);

  return (
    <>
      {canEdit && (
        <Card title="Import the dispatch file" note="CSV columns: vin, tkm_invoice_no, tkm_invoice_date, trailer_no, transporter, current_location, expected_arrival. The whole file is refused if a VIN is wrong.">
          <div className="flex items-center gap-2 px-3 py-2 text-sm">
            <input
              type="file"
              accept=".csv"
              className="text-xs"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const { parseCsv } = await import("@/lib/csv");
                const rows = parseCsv(await f.text());
                const head = rows[0].map((h) => h.trim().toLowerCase());
                const data = rows.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
                try {
                  const n = await rpc<number>("import_transit_details", { p_rows: data });
                  setFile(`${n} cars updated.`);
                  q.reload();
                } catch (err) {
                  setFile(err instanceof Error ? err.message : String(err));
                }
                e.target.value = "";
              }}
            />
            {file && <span className="text-slate-600">{file}</span>}
          </div>
        </Card>
      )}
      <Card title="In transit">
        <Loaded q={q}>
          {({ cars, details, yards }) => (
            <Table head={["VIN", "Branch", "TKM invoice", "Trailer / transporter", "Where now / ETA", ""]}>
              {cars.length === 0 ? (
                <EmptyRow cols={6} text="No cars in transit." />
              ) : (
                cars.map((c) => {
                  const d = details.get(c.vin);
                  return (
                    <tr key={c.id}>
                      <Td>
                        <span className="font-mono text-xs">{c.vin}</span>
                      </Td>
                      <Td muted>{c.outlets?.name}</Td>
                      <Td muted>{fmtDate(c.tkm_invoice_date)}</Td>
                      <Td muted>{[d?.trailer_no, d?.transporter].filter(Boolean).join(" · ") || "—"}</Td>
                      <Td muted>
                        {d?.current_location ?? "—"}
                        {d?.expected_arrival && (
                          <div className="text-xs">
                            ETA {fmtDate(d.expected_arrival)} {d.expected_arrival < todayIst() && <Chip tone="red">late</Chip>}
                          </div>
                        )}
                      </Td>
                      <Td>
                        {canEdit && (
                          <ActionForm
                            label="Received"
                            hidden={{}}
                            fields={[
                              { name: "yard", placeholder: "Yard", options: yards.filter((y) => y.outlet_id === c.outlet_id).map((y) => ({ id: y.id, name: y.name })), required: true, width: "w-32" },
                              { name: "driver", placeholder: "Driver", width: "w-24" },
                              { name: "papers", placeholder: "Papers", options: [{ id: "yes", name: "Papers OK" }, { id: "no", name: "Papers missing" }], width: "w-28" },
                            ]}
                            action={async (fd) => {
                              await rpc("receive_from_transit", {
                                p_vehicle_id: c.id,
                                p_yard_id: str(fd, "yard"),
                                p_driver: str(fd, "driver"),
                                p_paper_check: str(fd, "papers") ? str(fd, "papers") === "yes" : null,
                              });
                            }}
                          />
                        )}
                      </Td>
                    </tr>
                  );
                })
              )}
            </Table>
          )}
        </Loaded>
      </Card>
    </>
  );
}


import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { useQuery } from "@/lib/query";
import { useRightGate } from "@/lib/rbac";
import { ActionForm, Card, Chip, EmptyRow, ErrorBox, Loaded, RunButton, Table, Tabs, Td, fmtDate, fmtDateTime, inr, inputCls, rpc, rpcRows, str } from "@/ui";
import { carLine } from "./shared";

// The gate (docs/ui-briefs/10), on the security guard's phone: scan or type the gate-pass number,
// see the car, VIN, customer and the handover photo, then "Let out" (records the time) or "Stop"
// with a reason. record_gate_exit() still refuses a car that has not been handed over.

type Pass = {
  id: string;
  gate_pass_no: string;
  booking_id: string;
  outlet: string;
  customer_name: string;
  model: string | null;
  variant: string | null;
  color: string | null;
  vin: string;
  issued_at: string;
  issued_by: string | null;
  delivered: boolean;
  exited_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
};
type Lookup = {
  found: boolean;
  verdict: "go" | "stop";
  reason: string | null;
  gate_pass_no?: string;
  exited_at?: string | null;
  booking_id?: string;
  customer_name?: string;
  customer_mobile?: string | null;
  outlet?: string;
  car?: string;
  vin?: string | null;
  reg_no?: string | null;
  photo_path?: string | null;
  outstanding?: number | null;
  stops?: { reason: string; at: string }[];
  can_act?: boolean;
};
type Expected = { gate_pass_no: string; customer_name: string; car: string; vin: string | null; delivered_at: string | null; outlet: string };

const STOP_REASONS = ["Not the customer / no ID", "Car does not match", "Damage seen", "Paperwork missing"];

// The browser's barcode / QR reader where it exists (Chrome on Android); typing works everywhere.
type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const detectorCtor = () => (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        const Ctor = detectorCtor()!;
        const det = new Ctor({ formats: ["qr_code", "code_128", "code_39"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        video.current!.srcObject = stream;
        await video.current!.play();
        while (!stop) {
          const found = await det.detect(video.current!).catch(() => []);
          if (found[0]?.rawValue) {
            onCode(found[0].rawValue);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);
  return (
    <div className="mt-3 overflow-hidden rounded-xl bg-black">
      {error ? <p className="p-4 text-sm text-white">Camera not available: {error}</p> : <video ref={video} className="aspect-video w-full object-cover" muted playsInline />}
      <button type="button" onClick={onClose} className="w-full bg-slate-800 py-2 text-sm text-white">
        Close camera
      </button>
    </div>
  );
}

function GateCheck() {
  const [no, setNo] = useState("");
  const [scan, setScan] = useState(false);
  const [checked, setChecked] = useState<string | null>(null);
  const expected = useQuery(() => rpcRows<Expected>("gate_expected"), []);
  const look = (code: string) => {
    const c = code.trim().toUpperCase();
    setNo(c);
    setScan(false);
    setChecked(c || null);
  };
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-xl font-semibold text-slate-900">Gate</h1>
      <p className="text-sm text-slate-500">A car leaves only with a valid gate pass, after it has been handed over.</p>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          look(no);
        }}
      >
        <input
          value={no}
          onChange={(e) => setNo(e.target.value)}
          placeholder="Gate pass number"
          autoCapitalize="characters"
          className="min-h-14 min-w-0 flex-1 rounded-xl border-2 border-slate-300 px-4 font-mono text-lg uppercase"
        />
        <button type="submit" className="min-h-14 rounded-xl bg-slate-900 px-5 text-base font-semibold text-white">
          Check
        </button>
      </form>
      {detectorCtor() && !scan && (
        <button type="button" onClick={() => setScan(true)} className="mt-2 min-h-12 w-full rounded-xl border-2 border-dashed border-slate-300 text-base text-slate-700">
          📷 Scan the gate pass
        </button>
      )}
      {scan && <Scanner onCode={look} onClose={() => setScan(false)} />}
      {checked && <Verdict key={checked} no={checked} onDone={() => expected.reload()} onClear={() => { setChecked(null); setNo(""); }} />}
      <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-700">Expected at the gate</h2>
      <Loaded q={expected}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 py-6 text-center text-sm text-slate-400">No handed-over car is waiting to leave.</p>
          ) : (
            <ul className="space-y-2">
              {rows.map((x) => (
                <li key={x.gate_pass_no}>
                  <button type="button" onClick={() => look(x.gate_pass_no)} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-left hover:border-slate-400">
                    <p className="font-medium text-slate-900">{x.customer_name}</p>
                    <p className="text-sm text-slate-500">{x.car}</p>
                    <p className="text-xs text-slate-400">
                      <span className="font-mono">{x.gate_pass_no}</span>
                      {x.delivered_at && ` · handed over ${new Date(x.delivered_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Verdict({ no, onDone, onClear }: { no: string; onDone: () => void; onClear: () => void }) {
  const q = useQuery(() => rpc<Lookup>("gate_lookup", { p_no: no }, { refresh: false }), [no]);
  const photo = useQuery(async () => {
    const p = q.data?.photo_path;
    if (!p) return null;
    const { data } = await supabase.storage.from("booking-documents").createSignedUrl(p, 600);
    return data?.signedUrl ?? null;
  }, [q.data?.photo_path]);
  const [stopping, setStopping] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const act = async (fn: () => Promise<unknown>, text: string, ok: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setResult({ ok, text });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4">
      <Loaded q={q}>
        {(g) => {
          if (result) {
            return (
              <div className={`rounded-2xl p-6 text-center ${result.ok ? "bg-emerald-600" : "bg-red-600"} text-white`}>
                <p className="text-3xl font-bold">{result.ok ? "Let out" : "Stopped"}</p>
                <p className="mt-1 text-sm opacity-90">{result.text}</p>
                <button type="button" onClick={onClear} className="mt-4 min-h-12 rounded-xl bg-white/20 px-6 text-base font-semibold">
                  Next car
                </button>
              </div>
            );
          }
          const go = g.verdict === "go";
          return (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className={`px-5 py-4 text-white ${go ? "bg-emerald-600" : "bg-red-600"}`}>
                <p className="text-2xl font-bold">{go ? "OK to leave" : "Do not let out"}</p>
                <p className="text-sm opacity-90">{go ? "Check the customer and the car match below." : g.reason}</p>
              </div>
              {g.found && (
                <div className="space-y-3 p-5">
                  {photo.data ? (
                    <img src={photo.data} alt="Handover photo" className="max-h-64 w-full rounded-xl object-cover" />
                  ) : (
                    <p className="rounded-xl bg-slate-50 py-6 text-center text-sm text-slate-400">No handover photo</p>
                  )}
                  <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-base">
                    <dt className="text-slate-500">Customer</dt>
                    <dd className="font-semibold text-slate-900">{g.customer_name}</dd>
                    <dt className="text-slate-500">Car</dt>
                    <dd className="text-slate-900">{g.car}</dd>
                    <dt className="text-slate-500">VIN</dt>
                    <dd className="font-mono text-slate-900">{g.vin ?? "—"}</dd>
                    <dt className="text-slate-500">Reg. no.</dt>
                    <dd className="font-mono text-slate-900">{g.reg_no ?? "—"}</dd>
                    <dt className="text-slate-500">Gate pass</dt>
                    <dd className="font-mono text-slate-900">{g.gate_pass_no}</dd>
                    {Number(g.outstanding ?? 0) > 0 && (
                      <>
                        <dt className="text-slate-500">Outstanding</dt>
                        <dd className="font-semibold text-amber-700">{inr(g.outstanding)}</dd>
                      </>
                    )}
                  </dl>
                  {(g.stops ?? []).length > 0 && (
                    <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                      Stopped before:
                      {g.stops!.map((s) => (
                        <p key={s.at}>
                          {fmtDateTime(s.at)} · {s.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {error && (
                <div className="px-5">
                  <ErrorBox message={error} />
                </div>
              )}
              {g.can_act !== false && (
                <div className="space-y-2 border-t border-slate-100 p-5">
                  {stopping ? (
                    <>
                      <div className="flex flex-wrap gap-2">
                        {STOP_REASONS.map((r) => (
                          <button key={r} type="button" onClick={() => setReason(r)} className={`rounded-full border px-3 py-2 text-sm ${reason === r ? "border-red-600 bg-red-600 text-white" : "border-slate-300 text-slate-700"}`}>
                            {r}
                          </button>
                        ))}
                      </div>
                      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is the car stopped?" className="min-h-12 w-full rounded-xl border-2 border-slate-300 px-3 text-base" />
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setStopping(false)} className="min-h-14 flex-1 rounded-xl border-2 border-slate-300 text-base">
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={busy || !reason.trim()}
                          onClick={() => act(() => rpc("gate_stop", { p_no: no, p_reason: reason.trim() }), reason.trim(), false)}
                          className="min-h-14 flex-1 rounded-xl bg-red-600 text-base font-semibold text-white disabled:opacity-40"
                        >
                          Record stop
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setStopping(true)} className="min-h-14 flex-1 rounded-xl border-2 border-red-600 text-base font-semibold text-red-700">
                        Stop
                      </button>
                      {go && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => act(() => rpc("record_gate_exit", { p_gate_pass_no: no }), `${g.customer_name} · ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`, true)}
                          className="min-h-14 flex-[2] rounded-xl bg-emerald-600 text-lg font-semibold text-white disabled:opacity-40"
                        >
                          Let out
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}

export default function GatePass() {
  const [tab, setTab] = useState("gate");
  return (
    <div>
      <Tabs current={tab} onChange={setTab} tabs={[{ id: "gate", label: "At the gate" }, { id: "passes", label: "Gate passes" }]} />
      {tab === "gate" ? <GateCheck /> : <GateHistory />}
    </div>
  );
}

// Every gate pass issued, with the prints and the revert of a handover.
function GateHistory() {
  const [since, setSince] = useState(() => new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10));
  const q = useQuery(() => rpcRows<Pass>("gate_pass_list", { p_since: since }), [since]);
  const canExit = useRightGate("gate_pass", "edit");

  return (
    <div>
      <Card
        title="Gate passes"
        aside={
          <label className="flex items-center gap-2 text-xs text-slate-500">
            Since <input type="date" value={since} onChange={(e) => setSince(e.target.value)} className={inputCls} />
          </label>
        }
      >
        <Loaded q={q}>
          {(rows) => (
            <Table head={["Gate pass", "Customer", "Car", "Issued", "Status", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={6} text="No gate passes in this period." />
              ) : (
                rows.map((g) => (
                  <tr key={g.id} className={g.voided_at ? "opacity-50" : ""}>
                    <Td>
                      <span className="font-mono">{g.gate_pass_no}</span>
                    </Td>
                    <Td>
                      <Link to={`/bookings/${g.booking_id}`} className="hover:underline">
                        {g.customer_name}
                      </Link>
                      <div className="text-xs text-slate-500">{g.outlet}</div>
                    </Td>
                    <Td>
                      {carLine(g)}
                      <div className="font-mono text-xs text-slate-500">{g.vin}</div>
                    </Td>
                    <Td muted>
                      {fmtDateTime(g.issued_at)}
                      <div className="text-xs">{g.issued_by}</div>
                    </Td>
                    <Td>
                      {g.voided_at ? (
                        <Chip>Cancelled: {g.void_reason}</Chip>
                      ) : g.exited_at ? (
                        <Chip tone="emerald">Left {fmtDateTime(g.exited_at)}</Chip>
                      ) : g.delivered ? (
                        <Chip tone="blue">Handed over, at the gate</Chip>
                      ) : (
                        <Chip tone="amber">Waiting for handover</Chip>
                      )}
                    </Td>
                    <Td>
                      {!g.voided_at && (
                        <div className="flex flex-col gap-1">
                          <RunButton tone="light" label="Gate pass" run={() => printPass(g, "gate")} />
                          <RunButton tone="light" label="No dues" run={() => printPass(g, "nodues")} />
                          {canExit && g.delivered && !g.exited_at && (
                            <ActionForm
                              tone="danger"
                              label="Revert delivery"
                              hidden={{}}
                              fields={[{ name: "why", placeholder: "Reason", required: true, width: "w-32" }]}
                              action={async (fd) => {
                                await rpc("revert_delivered", { p_booking_id: g.booking_id, p_reason: str(fd, "why") });
                              }}
                            />
                          )}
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
    </div>
  );
}

// The printed gate pass, or the No-Dues certificate with what was paid (Techwheels' gate-pass and
// no-dues PDFs), opened in a new window for the browser's print.
async function printPass(g: Pass, kind: "gate" | "nodues") {
  const [due] = await rpcRows<{ deal_amount: number; do_amount: number; other_cleared: number; due: number }>("booking_due", { p_booking_id: g.booking_id });
  if (kind === "nodues" && due && due.due > 0) {
    throw new Error(`₹${Math.round(due.due).toLocaleString("en-IN")} is still due; no No-Dues certificate yet`);
  }
  const w = window.open("", "_blank");
  if (!w) return;
  const car = carLine(g);
  const { toDataURL } = await import("qrcode");
  const qr = kind === "gate" ? await toDataURL(g.gate_pass_no, { margin: 1, width: 160 }) : "";
  const body =
    kind === "gate"
      ? `<img src="${qr}" alt="" style="float:right;width:120px"><h2>Gate Pass ${g.gate_pass_no}</h2><p>Customer: <b>${g.customer_name}</b></p><p>Car: ${car}<br>VIN: ${g.vin}</p>
         <p>Issued ${fmtDateTime(g.issued_at)} by ${g.issued_by ?? ""}</p><p style="margin-top:60px">Security ________ &nbsp;&nbsp; Customer ________</p>`
      : `<h2>No-Dues Certificate</h2><p>This is to certify that <b>${g.customer_name}</b> has paid in full for ${car} (VIN ${g.vin}).</p>
         <table border="1" cellpadding="6" style="border-collapse:collapse"><tr><td>Deal amount</td><td>${inr(due?.deal_amount)}</td></tr>
         <tr><td>Loan (DO)</td><td>${inr(due?.do_amount)}</td></tr><tr><td>Paid by the customer</td><td>${inr(due?.other_cleared)}</td></tr>
         <tr><td>Due</td><td>${inr(due?.due)}</td></tr></table><p>Date: ${fmtDate(new Date().toISOString())}</p><p style="margin-top:60px">Accounts ________</p>`;
  w.document.write(`<!doctype html><html><head><title>${kind === "gate" ? g.gate_pass_no : "No dues"}</title>
    <style>body{font-family:Arial,sans-serif;margin:40px;font-size:14px}</style></head><body><p>Rajesh Toyota · ${g.outlet}</p>${body}<script>window.print()</script></body></html>`);
  w.document.close();
}

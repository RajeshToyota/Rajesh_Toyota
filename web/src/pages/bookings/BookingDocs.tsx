import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { imagesToPdf } from "@/lib/images-pdf";
import { useRightGate } from "@/lib/rbac";
import { Card, Chip, EmptyRow, Loaded, PageHeader, RunButton, Select, Table, Td, fmtDateTime, inputCls, rpc, rpcRows } from "@/ui";

type BoardRow = { booking_id: string; customer_name: string; customer_mobile: string | null; ctdms_order_no: string | null; outlet: string; consultant: string; status: string; groups: number; complete: number; pending_review: number };
type Group = { grp: string; label: string; needed: number | null; have: number | null; complete: boolean; doc_types: string[]; missing: string[] };
type Doc = { id: string; doc_type: string; storage_path: string; status: string; rejection_reason: string | null; provided_by: string; uploaded_at: string; employees: { name: string } | null };
type DocType = { code: string; label: string; grp: string };

// Techwheels' Booking Docs: every document a booking needs, in groups whose rules follow the deal
// (company purchase, exchange, finance, BH registration, schemes, invoicing).
export default function BookingDocs() {
  const [search, setSearch] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const board = useQuery(() => rpcRows<BoardRow>("booking_docs_board", { p_search: search || null, p_only_pending: pendingOnly }), [search, pendingOnly]);

  return (
    <div>
      <PageHeader
        title="Booking Docs"
        note="Address proof needs any two; documents from the Welcome Docket and the finance file count too. Uploads by staff with Booking Docs: edit are approved at once."
        actions={
          <>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} /> Waiting for review
            </label>
            <input className={inputCls} placeholder="Customer, mobile or order no." value={search} onChange={(e) => setSearch(e.target.value)} />
          </>
        }
      />
      <Card>
        <Loaded q={board}>
          {(rows) => (
            <Table head={["Customer", "Order", "Branch", "Groups", "To review", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={6} text="No open bookings match." />
              ) : (
                rows.flatMap((r) => [
                  <tr key={r.booking_id}>
                    <Td>
                      <Link to={`/bookings/${r.booking_id}?tab=documents`} className="font-medium text-slate-900 hover:underline">
                        {r.customer_name}
                      </Link>
                      <div className="text-xs text-slate-500">
                        {r.customer_mobile} · {r.consultant}
                      </div>
                    </Td>
                    <Td muted>{r.ctdms_order_no ?? "—"}</Td>
                    <Td muted>{r.outlet}</Td>
                    <Td>
                      <Chip tone={r.complete === r.groups ? "emerald" : "amber"}>
                        {r.complete}/{r.groups}
                      </Chip>
                    </Td>
                    <Td>{r.pending_review > 0 ? <Chip tone="blue">{r.pending_review}</Chip> : ""}</Td>
                    <Td>
                      <button type="button" className="text-sm text-blue-700 hover:underline" onClick={() => setOpen(open === r.booking_id ? null : r.booking_id)}>
                        {open === r.booking_id ? "Close" : "Documents"}
                      </button>
                    </Td>
                  </tr>,
                  open === r.booking_id && (
                    <tr key={`${r.booking_id}-docs`}>
                      <td colSpan={6} className="bg-slate-50 px-3 py-3">
                        <BookingFile bookingId={r.booking_id} />
                      </td>
                    </tr>
                  ),
                ])
              )}
            </Table>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

export function BookingFile({ bookingId, onChange }: { bookingId: string; onChange?: () => void }) {
  const canReview = useRightGate("booking_docs", "approve");
  const canRemove = useRightGate("booking_docs", "edit");
  const data = useQuery(async () => {
    const [groups, docs, types] = await Promise.all([
      rpcRows<Group>("required_doc_groups", { p_booking_id: bookingId }),
      supabase
        .from("booking_documents")
        .select("id, doc_type, storage_path, status, rejection_reason, provided_by, uploaded_at, employees!booking_documents_uploaded_by_fkey(name)")
        .eq("booking_id", bookingId)
        .order("uploaded_at", { ascending: false }),
      supabase.from("booking_document_types").select("code, label, grp").eq("is_active", true).order("sort_order"),
    ]);
    return { groups, docs: must(docs) as unknown as Doc[], types: must(types) as DocType[] };
  }, [bookingId]);
  const [docType, setDocType] = useState("");
  const [onePdf, setOnePdf] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [upError, setUpError] = useState<string | null>(null);

  // Photos of one document become a single PDF (one page each) unless the box is unticked.
  async function upload(input: HTMLInputElement) {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (!files.length || !docType) return;
    setUpError(null);
    try {
      const images = files.filter((f) => f.type.startsWith("image/"));
      let blobs: { name: string; body: Blob }[] = files.map((f) => ({ name: f.name, body: f }));
      if (onePdf && images.length > 1 && images.length === files.length) {
        setBusy(`Making a ${images.length}-page PDF…`);
        blobs = [{ name: `${docType}.pdf`, body: await imagesToPdf(images) }];
      }
      for (const [i, f] of blobs.entries()) {
        setBusy(`Uploading ${i + 1} of ${blobs.length}…`);
        const path = `${bookingId}/docs/${docType}-${Date.now()}-${f.name.replace(/[^\w.-]+/g, "_")}`;
        const up = await supabase.storage.from("booking-documents").upload(path, f.body, { contentType: f.body.type || undefined });
        if (up.error) throw new Error(up.error.message);
        await rpc("add_booking_document", { p_booking_id: bookingId, p_doc_type: docType, p_storage_path: path }, { refresh: false });
      }
      setDocType("");
      data.reload();
      onChange?.();
    } catch (err) {
      setUpError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Loaded q={data}>
      {({ groups, docs, types }) => {
        const label = (c: string) => types.find((t) => t.code === c)?.label ?? c;
        return (
          <div className="space-y-3">
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
              {groups.map((g) => (
                <li key={g.grp} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${g.complete ? "bg-emerald-600 text-white" : "border-2 border-amber-400 text-amber-600"}`}>
                    {g.complete ? "✓" : ""}
                  </span>
                  <span className="min-w-40 flex-1">
                    <span className="font-medium text-slate-900">{g.label}</span>
                    {g.needed != null && (
                      <span className={`ml-2 text-xs ${g.complete ? "text-emerald-700" : "text-amber-700"}`}>
                        {Math.min(g.have ?? 0, g.needed)} of {g.needed}
                      </span>
                    )}
                    {!g.complete && g.missing.length > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {g.missing.map((m) =>
                          types.some((t) => t.code === m) ? (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setDocType(m)}
                              className={`rounded border px-1.5 py-0.5 text-xs ${docType === m ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
                            >
                              + {label(m)}
                            </button>
                          ) : (
                            <span key={m} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{label(m)}</span>
                          ),
                        )}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Select value={docType} onChange={setDocType} placeholder="Which document?" options={types.map((t) => ({ id: t.code, name: t.label }))} />
                <label className={`cursor-pointer rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white ${!docType || busy ? "pointer-events-none opacity-40" : ""}`}>
                  Take photos
                  <input type="file" accept="image/*" capture="environment" multiple className="hidden" disabled={!docType || !!busy} onChange={(e) => upload(e.target)} />
                </label>
                <label className={`cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 ${!docType || busy ? "pointer-events-none opacity-40" : ""}`}>
                  Choose files
                  <input type="file" accept="image/*,application/pdf" multiple className="hidden" disabled={!docType || !!busy} onChange={(e) => upload(e.target)} />
                </label>
                <label className="flex items-center gap-1 text-xs text-slate-600">
                  <input type="checkbox" checked={onePdf} onChange={(e) => setOnePdf(e.target.checked)} /> Several photos make one PDF
                </label>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {busy ? busy : "Pick the document, then photograph each page (front and back count as two pages)."}
              </p>
              {upError && <p className="mt-1 text-xs text-red-600">{upError}</p>}
            </div>
            <Table head={["Document", "Status", "Uploaded", ""]}>
              {docs.length === 0 ? (
                <EmptyRow cols={4} text="No documents uploaded here yet (docket and finance documents are counted from their own pages)." />
              ) : (
                docs.map((d) => (
                  <tr key={d.id}>
                    <Td>
                      <button
                        type="button"
                        className="text-blue-700 hover:underline"
                        onClick={async () => {
                          const { data: s } = await supabase.storage.from("booking-documents").createSignedUrl(d.storage_path, 600);
                          if (s?.signedUrl) window.open(s.signedUrl, "_blank");
                        }}
                      >
                        {label(d.doc_type)}
                      </button>
                    </Td>
                    <Td>
                      <Chip tone={d.status === "approved" ? "emerald" : d.status === "rejected" ? "red" : "blue"}>{d.status}</Chip>
                      {d.rejection_reason && <div className="text-xs text-red-600">{d.rejection_reason}</div>}
                    </Td>
                    <Td muted>
                      {fmtDateTime(d.uploaded_at)}
                      <div className="text-xs">{d.employees?.name ?? d.provided_by}</div>
                    </Td>
                    <Td>
                      <div className="flex gap-1">
                        {canReview && d.status === "pending" && (
                          <>
                            <RunButton label="Approve" run={async () => { await rpc("review_booking_document", { p_document_id: d.id, p_approve: true }); data.reload(); }} />
                            <RunButton
                              tone="danger"
                              label="Reject"
                              run={async () => {
                                const reason = window.prompt("Why is it rejected?");
                                if (!reason) return;
                                await rpc("review_booking_document", { p_document_id: d.id, p_approve: false, p_reason: reason });
                                data.reload();
                              }}
                            />
                          </>
                        )}
                        {canRemove && (
                          <RunButton
                            tone="light"
                            label="Remove"
                            run={async () => {
                              const reason = window.prompt("Why remove it?");
                              if (!reason) return;
                              const path = await rpc<string>("remove_booking_document", { p_document_id: d.id, p_reason: reason });
                              await supabase.storage.from("booking-documents").remove([path]);
                              data.reload();
                            }}
                          />
                        )}
                      </div>
                    </Td>
                  </tr>
                ))
              )}
            </Table>
          </div>
        );
      }}
    </Loaded>
  );
}

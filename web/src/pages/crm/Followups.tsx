import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@/lib/query";
import { ActionForm, Card, Chip, EmptyRow, Loaded, PageHeader, Table, Tabs, Td, fmtDateTime, rpc, rpcRows, str, todayIst } from "@/ui";
import { CHANNELS, OUTCOMES, TEMPS, label, localDateTime, toIso } from "./shared";

type Row = {
  enquiry_id: string;
  customer_name: string;
  mobile: string;
  model: string | null;
  temperature: string;
  stage: string;
  source: string | null;
  assigned_to: string;
  enquiry_date: string;
  d1_due: string;
  d1_done_at: string | null;
  d4_due: string;
  d4_done_at: string | null;
  d7_due: string;
  d7_done_at: string | null;
  current_day: 1 | 4 | 7 | null;
  current_due: string | null;
  next_followup_at: string | null;
  last_outcome: string | null;
  last_note: string | null;
  followups: number;
};
type History = { id: string; created_at: string; employee: string; channel: string; outcome: string; note: string | null; temperature: string | null };

const tempTone = (t: string) => (t === "HOT" ? "red" : t === "WRM" ? "amber" : "blue");
const shortDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// CRM follow-up cadence: every open enquiry is followed up on Day 1, Day 4 and Day 7 after the enquiry date.
// The Nth contact logged fills the Nth slot; the first open slot is the one due now.
export default function Followups() {
  const [when, setWhen] = useState("today");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery(() => rpcRows<Row>("crm_followups", { p_when: when }), [when]);
  const today = todayIst();

  return (
    <div>
      <PageHeader title="CRM Follow-ups" note="Every open enquiry is followed up on Day 1, Day 4 and Day 7 after the enquiry date. Log each contact to tick off the day." />
      <Tabs
        current={when}
        onChange={setWhen}
        tabs={[
          { id: "today", label: "Due today" },
          { id: "overdue", label: "Overdue" },
          { id: "day1", label: "Day 1" },
          { id: "day4", label: "Day 4" },
          { id: "day7", label: "Day 7" },
          { id: "upcoming", label: "Next 7 days" },
          { id: "done", label: "Cadence done" },
          { id: "all", label: "All open" },
        ]}
      />
      <Card>
        <Loaded q={q}>
          {(rows) => (
            <Table head={["Customer", "Interest", "Enquiry date", "Day 1", "Day 4", "Day 7", "Last contact", "Owner", ""]}>
              {rows.length === 0 ? (
                <EmptyRow cols={9} text="Nothing due. Well done." />
              ) : (
                rows.flatMap((r) => [
                  <tr key={r.enquiry_id}>
                    <Td>
                      <Link to={`/enquiries/${r.enquiry_id}`} className="font-medium hover:underline">
                        {r.customer_name}
                      </Link>
                      <div className="text-xs text-slate-500">
                        <a href={`tel:${r.mobile}`} className="hover:underline">
                          {r.mobile}
                        </a>
                        {" · "}
                        <a href={`https://wa.me/91${r.mobile}`} target="_blank" rel="noreferrer" className="hover:underline">
                          WhatsApp
                        </a>
                      </div>
                    </Td>
                    <Td>
                      {r.model ?? "—"} <Chip tone={tempTone(r.temperature)}>{label(TEMPS, r.temperature)}</Chip>
                      <div className="text-xs text-slate-500">{[r.stage, r.source].filter(Boolean).join(" · ")}</div>
                    </Td>
                    <Td muted>{shortDate(r.enquiry_date)}</Td>
                    <Slot due={r.d1_due} doneAt={r.d1_done_at} current={r.current_day === 1} today={today} />
                    <Slot due={r.d4_due} doneAt={r.d4_done_at} current={r.current_day === 4} today={today} />
                    <Slot due={r.d7_due} doneAt={r.d7_done_at} current={r.current_day === 7} today={today} />
                    <Td muted>
                      {r.last_outcome ? label(OUTCOMES, r.last_outcome) : "Never"}
                      {r.last_note && <div className="max-w-xs truncate text-xs">{r.last_note}</div>}
                      <div className="text-xs">{r.followups} logged</div>
                      {r.current_day === null && r.next_followup_at && <div className="text-xs">Next: {fmtDateTime(r.next_followup_at)}</div>}
                    </Td>
                    <Td muted>{r.assigned_to}</Td>
                    <Td>
                      <button type="button" onClick={() => setOpen(open === r.enquiry_id ? null : r.enquiry_id)} className="text-xs text-slate-700 underline">
                        {open === r.enquiry_id ? "Close" : r.current_day ? `Log Day ${r.current_day}` : "Log contact"}
                      </button>
                    </Td>
                  </tr>,
                  open === r.enquiry_id ? (
                    <tr key={`${r.enquiry_id}-log`}>
                      <td colSpan={9} className="bg-slate-50 px-3 py-3">
                        <LogForm enquiryId={r.enquiry_id} temperature={r.temperature} nextDue={r.current_day === 1 ? r.d4_due : r.current_day === 4 ? r.d7_due : null} />
                        <HistoryList enquiryId={r.enquiry_id} />
                      </td>
                    </tr>
                  ) : null,
                ])
              )}
            </Table>
          )}
        </Loaded>
      </Card>
      <p className="text-xs text-slate-400">
        Click a name for the whole enquiry. Your day in one list: <Link to="/my-day" className="underline">My day</Link>.
      </p>
    </div>
  );
}

// One cadence slot: ticked with the date it was done, or its due date (red when missed, bold when it is today's).
function Slot({ due, doneAt, current, today }: { due: string; doneAt: string | null; current: boolean; today: string }) {
  if (doneAt) {
    return (
      <Td>
        <Chip tone="emerald">✓ Done</Chip>
        <div className="text-xs text-slate-500">{new Date(doneAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</div>
      </Td>
    );
  }
  const missed = due < today;
  return (
    <Td>
      {current ? (
        <Chip tone={missed ? "red" : due === today ? "amber" : "slate"}>{missed ? "Overdue" : due === today ? "Due today" : "Upcoming"}</Chip>
      ) : (
        <span className="text-xs text-slate-400">Pending</span>
      )}
      <div className={`text-xs ${current && missed ? "font-medium text-red-700" : "text-slate-500"}`}>{shortDate(due)}</div>
    </Td>
  );
}

function LogForm({ enquiryId, temperature, nextDue }: { enquiryId: string; temperature: string; nextDue: string | null }) {
  // Next date defaults to the next cadence day (11 am), or tomorrow once that day has passed or after Day 7.
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setHours(11, 0, 0, 0);
  const cadence = nextDue ? new Date(`${nextDue}T11:00:00`) : null;
  const next = cadence && cadence > tomorrow ? cadence : tomorrow;
  return (
    <ActionForm
      label="Save"
      hidden={{}}
      fields={[
        { name: "channel", placeholder: "How", options: CHANNELS, required: true, width: "w-36" },
        { name: "outcome", placeholder: "Outcome", options: OUTCOMES, required: true, width: "w-44" },
        { name: "temperature", placeholder: "Temperature", options: TEMPS, width: "w-28" },
        { name: "next", placeholder: "Next", type: "datetime-local", initial: localDateTime(next), width: "w-44" },
        { name: "note", placeholder: "What was said", width: "w-72" },
      ]}
      action={async (fd) => {
        const outcome = str(fd, "outcome");
        await rpc("log_followup", {
          p_enquiry_id: enquiryId,
          p_channel: str(fd, "channel"),
          p_outcome: outcome,
          p_note: str(fd, "note"),
          p_next_at: outcome === "not_interested" ? null : toIso(str(fd, "next")),
          p_temperature: str(fd, "temperature") ?? temperature,
        });
      }}
    />
  );
}

function HistoryList({ enquiryId }: { enquiryId: string }) {
  const q = useQuery(() => rpcRows<History>("enquiry_followup_history", { p_enquiry_id: enquiryId }), [enquiryId]);
  if (!q.data?.length) return null;
  return (
    <ul className="mt-3 space-y-1 text-xs text-slate-600">
      {q.data.map((h) => (
        <li key={h.id}>
          <span className="text-slate-400">{fmtDateTime(h.created_at)}</span> · {h.employee} · {label(CHANNELS, h.channel)} ·{" "}
          <span className="font-medium">{label(OUTCOMES, h.outcome)}</span>
          {h.note && <> · {h.note}</>}
        </li>
      ))}
    </ul>
  );
}

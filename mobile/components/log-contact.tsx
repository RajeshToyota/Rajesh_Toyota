import { useState } from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { rpc, rpcRows } from "@/lib/rpc";
import { CHANNELS, OUTCOMES, TEMPS, label } from "@/lib/crm-options";
import { Button, Choice, Field, WhenPicker, fmtDateTime, useAction } from "@/components/ui";

// Log a call / visit / WhatsApp against an enquiry and set the next follow-up (log_followup).
// Used on My day, My Follow-ups and the customer page.
type History = { id: string; created_at: string; employee: string; channel: string; outcome: string; note: string | null };

export function LogContact({ enquiryId, temperature: current, onSaved, showHistory = true }: { enquiryId: string; temperature: string; onSaved: () => void; showHistory?: boolean }) {
  const tomorrow = new Date(`${new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000).toISOString().slice(0, 10)}T11:00:00+05:30`).toISOString();
  const [channel, setChannel] = useState<string | null>("call");
  const [outcome, setOutcome] = useState<string | null>(null);
  const [temperature, setTemperature] = useState<string | null>(current);
  const [next, setNext] = useState<string | null>(tomorrow);
  const [note, setNote] = useState("");
  const { busy, run } = useAction();
  const history = useQuery({
    queryKey: ["followup-history", enquiryId],
    queryFn: () => rpcRows<History>("enquiry_followup_history", { p_enquiry_id: enquiryId }),
  });

  return (
    <View className="mt-3 gap-3 border-t border-slate-100 pt-3">
      <Choice label="How" options={CHANNELS} value={channel} onChange={setChannel} required />
      <Choice label="Outcome" options={OUTCOMES} value={outcome} onChange={setOutcome} required />
      <Choice label="Temperature" options={TEMPS} value={temperature} onChange={setTemperature} />
      {outcome !== "not_interested" && <WhenPicker label="Next follow-up" value={next} onChange={setNext} />}
      <Field label="What was said" value={note} onChangeText={setNote} multiline />
      <Button
        label="Save"
        busy={busy === "save"}
        disabled={!channel || !outcome}
        onPress={() =>
          run(
            "save",
            () =>
              rpc("log_followup", {
                p_enquiry_id: enquiryId,
                p_channel: channel,
                p_outcome: outcome,
                p_note: note.trim() || null,
                p_next_at: outcome === "not_interested" ? null : next,
                p_temperature: temperature ?? current,
              }),
            onSaved,
          )
        }
      />
      {showHistory && (history.data ?? []).length > 0 && (
        <View className="gap-1">
          <Text className="text-xs font-medium text-slate-500">History</Text>
          {history.data!.map((h) => (
            <Text key={h.id} className="text-xs text-slate-600">
              {fmtDateTime(h.created_at)} · {h.employee} · {label(CHANNELS, h.channel)} · {label(OUTCOMES, h.outcome)}
              {h.note ? ` · ${h.note}` : ""}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

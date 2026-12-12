import { useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { TEMPS, label } from "@/lib/crm-options";
import { markEnquiryLost } from "@/lib/enquiries";
import { Chip, ErrorText, Loading, callPhone, fmtDate, fmtDateTime, whatsApp, type Tone } from "@/components/ui";
import { LogContact } from "@/components/log-contact";

// The customer page (docs/ui-briefs/17): who they are, what they want, where the Day 1 / 4 / 7 calls
// stand, every touch so far, and the next step — call, log, quote, book — in thumb reach.
type Detail = {
  enquiry: {
    id: string;
    created_at: string;
    stage: "open" | "quoted" | "booked" | "lost";
    lost_reason: string | null;
    temperature: string;
    source: string | null;
    test_drive_given: boolean;
    notes: string | null;
    next_followup_at: string | null;
    model: string | null;
    fuel: string | null;
    variant: string | null;
    color: string | null;
    outlet: string | null;
    owner: string | null;
  };
  customer: { id: string; name: string; mobile: string; email: string | null; address: string | null };
  cadence: { day: number; due: string; done_at: string | null }[];
  can_work: boolean;
  timeline: { at: string; kind: string; title: string; detail: string | null; by_name: string | null; ref: string | null }[];
};

const STAGE: Record<string, { tone: Tone; name: string }> = {
  open: { tone: "blue", name: "Open" },
  quoted: { tone: "amber", name: "Quoted" },
  booked: { tone: "emerald", name: "Booked" },
  lost: { tone: "slate", name: "Lost" },
};
const DOT: Record<string, string> = {
  created: "bg-slate-900",
  walkin: "bg-sky-500",
  followup: "bg-slate-500",
  test_drive: "bg-violet-500",
  quote: "bg-amber-500",
  booking: "bg-emerald-600",
  website: "bg-red-500",
  website_price: "bg-red-300",
  lost: "bg-slate-400",
};
const dayMonth = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const LOST = ["Booked another brand", "Bought from another Toyota dealer", "Budget / price", "Finance not approved", "Postponed purchase"];

export default function CustomerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [logging, setLogging] = useState(false);
  const q = useQuery({ queryKey: ["enquiry-detail", id], queryFn: () => rpc<Detail>("enquiry_detail", { p_enquiry_id: id }) });
  const d = q.data;
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

  if (!d) {
    return (
      <View className="flex-1 bg-slate-50 p-4">
        <ErrorText message={q.error?.message} />
        {q.isLoading && <Loading />}
      </View>
    );
  }
  const e = d.enquiry;
  const active = e.stage === "open" || e.stage === "quoted";
  const car = [e.model, e.variant, e.fuel, e.color].filter(Boolean).join(" · ");

  function markLost() {
    Alert.alert("Why was it lost?", undefined, [
      ...LOST.map((r) => ({ text: r, onPress: () => markEnquiryLost(e.id, r).then(() => q.refetch()).catch((err) => Alert.alert("Could not save", err.message)) })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  return (
    <View className="flex-1 bg-slate-50">
      <Stack.Screen options={{ title: d.customer.name }} />
      <ScrollView contentContainerClassName="p-4 gap-3 pb-32" refreshControl={<RefreshControl refreshing={q.isFetching && !q.isLoading} onRefresh={() => q.refetch()} />}>
        <View className="rounded-xl border border-slate-200 bg-white p-4">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text className="text-xl font-semibold text-slate-900">{d.customer.name}</Text>
              <Text className="text-base text-slate-600">{d.customer.mobile}</Text>
            </View>
            <View className="items-end gap-1">
              <Chip tone={STAGE[e.stage]?.tone}>{STAGE[e.stage]?.name ?? e.stage}</Chip>
              <Chip tone={e.temperature === "HOT" ? "red" : e.temperature === "WRM" ? "amber" : "blue"}>{label(TEMPS, e.temperature)}</Chip>
            </View>
          </View>
          <View className="mt-3 flex-row gap-2">
            <Big label="Call" onPress={() => callPhone(d.customer.mobile)} primary />
            <Big label="WhatsApp" onPress={() => whatsApp(d.customer.mobile, `Namaste ${d.customer.name.split(" ")[0]}, `)} />
          </View>
        </View>

        <View className="rounded-xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">Wants</Text>
          <Text className="mt-1 text-base text-slate-900">{car || "Car not chosen yet"}</Text>
          <Text className="text-sm text-slate-500">
            {[e.source, e.test_drive_given ? "Test drive done" : "No test drive yet", e.owner, `since ${fmtDate(e.created_at)}`].filter(Boolean).join(" · ")}
          </Text>
          {e.notes ? <Text className="mt-2 text-sm text-slate-600">“{e.notes}”</Text> : null}
          {e.stage === "lost" && e.lost_reason ? <Text className="mt-2 text-sm text-slate-600">Lost: {e.lost_reason}</Text> : null}
        </View>

        {d.cadence.length > 0 && active && (
          <View className="rounded-xl border border-slate-200 bg-white p-4">
            <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">Follow-up calls</Text>
            <View className="mt-2 flex-row gap-2">
              {d.cadence.map((c) => {
                const late = !c.done_at && c.due < today;
                return (
                  <View key={c.day} className={`flex-1 rounded-lg p-2 ${c.done_at ? "bg-emerald-50" : late ? "bg-red-50" : "bg-slate-50"}`}>
                    <Text className={`text-sm font-semibold ${c.done_at ? "text-emerald-800" : late ? "text-red-700" : "text-slate-700"}`}>Day {c.day}</Text>
                    <Text className="text-xs text-slate-500">{c.done_at ? `Done ${dayMonth(c.done_at)}` : `${late ? "Was due" : "Due"} ${dayMonth(c.due)}`}</Text>
                  </View>
                );
              })}
            </View>
            {e.next_followup_at && <Text className="mt-2 text-sm text-slate-600">Next: {fmtDateTime(e.next_followup_at)}</Text>}
          </View>
        )}

        {logging && d.can_work && (
          <View className="rounded-xl border border-slate-200 bg-white p-4">
            <LogContact
              enquiryId={e.id}
              temperature={e.temperature}
              showHistory={false}
              onSaved={() => {
                setLogging(false);
                q.refetch();
              }}
            />
          </View>
        )}

        <View className="rounded-xl border border-slate-200 bg-white p-4">
          <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">What happened</Text>
          {d.timeline.length === 0 && <Text className="text-sm text-slate-400">Nothing yet.</Text>}
          {d.timeline.map((t, i) => {
            const go = t.ref && t.kind === "quote" ? () => router.push({ pathname: "/(app)/quotes/[id]", params: { id: t.ref! } }) : t.ref && t.kind === "booking" ? () => router.push({ pathname: "/(app)/bookings/[id]", params: { id: t.ref! } }) : undefined;
            return (
              <Pressable key={`${t.kind}${t.ref ?? i}${t.at}`} onPress={go} disabled={!go} className="flex-row gap-3 py-2">
                <View className="items-center">
                  <View className={`mt-1.5 h-2.5 w-2.5 rounded-full ${DOT[t.kind] ?? "bg-slate-400"}`} />
                  {i < d.timeline.length - 1 && <View className="mt-1 w-px flex-1 bg-slate-200" />}
                </View>
                <View className="flex-1">
                  <Text className={`text-sm font-medium ${go ? "text-blue-700" : "text-slate-900"}`}>{t.title}</Text>
                  {t.detail ? <Text className="text-sm text-slate-600">{t.detail}</Text> : null}
                  <Text className="text-xs text-slate-400">{[fmtDateTime(t.at), t.by_name].filter(Boolean).join(" · ")}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {active && d.can_work && (
          <Pressable onPress={markLost} className="items-center py-3">
            <Text className="text-sm text-slate-500 underline">Customer not buying? Mark as lost</Text>
          </Pressable>
        )}
      </ScrollView>

      {active && d.can_work && (
        <View className="absolute bottom-0 left-0 right-0 flex-row gap-2 border-t border-slate-200 bg-white px-4 pb-6 pt-3">
          <Big label={logging ? "Close" : "Log contact"} onPress={() => setLogging(!logging)} />
          <Big label="Quote" onPress={() => router.push({ pathname: "/(app)/quotes/new", params: { enquiryId: e.id } })} />
          <Big label="Book" primary onPress={() => router.push("/(app)/bookings/new")} />
        </View>
      )}
    </View>
  );
}

function Big({ label: text, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} className={`min-h-12 flex-1 items-center justify-center rounded-xl ${primary ? "bg-red-700" : "border border-slate-300 bg-white"}`}>
      <Text className={`text-base font-semibold ${primary ? "text-white" : "text-slate-900"}`}>{text}</Text>
    </Pressable>
  );
}

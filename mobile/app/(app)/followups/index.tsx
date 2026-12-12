import { useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { rpcRows } from "@/lib/rpc";
import { OUTCOMES, TEMPS, label } from "@/lib/crm-options";
import { Button, Card, Chip, ContactLinks, Empty, ErrorText, Loading, Tabs, fmtDateTime } from "@/components/ui";
import { LogContact } from "@/components/log-contact";

type Row = {
  enquiry_id: string;
  customer_name: string;
  mobile: string;
  model: string | null;
  temperature: string;
  stage: string;
  source: string | null;
  assigned_to: string;
  next_followup_at: string | null;
  last_followup_at: string | null;
  last_outcome: string | null;
  last_note: string | null;
  followups: number;
};

const tempTone = (t: string) => (t === "HOT" ? "red" : t === "WRM" ? "amber" : "blue");

// The web's My Follow-ups (web/src/pages/crm/Followups.tsx): every open enquiry has a next date;
// log each contact and set the next.
export default function FollowupsScreen() {
  const [when, setWhen] = useState("today");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["followups", when], queryFn: () => rpcRows<Row>("my_followups", { p_when: when }) });
  const now = Date.now();

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r) => r.enquiry_id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => q.refetch()} />}
        ListHeaderComponent={
          <View className="gap-3">
            <Tabs
              current={when}
              onChange={setWhen}
              tabs={[
                { id: "overdue", name: "Overdue" },
                { id: "today", name: "Today" },
                { id: "upcoming", name: "Next 7 days" },
                { id: "all", name: "All open" },
              ]}
            />
            <ErrorText message={q.error?.message} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text="Nothing due. Well done." />}
        renderItem={({ item: r }) => {
          const overdue = r.next_followup_at && new Date(r.next_followup_at).getTime() < now;
          return (
            <Card>
              <View className="flex-row items-start justify-between gap-2">
                <View className="flex-1">
                  <Text className="text-base font-semibold text-slate-900">{r.customer_name}</Text>
                  <Text className="text-sm text-slate-500">{[r.model, r.stage, r.source].filter(Boolean).join(" · ")}</Text>
                </View>
                <Chip tone={tempTone(r.temperature)}>{label(TEMPS, r.temperature)}</Chip>
              </View>
              <ContactLinks phone={r.mobile} />
              <Text className={`mt-2 text-sm ${overdue ? "font-medium text-red-700" : "text-slate-700"}`}>
                Next: {fmtDateTime(r.next_followup_at)}
              </Text>
              <Text className="text-xs text-slate-500">
                Last: {r.last_outcome ? label(OUTCOMES, r.last_outcome) : "never"} · {r.followups} logged · {r.assigned_to}
              </Text>
              {r.last_note && <Text className="mt-1 text-xs text-slate-500" numberOfLines={2}>“{r.last_note}”</Text>}
              <View className="mt-3 flex-row gap-2">
                <View className="flex-1">
                  <Button small tone={open === r.enquiry_id ? "light" : "dark"} label={open === r.enquiry_id ? "Close" : "Log contact"} onPress={() => setOpen(open === r.enquiry_id ? null : r.enquiry_id)} />
                </View>
                <Link href={{ pathname: "/(app)/quotes/new", params: { enquiryId: r.enquiry_id } }} asChild>
                  <Pressable className="items-center justify-center rounded-lg border border-slate-300 px-3 py-1.5">
                    <Text className="text-sm font-medium text-slate-800">Quote</Text>
                  </Pressable>
                </Link>
              </View>
              {open === r.enquiry_id && (
                <LogContact
                  enquiryId={r.enquiry_id}
                  temperature={r.temperature}
                  onSaved={() => {
                    setOpen(null);
                    q.refetch();
                  }}
                />
              )}
            </Card>
          );
        }}
      />
    </SafeAreaView>
  );
}

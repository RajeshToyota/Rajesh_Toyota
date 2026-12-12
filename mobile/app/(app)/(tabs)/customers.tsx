import { useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { TEMPS, label } from "@/lib/crm-options";
import { Chip, Empty, ErrorText, Loading, callPhone, fmtDate, type Tone } from "@/components/ui";

// Everyone the consultant is selling to (docs/ui-briefs/17): find by name or mobile, filter by stage,
// open the customer page. The database returns only the caller's own enquiries (a Team Lead's team's).
type Row = {
  id: string;
  created_at: string;
  stage: string;
  temperature: string;
  next_followup_at: string | null;
  customers: { name: string; mobile: string } | null;
  models: { name: string } | null;
};

const STAGES = [
  { id: "active", name: "Active" },
  { id: "open", name: "Open" },
  { id: "quoted", name: "Quoted" },
  { id: "booked", name: "Booked" },
  { id: "lost", name: "Lost" },
];
const STAGE_TONE: Record<string, Tone> = { open: "blue", quoted: "amber", booked: "emerald", lost: "slate" };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default function CustomersScreen() {
  const [stage, setStage] = useState("active");
  const [text, setText] = useState("");
  const term = text.trim().replace(/[%,()]/g, "");
  const q = useQuery({
    queryKey: ["customers", stage, term],
    queryFn: async () => {
      let query = supabase
        .from("enquiries")
        .select("id, created_at, stage, temperature, next_followup_at, customers!inner(name, mobile), models(name)")
        .order("created_at", { ascending: false })
        .limit(100);
      if (stage === "active") query = query.in("stage", ["open", "quoted"]);
      else query = query.eq("stage", stage);
      if (term.length >= 2) query = query.or(`name.ilike.%${term}%,mobile.ilike.%${term}%`, { referencedTable: "customers" });
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return ((data ?? []) as any[]).map((r) => ({ ...r, customers: one(r.customers), models: one(r.models) })) as Row[];
    },
  });

  return (
    <FlatList
      className="flex-1 bg-slate-50"
      data={q.data ?? []}
      keyExtractor={(r) => r.id}
      contentContainerClassName="p-4 gap-2 pb-10"
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={q.isFetching && !q.isLoading} onRefresh={() => q.refetch()} />}
      ListHeaderComponent={
        <View className="mb-1 gap-3">
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Name or mobile"
            placeholderTextColor="#94a3b8"
            returnKeyType="search"
            className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900"
          />
          <FlatList
            horizontal
            data={STAGES}
            keyExtractor={(s) => s.id}
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2"
            renderItem={({ item: s }) => (
              <Pressable onPress={() => setStage(s.id)} className={`rounded-full px-4 py-2 ${stage === s.id ? "bg-slate-900" : "border border-slate-300 bg-white"}`}>
                <Text className={`text-sm font-medium ${stage === s.id ? "text-white" : "text-slate-700"}`}>{s.name}</Text>
              </Pressable>
            )}
          />
          <ErrorText message={q.error?.message} />
        </View>
      }
      ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text={term ? "No customer matches." : "No customers here."} />}
      renderItem={({ item: r }) => (
        <Pressable onPress={() => router.push({ pathname: "/(app)/customers/[id]", params: { id: r.id } })} className="flex-row items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <View className="h-10 w-10 items-center justify-center rounded-full bg-slate-100">
            <Text className="text-base font-semibold text-slate-600">{(r.customers?.name ?? "?").slice(0, 1).toUpperCase()}</Text>
          </View>
          <View className="flex-1">
            <Text className="text-base font-medium text-slate-900" numberOfLines={1}>
              {r.customers?.name ?? "Customer"}
            </Text>
            <Text className="text-sm text-slate-500" numberOfLines={1}>
              {[r.models?.name, label(TEMPS, r.temperature), r.next_followup_at ? `next ${fmtDate(r.next_followup_at)}` : `since ${fmtDate(r.created_at)}`].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <Chip tone={STAGE_TONE[r.stage] ?? "slate"}>{r.stage}</Chip>
          <Pressable onPress={() => callPhone(r.customers?.mobile)} hitSlop={8} className="h-11 w-11 items-center justify-center rounded-full bg-emerald-50">
            <Text className="text-lg text-emerald-700">☎</Text>
          </Pressable>
        </Pressable>
      )}
    />
  );
}

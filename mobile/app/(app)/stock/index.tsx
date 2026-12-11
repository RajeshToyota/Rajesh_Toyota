import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { loadFreeStock, type FreeCar } from "@/lib/stock";
import { Card, Choice, Chip, Empty, ErrorText, Loading } from "@/components/ui";

// The web's Free Stock (web/src/pages/staff/stock/page.tsx): cars not yet allotted to a customer,
// oldest first within each variant. Ageing is counted from the TKM invoice date.
export default function FreeStockScreen() {
  const q = useQuery({ queryKey: ["free-stock"], queryFn: loadFreeStock });
  const [model, setModel] = useState<string | null>(null);
  const [text, setText] = useState("");

  const models = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of q.data ?? []) counts.set(c.model, (counts.get(c.model) ?? 0) + 1);
    return [...counts].map(([id, n]) => ({ id, name: `${id} (${n})` }));
  }, [q.data]);

  const rows = useMemo(() => {
    const t = text.trim().toLowerCase();
    return (q.data ?? []).filter(
      (c) => (!model || c.model === model) && (!t || `${c.vin} ${c.variant} ${c.color} ${c.branch ?? ""} ${c.location ?? ""}`.toLowerCase().includes(t)),
    );
  }, [q.data, model, text]);

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={rows}
        keyExtractor={(c) => c.id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => q.refetch()} />}
        ListHeaderComponent={
          <View className="gap-3">
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Filter by VIN, variant, colour, branch"
              placeholderTextColor="#94a3b8"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base"
            />
            <Choice options={models} value={model} onChange={setModel} />
            <Text className="text-xs text-slate-500">
              {rows.length} free car{rows.length === 1 ? "" : "s"}. Ageing from the TKM invoice date.
            </Text>
            <ErrorText message={q.error?.message} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text="No free stock matches." />}
        renderItem={({ item }) => <CarRow c={item} />}
      />
    </SafeAreaView>
  );
}

function CarRow({ c }: { c: FreeCar }) {
  const tone = c.age == null ? "slate" : c.age > 60 ? "red" : c.age > 30 ? "amber" : "emerald";
  return (
    <Link href={{ pathname: "/(app)/stock/vehicle/[id]", params: { id: c.id } }} asChild>
      <Pressable>
        <Card>
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text className="text-base font-semibold text-slate-900">
                {c.model} {c.variant}
              </Text>
              <Text className="text-sm text-slate-600">
                {c.color}
                {c.fuel ? ` · ${c.fuel}` : ""}
              </Text>
            </View>
            <Chip tone={tone}>{c.age == null ? "no invoice" : `${c.age} days`}</Chip>
          </View>
          <Text className="mt-1 font-mono text-xs text-slate-500">{c.vin}</Text>
          <View className="mt-1 flex-row flex-wrap gap-2">
            {c.transit && <Chip tone="blue">In transit</Chip>}
            {c.block && <Chip tone="red">{c.block}</Chip>}
            <Text className="text-xs text-slate-500">{[c.branch, c.location].filter(Boolean).join(" · ")}</Text>
          </View>
        </Card>
      </Pressable>
    </Link>
  );
}

import { useMemo, useState, type ReactNode } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { loadFreeStock, loadMyWaiting, loadStockMatrix, type FreeCar, type MyWaiting, type StockCell } from "@/lib/stock";
import { Card, Choice, Chip, Empty, ErrorText, Loading, Tabs, fmtDate } from "@/components/ui";

// The consultant's stock (docs/ui-briefs/07): their customers waiting for a car and where each stands,
// free stock by model and colour, and every free car.
const VIEWS = [
  { id: "mine", name: "My customers" },
  { id: "colours", name: "By colour" },
  { id: "cars", name: "Every car" },
];

export default function StockScreen() {
  const [view, setView] = useState("mine");
  const tabs = <Tabs tabs={VIEWS} current={view} onChange={setView} />;
  if (view === "mine") return <MyCustomers tabs={tabs} />;
  if (view === "colours") return <ByColour tabs={tabs} />;
  return <FreeStockList tabs={tabs} />;
}

const PLACE: Record<string, { label: string; tone: "emerald" | "blue" | "slate" | "amber" }> = {
  winner: { label: "Next for a car", tone: "emerald" },
  member: { label: "In the pool", tone: "blue" },
  queue: { label: "Waiting", tone: "slate" },
  hold: { label: "On hold", tone: "amber" },
};

function MyCustomers({ tabs }: { tabs: ReactNode }) {
  const q = useQuery({ queryKey: ["my-waiting"], queryFn: loadMyWaiting });
  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r) => r.booking_id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => q.refetch()} />}
        ListHeaderComponent={
          <View className="gap-3">
            {tabs}
            <Text className="text-xs text-slate-500">Your bookings still waiting for a car, with their place in the queue and why — in words you can tell the customer.</Text>
            <ErrorText message={q.error?.message} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text="None of your customers is waiting for a car." />}
        renderItem={({ item }) => <WaitingRow r={item} />}
      />
    </SafeAreaView>
  );
}

function WaitingRow({ r }: { r: MyWaiting }) {
  const place = PLACE[r.place];
  return (
    <Link href={{ pathname: "/(app)/bookings/[id]", params: { id: r.booking_id } }} asChild>
      <Pressable>
        <Card>
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text className="text-base font-semibold text-slate-900">{r.customer_name}</Text>
              <Text className="text-sm text-slate-600">
                {r.variant.toLowerCase().startsWith(r.model.toLowerCase()) ? r.variant : `${r.model} ${r.variant}`} · {r.color}
              </Text>
            </View>
            {r.queue_position != null && (
              <View className="items-end">
                <Text className="text-xl font-semibold text-slate-900">#{r.queue_position}</Text>
                <Text className="text-xs text-slate-500">of {r.queue_length}</Text>
              </View>
            )}
          </View>
          <View className="mt-1 flex-row flex-wrap items-center gap-2">
            {place && <Chip tone={place.tone}>{place.label}</Chip>}
            <Text className="text-xs text-slate-500">
              Booked {fmtDate(r.booking_date)} · {r.free_cars} free car{r.free_cars === 1 ? "" : "s"}
            </Text>
          </View>
          <Text className="mt-1 text-sm text-slate-700">{r.why}</Text>
        </Card>
      </Pressable>
    </Link>
  );
}

function ByColour({ tabs }: { tabs: ReactNode }) {
  const q = useQuery({ queryKey: ["stock-matrix"], queryFn: loadStockMatrix });
  const [model, setModel] = useState<string | null>(null);
  const models = useMemo(() => [...new Set((q.data ?? []).map((c) => c.model))].map((m) => ({ id: m, name: m })), [q.data]);
  const groups = useMemo(() => {
    const g = new Map<string, StockCell[]>();
    for (const c of q.data ?? []) if (!model || c.model === model) g.set(c.model, [...(g.get(c.model) ?? []), c]);
    return [...g.entries()];
  }, [q.data, model]);
  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <ScrollView contentContainerClassName="p-4 gap-3" refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => q.refetch()} />}>
        {tabs}
        <Choice options={models} value={model} onChange={setModel} />
        <ErrorText message={q.error?.message} />
        {q.isLoading && <Loading />}
        {groups.map(([name, cells]) => (
          <Card key={name}>
            <Text className="mb-1 text-base font-semibold text-slate-900">{name}</Text>
            {cells.map((c) => {
              const short = c.waiting > c.free;
              return (
                <View key={`${c.variant_id}|${c.color_id}`} className="flex-row items-center justify-between gap-2 border-t border-slate-100 py-2">
                  <View className="flex-1">
                    <Text className="text-sm text-slate-900">{c.variant}</Text>
                    <Text className="text-xs text-slate-500">{c.color}</Text>
                  </View>
                  <View className="items-end">
                    <Text className="text-base font-semibold text-slate-900">
                      {c.free} <Text className="text-xs font-normal text-slate-500">free{c.in_transit ? ` (${c.in_transit} transit)` : ""}</Text>
                    </Text>
                    {c.waiting > 0 && (
                      <Text className={`text-xs ${short ? "text-red-700" : "text-slate-500"}`}>
                        {c.waiting} waiting{c.my_waiting ? ` · ${c.my_waiting} mine` : ""}
                      </Text>
                    )}
                  </View>
                </View>
              );
            })}
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

// Every free car, oldest first within each variant. Ageing is counted from the TKM invoice date.
function FreeStockList({ tabs }: { tabs: ReactNode }) {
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
            {tabs}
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

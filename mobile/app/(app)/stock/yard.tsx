import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { rpcRows } from "@/lib/rpc";
import { MOVE_KINDS } from "@/lib/stock";
import { label } from "@/lib/crm-options";
import { Card, Chip, Empty, ErrorText, Loading, fmtDateTime } from "@/components/ui";

type Car = {
  vehicle_id: string;
  vin: string;
  car: string;
  outlet: string;
  location: string | null;
  last_kind: string | null;
  last_moved_at: string | null;
  days_since_move: number;
  last_battery_check: string | null;
  control: string | null;
  customer_name: string | null;
};

// The web's Yard → Cars & moves (web/src/pages/stockx/Yard.tsx): where every yard car is. Tap a car
// to record a move or a battery check.
export default function YardScreen() {
  const q = useQuery({ queryKey: ["yard-stock"], queryFn: () => rpcRows<Car>("yard_stock", { p_outlet_id: null }) });
  const [text, setText] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const batteryDue = (c: Car) => !c.last_battery_check || Date.now() - new Date(c.last_battery_check).getTime() > 15 * 86_400_000;
  const rows = useMemo(() => {
    const t = text.trim().toLowerCase();
    return (q.data ?? []).filter(
      (c) => (!dueOnly || batteryDue(c)) && (!t || `${c.vin} ${c.car} ${c.location ?? ""} ${c.customer_name ?? ""}`.toLowerCase().includes(t)),
    );
  }, [q.data, text, dueOnly]);

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={rows}
        keyExtractor={(c) => c.vehicle_id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => q.refetch()} />}
        ListHeaderComponent={
          <View className="gap-3">
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Search VIN, model, place, customer"
              placeholderTextColor="#94a3b8"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base"
            />
            <Pressable onPress={() => setDueOnly(!dueOnly)} className="flex-row items-center gap-2">
              <View className={`h-5 w-5 rounded border ${dueOnly ? "border-slate-900 bg-slate-900" : "border-slate-400 bg-white"}`} />
              <Text className="text-sm text-slate-700">Only cars due a battery check (over 15 days)</Text>
            </Pressable>
            <ErrorText message={q.error?.message} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text="No cars." />}
        renderItem={({ item: c }) => (
          <Link href={{ pathname: "/(app)/stock/vehicle/[id]", params: { id: c.vehicle_id } }} asChild>
            <Pressable>
              <Card>
                <View className="flex-row items-start justify-between gap-2">
                  <Text className="flex-1 text-base font-semibold text-slate-900">{c.car}</Text>
                  {batteryDue(c) && <Chip tone="amber">Battery due</Chip>}
                </View>
                <Text className="font-mono text-xs text-slate-500">{c.vin}</Text>
                <Text className="mt-1 text-sm text-slate-700">
                  {c.location ?? "Location not recorded"} · {c.outlet}
                </Text>
                <Text className="text-xs text-slate-500">
                  {c.last_kind ? `${label(MOVE_KINDS, c.last_kind)}, ${fmtDateTime(c.last_moved_at)}` : `${c.days_since_move} days in stock`}
                  {` · ${c.customer_name ?? "Free"}`}
                </Text>
                {c.control && (
                  <View className="mt-1">
                    <Chip tone="red">{c.control.replace("_", " ")}</Chip>
                  </View>
                )}
              </Card>
            </Pressable>
          </Link>
        )}
      />
    </SafeAreaView>
  );
}

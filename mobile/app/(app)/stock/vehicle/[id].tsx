import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { rpc, rpcRows } from "@/lib/rpc";
import { loadVehicle, loadYards, MOVE_KINDS } from "@/lib/stock";
import { useAuth } from "@/contexts/auth-context";
import { Button, Card, Choice, ErrorText, Field, Loading, fmtDate, fmtDateTime, useAction } from "@/components/ui";

type Event = { at: string; event: string; detail: string | null; by_name: string | null };

// One car: its details, its whole history (vehicle_timeline) and, for the yard team, a move.
export default function VehicleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { can } = useAuth();
  const car = useQuery({ queryKey: ["vehicle", id], queryFn: () => loadVehicle(id) });
  const timeline = useQuery({ queryKey: ["vehicle-timeline", id], queryFn: () => rpcRows<Event>("vehicle_timeline", { p_vehicle_id: id }) });
  const refresh = () => {
    car.refetch();
    timeline.refetch();
  };

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <ScrollView contentContainerClassName="p-4 gap-3" refreshControl={<RefreshControl refreshing={car.isFetching} onRefresh={refresh} />}>
        <ErrorText message={car.error?.message ?? timeline.error?.message} />
        {car.isLoading && <Loading />}
        {car.data && (
          <Card>
            <Text className="text-lg font-semibold text-slate-900">{car.data.car}</Text>
            <Text className="text-sm text-slate-600">{car.data.color}</Text>
            <Text className="mt-2 font-mono text-xs text-slate-700">VIN {car.data.vin}</Text>
            {car.data.engine_no && <Text className="font-mono text-xs text-slate-700">Engine {car.data.engine_no}</Text>}
            <Text className="mt-2 text-sm text-slate-700">
              {car.data.status} · {car.data.source === "transit" ? "in transit" : "physical"}
              {car.data.branch ? ` · ${car.data.branch}` : ""}
            </Text>
            <Text className="text-sm text-slate-500">
              {car.data.location ? `At ${car.data.location} · ` : ""}TKM invoice {fmtDate(car.data.invoiceDate)}
            </Text>
          </Card>
        )}
        {car.data && can("vehicle_location", "edit") && <MoveForm vehicleId={id} outletId={car.data.outlet_id} onSaved={refresh} />}
        <Card>
          <Text className="mb-2 text-sm font-medium text-slate-900">History</Text>
          {(timeline.data ?? []).map((e, i) => (
            <View key={i} className="border-l-2 border-slate-200 pb-3 pl-3">
              <Text className="text-xs text-slate-400">{fmtDateTime(e.at)}</Text>
              <Text className="text-sm font-medium text-slate-900">{e.event}</Text>
              {e.detail && <Text className="text-sm text-slate-600">{e.detail}</Text>}
              {e.by_name && <Text className="text-xs text-slate-400">{e.by_name}</Text>}
            </View>
          ))}
          {timeline.data?.length === 0 && <Text className="text-slate-400">No history.</Text>}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function MoveForm({ vehicleId, outletId, onSaved }: { vehicleId: string; outletId: string | null; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string | null>(null);
  const [yard, setYard] = useState<string | null>(null);
  const [volts, setVolts] = useState("");
  const [note, setNote] = useState("");
  const yards = useQuery({ queryKey: ["yards"], queryFn: loadYards, enabled: open });
  const { busy, run } = useAction();

  if (!open) return <Button tone="light" label="Record a move or battery check" onPress={() => setOpen(true)} />;
  return (
    <Card className="gap-3">
      <Choice label="What" options={MOVE_KINDS} value={kind} onChange={setKind} required />
      <Choice label="To yard" options={(yards.data ?? []).filter((y) => y.outlet_id === outletId).map((y) => ({ id: y.id, name: y.name }))} value={yard} onChange={setYard} />
      {kind === "battery_check" && <Field label="Battery volts" value={volts} onChangeText={setVolts} keyboardType="decimal-pad" />}
      <Field label="Note" value={note} onChangeText={setNote} />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button
            label="Save"
            disabled={!kind}
            busy={busy === "move"}
            onPress={() =>
              run(
                "move",
                () =>
                  rpc("log_vehicle_movement", {
                    p_vehicle_id: vehicleId,
                    p_kind: kind,
                    p_yard_id: yard,
                    p_note: note.trim() || null,
                    p_odometer_km: null,
                    p_battery_voltage: volts ? Number(volts) : null,
                  }),
                () => {
                  setOpen(false);
                  setKind(null);
                  setNote("");
                  setVolts("");
                  onSaved();
                },
              )
            }
          />
        </View>
        <Button tone="light" label="Close" onPress={() => setOpen(false)} />
      </View>
    </Card>
  );
}

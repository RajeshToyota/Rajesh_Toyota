import { useState } from "react";
import { FlatList, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { rpc, rpcRows, todayIst } from "@/lib/rpc";
import { useAuth } from "@/contexts/auth-context";
import { Button, Card, Choice, Chip, ContactLinks, DayStepper, Empty, ErrorText, Field, Loading, WhenPicker, fmtDateTime, useAction, type Tone } from "@/components/ui";

type Drive = {
  id: string;
  reg_no: string;
  vehicle: string | null;
  customer_name: string;
  mobile: string | null;
  consultant: string;
  scheduled_at: string;
  duration_min: number;
  location: string;
  status: "scheduled" | "out" | "completed" | "cancelled" | "no_show";
  start_km: number | null;
  end_km: number | null;
  rating: number | null;
  feedback: string | null;
};
type Car = { id: string; reg_no: string; status: string; odometer_km: number | null; variants: { name: string } | null; models: { name: string } | null };

const TONE: Record<Drive["status"], Tone> = { scheduled: "amber", out: "blue", completed: "emerald", cancelled: "slate", no_show: "red" };

// The web's Test Drives (web/src/pages/crm/TestDrives.tsx): book a demo car without clashes, start
// with the customer's driving licence, finish with kilometres and feedback.
export default function TestDrivesScreen() {
  const { can } = useAuth();
  const [date, setDate] = useState(todayIst());
  const [booking, setBooking] = useState(false);
  const drives = useQuery({ queryKey: ["test-drives", date], queryFn: () => rpcRows<Drive>("test_drive_schedule", { p_date: date }) });
  const fleet = useQuery({
    queryKey: ["test-drive-fleet"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("test_drive_vehicles")
        .select("id, reg_no, status, odometer_km, variants(name), models(name)")
        .neq("status", "retired")
        .order("reg_no");
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as Car[];
    },
  });

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={drives.data ?? []}
        keyExtractor={(d) => d.id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={drives.isFetching} onRefresh={() => drives.refetch()} />}
        ListHeaderComponent={
          <View className="gap-3">
            {can("test_drive", "create") &&
              (booking ? (
                <BookForm
                  cars={(fleet.data ?? []).filter((c) => c.status === "active")}
                  onDone={() => {
                    setBooking(false);
                    drives.refetch();
                  }}
                />
              ) : (
                <Button label="Book a test drive" onPress={() => setBooking(true)} />
              ))}
            <DayStepper date={date} onChange={setDate} />
            <ErrorText message={drives.error?.message} />
          </View>
        }
        ListEmptyComponent={drives.isLoading ? <Loading /> : <Empty text="No test drives on this day." />}
        renderItem={({ item }) => <DriveCard d={item} onChanged={() => drives.refetch()} />}
      />
    </SafeAreaView>
  );
}

function DriveCard({ d, onChanged }: { d: Drive; onChanged: () => void }) {
  const [form, setForm] = useState<"start" | "end" | null>(null);
  const [dl, setDl] = useState("");
  const [km, setKm] = useState("");
  const [rating, setRating] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const { busy, run } = useAction();
  const done = () => {
    setForm(null);
    onChanged();
  };

  return (
    <Card>
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text className="text-base font-semibold text-slate-900">{d.customer_name}</Text>
          <Text className="text-sm text-slate-500">
            {d.reg_no} · {d.vehicle}
          </Text>
        </View>
        <Chip tone={TONE[d.status]}>{d.status.replace("_", " ")}</Chip>
      </View>
      <ContactLinks phone={d.mobile} />
      <Text className="mt-1 text-sm text-slate-700">
        {fmtDateTime(d.scheduled_at)} · {d.duration_min} min · {d.location === "home" ? "at home" : "from showroom"}
      </Text>
      <Text className="text-xs text-slate-500">{d.consultant}</Text>
      {d.status === "completed" && (
        <Text className="mt-1 text-xs text-slate-600">
          {(d.end_km ?? 0) - (d.start_km ?? 0)} km{d.rating ? ` · ${"★".repeat(d.rating)}` : ""}
          {d.feedback ? ` · ${d.feedback}` : ""}
        </Text>
      )}

      {d.status === "scheduled" && form !== "start" && (
        <View className="mt-3 flex-row gap-2">
          <View className="flex-1">
            <Button small label="Start" onPress={() => setForm("start")} />
          </View>
          <Button small tone="light" label="No show" busy={busy === "ns"} onPress={() => run("ns", () => rpc("cancel_test_drive", { p_id: d.id, p_status: "no_show", p_reason: null }), done)} />
          <Button small tone="danger" label="Cancel" busy={busy === "cx"} onPress={() => run("cx", () => rpc("cancel_test_drive", { p_id: d.id, p_status: "cancelled", p_reason: null }), done)} />
        </View>
      )}
      {d.status === "out" && form !== "end" && (
        <View className="mt-3">
          <Button small label="Car is back" onPress={() => setForm("end")} />
        </View>
      )}

      {form === "start" && (
        <View className="mt-3 gap-3 border-t border-slate-100 pt-3">
          <Field label="Driving licence no." value={dl} onChangeText={setDl} autoCapitalize="characters" />
          <Field label="Odometer (km)" value={km} onChangeText={setKm} keyboardType="number-pad" />
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button
                label="Start drive"
                disabled={!dl.trim() || !km}
                busy={busy === "start"}
                onPress={() => run("start", () => rpc("start_test_drive", { p_id: d.id, p_dl_number: dl.trim(), p_start_km: Number(km), p_dl_photo_path: null }), done)}
              />
            </View>
            <Button tone="light" label="Close" onPress={() => setForm(null)} />
          </View>
        </View>
      )}
      {form === "end" && (
        <View className="mt-3 gap-3 border-t border-slate-100 pt-3">
          <Field label={`Odometer (km)${d.start_km != null ? `, started at ${d.start_km}` : ""}`} value={km} onChangeText={setKm} keyboardType="number-pad" />
          <Choice label="Customer's rating" options={[5, 4, 3, 2, 1].map((n) => ({ id: String(n), name: "★".repeat(n) }))} value={rating} onChange={setRating} />
          <Field label="Feedback" value={feedback} onChangeText={setFeedback} />
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button
                label="Finish"
                disabled={!km}
                busy={busy === "end"}
                onPress={() =>
                  run(
                    "end",
                    () => rpc("end_test_drive", { p_id: d.id, p_end_km: Number(km), p_rating: rating ? Number(rating) : null, p_feedback: feedback.trim() || null }),
                    done,
                  )
                }
              />
            </View>
            <Button tone="light" label="Close" onPress={() => setForm(null)} />
          </View>
        </View>
      )}
    </Card>
  );
}

function BookForm({ cars, onDone }: { cars: Car[]; onDone: () => void }) {
  const [car, setCar] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [mins, setMins] = useState<string | null>("30");
  const [where, setWhere] = useState<string | null>("showroom");
  const { busy, run } = useAction();
  return (
    <Card className="gap-3">
      <Choice
        label="Demo car"
        options={cars.map((c) => ({ id: c.id, name: `${c.reg_no} · ${c.models?.name ?? ""} ${c.variants?.name ?? ""}`.trim() }))}
        value={car}
        onChange={setCar}
        required
      />
      {cars.length === 0 && <Text className="text-sm text-slate-500">No demo car is in service.</Text>}
      <WhenPicker label="When" value={at} onChange={setAt} />
      <Field label="Customer name" value={name} onChangeText={setName} />
      <Field label="Mobile" value={mobile} onChangeText={setMobile} keyboardType="phone-pad" maxLength={10} />
      <Choice label="Minutes" options={["15", "30", "45", "60"].map((m) => ({ id: m, name: m }))} value={mins} onChange={setMins} required />
      <Choice label="Where" options={[{ id: "showroom", name: "From showroom" }, { id: "home", name: "At home" }]} value={where} onChange={setWhere} required />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button
            label="Book"
            disabled={!car || !at || !name.trim()}
            busy={busy === "book"}
            onPress={() =>
              run(
                "book",
                () =>
                  rpc("schedule_test_drive", {
                    p_vehicle_id: car,
                    p_scheduled_at: at,
                    p_enquiry_id: null,
                    p_customer_name: name.trim(),
                    p_mobile: mobile.trim() || null,
                    p_duration_min: Number(mins ?? 30),
                    p_location: where ?? "showroom",
                  }),
                onDone,
              )
            }
          />
        </View>
        <Button tone="light" label="Cancel" onPress={onDone} />
      </View>
    </Card>
  );
}

import { useState } from "react";
import { Alert, FlatList, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { rpc, rpcRows, todayIst } from "@/lib/rpc";
import { PURPOSES, TEMPS, label, type Option } from "@/lib/crm-options";
import { useAuth } from "@/contexts/auth-context";
import { Button, Card, Choice, Chip, ContactLinks, DayStepper, Empty, ErrorText, Field, Loading, useAction, type Tone } from "@/components/ui";

type Walkin = {
  id: string;
  visited_at: string;
  outlet: string;
  customer_name: string;
  mobile: string;
  visitors: number;
  purpose: string;
  model: string | null;
  source: string | null;
  assigned_to: string | null;
  assigned_employee_id: string | null;
  status: "waiting" | "attended" | "converted" | "left";
  enquiry_id: string | null;
  left_reason: string | null;
  minutes_waiting: number | null;
};
type Consultant = { id: string; name: string; waiting: number };

const TONE: Record<Walkin["status"], Tone> = { waiting: "amber", attended: "blue", converted: "emerald", left: "slate" };

// The web's Reception (web/src/pages/crm/Reception.tsx): the front desk logs each walk-in and hands
// it to a consultant; the consultant meets them and turns the visit into an enquiry.
export default function ReceptionScreen() {
  const { employee, can } = useAuth();
  const canRecord = can("reception", "create");
  const [date, setDate] = useState(todayIst());
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["walkins", date], queryFn: () => rpcRows<Walkin>("walkin_register", { p_date: date, p_outlet_id: null }) });
  const models = useQuery({
    queryKey: ["models"],
    queryFn: async () => {
      const { data, error } = await supabase.from("models").select("id, name").eq("is_active", true).order("name");
      if (error) throw new Error(error.message);
      return (data ?? []) as Option[];
    },
  });
  const consultants = useQuery({
    queryKey: ["branch-consultants-waiting", employee?.outletId],
    queryFn: () => rpcRows<Consultant>("branch_consultants", { p_outlet_id: employee?.outletId ?? null }),
  });
  const refresh = () => {
    q.refetch();
    consultants.refetch();
  };

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={q.data ?? []}
        keyExtractor={(w) => w.id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={refresh} />}
        ListHeaderComponent={
          <View className="gap-3">
            {canRecord &&
              (adding ? (
                <NewWalkin
                  models={models.data ?? []}
                  consultants={consultants.data ?? []}
                  onDone={() => {
                    setAdding(false);
                    refresh();
                  }}
                />
              ) : (
                <Button label="New walk-in" onPress={() => setAdding(true)} />
              ))}
            <DayStepper date={date} onChange={setDate} />
            <ErrorText message={q.error?.message} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text="No walk-ins recorded for this day." />}
        renderItem={({ item }) => (
          <WalkinCard
            w={item}
            canRecord={canRecord}
            isMine={!item.assigned_employee_id || item.assigned_employee_id === employee?.id}
            models={models.data ?? []}
            consultants={consultants.data ?? []}
            onChanged={refresh}
          />
        )}
      />
    </SafeAreaView>
  );
}

function WalkinCard({
  w,
  canRecord,
  isMine,
  models,
  consultants,
  onChanged,
}: {
  w: Walkin;
  canRecord: boolean;
  isMine: boolean;
  models: Option[];
  consultants: Consultant[];
  onChanged: () => void;
}) {
  const [form, setForm] = useState<"hand" | "meet" | "left" | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [temp, setTemp] = useState<string | null>("WRM");
  const [reason, setReason] = useState("");
  const { busy, run } = useAction();
  const done = () => {
    setForm(null);
    onChanged();
  };
  const active = w.status === "waiting" || w.status === "attended";

  return (
    <Card>
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text className="text-base font-semibold text-slate-900">{w.customer_name}</Text>
          <Text className="text-sm text-slate-500">
            {new Date(w.visited_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} · {w.visitors}{" "}
            {w.visitors > 1 ? "people" : "person"} · {label(PURPOSES, w.purpose)}
          </Text>
        </View>
        <View className="items-end gap-1">
          <Chip tone={TONE[w.status]}>{w.status}</Chip>
          {w.minutes_waiting != null && (
            <Text className={`text-xs ${w.minutes_waiting > 10 ? "text-red-700" : "text-slate-500"}`}>{w.minutes_waiting} min</Text>
          )}
        </View>
      </View>
      <ContactLinks phone={w.mobile} />
      <Text className="mt-1 text-xs text-slate-600">
        {[w.model, w.source].filter(Boolean).join(" · ")}
        {w.model || w.source ? " · " : ""}
        {w.assigned_to ? `With ${w.assigned_to}` : "Not handed over"}
      </Text>
      {w.left_reason && <Text className="text-xs text-slate-500">Left: {w.left_reason}</Text>}

      {active && !form && (
        <View className="mt-3 flex-row flex-wrap gap-2">
          {w.status === "waiting" && !w.assigned_employee_id && canRecord && <Button small label="Hand over" onPress={() => setForm("hand")} />}
          {isMine &&
            (w.enquiry_id ? (
              <Button small tone="green" label="Meet" busy={busy === "meet"} onPress={() => run("meet", () => rpc("attend_walkin", { p_walkin_id: w.id, p_enquiry: null }), done)} />
            ) : (
              <Button small tone="green" label="Create enquiry" onPress={() => setForm("meet")} />
            ))}
          <Button small tone="light" label="Left" onPress={() => setForm("left")} />
        </View>
      )}

      {form === "hand" && (
        <View className="mt-3 gap-3 border-t border-slate-100 pt-3">
          <Choice label="Consultant" options={consultants.map((c) => ({ id: c.id, name: c.waiting ? `${c.name} (${c.waiting})` : c.name }))} value={to} onChange={setTo} required />
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button label="Hand over" disabled={!to} busy={busy === "hand"} onPress={() => run("hand", () => rpc("assign_walkin", { p_walkin_id: w.id, p_employee_id: to }), done)} />
            </View>
            <Button tone="light" label="Close" onPress={() => setForm(null)} />
          </View>
        </View>
      )}
      {form === "meet" && (
        <View className="mt-3 gap-3 border-t border-slate-100 pt-3">
          <Choice label="Model" options={models} value={modelId} onChange={setModelId} required />
          <Choice label="Temperature" options={TEMPS} value={temp} onChange={setTemp} required />
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button
                label="Create enquiry"
                disabled={!modelId}
                busy={busy === "enq"}
                onPress={() =>
                  run("enq", () => rpc("attend_walkin", { p_walkin_id: w.id, p_enquiry: { model_id: modelId, temperature: temp ?? "WRM" } }), () => {
                    Alert.alert("Enquiry created", "It is now in your enquiries and follow-ups.");
                    done();
                  })
                }
              />
            </View>
            <Button tone="light" label="Close" onPress={() => setForm(null)} />
          </View>
        </View>
      )}
      {form === "left" && (
        <View className="mt-3 gap-3 border-t border-slate-100 pt-3">
          <Field label="Why did they leave?" value={reason} onChangeText={setReason} />
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button label="Mark left" disabled={!reason.trim()} busy={busy === "left"} onPress={() => run("left", () => rpc("close_walkin", { p_walkin_id: w.id, p_reason: reason.trim() }), done)} />
            </View>
            <Button tone="light" label="Close" onPress={() => setForm(null)} />
          </View>
        </View>
      )}
    </Card>
  );
}

function NewWalkin({ models, consultants, onDone }: { models: Option[]; consultants: Consultant[]; onDone: () => void }) {
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [visitors, setVisitors] = useState<string | null>("1");
  const [purpose, setPurpose] = useState<string | null>("new_purchase");
  const [modelId, setModelId] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [to, setTo] = useState<string | null>(null);
  const { busy, run } = useAction();

  async function save() {
    const p: Record<string, string> = { customer_name: name.trim(), mobile: mobile.trim(), visitors: visitors ?? "1" };
    if (purpose) p.purpose = purpose;
    if (modelId) p.model_id = modelId;
    if (source.trim()) p.source = source.trim();
    if (to) p.assigned_employee_id = to;
    const rows = await rpc<{ open_enquiry_id: string | null; open_enquiry_owner: string | null }[]>("record_walkin", { p });
    const r = rows?.[0];
    if (r?.open_enquiry_id) Alert.alert("Returning customer", `Handed to ${r.open_enquiry_owner}, who has their enquiry.`);
  }

  return (
    <Card className="gap-3">
      <Field label="Customer name" value={name} onChangeText={setName} autoFocus />
      <Field label="Mobile" value={mobile} onChangeText={setMobile} keyboardType="phone-pad" maxLength={10} />
      <Choice label="People" options={["1", "2", "3", "4", "5"].map((n) => ({ id: n, name: n }))} value={visitors} onChange={setVisitors} required />
      <Choice label="Purpose" options={PURPOSES} value={purpose} onChange={setPurpose} />
      <Choice label="Model" options={models} value={modelId} onChange={setModelId} />
      <Field label="How they heard of us" value={source} onChangeText={setSource} />
      {consultants.length > 0 && (
        <Choice label="Hand to" options={consultants.map((c) => ({ id: c.id, name: c.waiting ? `${c.name} (${c.waiting} waiting)` : c.name }))} value={to} onChange={setTo} />
      )}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button label="Record" disabled={!name.trim() || mobile.trim().length < 10} busy={busy === "rec"} onPress={() => run("rec", save, onDone)} />
        </View>
        <Button tone="light" label="Cancel" onPress={onDone} />
      </View>
    </Card>
  );
}

import { useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { rpcRows } from "@/lib/rpc";
import { Button, Card, Choice, Chip, Empty, ErrorText, Loading } from "@/components/ui";

type Hit = { kind: "booking" | "vehicle" | "enquiry"; id: string; title: string; subtitle: string; status: string };

const MODES = [
  { id: "all", name: "Everything" },
  { id: "vin", name: "VIN / engine" },
  { id: "mobile", name: "Mobile / name" },
  { id: "ctdms", name: "CTDMS order" },
  { id: "variant", name: "Variant / suffix" },
];

// The web's Search Console (web/src/pages/stockx/Search.tsx): one box for VIN, engine no., mobile,
// order no. or name.
export default function SearchScreen() {
  const [mode, setMode] = useState<string | null>("all");
  const [text, setText] = useState("");
  const [query, setQuery] = useState<{ q: string; mode: string } | null>(null);
  const hits = useQuery({
    queryKey: ["search", query],
    enabled: !!query,
    queryFn: () => rpcRows<Hit>("search_console_mode", { p_mode: query!.mode, p_q: query!.q }),
  });
  const submit = () => {
    const q = text.trim();
    if (q.length >= 3) setQuery({ q, mode: mode ?? "all" });
  };

  function open(h: Hit) {
    if (h.kind === "vehicle") router.push({ pathname: "/(app)/stock/vehicle/[id]", params: { id: h.id } });
    else if (h.kind === "booking") router.push({ pathname: "/(app)/bookings/[id]", params: { id: h.id } });
    else router.push({ pathname: "/(app)/customers/[id]", params: { id: h.id } });
  }

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={hits.data ?? []}
        keyExtractor={(h) => `${h.kind}-${h.id}`}
        contentContainerClassName="p-4 gap-3"
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View className="gap-3">
            <Choice options={MODES} value={mode} onChange={setMode} required />
            <View className="flex-row gap-2">
              <TextInput
                autoFocus
                value={text}
                onChangeText={setText}
                onSubmitEditing={submit}
                returnKeyType="search"
                autoCapitalize="characters"
                placeholder="VIN, engine, mobile, order no., name"
                placeholderTextColor="#94a3b8"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base"
              />
              <Button label="Search" onPress={submit} disabled={text.trim().length < 3} />
            </View>
            <ErrorText message={hits.error?.message} />
          </View>
        }
        ListEmptyComponent={!query ? <Empty text="Type at least 3 characters." /> : hits.isLoading ? <Loading /> : <Empty text="Nothing found." />}
        renderItem={({ item: h }) => (
          <Pressable onPress={() => open(h)}>
            <Card>
              <View className="flex-row items-start justify-between gap-2">
                <Text className={`flex-1 text-base font-medium text-slate-900 ${h.kind === "vehicle" ? "font-mono text-sm" : ""}`}>{h.title}</Text>
                <Chip tone={h.kind === "vehicle" ? "blue" : h.kind === "booking" ? "emerald" : "slate"}>{h.kind}</Chip>
              </View>
              <Text className="mt-1 text-sm text-slate-600">{h.subtitle}</Text>
              <Text className="text-xs text-slate-500">{h.status}</Text>
            </Card>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

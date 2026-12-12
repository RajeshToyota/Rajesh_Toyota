import { useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { router, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { rpcRows } from "@/lib/rpc";
import { Chip, Empty, ErrorText, Loading } from "@/components/ui";

// Stock (docs/ui-briefs/17): one box finds any car, booking or customer by VIN, mobile, order no. or
// name; below it, free stock and the yard.
type Hit = { kind: "booking" | "vehicle" | "enquiry"; id: string; title: string; subtitle: string; status: string };

function openHit(h: Hit) {
  if (h.kind === "vehicle") router.push({ pathname: "/(app)/stock/vehicle/[id]", params: { id: h.id } });
  else if (h.kind === "booking") router.push({ pathname: "/(app)/bookings/[id]", params: { id: h.id } });
  else router.push({ pathname: "/(app)/customers/[id]", params: { id: h.id } });
}

export default function StockTab() {
  const { can } = useAuth();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const hits = useQuery({ queryKey: ["stock-search", query], enabled: query.length >= 3, queryFn: () => rpcRows<Hit>("search_console_mode", { p_mode: "all", p_q: query }) });
  const submit = () => setQuery(text.trim());
  const links: { href: Href; title: string; note: string; module: string }[] = [
    { href: "/(app)/stock", title: "Free stock", note: "My customers waiting for a car, and free cars by model and colour", module: "stock_free" },
    { href: "/(app)/stock/yard", title: "Yard", note: "Where each car stands; record a move or a battery check", module: "vehicle_location" },
    { href: "/(app)/stock/search", title: "Search by VIN, order or variant", note: "More ways to search", module: "search_console" },
  ];

  return (
    <FlatList
      className="flex-1 bg-slate-50"
      data={query.length >= 3 ? (hits.data ?? []) : []}
      keyExtractor={(h) => `${h.kind}-${h.id}`}
      contentContainerClassName="p-4 gap-2 pb-10"
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View className="mb-1 gap-3">
          <View className="flex-row gap-2">
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={submit}
              returnKeyType="search"
              autoCapitalize="characters"
              placeholder="VIN, mobile, order no., name"
              placeholderTextColor="#94a3b8"
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900"
            />
            <Pressable onPress={submit} disabled={text.trim().length < 3} className={`items-center justify-center rounded-xl bg-slate-900 px-4 ${text.trim().length < 3 ? "opacity-40" : ""}`}>
              <Text className="font-semibold text-white">Find</Text>
            </Pressable>
          </View>
          <ErrorText message={hits.error?.message} />
          {query.length < 3 &&
            links
              .filter((l) => can(l.module))
              .map((l) => (
                <Pressable key={l.title} onPress={() => router.push(l.href)} className="flex-row items-center rounded-xl border border-slate-200 bg-white p-4">
                  <View className="flex-1">
                    <Text className="text-base font-semibold text-slate-900">{l.title}</Text>
                    <Text className="text-sm text-slate-500">{l.note}</Text>
                  </View>
                  <Text className="text-xl text-slate-400">›</Text>
                </Pressable>
              ))}
        </View>
      }
      ListEmptyComponent={query.length < 3 ? null : hits.isLoading ? <Loading /> : <Empty text="Nothing found." />}
      renderItem={({ item: h }) => (
        <Pressable onPress={() => openHit(h)} className="rounded-xl border border-slate-200 bg-white p-4">
          <View className="flex-row items-start justify-between gap-2">
            <Text className={`flex-1 text-base font-medium text-slate-900 ${h.kind === "vehicle" ? "font-mono text-sm" : ""}`}>{h.title}</Text>
            <Chip tone={h.kind === "vehicle" ? "blue" : h.kind === "booking" ? "emerald" : "slate"}>{h.kind === "enquiry" ? "customer" : h.kind}</Chip>
          </View>
          <Text className="mt-1 text-sm text-slate-600">{h.subtitle}</Text>
          <Text className="text-xs text-slate-500">{h.status}</Text>
        </Pressable>
      )}
    />
  );
}

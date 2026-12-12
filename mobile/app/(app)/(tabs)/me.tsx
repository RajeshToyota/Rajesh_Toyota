import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { rpc } from "@/lib/rpc";
import { loadMonthSummary } from "@/lib/pipeline";
import { inr } from "@/components/ui";

// Me (docs/ui-briefs/17): this month's numbers and incentive (brief 15), my other screens, and the
// profile with sign-out.
type Incentive = {
  units: number;
  target: number | null;
  days_left: number;
  gross: number;
  pipeline: number;
  release_now_pct: number | null;
  next: { cars_to_go: number; per_unit: number; gross_at: number } | null;
  gates?: Record<string, { required: boolean | number; met?: boolean; done?: number }>;
};

export default function MeScreen() {
  const { employee, can, signOut } = useAuth();
  const month = useQuery({ queryKey: ["month-summary"], queryFn: loadMonthSummary });
  const inc = useQuery({ queryKey: ["my-incentive-now"], queryFn: () => rpc<Incentive | null>("my_incentive_now", {}), retry: false });
  const i = inc.data;
  const m = month.data;
  const pct = i?.target ? Math.min(100, Math.round((i.units / i.target) * 100)) : null;
  const gatesOpen = i?.gates ? Object.values(i.gates).filter((g) => g.required && g.met === false).length : 0;
  const links: { href: Href; title: string; module?: string }[] = [
    { href: "/(app)/followups", title: "All follow-ups", module: "followups" },
    { href: "/(app)/tasks", title: "Tasks", module: "tasks" },
    { href: "/(app)/test-drives", title: "Test drives", module: "test_drive" },
    { href: "/(app)/reception", title: "Reception", module: "reception" },
    { href: "/(app)/website-leads", title: "Website requests", module: "website_leads" },
    { href: "/(app)/deliveries", title: "My deliveries" },
    { href: "/(app)/pdi", title: "PDI", module: "pdi" },
  ];

  return (
    <ScrollView
      className="flex-1 bg-slate-50"
      contentContainerClassName="p-4 gap-3 pb-10"
      refreshControl={<RefreshControl refreshing={month.isFetching || inc.isFetching} onRefresh={() => { month.refetch(); inc.refetch(); }} />}
    >
      <View className="flex-row items-center gap-3">
        <View className="h-12 w-12 items-center justify-center rounded-full bg-red-700">
          <Text className="text-lg font-semibold text-white">{(employee?.name ?? "?").split(" ").map((p) => p[0]).slice(0, 2).join("")}</Text>
        </View>
        <View className="flex-1">
          <Text className="text-lg font-semibold text-slate-900">{employee?.name}</Text>
          <Text className="text-sm text-slate-500">
            {employee?.roleName} · {employee?.outletName ?? "No branch"}
          </Text>
        </View>
      </View>

      {i && (
        <View className="rounded-xl bg-slate-900 p-4">
          <Text className="text-xs font-semibold uppercase tracking-wide text-slate-400">My incentive this month</Text>
          <Text className="mt-1 text-3xl font-semibold text-white">{inr(i.gross)}</Text>
          <Text className="text-sm text-slate-300">
            {i.units} car{i.units === 1 ? "" : "s"}
            {i.target ? ` of ${i.target}` : ""} · {i.days_left} days left{i.pipeline ? ` · ${i.pipeline} in the pipeline` : ""}
          </Text>
          {pct != null && (
            <View className="mt-3 h-2 overflow-hidden rounded-full bg-slate-700">
              <View className="h-2 rounded-full bg-emerald-400" style={{ width: `${pct}%` }} />
            </View>
          )}
          {i.next && (
            <Text className="mt-3 text-sm text-emerald-300">
              {i.next.cars_to_go} more car{i.next.cars_to_go === 1 ? "" : "s"} → {inr(i.next.per_unit)} a car, {inr(i.next.gross_at)} in all
            </Text>
          )}
          {gatesOpen > 0 && <Text className="mt-1 text-sm text-amber-300">{gatesOpen} condition{gatesOpen === 1 ? "" : "s"} still to meet before it is paid</Text>}
          <Pressable onPress={() => router.push("/(app)/followups")} className="mt-3 self-start">
            <Text className="text-sm text-slate-300 underline">Work the pipeline</Text>
          </Pressable>
        </View>
      )}

      {m && (
        <View className="rounded-xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500">This month</Text>
          <View className="mt-2 flex-row flex-wrap gap-y-3">
            {(
              [
                [m.enquiries, "Enquiries"],
                [m.testDrives, "Test drives"],
                [m.bookings, "Bookings"],
                [m.delivered, "Delivered"],
                [m.lost, "Lost"],
                [m.enquiries ? Math.round((m.bookings / m.enquiries) * 100) : 0, "% converted"],
              ] as [number, string][]
            ).map(([v, l]) => (
              <View key={l} className="w-1/3">
                <Text className="text-xl font-semibold text-slate-900">{v}</Text>
                <Text className="text-xs text-slate-500">{l}</Text>
              </View>
            ))}
          </View>
          <Text className="mt-3 text-xs text-slate-500">
            Open now: {m.openEnquiries} enquiries · {m.openBookings} bookings
          </Text>
        </View>
      )}

      <View className="rounded-xl border border-slate-200 bg-white">
        {links
          .filter((l) => can(l.module))
          .map((l, n) => (
            <Pressable key={l.title} onPress={() => router.push(l.href)} className={`min-h-12 flex-row items-center px-4 py-3 ${n ? "border-t border-slate-100" : ""}`}>
              <Text className="flex-1 text-base text-slate-900">{l.title}</Text>
              <Text className="text-lg text-slate-400">›</Text>
            </Pressable>
          ))}
      </View>

      <Pressable onPress={() => signOut()} className="mt-2 min-h-12 items-center justify-center rounded-xl border border-red-200 bg-white">
        <Text className="font-medium text-red-700">Sign out</Text>
      </Pressable>
      {employee?.email ? <Text className="text-center text-xs text-slate-400">Signed in as {employee.email}</Text> : null}
    </ScrollView>
  );
}

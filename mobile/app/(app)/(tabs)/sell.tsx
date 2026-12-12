import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { supabase } from "@/lib/supabase";
import { Chip, ErrorText, fmtDate, inr, type Tone } from "@/components/ui";

// Sell (docs/ui-briefs/17): start a sale in one tap, and see the quotes and bookings that are still
// moving. Approvals waiting on this person sit on top.
type Quote = { id: string; customer_name: string; total_amount: number | null; status: string; created_at: string };
type Booking = { id: string; customer_name: string; total_amount: number | null; status: string; created_at: string; order_booking_no: string | null };
type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const QUOTE_TONE: Record<string, Tone> = { draft: "slate", sent: "blue", converted: "emerald", expired: "red" };
const BOOKING_TONE: Record<string, Tone> = { booked: "blue", allocated: "amber", delivered: "emerald", cancelled: "slate" };

export default function SellScreen() {
  const { employee } = useAuth();
  const q = useQuery({
    queryKey: ["sell", employee?.id],
    enabled: !!employee,
    queryFn: async () => {
      const [quotes, bookings, approvals] = await Promise.all([
        supabase.from("quotes").select("id, customer_name, total_amount, status, created_at").in("status", ["draft", "sent"]).order("created_at", { ascending: false }).limit(5),
        supabase.from("bookings").select("id, customer_name, total_amount, status, created_at, order_booking_no").in("status", ["booked", "allocated"]).order("created_at", { ascending: false }).limit(5),
        supabase.from("approvals").select("id, requested_by_employee_id, required_role:required_role_id(rank)").eq("status", "pending"),
      ]);
      if (quotes.error) throw new Error(quotes.error.message);
      const rank = employee?.roleRank ?? 99;
      const mine = ((approvals.data ?? []) as unknown as { requested_by_employee_id: string; required_role: One<{ rank: number }> }[]).filter(
        (a) => a.requested_by_employee_id !== employee?.id && rank <= (one(a.required_role)?.rank ?? -1),
      );
      return { quotes: (quotes.data ?? []) as Quote[], bookings: (bookings.data ?? []) as Booking[], approvals: mine.length };
    },
  });

  return (
    <ScrollView className="flex-1 bg-slate-50" contentContainerClassName="p-4 gap-3 pb-10" refreshControl={<RefreshControl refreshing={q.isFetching && !q.isLoading} onRefresh={() => q.refetch()} />}>
      {(q.data?.approvals ?? 0) > 0 && (
        <Pressable onPress={() => router.push("/(app)/approvals")} className="flex-row items-center rounded-xl bg-slate-900 p-4">
          <View className="flex-1">
            <Text className="text-base font-semibold text-white">{q.data!.approvals} discount{q.data!.approvals === 1 ? "" : "s"} waiting for you</Text>
            <Text className="text-sm text-slate-300">A customer is waiting on each one</Text>
          </View>
          <Text className="text-2xl text-white">›</Text>
        </Pressable>
      )}

      <View className="flex-row gap-3">
        <Tile href="/(app)/enquiries/new" title="Enquiry" note="Walk-in or call" />
        <Tile href="/(app)/quotes/new" title="Quote" note="Price a car" />
        <Tile href="/(app)/bookings/new" title="Booking" note="Take the amount" primary />
      </View>

      <ErrorText message={q.error?.message} />

      <List title="Quotes in progress" all="/(app)/quotes" empty="No open quotes.">
        {(q.data?.quotes ?? []).map((r) => (
          <Line key={r.id} onPress={() => router.push({ pathname: "/(app)/quotes/[id]", params: { id: r.id } })} title={r.customer_name} note={`${inr(r.total_amount)} · ${fmtDate(r.created_at)}`} chip={r.status} tone={QUOTE_TONE[r.status]} />
        ))}
      </List>
      <List title="Bookings waiting for a car" all="/(app)/bookings" empty="No open bookings.">
        {(q.data?.bookings ?? []).map((r) => (
          <Line
            key={r.id}
            onPress={() => router.push({ pathname: "/(app)/bookings/[id]", params: { id: r.id } })}
            title={r.customer_name}
            note={[r.order_booking_no, inr(r.total_amount), fmtDate(r.created_at)].filter(Boolean).join(" · ")}
            chip={r.status}
            tone={BOOKING_TONE[r.status]}
          />
        ))}
      </List>
    </ScrollView>
  );
}

function Tile({ href, title, note, primary }: { href: Href; title: string; note: string; primary?: boolean }) {
  return (
    <Pressable onPress={() => router.push(href)} className={`min-h-24 flex-1 justify-between rounded-xl p-3 ${primary ? "bg-red-700" : "border border-slate-200 bg-white"}`}>
      <Text className={`text-2xl font-light ${primary ? "text-white" : "text-slate-400"}`}>+</Text>
      <View>
        <Text className={`text-base font-semibold ${primary ? "text-white" : "text-slate-900"}`}>{title}</Text>
        <Text className={`text-xs ${primary ? "text-red-100" : "text-slate-500"}`}>{note}</Text>
      </View>
    </Pressable>
  );
}

function List({ title, all, empty, children }: { title: string; all: Href; empty: string; children: React.ReactNode[] }) {
  return (
    <View className="rounded-xl border border-slate-200 bg-white">
      <View className="flex-row items-center justify-between border-b border-slate-100 px-4 py-3">
        <Text className="text-sm font-semibold text-slate-900">{title}</Text>
        <Pressable onPress={() => router.push(all)} hitSlop={8}>
          <Text className="text-sm text-blue-700">See all</Text>
        </Pressable>
      </View>
      {children.length ? children : <Text className="px-4 py-4 text-sm text-slate-400">{empty}</Text>}
    </View>
  );
}

function Line({ title, note, chip, tone, onPress }: { title: string; note: string; chip: string; tone?: Tone; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} className="flex-row items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0">
      <View className="flex-1">
        <Text className="text-base text-slate-900" numberOfLines={1}>
          {title}
        </Text>
        <Text className="text-xs text-slate-500">{note}</Text>
      </View>
      <Chip tone={tone}>{chip}</Chip>
    </Pressable>
  );
}

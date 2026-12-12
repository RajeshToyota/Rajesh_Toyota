import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { supabase } from "@/lib/supabase";
import { rpc, rpcRows, todayIst } from "@/lib/rpc";
import { TEMPS, label } from "@/lib/crm-options";
import { flushPendingUploads } from "@/lib/upload-queue";
import { Button, Chip, ErrorText, Loading, callPhone, useAction, whatsApp } from "@/components/ui";
import { LogContact } from "@/components/log-contact";

// My day (docs/ui-briefs/03 and 17): everything the consultant has to do today in one list —
// follow-up calls (Day 1 / 4 / 7, then their own next dates), test drives and tasks — overdue first,
// then by time, then the rest by how hot the customer is. Walk-ins waiting and new website requests
// sit on top, because someone is waiting.
type Followup = {
  enquiry_id: string;
  customer_name: string;
  mobile: string;
  model: string | null;
  temperature: string;
  stage: string;
  current_day: 1 | 4 | 7 | null;
  current_due: string | null;
  next_followup_at: string | null;
  last_outcome: string | null;
  last_note: string | null;
};
type Drive = { id: string; scheduled_at: string; status: string; customer_name: string; mobile: string | null; enquiry_id: string | null; test_drive_vehicles: { reg_no: string } | null };
type Task = { id: string; title: string; due_at: string | null; priority: string; enquiry_id: string | null; customer_name: string | null; overdue: boolean };
type Walkin = { id: string; customer_name: string; model: string | null; status: string; assigned_employee_id: string | null; minutes_waiting: number | null };

type Item =
  | { kind: "call"; key: string; at: string | null; overdue: boolean; f: Followup }
  | { kind: "drive"; key: string; at: string; overdue: boolean; d: Drive }
  | { kind: "task"; key: string; at: string | null; overdue: boolean; t: Task };

const HEAT: Record<string, number> = { HOT: 3, WRM: 2, CLD: 1 };
const heat = (i: Item) => (i.kind === "call" ? (HEAT[i.f.temperature] ?? 0) : i.kind === "task" && i.t.priority === "high" ? 3 : 0);
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const startOfToday = () => new Date(`${todayIst()}T00:00:00+05:30`);

export default function MyDayScreen() {
  const { employee, can } = useAuth();
  const [filter, setFilter] = useState<"all" | Item["kind"]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const seesDrives = can("test_drive");
  const seesTasks = can("tasks");
  const seesWeb = can("website_leads");

  const q = useQuery({
    queryKey: ["my-day", employee?.id, seesDrives, seesTasks, seesWeb],
    enabled: !!employee,
    queryFn: async () => {
      const me = employee!.id;
      const start = startOfToday();
      const end = new Date(start.getTime() + 86_400_000);
      const today = todayIst();
      const [due, after, drives, tasks, walkins, web, done] = await Promise.all([
        rpcRows<Followup>("crm_followups", { p_when: "today", p_employee_id: me }),
        rpcRows<Followup>("crm_followups", { p_when: "done", p_employee_id: me }),
        seesDrives
          ? supabase
              .from("test_drives")
              .select("id, scheduled_at, status, customer_name, mobile, enquiry_id, test_drive_vehicles(reg_no)")
              .eq("employee_id", me)
              .gte("scheduled_at", start.toISOString())
              .lt("scheduled_at", end.toISOString())
              .in("status", ["scheduled", "out"])
              .order("scheduled_at")
              .then((r) => (r.data ?? []) as unknown as Drive[])
          : Promise.resolve([] as Drive[]),
        seesTasks ? rpcRows<Task>("my_tasks", { p_status: "open", p_employee_id: null }) : Promise.resolve([] as Task[]),
        rpcRows<Walkin>("walkin_register", { p_date: today, p_outlet_id: null }).catch(() => [] as Walkin[]),
        seesWeb ? rpcRows<{ id: string }>("website_leads_list", { p_status: "new", p_kind: null }).catch(() => []) : Promise.resolve([]),
        supabase.from("enquiry_followups").select("id", { count: "exact", head: true }).eq("employee_id", me).gte("created_at", start.toISOString()),
      ]);
      const items: Item[] = [];
      const seen = new Set<string>();
      for (const f of due) {
        seen.add(f.enquiry_id);
        const timed = f.next_followup_at && f.next_followup_at.slice(0, 10) === today ? f.next_followup_at : null;
        items.push({ kind: "call", key: `c${f.enquiry_id}`, at: timed, overdue: !!f.current_due && f.current_due < today, f });
      }
      // After Day 7 the consultant's own next date drives the follow-up.
      for (const f of after) {
        if (seen.has(f.enquiry_id) || !f.next_followup_at || Date.parse(f.next_followup_at) >= end.getTime()) continue;
        items.push({ kind: "call", key: `c${f.enquiry_id}`, at: f.next_followup_at, overdue: Date.parse(f.next_followup_at) < start.getTime(), f });
      }
      for (const d of drives) items.push({ kind: "drive", key: `d${d.id}`, at: d.scheduled_at, overdue: false, d });
      for (const t of tasks) {
        if (t.due_at && Date.parse(t.due_at) >= end.getTime()) continue;
        items.push({ kind: "task", key: `t${t.id}`, at: t.due_at, overdue: t.overdue, t });
      }
      return {
        items,
        waiting: walkins.filter((w) => w.status === "waiting" && w.assigned_employee_id === me),
        webNew: web.length,
        doneToday: done.count ?? 0,
      };
    },
  });

  useEffect(() => {
    flushPendingUploads().catch(() => {});
  }, []);
  const refresh = useCallback(() => q.refetch(), [q]);

  const items = q.data?.items ?? [];
  const shown = items.filter((i) => filter === "all" || i.kind === filter);
  const overdue = shown.filter((i) => i.overdue).sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  const timed = shown.filter((i) => !i.overdue && i.at).sort((a, b) => a.at!.localeCompare(b.at!));
  const anytime = shown.filter((i) => !i.overdue && !i.at).sort((a, b) => heat(b) - heat(a));
  const count = (k: Item["kind"]) => items.filter((i) => i.kind === k).length;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const left = items.length;
  const done = q.data?.doneToday ?? 0;

  const section = (title: string, list: Item[], tone = "text-slate-500") =>
    list.length > 0 && (
      <View className="gap-2">
        <Text className={`mt-2 text-xs font-semibold uppercase tracking-wide ${tone}`}>
          {title} · {list.length}
        </Text>
        {list.map((i) => (
          <Row key={i.key} item={i} open={open === i.key} onToggle={() => setOpen(open === i.key ? null : i.key)} onDone={() => { setOpen(null); q.refetch(); }} />
        ))}
      </View>
    );

  return (
    <ScrollView className="flex-1 bg-slate-50" contentContainerClassName="p-4 gap-3 pb-10" refreshControl={<RefreshControl refreshing={q.isFetching && !q.isLoading} onRefresh={refresh} />}>
      <View>
        <Text className="text-xl font-semibold text-slate-900">
          {greeting}
          {employee ? `, ${employee.name.split(" ")[0]}` : ""}
        </Text>
        <Text className="text-sm text-slate-500">
          {left === 0 && !q.isLoading ? "Nothing left for today." : `${left} to do`}
          {done > 0 ? ` · ${done} contact${done === 1 ? "" : "s"} logged today` : ""}
        </Text>
        {left + done > 0 && (
          <View className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <View className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${Math.round((done / (left + done)) * 100)}%` }} />
          </View>
        )}
      </View>

      {(q.data?.waiting ?? []).map((w) => (
        <Pressable key={w.id} onPress={() => router.push("/(app)/reception")} className="flex-row items-center gap-3 rounded-xl bg-amber-500 p-4">
          <View className="flex-1">
            <Text className="text-base font-semibold text-white">{w.customer_name} is waiting for you</Text>
            <Text className="text-sm text-amber-50">
              {[w.model, w.minutes_waiting != null ? `${w.minutes_waiting} min` : null].filter(Boolean).join(" · ")} · open Reception
            </Text>
          </View>
          <Text className="text-2xl text-white">›</Text>
        </Pressable>
      ))}
      {(q.data?.webNew ?? 0) > 0 && (
        <Pressable onPress={() => router.push("/(app)/website-leads")} className="flex-row items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <View className="flex-1">
            <Text className="text-base font-semibold text-red-800">{q.data!.webNew} new website request{q.data!.webNew === 1 ? "" : "s"}</Text>
            <Text className="text-sm text-red-700">Call back within the hour</Text>
          </View>
          <Text className="text-2xl text-red-700">›</Text>
        </Pressable>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {(
          [
            ["all", `All ${items.length}`],
            ["call", `Calls ${count("call")}`],
            ...(seesDrives ? [["drive", `Drives ${count("drive")}`]] : []),
            ...(seesTasks ? [["task", `Tasks ${count("task")}`]] : []),
          ] as [typeof filter, string][]
        ).map(([id, name]) => (
          <Pressable key={id} onPress={() => setFilter(id)} className={`rounded-full px-4 py-2 ${filter === id ? "bg-slate-900" : "border border-slate-300 bg-white"}`}>
            <Text className={`text-sm font-medium ${filter === id ? "text-white" : "text-slate-700"}`}>{name}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <ErrorText message={q.error?.message} />
      {q.isLoading && <Loading />}
      {section("Overdue", overdue, "text-red-700")}
      {section("At a time", timed)}
      {section("Any time today", anytime)}
      {!q.isLoading && shown.length === 0 && (
        <View className="items-center rounded-xl border border-dashed border-slate-300 py-10">
          <Text className="text-base text-slate-500">All done. Good work.</Text>
          <View className="mt-3 w-48">
            <Button tone="light" label="New enquiry" onPress={() => router.push("/(app)/enquiries/new")} />
          </View>
        </View>
      )}
    </ScrollView>
  );
}

function Row({ item, open, onToggle, onDone }: { item: Item; open: boolean; onToggle: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const border = item.overdue ? "border-red-200" : "border-slate-200";
  if (item.kind === "call") {
    const f = item.f;
    return (
      <View className={`rounded-xl border bg-white ${border}`}>
        <Pressable onPress={() => router.push({ pathname: "/(app)/customers/[id]", params: { id: f.enquiry_id } })} className="p-4 pb-2">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text className="text-base font-semibold text-slate-900">{f.customer_name}</Text>
              <Text className="text-sm text-slate-500">
                {[f.model, f.current_day ? `Day ${f.current_day} call` : "Follow-up", item.at ? clock(item.at) : null].filter(Boolean).join(" · ")}
              </Text>
            </View>
            <Chip tone={f.temperature === "HOT" ? "red" : f.temperature === "WRM" ? "amber" : "blue"}>{label(TEMPS, f.temperature)}</Chip>
          </View>
          {f.last_note ? (
            <Text className="mt-1 text-xs text-slate-500" numberOfLines={1}>
              Last: “{f.last_note}”
            </Text>
          ) : null}
        </Pressable>
        <View className="flex-row gap-2 px-4 pb-3">
          <Action label="Call" onPress={() => callPhone(f.mobile)} primary />
          <Action label="WhatsApp" onPress={() => whatsApp(f.mobile)} />
          <Action label={open ? "Close" : "Log"} onPress={onToggle} />
        </View>
        {open && (
          <View className="px-4 pb-4">
            <LogContact enquiryId={f.enquiry_id} temperature={f.temperature} onSaved={onDone} showHistory={false} />
          </View>
        )}
      </View>
    );
  }
  if (item.kind === "drive") {
    const d = item.d;
    return (
      <Pressable onPress={() => router.push("/(app)/test-drives")} className={`rounded-xl border bg-white p-4 ${border}`}>
        <View className="flex-row items-start justify-between gap-2">
          <View className="flex-1">
            <Text className="text-base font-semibold text-slate-900">Test drive · {d.customer_name}</Text>
            <Text className="text-sm text-slate-500">
              {clock(d.scheduled_at)}
              {d.test_drive_vehicles?.reg_no ? ` · ${d.test_drive_vehicles.reg_no}` : ""}
            </Text>
          </View>
          <Chip tone={d.status === "out" ? "emerald" : "blue"}>{d.status === "out" ? "On the road" : "Booked"}</Chip>
        </View>
      </Pressable>
    );
  }
  const t = item.t;
  return (
    <View className={`flex-row items-center gap-3 rounded-xl border bg-white p-4 ${border}`}>
      <View className="flex-1">
        <Text className="text-base font-medium text-slate-900">{t.title}</Text>
        <Text className="text-sm text-slate-500">{[t.customer_name, t.due_at ? clock(t.due_at) : null, t.priority === "high" ? "High priority" : null].filter(Boolean).join(" · ") || "Task"}</Text>
      </View>
      <Button small tone="green" label="Done" busy={busy === "done"} onPress={() => run("done", () => rpc("complete_task", { p_task_id: t.id, p_status: "done", p_note: null }), onDone)} />
    </View>
  );
}

// A large, thumb-sized action under a row.
function Action({ label: text, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} className={`min-h-11 flex-1 items-center justify-center rounded-lg ${primary ? "bg-slate-900" : "border border-slate-300 bg-white"}`}>
      <Text className={`text-sm font-semibold ${primary ? "text-white" : "text-slate-800"}`}>{text}</Text>
    </Pressable>
  );
}

import { useState } from "react";
import { FlatList, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { rpc, rpcRows } from "@/lib/rpc";
import { useAuth } from "@/contexts/auth-context";
import { Button, Card, Choice, Chip, Empty, ErrorText, Field, Loading, Tabs, WhenPicker, fmtDateTime, useAction } from "@/components/ui";

type Task = {
  id: string;
  title: string;
  detail: string | null;
  due_at: string | null;
  priority: string;
  status: string;
  assigned_to: string;
  created_by: string | null;
  customer_name: string | null;
  done_note: string | null;
  overdue: boolean;
};
type Person = { id: string; name: string };

const PRIORITIES = [
  { id: "high", name: "High" },
  { id: "normal", name: "Normal" },
  { id: "low", name: "Low" },
];

// The web's Tasks (web/src/pages/crm/Tasks.tsx): to-dos for you and your team.
export default function TasksScreen() {
  const { employee } = useAuth();
  const [status, setStatus] = useState("open");
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["tasks", status], queryFn: () => rpcRows<Task>("my_tasks", { p_status: status, p_employee_id: null }) });
  const people = useQuery({
    queryKey: ["branch-consultants", employee?.outletId],
    queryFn: () => rpcRows<Person>("branch_consultants", { p_outlet_id: employee?.outletId ?? null }),
  });
  const { busy, run } = useAction();

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={q.data ?? []}
        keyExtractor={(t) => t.id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => q.refetch()} />}
        ListHeaderComponent={
          <View className="gap-3">
            {adding ? (
              <NewTask
                people={people.data ?? []}
                onDone={() => {
                  setAdding(false);
                  q.refetch();
                }}
              />
            ) : (
              <Button label="New task" onPress={() => setAdding(true)} />
            )}
            <Tabs current={status} onChange={setStatus} tabs={[{ id: "open", name: "Open" }, { id: "done", name: "Done" }, { id: "all", name: "All" }]} />
            <ErrorText message={q.error?.message} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text="No tasks here." />}
        renderItem={({ item: t }) => (
          <Card>
            <View className="flex-row items-start justify-between gap-2">
              <Text className="flex-1 text-base font-semibold text-slate-900">{t.title}</Text>
              {t.priority === "high" && <Chip tone="red">High</Chip>}
              {t.status !== "open" && <Chip tone={t.status === "done" ? "emerald" : "slate"}>{t.status}</Chip>}
            </View>
            {t.detail && <Text className="text-sm text-slate-600">{t.detail}</Text>}
            <Text className={`mt-1 text-sm ${t.overdue ? "font-medium text-red-700" : "text-slate-600"}`}>Due {fmtDateTime(t.due_at)}</Text>
            <Text className="text-xs text-slate-500">
              For {t.assigned_to}
              {t.created_by && t.created_by !== t.assigned_to ? ` · from ${t.created_by}` : ""}
              {t.customer_name ? ` · ${t.customer_name}` : ""}
            </Text>
            {t.done_note && <Text className="mt-1 text-xs text-emerald-700">{t.done_note}</Text>}
            {t.status === "open" && (
              <View className="mt-3 flex-row gap-2">
                <View className="flex-1">
                  <Button small tone="green" label="Done" busy={busy === `done-${t.id}`} onPress={() => run(`done-${t.id}`, () => rpc("complete_task", { p_task_id: t.id, p_status: "done", p_note: null }), () => q.refetch())} />
                </View>
                <View className="flex-1">
                  <Button small tone="light" label="Drop" busy={busy === `drop-${t.id}`} onPress={() => run(`drop-${t.id}`, () => rpc("complete_task", { p_task_id: t.id, p_status: "cancelled", p_note: null }), () => q.refetch())} />
                </View>
              </View>
            )}
          </Card>
        )}
      />
    </SafeAreaView>
  );
}

function NewTask({ people, onDone }: { people: Person[]; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [priority, setPriority] = useState<string | null>("normal");
  const { busy, run } = useAction();
  return (
    <Card className="gap-3">
      <Field label="What needs doing" value={title} onChangeText={setTitle} autoFocus />
      <WhenPicker label="Due" value={due} onChange={setDue} allowClear />
      {people.length > 0 && <Choice label="For (empty = me)" options={people.map((p) => ({ id: p.id, name: p.name }))} value={to} onChange={setTo} />}
      <Choice label="Priority" options={PRIORITIES} value={priority} onChange={setPriority} required />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button
            label="Add"
            disabled={!title.trim()}
            busy={busy === "add"}
            onPress={() =>
              run("add", () => rpc("create_task", { p_title: title.trim(), p_assigned_to: to, p_due_at: due, p_priority: priority ?? "normal" }), onDone)
            }
          />
        </View>
        <Button tone="light" label="Cancel" onPress={onDone} />
      </View>
    </Card>
  );
}

import { useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { rpc, rpcRows } from "@/lib/rpc";
import { Button, Card, Choice, Chip, ContactLinks, Empty, ErrorText, Field, Loading, Tabs, fmtDate, fmtDateTime, inr, useAction, type Tone } from "@/components/ui";

type Quote = { variant: string; colour: string; total: number; savings: number; registration: string; line_items: { label: string; amount: number }[] };
type Lead = {
  id: string;
  kind: string;
  name: string;
  mobile: string;
  email: string | null;
  model: string | null;
  outlet: string | null;
  city: string | null;
  preferred_date: string | null;
  vehicle_reg: string | null;
  message: string | null;
  status: string;
  staff_note: string | null;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
  quote: Quote | null;
  quote_at: string | null;
  booking: { ref: string; amount: number; status: string; paid_at: string | null; payment_id: string | null } | null;
};

const KINDS: Record<string, string> = {
  enquiry: "Price / enquiry",
  test_drive: "Test drive",
  service: "Service booking",
  callback: "Call back",
  exchange: "Exchange",
  finance: "Finance",
  price: "On-road price seen",
  booking: "Online booking (paid)",
};
const STATUS_TONE: Record<string, Tone> = { new: "red", contacted: "amber", converted: "emerald", closed: "slate" };

// The web's Website Leads (web/src/pages/crm/WebsiteLeads.tsx): requests from rajeshmotors.in.
// Call the customer, then mark the lead.
export default function WebsiteLeadsScreen() {
  const [status, setStatus] = useState("new");
  const [kind, setKind] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["website-leads", status, kind],
    queryFn: () => rpcRows<Lead>("website_leads_list", { p_status: status || null, p_kind: kind }),
  });

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <FlatList
        data={q.data ?? []}
        keyExtractor={(r) => r.id}
        contentContainerClassName="p-4 gap-3"
        refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => q.refetch()} />}
        ListHeaderComponent={
          <View className="gap-3">
            <Tabs
              current={status}
              onChange={setStatus}
              tabs={[
                { id: "new", name: "New" },
                { id: "contacted", name: "Contacted" },
                { id: "converted", name: "Converted" },
                { id: "closed", name: "Closed" },
                { id: "", name: "All" },
              ]}
            />
            <Choice options={Object.entries(KINDS).map(([id, name]) => ({ id, name }))} value={kind} onChange={setKind} />
            <ErrorText message={q.error?.message} />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Loading /> : <Empty text="No leads here." />}
        renderItem={({ item }) => <LeadCard r={item} onChanged={() => q.refetch()} />}
      />
    </SafeAreaView>
  );
}

function LeadCard({ r, onChanged }: { r: Lead; onChanged: () => void }) {
  const [note, setNote] = useState("");
  const [showQuote, setShowQuote] = useState(false);
  const { busy, run } = useAction();
  const mark = (s: string) => run(s, () => rpc("website_lead_update", { p_id: r.id, p_status: s, p_note: note.trim() || null }), onChanged);

  return (
    <Card>
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text className="text-base font-semibold text-slate-900">{r.name}</Text>
          <Text className="text-sm text-slate-700">
            {KINDS[r.kind] ?? r.kind}
            {r.model ? ` · ${r.model}` : ""}
          </Text>
        </View>
        <Chip tone={STATUS_TONE[r.status] ?? "slate"}>{r.status}</Chip>
      </View>
      <ContactLinks phone={r.mobile} text={`Hello ${r.name}, this is Rajesh Toyota about your request on our website.`} />
      <Text className="mt-1 text-xs text-slate-500">
        Received {fmtDateTime(r.created_at)}
        {r.city ? ` · ${r.city}` : ""}
        {r.email ? ` · ${r.email}` : ""}
      </Text>
      {r.outlet && <Text className="text-xs text-slate-600">Showroom: {r.outlet}</Text>}
      {r.preferred_date && <Text className="text-xs text-slate-600">Preferred date: {fmtDate(r.preferred_date)}</Text>}
      {r.vehicle_reg && <Text className="text-xs text-slate-600">Vehicle: {r.vehicle_reg}</Text>}
      {r.message && <Text className="mt-1 text-sm text-slate-700">“{r.message}”</Text>}
      {r.booking && (
        <Text className="mt-2 rounded bg-emerald-50 p-2 text-xs text-emerald-800">
          Paid {inr(r.booking.amount)} online · ref {r.booking.ref}
          {r.booking.paid_at ? ` · ${fmtDateTime(r.booking.paid_at)}` : ""}
        </Text>
      )}
      {r.quote && (
        <Pressable onPress={() => setShowQuote(!showQuote)} className="mt-2 rounded bg-slate-50 p-2">
          <Text className="text-sm text-slate-800">
            {r.quote.variant}, {r.quote.colour}: <Text className="font-semibold">{inr(r.quote.total)}</Text> on-road
            {Number(r.quote.savings) > 0 ? ` (offers ${inr(r.quote.savings)})` : ""} {showQuote ? "▴" : "▾"}
          </Text>
          {showQuote && (
            <View className="mt-1 gap-0.5">
              {r.quote.line_items.map((l, i) => (
                <View key={i} className="flex-row justify-between gap-3">
                  <Text className="flex-1 text-xs text-slate-600">{l.label}</Text>
                  <Text className="text-xs text-slate-800">{inr(l.amount)}</Text>
                </View>
              ))}
              <Text className="pt-1 text-xs text-slate-500">
                Registration {r.quote.registration}
                {r.quote_at ? `, priced ${fmtDateTime(r.quote_at)}` : ""}
              </Text>
            </View>
          )}
        </Pressable>
      )}
      {r.staff_note && <Text className="mt-1 text-sm text-slate-800">Note: {r.staff_note}</Text>}
      {r.handled_by && (
        <Text className="text-xs text-slate-500">
          {r.handled_by}, {fmtDateTime(r.handled_at)}
        </Text>
      )}
      <View className="mt-3 gap-2 border-t border-slate-100 pt-3">
        <Field label="Note (optional)" value={note} onChangeText={setNote} />
        <View className="flex-row flex-wrap gap-2">
          {r.status !== "contacted" && <Button small tone="light" label="Contacted" busy={busy === "contacted"} onPress={() => mark("contacted")} />}
          {r.status !== "converted" && <Button small tone="light" label="Converted" busy={busy === "converted"} onPress={() => mark("converted")} />}
          {r.status !== "closed" && <Button small tone="light" label="Close" busy={busy === "closed"} onPress={() => mark("closed")} />}
        </View>
      </View>
    </Card>
  );
}

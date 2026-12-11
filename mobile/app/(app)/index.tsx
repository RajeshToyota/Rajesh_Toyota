import { useCallback, useEffect, useState } from "react";
import { View, Text, Pressable, ScrollView, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, type Href } from "expo-router";
import { useAuth } from "@/contexts/auth-context";
import { flushPendingUploads } from "@/lib/upload-queue";
import { loadMonthSummary, type MonthSummary } from "@/lib/pipeline";

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View className="min-w-[30%] flex-1">
      <Text className="text-xl font-semibold text-slate-900">{value}</Text>
      <Text className="text-xs text-slate-500">{label}</Text>
    </View>
  );
}

export default function HomeScreen() {
  const { employee, can } = useAuth();
  const [month, setMonth] = useState<MonthSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setMonth(await loadMonthSummary());
    } catch {
      // The summary is a convenience; the actions below work without it.
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    flushPendingUploads().catch(() => {});
    refresh();
  }, [refresh]);

  // Grouped like the web menu. Screens with a module key show only to staff whose rights allow
  // them (as on the web); the database checks every call either way.
  const sections: { title: string; actions: { href: Href; label: string; description: string; module?: string }[] }[] = [
    {
      title: "Today",
      actions: [
        { href: "/(app)/followups", label: "My Follow-ups", description: "Overdue and due today: call, log it, set the next date", module: "followups" },
        { href: "/(app)/tasks", label: "Tasks", description: "To-dos for you and your team", module: "tasks" },
        { href: "/(app)/test-drives", label: "Test Drives", description: "Book a demo car, start with the licence, log the km", module: "test_drive" },
        { href: "/(app)/reception", label: "Reception", description: "Walk-ins: who is waiting, hand over, create the enquiry", module: "reception" },
        { href: "/(app)/website-leads", label: "Website Leads", description: "Requests from rajeshmotors.in to call back", module: "website_leads" },
      ],
    },
    {
      title: "Sell",
      actions: [
        { href: "/(app)/enquiries/new", label: "New Enquiry", description: "Capture a walk-in, call or lead — the start of every sale" },
        { href: "/(app)/enquiries", label: "My Enquiries", description: "Follow up, quote, or close your enquiries" },
        { href: "/(app)/quotes/new", label: "New Quotation", description: "Price a car and send the PDF or WhatsApp to the customer" },
        { href: "/(app)/quotes", label: "My Quotes", description: "Move a quote on, or share it again" },
        { href: "/(app)/bookings/new", label: "New Booking", description: "Book a vehicle directly, no prior quote needed" },
        { href: "/(app)/bookings", label: "My Bookings", description: "View bookings you've created" },
        { href: "/(app)/approvals", label: "Pending Approvals", description: "Review discounts awaiting your sign-off" },
      ],
    },
    {
      title: "Stock",
      actions: [
        { href: "/(app)/stock", label: "Stock", description: "My customers waiting for a car, and free stock by colour", module: "stock_free" },
        { href: "/(app)/stock/search", label: "Search", description: "Any car, booking or enquiry by VIN, mobile, order no.", module: "search_console" },
        { href: "/(app)/stock/yard", label: "Yard", description: "Where each car stands; record moves and battery checks", module: "vehicle_location" },
      ],
    },
    {
      title: "Delivery",
      actions: [
        { href: "/(app)/deliveries", label: "My Deliveries", description: "Your upcoming handovers and how ready each car is" },
        { href: "/(app)/pdi", label: "PDI", description: "Checklist, rework, move to the bay and wash (PDI team)" },
      ],
    },
    { title: "Me", actions: [{ href: "/(app)/profile", label: "Profile", description: "Your role, outlet, and manager" }] },
  ];

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-slate-50">
      <ScrollView contentContainerClassName="p-4 gap-3" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <View className="mb-2">
          <Text className="text-lg font-semibold text-slate-900">Welcome, {employee?.name}</Text>
          <Text className="text-sm text-slate-500">
            {employee?.roleName} · {employee?.outletName ?? "No outlet assigned"}
          </Text>
        </View>

        {month && (
          <View className="rounded-xl border border-slate-200 bg-white p-4">
            <Text className="text-sm font-medium text-slate-900">This month</Text>
            <View className="mt-2 flex-row flex-wrap gap-y-3">
              <Stat value={month.enquiries} label="Enquiries" />
              <Stat value={month.testDrives} label="Test drives" />
              <Stat value={month.bookings} label="Bookings" />
              <Stat value={month.delivered} label="Delivered" />
              <Stat value={month.lost} label="Lost" />
              <Stat value={month.enquiries ? Math.round((month.bookings / month.enquiries) * 100) : 0} label="% converted" />
            </View>
            <Text className="mt-3 text-xs text-slate-500">
              Open now: {month.openEnquiries} enquiries · {month.openBookings} bookings
            </Text>
          </View>
        )}

        {sections.map((section) => {
          const visible = section.actions.filter((a) => can(a.module));
          if (visible.length === 0) return null;
          return (
            <View key={section.title} className="gap-2">
              <Text className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{section.title}</Text>
              {visible.map((action) => (
                <Link key={action.label} href={action.href} asChild>
                  <Pressable className="rounded-xl border border-slate-200 bg-white p-4">
                    <Text className="text-base font-medium text-slate-900">{action.label}</Text>
                    <Text className="mt-1 text-sm text-slate-500">{action.description}</Text>
                  </Pressable>
                </Link>
              ))}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

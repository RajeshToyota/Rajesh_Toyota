import { Tabs } from "expo-router";
import { TabIcon, type TabIconName } from "@/components/tab-icon";

// The consultant's five places (docs/ui-briefs/17): what to do today, the people being sold to,
// starting a sale, finding a car, and their own numbers. Every other screen opens over these.
const TABS: { name: string; title: string; icon: TabIconName; header: string }[] = [
  { name: "index", title: "Today", icon: "today", header: "My day" },
  { name: "customers", title: "Customers", icon: "customers", header: "Customers" },
  { name: "sell", title: "Sell", icon: "sell", header: "Sell" },
  { name: "inventory", title: "Stock", icon: "stock", header: "Stock" },
  { name: "me", title: "Me", icon: "me", header: "Me" },
];

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: "#b91c1c",
        tabBarInactiveTintColor: "#64748b",
        tabBarLabelStyle: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
        tabBarStyle: { height: 60 },
        headerTitleStyle: { fontWeight: "600" },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{ title: t.title, headerTitle: t.header, tabBarIcon: ({ color }) => <TabIcon name={t.icon} color={color} /> }}
        />
      ))}
    </Tabs>
  );
}

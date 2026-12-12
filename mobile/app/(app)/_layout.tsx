import { Redirect, Stack } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";
import { useAuth } from "@/contexts/auth-context";

export default function AppLayout() {
  const { session, employee, loading } = useAuth();

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator />
      </View>
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/login" />;
  }

  if (!employee) {
    return (
      <View className="flex-1 items-center justify-center bg-white px-6">
        <Text className="text-center text-slate-700">
          Your account is signed in but isn&apos;t linked to an employee record yet. Ask an
          admin to link your login from the dashboard&apos;s Employees screen.
        </Text>
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: true, headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "Back" }} />
      <Stack.Screen name="customers/[id]" options={{ title: "Customer" }} />
      <Stack.Screen name="enquiries/index" options={{ title: "My Enquiries" }} />
      <Stack.Screen name="enquiries/new" options={{ title: "New Enquiry" }} />
      <Stack.Screen name="quotes/index" options={{ title: "My Quotes" }} />
      <Stack.Screen name="quotes/new" options={{ title: "New Quote" }} />
      <Stack.Screen name="quotes/[id]" options={{ title: "Quote" }} />
      <Stack.Screen name="bookings/index" options={{ title: "My Bookings" }} />
      <Stack.Screen name="bookings/new" options={{ title: "New Booking" }} />
      <Stack.Screen name="bookings/from-quote/[quoteId]" options={{ title: "Proceed to Booking" }} />
      <Stack.Screen name="bookings/[id]/index" options={{ title: "Booking" }} />
      <Stack.Screen name="bookings/[id]/docket" options={{ title: "Welcome Docket" }} />
      <Stack.Screen name="bookings/[id]/finance" options={{ title: "Finance" }} />
      <Stack.Screen name="bookings/[id]/delivery" options={{ title: "Delivery" }} />
      <Stack.Screen name="bookings/[id]/hold-cancel" options={{ title: "Hold or Cancel" }} />
      <Stack.Screen name="approvals/index" options={{ title: "Pending Approvals" }} />
      <Stack.Screen name="pdi/index" options={{ title: "PDI" }} />
      <Stack.Screen name="pdi/[inspectionId]" options={{ title: "PDI Checklist" }} />
      <Stack.Screen name="deliveries/index" options={{ title: "My Deliveries" }} />
      <Stack.Screen name="followups/index" options={{ title: "My Follow-ups" }} />
      <Stack.Screen name="tasks/index" options={{ title: "Tasks" }} />
      <Stack.Screen name="test-drives/index" options={{ title: "Test Drives" }} />
      <Stack.Screen name="reception/index" options={{ title: "Reception" }} />
      <Stack.Screen name="website-leads/index" options={{ title: "Website Leads" }} />
      <Stack.Screen name="stock/index" options={{ title: "Stock" }} />
      <Stack.Screen name="stock/search" options={{ title: "Search" }} />
      <Stack.Screen name="stock/yard" options={{ title: "Yard" }} />
      <Stack.Screen name="stock/vehicle/[id]" options={{ title: "Car" }} />
    </Stack>
  );
}

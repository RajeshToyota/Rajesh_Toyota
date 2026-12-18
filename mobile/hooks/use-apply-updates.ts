import { useEffect } from "react";
import { AppState } from "react-native";
import * as Updates from "expo-updates";

// Keeps phones on the latest OTA bundle. On launch, a newer bundle is downloaded and applied
// straight away (nothing is in progress yet). When the app comes back to the foreground, a newer
// bundle is only downloaded, so a quote being typed is never lost; it runs on the next launch.
export function useApplyUpdates() {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;

    async function fetchNewer(): Promise<boolean> {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) return false;
      const fetched = await Updates.fetchUpdateAsync();
      return fetched.isNew;
    }

    fetchNewer()
      .then((isNew) => (isNew ? Updates.reloadAsync() : undefined))
      .catch(() => {});

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") fetchNewer().catch(() => {});
    });
    return () => sub.remove();
  }, []);
}

import type { NavigateFunction } from "react-router-dom";
import { ADMIN_BASE } from "@/base";

// The router's navigate function, so code outside components (server actions, redirect()) can move pages.
let navigateFn: NavigateFunction | null = null;

export function setNavigate(fn: NavigateFunction) {
  navigateFn = fn;
}

export function navigateTo(to: string, opts?: { replace?: boolean }) {
  if (navigateFn) navigateFn(to, opts);
  // Before the router is mounted: a full page load, so add the staff app's /admin prefix ourselves.
  else window.location.assign(to.startsWith("/") ? `${ADMIN_BASE}${to}` : to);
}

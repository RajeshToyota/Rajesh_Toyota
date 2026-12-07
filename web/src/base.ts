// The staff app lives under /admin; the public website owns every other path.
export const ADMIN_BASE = "/admin";

export const isAdminPath = (path: string) => path === ADMIN_BASE || path.startsWith(`${ADMIN_BASE}/`);

// Addresses the staff app used before it moved under /admin (bookmarks, emailed set-password links,
// printed receipt links). The public site sends these on to /admin + the same path.
const LEGACY_STAFF_PREFIXES = ["/login", "/auth/set-password", "/verify/receipt"];
export const isLegacyStaffPath = (path: string) =>
  LEGACY_STAFF_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

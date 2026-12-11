import { supabase } from "@/lib/supabase";

export type Right = "view" | "create" | "edit" | "approve" | "delete";

// The signed-in employee's module rights, as the web admin loads them (web/src/lib/rbac.ts).
// `available` is false when the rights could not be read: then every screen is shown and the
// database's own checks decide, the same fallback the web app uses.
export interface Rights {
  available: boolean;
  isAdmin: boolean;
  set: Set<string>;
}

export const NO_RIGHTS: Rights = { available: false, isAdmin: false, set: new Set() };

export async function loadRights(roleRank: number | null): Promise<Rights> {
  const { data, error } = await supabase.rpc("my_rights");
  if (error) return { ...NO_RIGHTS, isAdmin: roleRank === 0 };
  return {
    available: true,
    isAdmin: roleRank === 0,
    set: new Set(((data ?? []) as { module_key: string; right: string }[]).map((r) => `${r.module_key}:${r.right}`)),
  };
}

export function canDo(rights: Rights, module: string | undefined, right: Right = "view"): boolean {
  if (!module) return true;
  if (!rights.available || rights.isAdmin) return true;
  return rights.set.has(`${module}:${right}`);
}

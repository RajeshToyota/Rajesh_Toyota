import { supabase } from "@/lib/supabase";

// Calls a database function and throws its message on error, as web/src/ui's rpc() does.
export async function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

// A database function that returns rows; never null.
export async function rpcRows<T>(name: string, args: Record<string, unknown> = {}): Promise<T[]> {
  return (await rpc<T[] | null>(name, args)) ?? [];
}

// Today in India as YYYY-MM-DD (the date the database functions take).
export function todayIst(offsetDays = 0): string {
  const d = new Date(Date.now() + 5.5 * 3_600_000 + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

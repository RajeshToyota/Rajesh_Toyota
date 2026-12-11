import type { Tone } from "@/ui";

// Shared bits of the stock pages (docs/ui-briefs/07).

// Ageing bands of a free car, counted from the TKM invoice: interest runs from that day.
export const AGE_BANDS = [
  { key: "age_0_30", label: "0–30 days", cell: "bg-white", dot: "bg-emerald-400" },
  { key: "age_31_60", label: "31–60", cell: "bg-amber-50", dot: "bg-amber-300" },
  { key: "age_61_90", label: "61–90", cell: "bg-orange-100", dot: "bg-orange-400" },
  { key: "age_90", label: "90+", cell: "bg-red-100", dot: "bg-red-500" },
] as const;

export function ageBand(days: number | null | undefined) {
  if (days == null || days <= 30) return AGE_BANDS[0];
  if (days <= 60) return AGE_BANDS[1];
  if (days <= 90) return AGE_BANDS[2];
  return AGE_BANDS[3];
}

export const ageTone = (days: number | null | undefined): Tone =>
  days == null ? "slate" : days > 90 ? "red" : days > 60 ? "amber" : days > 30 ? "amber" : "emerald";

export const queueHref = (variantId: string, colorId: string) => `/stock/queue/${variantId}/${colorId}`;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Where a booking stands in the queue for its car, in words a customer can be told.
export const PLACE: Record<string, { label: string; tone: Tone }> = {
  winner: { label: "Next for a car", tone: "emerald" },
  member: { label: "In the pool", tone: "blue" },
  queue: { label: "Waiting", tone: "slate" },
  allotted: { label: "Has a car", tone: "emerald" },
  hold: { label: "On hold", tone: "amber" },
};

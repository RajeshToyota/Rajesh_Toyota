import type { Tone } from "@/ui";

// Shared bits of the finance pages (docs/ui-briefs/08). Stage targets mirror finance_stage_target().

export const FINANCE_COLUMNS = [
  { id: "docs_pending", label: "Documents", target: "3 days", closed: false },
  { id: "logged_in", label: "Logged in", target: "2 days", closed: false },
  { id: "credit_review", label: "Credit review", target: "3 days", closed: false },
  { id: "sanctioned", label: "Sanctioned", target: "3 days to DO", closed: false },
  { id: "do_received", label: "DO received", target: "5 days to disburse", closed: false },
  { id: "on_hold", label: "On hold", target: "7 days", closed: false },
  { id: "disbursed", label: "Disbursed", target: null, closed: true },
  { id: "rejected", label: "Rejected", target: null, closed: true },
] as const;

export const STATUS_LABEL: Record<string, string> = Object.fromEntries(FINANCE_COLUMNS.map((c) => [c.id, c.label]));
export const statusLabel = (s: string | null | undefined) => (s ? (STATUS_LABEL[s] ?? s) : "—");

export const statusTone = (s: string): Tone =>
  s === "disbursed" || s === "do_received" ? "emerald" : s === "rejected" ? "red" : s === "on_hold" ? "amber" : "blue";

export const APPLICANT: Record<string, string> = { salaried: "Salaried", self_employed: "Self-employed", company: "Company / firm" };

// Card edge by time at the stage: grey within target, amber on the last day, red past it.
export function ageClass(r: { status: string; days_in_stage: number; target_days: number | null; overdue: boolean }) {
  if (r.status === "disbursed") return "border-emerald-400";
  if (r.status === "rejected") return "border-slate-300";
  if (r.overdue) return "border-red-500";
  if (r.target_days != null && r.days_in_stage >= r.target_days) return "border-amber-400";
  return "border-slate-200";
}

export const daysText = (d: number) => (d <= 0 ? "today" : d === 1 ? "1 day" : `${d} days`);

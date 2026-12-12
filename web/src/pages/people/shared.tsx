import { useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import type { CurrentEmployee } from "@/lib/auth";
import { ADMIN_BASE } from "@/base";
import { rpc } from "@/ui";
import { SALARY_KEYS } from "./hr";

// Data and actions shared by the People pages. Everything is checked in the database
// (20261102000001_employee_management.sql): only HR and the Business Head / Admin manage staff, and HR
// can never touch the top roles. Login invites and closing a leaver's login need the service key, so
// they run in the employee-login edge function, which makes the same check first.

export type Option = { id: string; name: string };

export type Staff = {
  id: string;
  name: string;
  employee_code: string | null;
  designation: string | null;
  department: string | null;
  phone: string | null;
  email: string | null;
  joining_date: string | null;
  exit_date: string | null;
  is_active: boolean;
  auth_user_id: string | null;
  login_invited_at: string | null;
  outlet_id: string | null;
  reports_to_employee_id: string | null;
  roles: { name: string; rank: number } | null;
  outlets: { name: string } | null;
};

export const STAFF_SELECT =
  "id, name, employee_code, designation, department, phone, email, joining_date, exit_date, is_active, auth_user_id, login_invited_at, outlet_id, reports_to_employee_id, roles(name, rank), outlets(name)";

// Pickers for the employee form. HR is not offered the Business Head / Admin roles (the database refuses them anyway).
export function useStaffOptions(viewer: CurrentEmployee | null) {
  return useQuery(async () => {
    const [roles, outlets, staff] = await Promise.all([
      supabase.from("roles").select("id, name, rank").order("rank").order("name"),
      supabase.from("outlets").select("id, name").eq("is_active", true).order("sort_order").order("name"),
      supabase.from("employees").select("id, name, roles(name)").eq("is_active", true).order("name"),
    ]);
    const top = viewer?.roleRank != null && viewer.roleRank <= 1;
    return {
      roles: (must(roles) as { id: string; name: string; rank: number }[]).filter((r) => top || r.rank > 1).map((r) => ({ id: r.id, name: r.name })),
      outlets: must(outlets) as Option[],
      managers: (must(staff) as unknown as { id: string; name: string; roles: { name: string } | null }[]).map((s) => ({ id: s.id, name: `${s.name}${s.roles ? ` — ${s.roles.name}` : ""}` })),
    };
  }, [viewer?.roleRank]);
}

const EMPLOYEE_KEYS = [
  "name", "phone", "email", "role_id", "outlet_id", "reports_to_employee_id", "employee_code", "designation",
  "department", "date_of_birth", "joining_date", "emergency_contact_name", "emergency_contact_phone", "ctdms_name",
];
const PRIVATE_KEYS = ["pan", "aadhaar_last4", "bank_account_name", "bank_account_no", "bank_ifsc", "bank_name", "personal_email", "current_address", "permanent_address"];
const pick = (v: Record<string, string>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, (v[k] ?? "").trim()]));

export const saveEmployee = (id: string | null, v: Record<string, string>) => rpc<string>("save_employee", { p_employee_id: id, p: pick(v, EMPLOYEE_KEYS) }, { refresh: false });
export const savePrivate = (id: string, v: Record<string, string>) => rpc("save_employee_private", { p_employee_id: id, p: pick(v, PRIVATE_KEYS) }, { refresh: false });
export const saveSalary = (id: string, v: Record<string, string>) => rpc("save_employee_salary", { p_employee_id: id, p: pick(v, SALARY_KEYS) }, { refresh: false });

async function employeeLogin(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("employee-login", { body });
  if (error) {
    // The function answers refusals with { error } and a 4xx; show that message, not the generic one.
    const context = (error as { context?: Response }).context;
    const detail = context ? await context.json().catch(() => null) : null;
    throw new Error(detail?.error ?? error.message);
  }
  return data;
}

function setPasswordUrl() {
  const fixed = import.meta.env.VITE_SITE_URL;
  const origin = fixed ? fixed.replace(/\/$/, "") : window.location.origin;
  return `${origin}${ADMIN_BASE}/auth/set-password`;
}

// No login yet: invite by email and link the new user to the employee. Already linked: a set-password link.
export const sendLoginLink = (employeeId: string) => employeeLogin({ action: "send_link", employee_id: employeeId, redirect_to: setPasswordUrl() });

// Hands the work over and records the exit, then blocks the login itself (an inactive employee already
// sees no data either way, so a failure there is only logged).
export async function offboard(employeeId: string, exitDate: string, reason: string, handoverTo: string | null) {
  await rpc("offboard_employee", { p_employee_id: employeeId, p_exit_date: exitDate, p_reason: reason, p_handover_to: handoverTo }, { refresh: false });
  await employeeLogin({ action: "block_login", employee_id: employeeId }).catch((e) => console.warn("Could not block the leaver's login:", e));
}

export type RecordInput = { key: string; label: string; type?: "text" | "date" | "email" | "tel" | "textarea"; options?: Option[]; required?: boolean };

// A labelled two-column form. Every input is sent, blank included, so a field can be cleared.
export function RecordForm({ inputs, initial, onSave, submitLabel, readOnly, aside }: { inputs: RecordInput[]; initial: Record<string, string>; onSave: (v: Record<string, string>) => Promise<unknown>; submitLabel: string; readOnly?: boolean; aside?: ReactNode }) {
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const missing = inputs.some((i) => i.required && !values[i.key]?.trim());
  const set = (k: string, v: string) => {
    setSaved(false);
    setValues((x) => ({ ...x, [k]: v }));
  };
  if (readOnly)
    return (
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {inputs.map((i) => (
          <div key={i.key} className={i.type === "textarea" ? "sm:col-span-2" : ""}>
            <dt className="text-xs text-slate-500">{i.label}</dt>
            <dd className="text-slate-900">{(i.options ? i.options.find((o) => o.id === initial[i.key])?.name : initial[i.key]) || "—"}</dd>
          </div>
        ))}
      </dl>
    );
  const box = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setBusy(true);
        try {
          await onSave(values);
          setSaved(true);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not save");
        } finally {
          setBusy(false);
        }
      }}
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {inputs.map((i) => (
          <label key={i.key} className={`block text-sm ${i.type === "textarea" ? "sm:col-span-2" : ""}`}>
            <span className="text-slate-600">
              {i.label}
              {i.required && " *"}
            </span>
            {i.options ? (
              <select value={values[i.key] ?? ""} onChange={(e) => set(i.key, e.target.value)} className={box}>
                <option value="">—</option>
                {i.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : i.type === "textarea" ? (
              <textarea value={values[i.key] ?? ""} onChange={(e) => set(i.key, e.target.value)} rows={2} className={box} />
            ) : (
              <input type={i.type ?? "text"} value={values[i.key] ?? ""} onChange={(e) => set(i.key, e.target.value)} className={box} />
            )}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy || missing} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
          {busy ? "Saving…" : submitLabel}
        </button>
        {saved && <span className="text-sm text-emerald-700">Saved</span>}
        {aside}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

export function Avatar({ name, size = "md", dim }: { name: string; size?: "sm" | "md" | "lg"; dim?: boolean }) {
  const s = size === "lg" ? "h-12 w-12 text-base" : size === "sm" ? "h-7 w-7 text-[11px]" : "h-9 w-9 text-xs";
  return <span className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${s} ${dim ? "bg-slate-100 text-slate-400" : "bg-slate-800 text-white"}`}>{initials(name)}</span>;
}

// The login state in words, used in the directory and on the employee page.
export function loginState(s: Pick<Staff, "auth_user_id" | "login_invited_at" | "is_active">) {
  if (!s.is_active) return { tone: "slate" as const, text: "Closed" };
  if (s.auth_user_id) return { tone: "emerald" as const, text: "Has login" };
  if (s.login_invited_at) return { tone: "amber" as const, text: "Invited" };
  return { tone: "red" as const, text: "No login" };
}

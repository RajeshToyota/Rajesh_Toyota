import { useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, Text, TextInput, View, type TextInputProps } from "react-native";
import type { Option } from "@/lib/crm-options";
import { addDays, todayIst } from "@/lib/rpc";

// Small building blocks for the list-and-action screens (follow-ups, tasks, stock…), in the same
// slate / rounded-xl look as the existing screens.

export const inr = (n: number | null | undefined) => (n == null ? "—" : `₹${Math.round(Number(n)).toLocaleString("en-IN")}`);

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

// Indian 10-digit mobiles get the 91 country code for wa.me.
export function waNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export function callPhone(phone: string | null | undefined) {
  if (phone) Linking.openURL(`tel:${phone.replace(/[^\d+]/g, "")}`);
}

export function whatsApp(phone: string | null | undefined, text = "") {
  if (!phone) return;
  Linking.openURL(`https://wa.me/${waNumber(phone)}${text ? `?text=${encodeURIComponent(text)}` : ""}`).catch(() =>
    Alert.alert("WhatsApp is not available"),
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <View className={`rounded-xl border border-slate-200 bg-white p-4 ${className}`}>{children}</View>;
}

const TONES = {
  red: "bg-red-100 text-red-800",
  amber: "bg-amber-100 text-amber-800",
  blue: "bg-blue-100 text-blue-800",
  emerald: "bg-emerald-100 text-emerald-800",
  slate: "bg-slate-100 text-slate-700",
} as const;
export type Tone = keyof typeof TONES;

export function Chip({ tone = "slate", children }: { tone?: Tone; children: ReactNode }) {
  const [bg, fg] = TONES[tone].split(" ");
  return (
    <View className={`self-start rounded-full px-2 py-0.5 ${bg}`}>
      <Text className={`text-xs font-medium ${fg}`}>{children}</Text>
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text className="py-10 text-center text-slate-400">{text}</Text>;
}

export function ErrorText({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return <Text className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{message}</Text>;
}

export function Loading() {
  return (
    <View className="items-center py-10">
      <ActivityIndicator />
    </View>
  );
}

const BUTTON = {
  dark: ["bg-slate-900", "text-white"],
  light: ["border border-slate-300 bg-white", "text-slate-800"],
  green: ["bg-emerald-600", "text-white"],
  danger: ["border border-red-300 bg-white", "text-red-700"],
} as const;

export function Button({
  label,
  onPress,
  tone = "dark",
  busy,
  disabled,
  small,
}: {
  label: string;
  onPress: () => void;
  tone?: keyof typeof BUTTON;
  busy?: boolean;
  disabled?: boolean;
  small?: boolean;
}) {
  const [bg, fg] = BUTTON[tone];
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      className={`items-center justify-center rounded-lg ${small ? "px-3 py-1.5" : "px-4 py-3"} ${bg} ${disabled ? "opacity-40" : ""}`}
    >
      {busy ? (
        <ActivityIndicator color={tone === "dark" || tone === "green" ? "#fff" : "#0f172a"} />
      ) : (
        <Text className={`${small ? "text-sm" : "text-base"} font-medium ${fg}`}>{label}</Text>
      )}
    </Pressable>
  );
}

// Runs a save, shows its error, and reports success to the caller (to refresh or close a form).
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  async function run(key: string, action: () => Promise<unknown>, onDone?: () => void) {
    setBusy(key);
    try {
      await action();
      onDone?.();
    } catch (e: any) {
      Alert.alert("Could not save", e?.message ?? "Something went wrong");
    } finally {
      setBusy(null);
    }
  }
  return { busy, run };
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  return (
    <View className="gap-1">
      <Text className="text-xs font-medium text-slate-500">{label}</Text>
      <TextInput
        placeholderTextColor="#94a3b8"
        className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900"
        {...props}
      />
    </View>
  );
}

// Single choice from a short list, as wrapping chips. Tapping the chosen one again clears it
// unless `required`.
export function Choice({
  label,
  options,
  value,
  onChange,
  required,
}: {
  label?: string;
  options: Option[];
  value: string | null;
  onChange: (id: string | null) => void;
  required?: boolean;
}) {
  return (
    <View className="gap-1">
      {label && <Text className="text-xs font-medium text-slate-500">{label}</Text>}
      <View className="flex-row flex-wrap gap-2">
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={o.id}
              onPress={() => onChange(on && !required ? null : o.id)}
              className={`rounded-full border px-3 py-1.5 ${on ? "border-slate-900 bg-slate-900" : "border-slate-300 bg-white"}`}
            >
              <Text className={`text-sm ${on ? "text-white" : "text-slate-700"}`}>{o.name}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Tabs({ tabs, current, onChange }: { tabs: Option[]; current: string; onChange: (id: string) => void }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {tabs.map((t) => {
        const on = t.id === current;
        return (
          <Pressable key={t.id} onPress={() => onChange(t.id)} className={`rounded-lg px-3 py-2 ${on ? "bg-slate-900" : "bg-white border border-slate-200"}`}>
            <Text className={`text-sm font-medium ${on ? "text-white" : "text-slate-700"}`}>{t.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ‹ Today › — steps a YYYY-MM-DD day.
export function DayStepper({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const today = todayIst();
  const name = date === today ? "Today" : date === todayIst(1) ? "Tomorrow" : date === todayIst(-1) ? "Yesterday" : fmtDate(date);
  return (
    <View className="flex-row items-center justify-between rounded-xl border border-slate-200 bg-white">
      <Pressable onPress={() => onChange(addDays(date, -1))} className="px-5 py-3">
        <Text className="text-lg text-slate-700">‹</Text>
      </Pressable>
      <Pressable onPress={() => onChange(today)}>
        <Text className="text-base font-medium text-slate-900">{name}</Text>
      </Pressable>
      <Pressable onPress={() => onChange(addDays(date, 1))} className="px-5 py-3">
        <Text className="text-lg text-slate-700">›</Text>
      </Pressable>
    </View>
  );
}

const TIMES = ["10:00", "11:00", "12:00", "13:00", "15:00", "16:00", "17:00", "18:00", "19:00"];

// A date and time without a native picker: step the day, tap a time. Returns an ISO timestamp
// (India time), or null when cleared.
export function WhenPicker({
  label,
  value,
  onChange,
  allowClear,
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null) => void;
  allowClear?: boolean;
}) {
  const ist = value ? new Date(new Date(value).getTime() + 5.5 * 3_600_000).toISOString() : null;
  const day = ist?.slice(0, 10) ?? todayIst(1);
  const time = ist?.slice(11, 16) ?? null;
  const set = (d: string, t: string) => onChange(new Date(`${d}T${t}:00+05:30`).toISOString());
  return (
    <View className="gap-2">
      <Text className="text-xs font-medium text-slate-500">
        {label}
        {value ? ` · ${fmtDateTime(value)}` : allowClear ? " · none" : ""}
      </Text>
      <DayStepper date={day} onChange={(d) => set(d, time ?? "11:00")} />
      <View className="flex-row flex-wrap gap-2">
        {TIMES.map((t) => (
          <Pressable
            key={t}
            onPress={() => set(day, t)}
            className={`rounded-md border px-2.5 py-1.5 ${t === time ? "border-slate-900 bg-slate-900" : "border-slate-300 bg-white"}`}
          >
            <Text className={`text-sm ${t === time ? "text-white" : "text-slate-700"}`}>{t}</Text>
          </Pressable>
        ))}
        {allowClear && value && (
          <Pressable onPress={() => onChange(null)} className="rounded-md px-2.5 py-1.5">
            <Text className="text-sm text-slate-500 underline">Clear</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

// Call · WhatsApp links under a customer's name.
export function ContactLinks({ phone, text }: { phone: string | null | undefined; text?: string }) {
  if (!phone) return null;
  return (
    <View className="mt-1 flex-row gap-4">
      <Pressable onPress={() => callPhone(phone)}>
        <Text className="text-sm text-blue-700">Call {phone}</Text>
      </Pressable>
      <Pressable onPress={() => whatsApp(phone, text)}>
        <Text className="text-sm text-emerald-700">WhatsApp</Text>
      </Pressable>
    </View>
  );
}

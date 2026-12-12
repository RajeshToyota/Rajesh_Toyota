import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase/client";
import { inr } from "@/ui";

// Shared pieces of Exchange & used cars (docs/ui-briefs/12): stages, sources, photo storage,
// the side drawer and the offer / asking / market bar.

export const PHOTO_BUCKET = "used-car-photos";

export const STAGES = [
  { id: "requested", label: "Requested", note: "waiting for the evaluator", warn: 1, late: 2 },
  { id: "inspected", label: "Inspected", note: "valued; make the offer", warn: 1, late: 3 },
  { id: "offered", label: "Offered", note: "customer has our offer", warn: 3, late: 7 },
  { id: "deal", label: "Deal", note: "agreed; buy the car in", warn: 3, late: 7 },
  { id: "bought_in", label: "Bought in", note: "papers and refurbishment", warn: 10, late: 20 },
  { id: "in_stock", label: "In stock", note: "listed for sale", warn: 30, late: 60 },
  { id: "sold", label: "Sold", note: "last 60 days", warn: 999, late: 999 },
] as const;
export type Stage = (typeof STAGES)[number]["id"] | "closed";

export const SOURCES: Record<string, { label: string; cls: string }> = {
  booking: { label: "Booking", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  quote: { label: "Quote", cls: "bg-blue-50 text-blue-800 ring-blue-200" },
  enquiry: { label: "Enquiry", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  walkin: { label: "Walk-in", cls: "bg-violet-50 text-violet-800 ring-violet-200" },
  outside: { label: "Outside car", cls: "bg-orange-50 text-orange-800 ring-orange-200" },
};

export function SourceBadge({ source }: { source: string }) {
  const s = SOURCES[source] ?? { label: source, cls: "bg-slate-50 text-slate-700 ring-slate-200" };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${s.cls}`}>{s.label}</span>;
}

export const NO_DEAL = [
  { id: "price_gap", name: "Price gap" },
  { id: "customer_retained", name: "Customer keeps the car" },
  { id: "sold_elsewhere", name: "Sold elsewhere" },
  { id: "documents_issue", name: "Documents issue" },
  { id: "car_condition", name: "Car condition" },
  { id: "other", name: "Other" },
];
export const LEAD_SOURCES = [
  { id: "referral", name: "Referral" },
  { id: "online_portal", name: "Online portal" },
  { id: "broker", name: "Broker" },
  { id: "walk_in", name: "Walk-in" },
  { id: "social_media", name: "Social media" },
  { id: "existing_customer", name: "Existing customer" },
  { id: "other", name: "Other" },
];

export const daysSince = (iso: string | null | undefined) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : 0);
export const km = (n: number | null | undefined) => (n == null ? null : `${n.toLocaleString("en-IN")} km`);
export const lakh = (n: number | null | undefined) => (n == null ? "—" : n >= 100000 ? `₹${(n / 100000).toFixed(2).replace(/\.?0+$/, "")} L` : inr(n));

export async function uploadPhoto(evaluationId: string, label: string, file: File) {
  const path = `used-car/${evaluationId}/${Date.now()}-${label}-${file.name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return path;
}

export async function uploadStockDoc(vehicleId: string, slot: string, file: File) {
  const path = `used-car-stock/${vehicleId}/${slot}-${Date.now()}-${file.name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return path;
}

export async function openPhoto(path: string) {
  const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, 600);
  if (data?.signedUrl) window.open(data.signedUrl, "_blank");
}

// Signed thumbnails for a list of storage paths.
export function useSigned(paths: string[]) {
  const key = paths.join("|");
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!paths.length) return;
    let live = true;
    supabase.storage
      .from(PHOTO_BUCKET)
      .createSignedUrls(paths, 600)
      .then(({ data }) => {
        if (!live) return;
        setUrls(Object.fromEntries((data ?? []).flatMap((d) => (d.signedUrl && d.path ? [[d.path, d.signedUrl]] : []))));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

// A right-hand drawer, closed by Esc or a click outside.
export function Drawer({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" onClick={onClose}>
      <aside className={`flex h-full w-full ${wide ? "max-w-2xl" : "max-w-lg"} flex-col bg-slate-50 shadow-xl`} onClick={(e) => e.stopPropagation()} role="dialog">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0 text-base font-semibold text-slate-900">{title}</div>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-lg text-slate-500 hover:bg-slate-100" aria-label="Close">
            ×
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </aside>
    </div>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-4 rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
        {aside}
      </div>
      <div className="p-3">{children}</div>
    </section>
  );
}

// Offer vs asking vs market on one scale: where our offer sits between the guide and the customer's ask.
export function PriceBar({ offer, asking, valued, market, low, high }: { offer: number | null; asking: number | null; valued: number | null; market: number | null; low?: number | null; high?: number | null }) {
  const pts = [offer, asking, valued, market, low, high].filter((n): n is number => n != null && n > 0);
  if (pts.length < 2) return null;
  const min = Math.min(...pts) * 0.97;
  const max = Math.max(...pts) * 1.03;
  const pos = (n: number) => `${((n - min) / (max - min)) * 100}%`;
  const marks: { v: number | null; label: string; cls: string; up?: boolean }[] = [
    { v: valued, label: "Valued", cls: "bg-slate-500" },
    { v: market, label: "Guide", cls: "bg-blue-600", up: true },
    { v: offer, label: "Our offer", cls: "bg-emerald-600" },
    { v: asking, label: "Asking", cls: "bg-red-600", up: true },
  ];
  return (
    <div className="relative mx-6 my-2 h-[92px]">
      <div className="absolute left-0 right-0 top-[38px] h-2 rounded-full bg-slate-100" />
      {low != null && high != null && high > low && (
        <div className="absolute top-[38px] h-2 rounded-full bg-blue-100" style={{ left: pos(low), width: `calc(${pos(high)} - ${pos(low)})` }} title="Range paid for similar cars" />
      )}
      {offer != null && asking != null && asking > offer && (
        <div className="absolute top-[38px] h-2 bg-amber-300/70" style={{ left: pos(offer), width: `calc(${pos(asking)} - ${pos(offer)})` }} title="Gap" />
      )}
      {marks.map(
        (m) =>
          m.v != null && (
            <div key={m.label} className="absolute top-0 h-full" style={{ left: pos(m.v) }}>
              <div className={`absolute top-[34px] h-4 w-1 -translate-x-1/2 rounded ${m.cls}`} />
              <div className={`absolute -translate-x-1/2 whitespace-nowrap text-center text-[11px] leading-tight text-slate-700 ${m.up ? "top-0" : "top-[56px]"}`}>
                {m.label}
                <div className="font-semibold">{lakh(m.v)}</div>
              </div>
            </div>
          ),
      )}
    </div>
  );
}

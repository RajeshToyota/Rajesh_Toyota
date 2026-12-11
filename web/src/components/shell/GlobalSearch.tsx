import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { rpcRows } from "@/ui";
import { Icon } from "./icons";

type Hit = { kind: "booking" | "vehicle" | "enquiry"; id: string; title: string; subtitle: string; status: string };

const KIND_LABEL: Record<Hit["kind"], string> = { booking: "Bookings", vehicle: "Cars", enquiry: "Enquiries" };
const ORDER: Hit["kind"][] = ["booking", "enquiry", "vehicle"];

const hrefFor = (h: Hit, q: string) =>
  h.kind === "booking" ? `/reports/bookings/${h.id}` : h.kind === "vehicle" ? `/search?${new URLSearchParams({ q, vehicle: h.id })}` : `/search?${new URLSearchParams({ q })}`;

// One box for VIN, engine no., mobile, name or CTDMS order no. (the Search Console's search, which only
// returns what the person may see). Ctrl+K or "/" focuses it; Enter on no pick opens the full results.
export function GlobalSearch() {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, []);

  const q = text.trim();
  useEffect(() => {
    if (q.length < 3) {
      setHits([]);
      setState("idle");
      return;
    }
    let stale = false;
    setState("loading");
    const t = setTimeout(() => {
      rpcRows<Hit>("search_console_mode", { p_mode: "all", p_q: q })
        .then((rows) => {
          if (stale) return;
          setHits([...rows].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)).slice(0, 12));
          setState("idle");
          setPick(-1);
        })
        .catch(() => !stale && setState("error"));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);

  const go = (href: string) => {
    setOpen(false);
    setText("");
    input.current?.blur();
    navigate(href);
  };

  return (
    <div ref={box} className="relative w-full max-w-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pick >= 0 && hits[pick]) go(hrefFor(hits[pick], q));
          else if (q) go(`/search?${new URLSearchParams({ q })}`);
        }}
      >
        <label className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm focus-within:border-slate-400 focus-within:bg-white">
          <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={input}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setPick((p) => Math.min(p + 1, hits.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setPick((p) => Math.max(p - 1, -1));
              } else if (e.key === "Escape") {
                setOpen(false);
                input.current?.blur();
              }
            }}
            placeholder="Search VIN, mobile, name, order no."
            className="w-full bg-transparent outline-none placeholder:text-slate-400"
            aria-label="Search customers, bookings and cars"
          />
          <kbd className="hidden whitespace-nowrap rounded border border-slate-200 bg-white px-1.5 text-[10px] text-slate-400 sm:inline">Ctrl K</kbd>
        </label>
      </form>

      {open && q.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-96 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {q.length < 3 ? (
            <p className="px-3 py-2 text-slate-400">Type at least 3 characters.</p>
          ) : state === "loading" && hits.length === 0 ? (
            <p className="px-3 py-2 text-slate-400">Searching…</p>
          ) : state === "error" ? (
            <p className="px-3 py-2 text-red-600">Search is not available right now.</p>
          ) : hits.length === 0 ? (
            <p className="px-3 py-2 text-slate-400">Nothing found for “{q}”.</p>
          ) : (
            ORDER.filter((k) => hits.some((h) => h.kind === k)).map((k) => (
              <div key={k}>
                <p className="px-3 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{KIND_LABEL[k]}</p>
                {hits.map((h, i) =>
                  h.kind !== k ? null : (
                    <button
                      key={`${h.kind}-${h.id}`}
                      type="button"
                      onMouseEnter={() => setPick(i)}
                      onClick={() => go(hrefFor(h, q))}
                      className={`flex w-full items-baseline justify-between gap-3 px-3 py-1.5 text-left ${pick === i ? "bg-slate-100" : ""}`}
                    >
                      <span className="min-w-0">
                        <span className={`block truncate font-medium text-slate-900 ${h.kind === "vehicle" ? "font-mono text-xs" : ""}`}>{h.title}</span>
                        <span className="block truncate text-xs text-slate-500">{h.subtitle}</span>
                      </span>
                      <span className="shrink-0 text-xs text-slate-400">{h.status}</span>
                    </button>
                  ),
                )}
              </div>
            ))
          )}
          {q.length >= 3 && (
            <button type="button" onClick={() => go(`/search?${new URLSearchParams({ q })}`)} className="mt-1 block w-full border-t border-slate-100 px-3 py-2 text-left text-xs text-slate-600 hover:bg-slate-50">
              All results for “{q}” →
            </button>
          )}
        </div>
      )}
    </div>
  );
}

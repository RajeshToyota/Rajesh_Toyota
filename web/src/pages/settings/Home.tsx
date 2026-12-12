import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@/lib/query";
import { useRbacStore } from "@/lib/rbac";
import { entityGroups } from "@/lib/entities";
import { masterTabFor, screenModules } from "@/lib/tabbed-screens";
import { PageHeader, fmtDate, rpcRows } from "@/ui";

// Settings home (docs/ui-briefs/16): every setting grouped by what it is about, each with when it
// last changed and who changed it. Only the settings the signed-in person may open are listed.

type Item = { label: string; note: string; href: string; modules: string[]; sources: string[]; slug?: string };
type Change = { source: string; at: string; by_name: string | null; changes_30d: number };

// A master table: its tab when it has one, else its page under /admin.
const table = (slug: string, label: string, note: string, sources: string[]): Item => {
  const tab = masterTabFor(slug);
  return { label, note, href: tab?.href ?? `/admin/${slug}`, modules: tab?.modules ?? ["masters"], sources, slug };
};
const screen = (href: string, label: string, note: string, modules: string[], sources: string[]): Item => ({ label, note, href, modules, sources });

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Cars & prices",
    items: [
      screen("/masters/catalog", "Cars & variants", "Models, suffixes, colours, interiors and the content on the quote", screenModules["/masters/catalog"] ?? ["catalog"], [
        "models",
        "variants",
        "fuel_types",
        "transmissions",
        "colors",
        "variant_colors",
        "interior_colors",
        "variant_interior_colors",
        "variant_content",
      ]),
      screen("/masters/catalog/prices", "Price list", "TKM's list in force, its history and the upload of a new one", ["catalog"], ["price_list"]),
      screen("/masters/catalog/accessories", "Accessories & add-ons", "Accessories, value-added products, extended warranty and TGLOSS", ["catalog"], [
        "accessories",
        "vas_products",
        "ew_prices",
        "ceramic_coating_prices",
      ]),
      table("tax-config", "Tax rates", "GST and cess used by the quote", ["tax_config"]),
      table("pricing-config", "Pricing rules", "TCS, surcharges and caps", ["pricing_config"]),
    ],
  },
  {
    title: "Offers & discounts",
    items: [
      screen("/masters/schemes", "Schemes", "This month's TKM and dealer schemes per model and suffix", screenModules["/masters/schemes"] ?? ["schemes"], [
        "schemes",
        "scheme_line_items",
        "scheme_master",
        "scheme_conditions",
      ]),
      screen("/masters/discount-rules", "Coupon cap per variant", "The most a consultant may give without approval", ["discount_rules"], ["discount_rules_variant"]),
      table("approval-rules", "Approval rules", "Who approves which discount", ["approval_rules"]),
    ],
  },
  {
    title: "Insurance & RTO",
    items: [
      screen("/masters/insurance", "Insurance rates", "Insurers, OD discounts, add-ons and TP per variant", screenModules["/masters/insurance"] ?? ["insurance_rates"], [
        "insurance_providers",
        "insurance_plans",
        "insurance_addons",
        "idv_slabs",
        "insurance_rates",
        "insurance_od_discounts",
        "insurance_addon_rates",
        "insurance_other_charges",
        "insurance_tp_types",
        "variant_tp_types",
      ]),
      screen("/masters/rto", "RTO charges", "Fixed charges, rates and the RTO price table", screenModules["/masters/rto"] ?? ["rto_settings"], ["rto_categories", "rto_settings", "rto_pricing"]),
    ],
  },
  {
    title: "Documents & checklists",
    items: [
      table("booking-document-types", "Booking documents", "What a booking file must hold, by group", ["booking_document_types"]),
      table("pdi-checklist", "PDI checklist", "The items checked before a car is handed over", ["pdi_checklist_items"]),
      table("hr-checklist", "Joining & leaving checklist", "Tasks copied onto each joiner's and leaver's checklist", ["hr_task_templates"]),
    ],
  },
  {
    title: "Branches & yards",
    items: [
      table("outlets", "Branches", "Showrooms, addresses and opening hours", ["outlets", "outlet_hours"]),
      table("yards", "Yards", "Where cars are parked, with capacity", ["yards"]),
      screen("/finance/banks", "Banks", "Financiers, their branches, rates and EMI terms", ["finance_banks"], ["financiers", "financier_branches", "financier_rate_slabs", "financier_emi_terms", "finance_document_types"]),
    ],
  },
  {
    title: "People & access",
    items: [
      screen("/admin/access", "Access Studio", "What each role and person may see and do", ["access_studio"], ["access"]),
      screen("/admin/departments", "Departments & roles", "Departments and the roles in them", ["departments"], ["departments", "roles"]),
      screen("/admin/reporting-hierarchy", "Reporting lines", "Who reports to whom", ["reporting_hierarchy"], ["reporting_hierarchy"]),
    ],
  },
];

const covered = new Set(GROUPS.flatMap((g) => g.items.flatMap((i) => (i.slug ? [i.slug] : []))));
// Tables reached through a screen above (they are tabs of it) are not listed again.
const viaScreens = new Set(["models", "variants", "fuel-types", "transmissions", "colors", "variant-colors", "interior-colors", "variant-interior-colors", "price-list", "accessories", "vas-products", "ew-prices", "ceramic-coating", "scheme-conditions", "scheme-master", "rto-categories", "rto-settings", "rto-pricing", "insurance-providers", "insurance-plans", "insurance-addons", "idv-slabs", "insurance-rates", "insurance-od-discounts", "insurance-addon-rates", "insurance-other-charges", "variant-tp-types", "financiers"]);
const OTHER: Item[] = entityGroups
  .flatMap((g) => g.entities)
  .filter((e) => !e.hideInMenu && !covered.has(e.slug) && !viaScreens.has(e.slug))
  .map((e) => table(e.slug, e.title, e.description?.split(". ")[0] ?? "", [e.table]));

function ago(at: string) {
  const days = Math.floor((Date.now() - Date.parse(at)) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 31 ? `${days} days ago` : fmtDate(at);
}

export default function SettingsHome() {
  const { available, isAdmin, rights } = useRbacStore();
  const canView = (m: string) => !available || isAdmin || rights.has(`${m}:view`);
  const [q, setQ] = useState("");
  const changes = useQuery(async () => (await rpcRows<Change>("settings_last_changes", {})) ?? [], []);

  const last = (item: Item) => {
    const rows = (changes.data ?? []).filter((c) => item.sources.includes(c.source));
    if (!rows.length) return null;
    const latest = rows.reduce((a, b) => (a.at > b.at ? a : b));
    return { ...latest, changes_30d: rows.reduce((s, r) => s + Number(r.changes_30d || 0), 0) };
  };
  const match = (i: Item) => !q || `${i.label} ${i.note}`.toLowerCase().includes(q.toLowerCase());
  const groups = [...GROUPS, { title: "Other tables", items: OTHER }]
    .map((g) => ({ ...g, items: g.items.filter((i) => i.modules.some(canView) && match(i)) }))
    .filter((g) => g.items.length);

  return (
    <div>
      <PageHeader title="Settings" note="Prices, offers and the rules behind every quote and booking. Each change is dated and kept with who made it." />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a setting" aria-label="Find a setting" className="mb-4 w-full max-w-sm rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
      {groups.length === 0 && <p className="text-sm text-slate-500">{q ? "Nothing matches." : "You have no settings to change."}</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <section key={g.title} className="rounded-lg border border-slate-200 bg-white">
            <h2 className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.title}</h2>
            <ul className="divide-y divide-slate-100">
              {g.items.map((i) => {
                const c = last(i);
                return (
                  <li key={i.href}>
                    <Link to={i.href} className="block px-4 py-2.5 hover:bg-slate-50">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-slate-900">{i.label}</span>
                        {c && c.changes_30d > 0 && <span className="shrink-0 rounded-full bg-amber-50 px-2 text-xs text-amber-800">{c.changes_30d} change{c.changes_30d === 1 ? "" : "s"} in 30 days</span>}
                      </div>
                      <div className="text-xs text-slate-500">{i.note}</div>
                      <div className="mt-0.5 text-xs text-slate-400">{c ? `Changed ${ago(c.at)}${c.by_name ? ` by ${c.by_name}` : ""}` : changes.loading ? " " : "No changes recorded yet"}</div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

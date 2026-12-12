import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { ADMIN_BASE, isLegacyStaffPath } from "@/base";
import { SITE, telHref } from "./config";
import { BODY_TYPES, MODELS, modelBySlug, type BodyType } from "./models";
import { CarPhoto, LeadForm, ModelCard, PageHero, Section, outletShortName, useOutlets } from "./parts";
import { MEDIA } from "./media";
import { PricePage } from "./price";
import { SharedQuote } from "./quote";

// The customer-facing website at rajeshmotors.in. The staff app is at /admin (see src/main.tsx).
export default function PublicSite() {
  return (
    <Routes>
      {/* A quotation sent to a customer: a document of its own, without the site's menus. */}
      <Route path="my-quote/:token" element={<SharedQuote />} />
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="cars" element={<Cars />} />
        <Route path="cars/:slug" element={<CarDetail />} />
        <Route path="cars/:slug/price" element={<CarPrice />} />
        <Route path="price" element={<PriceIndex />} />
        <Route path="booking-terms" element={<BookingTerms />} />
        <Route path="test-drive" element={<TestDrive />} />
        <Route path="service" element={<Service />} />
        <Route path="finance" element={<Finance />} />
        <Route path="exchange" element={<Exchange />} />
        <Route path="locations" element={<Locations />} />
        <Route path="contact" element={<Contact />} />
        <Route path="about" element={<About />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE.brand}` : `${SITE.brand} | ${SITE.tagline}`;
  }, [title]);
}

// ---------- layout ----------

const NAV = [
  { to: "/cars", label: "Cars" },
  { to: "/test-drive", label: "Test Drive" },
  { to: "/service", label: "Service" },
  { to: "/finance", label: "Finance" },
  { to: "/exchange", label: "Exchange" },
  { to: "/locations", label: "Locations" },
  { to: "/contact", label: "Contact" },
];

function Layout() {
  const { pathname, hash } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const onPricePage = pathname === "/price" || pathname.endsWith("/price");
  // On a car's page the price button goes straight to that car's price.
  const carSlug = /^\/cars\/([^/]+)/.exec(pathname)?.[1];
  const priceHref = carSlug && modelBySlug(carSlug) ? `/cars/${carSlug}/price` : "/price";

  useEffect(() => {
    setMenuOpen(false);
    if (!hash) window.scrollTo(0, 0);
  }, [pathname, hash]);

  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900">
      {(SITE.salesPhone || SITE.servicePhone) && (
        <div className="bg-slate-900 text-xs text-slate-200">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-end gap-x-5 gap-y-1 px-4 py-1.5 sm:px-6">
            {SITE.salesPhone && <a href={telHref(SITE.salesPhone)} className="hover:text-white">Sales: {SITE.salesPhone}</a>}
            {SITE.servicePhone && <a href={telHref(SITE.servicePhone)} className="hover:text-white">Service: {SITE.servicePhone}</a>}
          </div>
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-sm font-black text-white">RT</span>
            <span className="leading-tight">
              <span className="block text-base font-bold tracking-tight">{SITE.brand}</span>
              <span className="block text-[11px] text-slate-500">{SITE.tagline}</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-1 lg:flex">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `rounded-md px-3 py-2 text-sm font-medium ${isActive ? "text-red-600" : "text-slate-700 hover:text-red-600"}`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/price" className="hidden rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 sm:inline-block">
              Get on-road price
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="rounded-md p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
              aria-label="Menu"
              aria-expanded={menuOpen}
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
                {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav className="border-t border-slate-200 bg-white px-4 py-2 lg:hidden">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} className="block rounded-md px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {n.label}
              </NavLink>
            ))}
            <Link to="/price" className="mt-2 block rounded-lg bg-red-600 px-4 py-2.5 text-center text-sm font-semibold text-white">
              Get on-road price
            </Link>
          </nav>
        )}
      </header>

      <main className={`flex-1 ${onPricePage ? "" : "pb-16 lg:pb-0"}`}>
        <Outlet />
      </main>

      <Footer />

      {SITE.whatsapp && (
        <a
          href={`https://wa.me/${SITE.whatsapp}`}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-5 right-5 z-30 hidden rounded-full bg-emerald-500 px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-emerald-600 lg:block"
        >
          WhatsApp us
        </a>
      )}

      {/* Phones: the three things a visitor comes for, always in thumb reach. The price page has its own bar. */}
      {!onPricePage && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden" aria-label="Quick actions">
          {SITE.salesPhone ? (
            <a href={telHref(SITE.salesPhone)} className="flex flex-col items-center py-2.5 text-xs font-semibold text-slate-700">
              <PhoneIcon />
              Call
            </a>
          ) : (
            <Link to="/contact" className="flex flex-col items-center py-2.5 text-xs font-semibold text-slate-700"><PhoneIcon />Contact</Link>
          )}
          {SITE.whatsapp ? (
            <a href={`https://wa.me/${SITE.whatsapp}`} target="_blank" rel="noreferrer" className="flex flex-col items-center py-2.5 text-xs font-semibold text-emerald-700">
              <ChatIcon />
              WhatsApp
            </a>
          ) : (
            <Link to="/test-drive" className="flex flex-col items-center py-2.5 text-xs font-semibold text-slate-700"><WheelIcon />Test drive</Link>
          )}
          <Link to={priceHref} className="m-1.5 flex flex-col items-center justify-center rounded-lg bg-red-600 text-xs font-semibold text-white">
            <TagIcon />
            On-road price
          </Link>
        </nav>
      )}
    </div>
  );
}

const ico = "mb-0.5 h-5 w-5";
const PhoneIcon = () => (
  <svg viewBox="0 0 24 24" className={ico} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5L16 14l4 1.5V19a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />
  </svg>
);
const ChatIcon = () => (
  <svg viewBox="0 0 24 24" className={ico} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" />
  </svg>
);
const WheelIcon = () => (
  <svg viewBox="0 0 24 24" className={ico} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="2" />
    <path d="M12 14v6.5M10.2 11 3.8 9.6M13.8 11l6.4-1.4" />
  </svg>
);
const TagIcon = () => (
  <svg viewBox="0 0 24 24" className={ico} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12.5V5a1 1 0 0 1 1-1h7.5L21 12.5 12.5 21z" />
    <circle cx="8.5" cy="8.5" r="1.5" />
  </svg>
);

function Footer() {
  const outlets = useOutlets();
  return (
    <footer className="bg-slate-900 text-slate-300">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div>
          <p className="text-lg font-bold text-white">{SITE.brand}</p>
          <p className="mt-2 text-sm">{SITE.tagline}. Sales, service, genuine parts and accessories, finance, insurance and exchange under one roof.</p>
          <div className="mt-3 space-y-1 text-sm">
            {SITE.salesPhone && <a href={telHref(SITE.salesPhone)} className="block hover:text-white">Sales: {SITE.salesPhone}</a>}
            {SITE.servicePhone && <a href={telHref(SITE.servicePhone)} className="block hover:text-white">Service: {SITE.servicePhone}</a>}
            {SITE.email && <a href={`mailto:${SITE.email}`} className="block hover:text-white">{SITE.email}</a>}
            {SITE.serviceEmail && <a href={`mailto:${SITE.serviceEmail}`} className="block hover:text-white">{SITE.serviceEmail}</a>}
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-white">Cars</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {MODELS.slice(0, 8).map((m) => (
              <li key={m.slug}><Link to={`/cars/${m.slug}`} className="hover:text-white">{m.name}</Link></li>
            ))}
            <li><Link to="/cars" className="hover:text-white">All models →</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-white">Owners & buyers</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            <li><Link to="/test-drive" className="hover:text-white">Book a test drive</Link></li>
            <li><Link to="/service" className="hover:text-white">Book a service</Link></li>
            <li><Link to="/finance" className="hover:text-white">Finance & EMI</Link></li>
            <li><Link to="/exchange" className="hover:text-white">Exchange your car</Link></li>
            <li><Link to="/about" className="hover:text-white">About us</Link></li>
            <li><Link to="/contact" className="hover:text-white">Contact us</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-white">Showrooms</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {outlets.map((o) => (
              <li key={o.id}>{outletShortName(o.name)}{o.city && !o.name.toLowerCase().includes(o.city.toLowerCase()) ? `, ${o.city}` : ""}</li>
            ))}
            <li><Link to="/locations" className="hover:text-white">Find us →</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-slate-400 sm:px-6">
          <p>© {new Date().getFullYear()} {SITE.legalName}. Toyota and the Toyota model names are trademarks of their owners.</p>
          <div className="flex gap-4">
            <Link to="/privacy" className="hover:text-white">Privacy</Link>
            <Link to="/booking-terms" className="hover:text-white">Booking terms</Link>
            <a href={`${ADMIN_BASE}/`} className="hover:text-white">Staff login</a>
          </div>
        </div>
      </div>
    </footer>
  );
}

// ---------- home ----------

const QUICK = [
  { to: "/test-drive", title: "Book a test drive", note: "At the showroom or at your doorstep" },
  { to: "/price", title: "Get on-road price", note: "Instant price with offers, book online" },
  { to: "/service", title: "Book a service", note: "Pick your date and workshop" },
  { to: "/exchange", title: "Exchange your car", note: "Best value for your old car" },
];

function Home() {
  useTitle();
  const hero = modelBySlug("innova-hycross")!;
  const outlets = useOutlets();
  const [type, setType] = useState<"all" | BodyType | "green">("all");
  const shown = MODELS.filter((m) => (type === "all" ? !m.luxury : type === "green" ? m.fuels.some((f) => f === "Strong Hybrid" || f === "Electric") : m.body === type));
  const types: { id: typeof type; label: string }[] = [
    { id: "all", label: "All" },
    { id: "SUV", label: "SUV" },
    { id: "MPV", label: "MPV" },
    { id: "Hatchback", label: "Hatchback" },
    { id: "green", label: "Hybrid & electric" },
  ];
  return (
    <>
      <div className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-red-950 text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 pb-10 pt-8 sm:px-6 lg:grid-cols-2 lg:gap-10 lg:py-20">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-red-400 sm:text-sm">{SITE.tagline}</p>
            <h1 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">Drive home your Toyota with {SITE.brand}</h1>
            <p className="mt-3 max-w-xl text-base text-slate-300 sm:text-lg">
              The full on-road price of any Toyota in a minute, with today&apos;s offers. Book online, or come in for a test drive.
            </p>
            <PriceCheck />
            <div className="mt-4 hidden flex-wrap gap-3 sm:flex">
              <Link to="/test-drive" className="rounded-lg border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10">Book a test drive</Link>
              <Link to="/cars" className="rounded-lg border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10">Explore cars</Link>
            </div>
          </div>
          <div className="relative hidden lg:block">
            <div className="absolute inset-x-6 bottom-6 h-24 rounded-full bg-red-600/30 blur-3xl" />
            <div className="relative mx-auto max-w-xl overflow-hidden rounded-2xl bg-white p-4 shadow-2xl">
              <CarPhoto slug={hero.slug} body={hero.body} alt={hero.name} className="aspect-[16/9] w-full" artClassName="mx-auto w-full max-w-lg text-slate-700" />
            </div>
            <p className="relative mt-2 text-center text-sm text-slate-400">{hero.name}: {hero.tagline}</p>
          </div>
        </div>
        <div className="border-t border-white/10 bg-black/20">
          <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-xs text-slate-300 sm:grid-cols-4 sm:px-6 sm:text-sm">
            <li>✓ Authorised Toyota dealer</li>
            <li>✓ {outlets.length > 1 ? `${outlets.length} showrooms` : "Showroom"} in Rajasthan</li>
            <li>✓ Price with today&apos;s offers</li>
            <li>✓ Book online from ₹5,100</li>
          </ul>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {QUICK.map((q) => (
            <Link key={q.to} to={q.to} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-red-200 hover:shadow-md sm:p-5">
              <p className="text-sm font-semibold text-slate-900 sm:text-base">{q.title}</p>
              <p className="mt-1 text-xs text-slate-500 sm:text-sm">{q.note}</p>
            </Link>
          ))}
        </div>
      </div>

      <Section title="Find your Toyota" note="Tap a model for photos in every colour, brochures and the on-road price.">
        <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="tablist">
          {types.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={type === t.id}
              onClick={() => setType(t.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ${type === t.id ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700 hover:border-slate-400"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {/* A swipeable row on phones, a grid from tablets up. */}
        <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
          {shown.map((m) => (
            <div key={m.slug} className="w-[82%] shrink-0 snap-start sm:w-auto">
              <ModelCard m={m} />
            </div>
          ))}
        </div>
        <div className="mt-6 text-center">
          <Link to="/cars" className="inline-block rounded-lg border border-slate-300 px-6 py-3 text-sm font-semibold text-slate-800 hover:border-red-300 hover:text-red-600">
            See all {MODELS.length} models
          </Link>
        </div>
      </Section>

      <Section tone="grey" title={`Why ${SITE.brand}`}>
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
          {[
            ["Every Toyota, one dealer", "The full range in stock or on order, with transparent on-road prices."],
            ["Finance made easy", "Loans from leading banks, quick approval and help with paperwork."],
            ["Certified service", "Toyota-trained technicians, genuine parts and quick turnaround."],
            ["Fair exchange", "An honest valuation of your old car, any brand, set against your new Toyota."],
          ].map(([t, n]) => (
            <div key={t} className="rounded-xl bg-white p-4 shadow-sm sm:p-6">
              <div className="mb-2 h-1 w-10 rounded bg-red-600 sm:mb-3" />
              <p className="font-semibold text-slate-900">{t}</p>
              <p className="mt-1 text-sm text-slate-600 sm:mt-2">{n}</p>
            </div>
          ))}
        </div>
      </Section>

      <OutletsSection />

      <Section id="enquire" tone="grey" title="Talk to us" note="Leave your number and we will call you with prices, offers and availability.">
        <div className="max-w-3xl">
          <LeadForm kind="enquiry" submitLabel="Request a call" showMessage compact />
        </div>
      </Section>
    </>
  );
}

// Pick a model, go straight to its price: the one thing most visitors come for.
function PriceCheck() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (slug) navigate(`/cars/${slug}/price`);
      }}
      className="mt-6 rounded-2xl bg-white p-4 text-slate-900 shadow-xl sm:p-5"
    >
      <label htmlFor="price-model" className="text-sm font-semibold">
        On-road price in a minute
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <select id="price-model" value={slug} onChange={(e) => setSlug(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-3 text-base focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100">
          <option value="">Choose your Toyota</option>
          {MODELS.map((m) => (
            <option key={m.slug} value={m.slug}>
              {m.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={!slug} className="rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
          See the price
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">Every variant and colour, with registration, insurance and offers. No OTP.</p>
    </form>
  );
}

// ---------- cars ----------

function Cars() {
  useTitle("Cars");
  const [body, setBody] = useState<BodyType | "">("");
  const [fuel, setFuel] = useState("");
  const fuels = useMemo(() => [...new Set(MODELS.flatMap((m) => m.fuels))], []);
  const list = MODELS.filter((m) => (!body || m.body === body) && (!fuel || m.fuels.includes(fuel)));
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm ${on ? "border-red-600 bg-red-600 text-white" : "border-slate-300 text-slate-700 hover:border-red-300"}`;

  return (
    <>
      <PageHero title="The Toyota range" note="Compare models and ask for an on-road price for any of them." />
      <Section>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(!body)} onClick={() => setBody("")}>All</button>
          {BODY_TYPES.map((b) => (
            <button key={b} type="button" className={chip(body === b)} onClick={() => setBody(b)}>{b}</button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={chip(!fuel)} onClick={() => setFuel("")}>Any fuel</button>
          {fuels.map((f) => (
            <button key={f} type="button" className={chip(fuel === f)} onClick={() => setFuel(f)}>{f}</button>
          ))}
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((m) => <ModelCard key={m.slug} m={m} />)}
        </div>
        {list.length === 0 && <p className="py-10 text-center text-slate-500">No model matches these filters.</p>}
      </Section>
    </>
  );
}

function CarDetail() {
  const { slug } = useParams();
  const m = modelBySlug(slug);
  useTitle(m?.name ?? "Car not found");
  if (!m) return <NotFound />;
  return (
    <>
      <div className="bg-gradient-to-b from-slate-100 to-white">
        <div className="mx-auto grid max-w-6xl items-center gap-6 px-4 py-6 sm:px-6 lg:grid-cols-2 lg:gap-8 lg:py-12">
          <div>
            <Link to="/cars" className="text-sm text-slate-500 hover:text-red-600">← All cars</Link>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{m.name}</h1>
            <p className="mt-2 text-base text-slate-600 sm:text-lg">{m.tagline}</p>
            <dl className="mt-6 grid grid-cols-3 gap-4 text-sm">
              <div><dt className="text-slate-500">Body</dt><dd className="font-semibold">{m.body}</dd></div>
              <div><dt className="text-slate-500">Fuel</dt><dd className="font-semibold">{m.fuels.join(", ")}</dd></div>
              <div><dt className="text-slate-500">Seats</dt><dd className="font-semibold">{m.seats}</dd></div>
            </dl>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to={`/cars/${m.slug}/price`} className="rounded-lg bg-red-600 px-6 py-3 text-sm font-semibold text-white hover:bg-red-700">Get on-road price</Link>
              <Link to={`/test-drive?model=${encodeURIComponent(m.name)}`} className="rounded-lg border border-slate-300 px-6 py-3 text-sm font-semibold text-slate-800 hover:border-red-300">
                Book a test drive
              </Link>
            </div>
          </div>
          <div className="order-first lg:order-none">
            <ColourGallery slug={m.slug} body={m.body} name={m.name} />
          </div>
        </div>
      </div>
      <Brochures slug={m.slug} name={m.name} />
      <Section title="Highlights">
        <ul className="grid gap-2 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {m.highlights.map((h) => (
            <li key={h} className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 sm:block sm:p-5">
              <span className="mt-0.5 text-red-600 sm:hidden">✓</span>
              <div className="mb-3 hidden h-1 w-8 rounded bg-red-600 sm:block" />
              <p className="font-medium text-slate-800">{h}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-slate-500">Features vary by variant. Ask us for the full specification and variant list.</p>
      </Section>
      <Section id="quote" tone="grey" title={`On-road price for the ${m.name}`} note="Every variant and colour, with registration, insurance and today's offers. See it instantly and book online.">
        <Link to={`/cars/${m.slug}/price`} className="inline-block rounded-lg bg-red-600 px-6 py-3 text-sm font-semibold text-white hover:bg-red-700">
          See the {m.name} on-road price
        </Link>
      </Section>
    </>
  );
}

// The car in every colour Toyota has a picture of; tap a colour to see it.
function ColourGallery({ slug, body, name }: { slug: string; body: BodyType; name: string }) {
  const colours = MEDIA[slug]?.colours ?? [];
  const [i, setI] = useState(0);
  const pick = colours[i] ?? null;
  return (
    <div>
      <div className="relative flex aspect-[16/9] items-center justify-center">
        <div className="absolute inset-x-10 bottom-4 h-10 rounded-full bg-slate-900/10 blur-2xl" />
        <CarPhoto key={pick?.image ?? "car"} slug={slug} body={body} src={pick?.image} alt={pick ? `${name} in ${pick.name}` : name}
          className="relative h-full w-full" artClassName="mx-auto w-full max-w-lg text-slate-700" />
      </div>
      {colours.length > 1 && (
        <div className="mt-2">
          <p className="text-center text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{pick?.name}</span> · {colours.length} colours
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {colours.map((c, n) => (
              <button key={c.image} type="button" onClick={() => setI(n)} title={c.name} aria-label={c.name} aria-pressed={n === i}
                className={`h-14 w-20 overflow-hidden rounded-lg border bg-white p-0.5 transition ${n === i ? "border-red-600 ring-2 ring-red-200" : "border-slate-200 hover:border-red-300"}`}>
                <CarPhoto slug={slug} body={body} src={c.image} alt="" className="h-full w-full" artClassName="h-full w-full text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Brochures({ slug, name }: { slug: string; name: string }) {
  const md = MEDIA[slug];
  if (!md?.brochure && !md?.accessoriesBrochure) return null;
  const link = "flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-left transition hover:border-red-300 hover:shadow-md";
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <div className="grid gap-3 sm:grid-cols-2">
        {md.brochure && (
          <a href={md.brochure} target="_blank" rel="noopener noreferrer" className={link}>
            <PdfIcon />
            <span>
              <span className="block font-semibold text-slate-900">{name} brochure</span>
              <span className="text-sm text-slate-500">Features, specifications and variants (PDF)</span>
            </span>
          </a>
        )}
        {md.accessoriesBrochure && (
          <a href={md.accessoriesBrochure} target="_blank" rel="noopener noreferrer" className={link}>
            <PdfIcon />
            <span>
              <span className="block font-semibold text-slate-900">Accessories brochure</span>
              <span className="text-sm text-slate-500">Genuine Toyota accessories for the {name} (PDF)</span>
            </span>
          </a>
        )}
      </div>
    </div>
  );
}

function PdfIcon() {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600" aria-hidden>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" />
      </svg>
    </span>
  );
}

function CarPrice() {
  const { slug } = useParams();
  const m = modelBySlug(slug);
  useTitle(m ? `${m.name} on-road price` : "Car not found");
  if (!m) return <NotFound />;
  return (
    <>
      <div className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
          <Link to={`/cars/${m.slug}`} className="text-sm text-slate-500 hover:text-red-600">← {m.name}</Link>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{m.name} on-road price</h1>
          <p className="mt-1 text-sm text-slate-600">Ex-showroom, registration, insurance and today&apos;s offers, worked out for you. Book online in a few minutes.</p>
        </div>
      </div>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <PricePage m={m} />
      </div>
    </>
  );
}

function PriceIndex() {
  useTitle("On-road price");
  return (
    <>
      <PageHero title="On-road price" note="Choose a model to see the full on-road price of every variant, with today's offers." />
      <Section>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODELS.map((m) => (
            <Link key={m.slug} to={`/cars/${m.slug}/price`} className="flex items-center gap-4 rounded-xl border border-slate-200 p-4 transition hover:border-red-200 hover:shadow-md">
              <CarPhoto slug={m.slug} body={m.body} alt={m.name} className="h-16 w-28 shrink-0" artClassName="h-12 w-24 shrink-0" />
              <span>
                <span className="block font-semibold text-slate-900">{m.name}</span>
                <span className="text-sm text-red-600">See price →</span>
              </span>
            </Link>
          ))}
        </div>
      </Section>
    </>
  );
}

function BookingTerms() {
  useTitle("Booking terms");
  return (
    <>
      <PageHero title="Online booking terms" />
      <Section>
        <div className="max-w-3xl space-y-4 text-sm text-slate-700">
          <p>These terms apply when you book a new Toyota on this website and pay the booking amount online to {SITE.legalName}.</p>
          <p><strong>Booking amount.</strong> The booking amount is adjusted against the price of the car at invoicing. It is not an extra charge.</p>
          <p><strong>Price and offers.</strong> The on-road price shown on this website is worked out from the price list, registration charges, insurance premiums and offers in force on the day you see it. The price and offers in force on the date of invoice apply. Offers depend on eligibility and the documents needed for them (for example exchange, corporate or loyalty proof).</p>
          <p><strong>Delivery.</strong> Delivery dates depend on stock and on the manufacturer's supply of your chosen variant and colour. Our sales team will confirm the expected date after your booking.</p>
          <p><strong>Cancellation and refund.</strong> You can cancel your booking before the car is invoiced by contacting your showroom{SITE.email ? ` or writing to ${SITE.email}` : ""}. The booking amount is then refunded to the account or card you paid from, after any deductions set out in the showroom's booking form.</p>
          <p><strong>Payments.</strong> Online payments are processed securely by Razorpay. We do not see or store your card or bank details.</p>
          <p>Questions? {SITE.salesPhone ? <>Call our sales team on <a href={telHref(SITE.salesPhone)} className="font-semibold text-red-600">{SITE.salesPhone}</a>.</> : "Contact your nearest showroom."}</p>
        </div>
      </Section>
    </>
  );
}

// ---------- request pages ----------

function TestDrive() {
  useTitle("Book a test drive");
  const model = new URLSearchParams(useLocation().search).get("model") ?? undefined;
  return (
    <>
      <PageHero title="Book a test drive" note="Choose a model and a day. We will confirm the time by phone, at the showroom or at your doorstep." />
      <Section>
        <div className="grid gap-10 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <LeadForm kind="test_drive" model={model} submitLabel="Book test drive" showDate dateLabel="Preferred day" showMessage messageLabel="Home test drive? Tell us your area" />
          </div>
          <Aside
            title="What to bring"
            points={["A valid driving licence", "About 30 minutes for the drive and questions", "Family members who will use the car"]}
          />
        </div>
      </Section>
    </>
  );
}

function Service() {
  useTitle("Book a service");
  return (
    <>
      <PageHero title="Book a service" note="Periodic maintenance, repairs, body and paint, and accident repairs with cashless insurance claims." />
      <Section>
        <div className="grid gap-10 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <LeadForm kind="service" submitLabel="Book service" showDate dateLabel="Preferred date" showReg showMessage messageLabel="What does your car need?" />
          </div>
          <Aside
            title="Our workshops offer"
            phone={SITE.servicePhone}
            points={["Toyota-trained technicians", "Genuine parts and oils", "Pick-up and drop on request", "Cashless accident repairs with major insurers"]}
          />
        </div>
      </Section>
    </>
  );
}

function Finance() {
  useTitle("Finance & EMI");
  const [amount, setAmount] = useState(1000000);
  const [rate, setRate] = useState(9);
  const [years, setYears] = useState(5);
  const n = years * 12;
  const r = rate / 1200;
  const emi = r === 0 ? amount / n : (amount * r * (1 + r) ** n) / ((1 + r) ** n - 1);
  const fmt = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
  return (
    <>
      <PageHero title="Car finance" note="Loans from leading banks and NBFCs, with quick approval and help with documents." />
      <Section>
        <div className="grid gap-10 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 p-6">
            <h3 className="text-lg font-semibold">EMI calculator</h3>
            <Slider label="Loan amount" value={amount} min={100000} max={10000000} step={50000} onChange={setAmount} show={fmt(amount)} />
            <Slider label="Interest rate (% a year)" value={rate} min={6} max={16} step={0.1} onChange={setRate} show={`${rate.toFixed(1)}%`} />
            <Slider label="Tenure (years)" value={years} min={1} max={8} step={1} onChange={setYears} show={`${years} years`} />
            <div className="mt-6 rounded-xl bg-slate-900 p-5 text-white">
              <p className="text-sm text-slate-300">Monthly EMI</p>
              <p className="text-3xl font-bold">{fmt(emi)}</p>
              <p className="mt-2 text-xs text-slate-400">Total interest {fmt(emi * n - amount)}. An estimate only; the bank's offer decides.</p>
            </div>
          </div>
          <LeadForm kind="finance" title="Get a finance offer" submitLabel="Request a call" showMessage messageLabel="Salaried, self-employed or business? Any bank preference?" />
        </div>
      </Section>
    </>
  );
}

function Slider({ label, value, min, max, step, onChange, show }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; show: string }) {
  return (
    <label className="mt-5 block">
      <span className="flex justify-between text-sm"><span className="text-slate-600">{label}</span><span className="font-semibold">{show}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-red-600" />
    </label>
  );
}

function Exchange() {
  useTitle("Exchange your car");
  return (
    <>
      <PageHero title="Exchange your old car" note="Any brand, any age. We inspect it, give you a fair price and set it against your new Toyota." />
      <Section>
        <div className="grid gap-10 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <LeadForm kind="exchange" submitLabel="Get my valuation" showReg showMessage messageLabel="Your current car: make, model, year and kilometres" />
          </div>
          <Aside title="How it works" points={["Tell us about your car", "Free inspection at the showroom or your home", "Price on the spot", "Paperwork and RC transfer handled by us"]} />
        </div>
      </Section>
    </>
  );
}

function Aside({ title, points, phone = SITE.salesPhone }: { title: string; points: string[]; phone?: string }) {
  return (
    <aside className="rounded-2xl bg-slate-50 p-6">
      <p className="font-semibold text-slate-900">{title}</p>
      <ul className="mt-4 space-y-3 text-sm text-slate-700">
        {points.map((p) => (
          <li key={p} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />{p}</li>
        ))}
      </ul>
      {phone && (
        <a href={telHref(phone)} className="mt-6 block text-sm font-semibold text-red-600">Prefer to call? {phone}</a>
      )}
    </aside>
  );
}

// ---------- locations, contact, about ----------

function OutletsSection({ tone = "white" }: { tone?: "white" | "grey" }) {
  const outlets = useOutlets();
  if (!outlets.length) return null;
  return (
    <Section tone={tone} title="Our showrooms" note="Sales, service and accessories across Rajasthan.">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {outlets.map((o) => {
          const q = encodeURIComponent(`${o.name} ${o.address ?? ""} ${o.city ?? ""}`);
          return (
            <div key={o.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="font-semibold text-slate-900">{o.name}</p>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-600">
                {[o.address?.trim(), o.city, o.state].filter((v, i, a) => v && a.findIndex((x) => x?.toLowerCase() === v.toLowerCase()) === i).join(", ")}
              </p>
              <a href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-semibold text-red-600 hover:underline">
                Directions →
              </a>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function Locations() {
  useTitle("Showrooms & workshops");
  return (
    <>
      <PageHero title="Showrooms & workshops" note="Visit us for a test drive, a quote or a service." />
      <OutletsSection />
    </>
  );
}

function Contact() {
  useTitle("Contact us");
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
  }, [hash]);
  return (
    <>
      <PageHero title="Contact us" note="Ask for a price, a call back, or anything else. We reply quickly." />
      <Section id="enquire">
        <div className="grid gap-10 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <LeadForm kind="enquiry" title="Send us your enquiry" submitLabel="Send enquiry" showDate dateLabel="When are you planning to buy?" showMessage messageLabel="Your question" />
          </div>
          <aside className="space-y-4 rounded-2xl bg-slate-50 p-6 text-sm">
            {SITE.salesPhone && <p><span className="block text-slate-500">Sales</span><a href={telHref(SITE.salesPhone)} className="text-base font-semibold">{SITE.salesPhone}</a></p>}
            {SITE.servicePhone && <p><span className="block text-slate-500">Service</span><a href={telHref(SITE.servicePhone)} className="text-base font-semibold">{SITE.servicePhone}</a></p>}
            {SITE.email && <p><span className="block text-slate-500">Sales email</span><a href={`mailto:${SITE.email}`} className="break-all text-base font-semibold">{SITE.email}</a></p>}
            {SITE.serviceEmail && <p><span className="block text-slate-500">Service email</span><a href={`mailto:${SITE.serviceEmail}`} className="break-all text-base font-semibold">{SITE.serviceEmail}</a></p>}
            <p><span className="block text-slate-500">Visit</span><Link to="/locations" className="font-semibold text-red-600">Find your nearest showroom →</Link></p>
          </aside>
        </div>
      </Section>
      <OutletsSection tone="grey" />
    </>
  );
}

function About() {
  useTitle("About us");
  return (
    <>
      <PageHero title={`About ${SITE.brand}`} note={`${SITE.legalName}: ${SITE.tagline}.`} />
      <Section>
        <div className="max-w-3xl space-y-4 text-slate-700">
          <p>
            {SITE.brand} brings the complete Toyota range to customers across Rajasthan, with showrooms and workshops that handle
            everything from your first test drive to your car's regular service.
          </p>
          <p>
            Our sales team helps you choose the right model and variant, arranges finance and insurance, values your old car for
            exchange, and handles registration, so that taking delivery is simple. After that, our Toyota-trained service teams look
            after your car with genuine parts.
          </p>
        </div>
      </Section>
      <OutletsSection tone="grey" />
    </>
  );
}

function Privacy() {
  useTitle("Privacy");
  return (
    <>
      <PageHero title="Privacy" />
      <Section>
        <div className="max-w-3xl space-y-4 text-sm text-slate-700">
          <p>When you send a request on this website we store your name, mobile number and the details you enter, so that our team can contact you about it.</p>
          <p>We use these details only to answer your request and for related follow-up about Toyota sales and service from {SITE.legalName}. We do not sell them to anyone.</p>
          <p>To have your details corrected or removed, contact us at any of our showrooms{SITE.email ? ` or at ${SITE.email}` : ""}.</p>
        </div>
      </Section>
    </>
  );
}

function NotFound() {
  const { pathname, search, hash } = useLocation();
  const legacy = isLegacyStaffPath(pathname);
  useEffect(() => {
    // Old staff-app addresses (emailed set-password links, bookmarks, receipts) moved under /admin.
    if (legacy) window.location.replace(`${ADMIN_BASE}${pathname}${search}${hash}`);
  }, [legacy, pathname, search, hash]);
  useTitle("Page not found");
  if (legacy) return null;
  return (
    <Section>
      <div className="py-16 text-center">
        <p className="text-6xl font-extrabold text-slate-200">404</p>
        <h1 className="mt-4 text-2xl font-bold">This page is not here</h1>
        <p className="mt-2 text-slate-600">The address may have changed.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/" className="rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">Home</Link>
          <Link to="/cars" className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-semibold">See all cars</Link>
        </div>
      </div>
    </Section>
  );
}

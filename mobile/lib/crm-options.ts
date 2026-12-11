// Option lists shared by the daily sales screens; the same ids as web/src/pages/crm/shared.tsx,
// because the database stores and checks these values.
export type Option = { id: string; name: string };

export const CHANNELS: Option[] = [
  { id: "call", name: "Call" },
  { id: "visit", name: "Showroom visit" },
  { id: "whatsapp", name: "WhatsApp" },
  { id: "sms", name: "SMS" },
  { id: "email", name: "Email" },
  { id: "home_visit", name: "Home visit" },
];

export const OUTCOMES: Option[] = [
  { id: "connected", name: "Connected" },
  { id: "not_reachable", name: "Not reachable" },
  { id: "call_back", name: "Asked to call back" },
  { id: "interested", name: "Interested" },
  { id: "visit_planned", name: "Visit planned" },
  { id: "test_drive_planned", name: "Test drive planned" },
  { id: "quote_sent", name: "Quote sent" },
  { id: "negotiating", name: "Negotiating" },
  { id: "not_interested", name: "Not interested" },
];

export const TEMPS: Option[] = [
  { id: "HOT", name: "Hot" },
  { id: "WRM", name: "Warm" },
  { id: "CLD", name: "Cold" },
];

export const PURPOSES: Option[] = [
  { id: "new_purchase", name: "New purchase" },
  { id: "test_drive", name: "Test drive" },
  { id: "exchange", name: "Exchange" },
  { id: "price_enquiry", name: "Price enquiry" },
  { id: "finance_enquiry", name: "Finance enquiry" },
  { id: "delivery", name: "Delivery" },
  { id: "service", name: "Service" },
  { id: "other", name: "Other" },
];

export const label = (list: Option[], id: string | null | undefined) => list.find((x) => x.id === id)?.name ?? id ?? "—";

import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as Linking from "expo-linking";
import { supabase } from "@/lib/supabase";
import type { PricingResult } from "@/lib/types";

interface QuoteDocumentData {
  customerName: string;
  variantName: string;
  colorName: string;
  outletName: string;
  outletAddress?: string | null;
  employeeName: string;
  employeePhone?: string | null;
  pricing: PricingResult;
  // Which stage of the staged quote this document shows, e.g. "Final Offer".
  title?: string;
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? "− " : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

const escapeHtml = (s: string | null | undefined) =>
  (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// What the customer sees: a free-of-cost kit comes out of calculate_price as its value ("foc_item")
// and the same amount back ("foc"); show it once, as free. Discounts stay as negative lines.
export function customerLines(pricing: PricingResult): { label: string; amount: number | null; free?: boolean }[] {
  const lines: { label: string; amount: number | null; free?: boolean }[] = [];
  for (const item of pricing.line_items) {
    if (item.type === "foc") continue;
    if (item.type === "foc_item") lines.push({ label: item.label, amount: null, free: true });
    else lines.push({ label: item.label, amount: item.amount });
  }
  return lines;
}

// Scheme offers and free kits together, as the website's "You save".
export function customerSavings(pricing: PricingResult): number {
  return Number(pricing.scheme_discount_customer_facing ?? 0) + Number(pricing.foc_amount ?? 0) + Number(pricing.dealer_discount ?? 0);
}

export function buildQuoteHtml(data: QuoteDocumentData): string {
  const rows = customerLines(data.pricing)
    .map(
      (item) =>
        `<tr><td style="padding:6px 0;color:#334155;">${escapeHtml(item.label)}</td><td style="padding:6px 0;text-align:right;${
          item.free ? "color:#047857;font-weight:bold;" : item.amount! < 0 ? "color:#047857;" : ""
        }">${item.free ? "FREE" : formatInr(item.amount!)}</td></tr>`,
    )
    .join("");
  const savings = customerSavings(data.pricing);

  return `
    <html>
      <head><meta charset="utf-8" /></head>
      <body style="font-family: Helvetica, Arial, sans-serif; padding: 24px; color: #0f172a;">
        <div style="border-bottom: 3px solid #eb0a1e; padding-bottom: 8px;">
          <h1 style="font-size: 22px; margin: 0;">Rajesh Toyota</h1>
          <p style="color:#64748b; margin: 2px 0 0; font-size: 12px;">${escapeHtml(data.outletName)}${data.outletAddress ? ` · ${escapeHtml(data.outletAddress)}` : ""}</p>
        </div>
        <p style="color:#64748b; margin-top:12px;">${escapeHtml(data.title ?? "Vehicle Quotation")} — indicative, priced as of ${new Date(data.pricing.priced_as_of).toLocaleDateString("en-IN")}</p>

        <table style="width:100%; margin-top: 16px; font-size: 13px;">
          <tr><td style="color:#64748b; padding:2px 0;">Customer</td><td style="text-align:right;">${escapeHtml(data.customerName)}</td></tr>
          <tr><td style="color:#64748b; padding:2px 0;">Vehicle</td><td style="text-align:right;">${escapeHtml(data.variantName)}</td></tr>
          <tr><td style="color:#64748b; padding:2px 0;">Colour</td><td style="text-align:right;">${escapeHtml(data.colorName)}</td></tr>
          <tr><td style="color:#64748b; padding:2px 0;">Sales Consultant</td><td style="text-align:right;">${escapeHtml(data.employeeName)}${data.employeePhone ? ` · ${escapeHtml(data.employeePhone)}` : ""}</td></tr>
        </table>

        <hr style="margin: 16px 0; border: none; border-top: 1px solid #e2e8f0;" />

        <table style="width:100%; font-size: 14px; border-collapse: collapse;">
          ${rows}
          <tr>
            <td style="padding-top:10px; font-weight:bold; border-top: 2px solid #0f172a;">On-road price</td>
            <td style="padding-top:10px; font-weight:bold; text-align:right; border-top: 2px solid #0f172a;">${formatInr(data.pricing.total_amount)}</td>
          </tr>
          ${savings > 0 ? `<tr><td style="padding-top:6px; color:#047857;">You save</td><td style="padding-top:6px; text-align:right; color:#047857; font-weight:bold;">${formatInr(savings)}</td></tr>` : ""}
        </table>

        <p style="margin-top: 24px; font-size: 11px; color: #94a3b8;">
          This is an indicative quote. Price, schemes, and RTO/insurance amounts are subject to
          change and will be re-confirmed at the time of booking, as per Toyota's terms.
        </p>
      </body>
    </html>
  `;
}

export async function generateQuotePdf(html: string): Promise<string> {
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  return uri;
}

export async function uploadQuotePdf(
  localUri: string,
  employeeId: string,
  quoteId: string,
): Promise<string> {
  const response = await fetch(localUri);
  const blob = await response.blob();
  const path = `${employeeId}/${quoteId}.pdf`;

  const { error } = await supabase.storage
    .from("quote-pdfs")
    .upload(path, blob, { contentType: "application/pdf", upsert: true });

  if (error) throw new Error(error.message);
  return path;
}

export async function shareQuotePdfNative(localUri: string) {
  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error("Sharing is not available on this device");
  await Sharing.shareAsync(localUri, { mimeType: "application/pdf", dialogTitle: "Share Quote" });
}

export function buildWhatsAppMessage(data: QuoteDocumentData): string {
  const lines = [
    `*Rajesh Toyota — ${data.title ?? "Vehicle Quotation"}*`,
    ``,
    `Customer: ${data.customerName}`,
    `Vehicle: ${data.variantName} (${data.colorName})`,
    ``,
    ...customerLines(data.pricing).map((item) => `${item.label}: ${item.free ? "FREE" : formatInr(item.amount!)}`),
    ``,
    `*On-road price: ${formatInr(data.pricing.total_amount)}*`,
    ...(customerSavings(data.pricing) > 0 ? [`You save: ${formatInr(customerSavings(data.pricing))}`] : []),
    ``,
    `Indicative price as of ${new Date(data.pricing.priced_as_of).toLocaleDateString()}. Final pricing confirmed at booking.`,
    ``,
    `— ${data.employeeName}${data.employeePhone ? ` (${data.employeePhone})` : ""}, Rajesh Toyota ${data.outletName}`,
  ];
  return lines.join("\n");
}

export async function openWhatsApp(phone: string, message: string) {
  let digits = phone.replace(/[^\d]/g, "");
  if (digits.length === 10) digits = `91${digits}`; // Indian mobile without the country code
  const url = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  const canOpen = await Linking.canOpenURL(url);
  if (!canOpen) throw new Error("WhatsApp is not available");
  await Linking.openURL(url);
}

// website-booking: online booking with Razorpay for the public site (rajeshmotors.in).
//
//   { action: "create", token, selections, outlet_id, email }
//       Prices the car again on the server (website_booking_start), opens a Razorpay order for the
//       booking amount and returns what Razorpay Checkout needs.
//   { action: "verify", razorpay_order_id, razorpay_payment_id, razorpay_signature }
//       Checks Checkout's signature, captures the payment if it is only authorised, and marks the
//       booking paid (website_booking_paid), which raises a 'booking' lead on CRM → Website Leads.
//   Razorpay webhook (header X-Razorpay-Signature), events payment.captured / order.paid:
//       the same as verify, for customers who close the page before Checkout returns.
//
// Secrets (Supabase → Edge Functions → Secrets): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and
// RAZORPAY_WEBHOOK_SECRET for the webhook. Without the key pair the site is told online payment is
// off and offers a call back instead. Deployed with verify_jwt off: visitors are not signed in, and
// every action is authorised by the price session token or by Razorpay's signature.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const KEY_ID = Deno.env.get("RAZORPAY_KEY_ID") ?? "";
const KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET") ?? "";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function razorpay(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${btoa(`${KEY_ID}:${KEY_SECRET}`)}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("razorpay", path, res.status, JSON.stringify(body));
    throw new Error("The payment service did not respond. Please try again or call us.");
  }
  return body;
}

// A database refusal raised by our own functions is written for the customer; anything else is not.
function dbError(error: { code?: string; message: string; hint?: string }) {
  if (error.code === "P0001") return json({ error: error.message, code: error.hint === "session" ? "SESSION" : "REFUSED" }, 400);
  console.error("db", JSON.stringify(error));
  return json({ error: "Something went wrong. Please try again or call us." }, 500);
}

// Capture if needed, then mark the booking paid. Returns the booking reference.
async function settle(orderId: string, paymentId: string) {
  let payment = await razorpay(`/payments/${encodeURIComponent(paymentId)}`);
  if (payment.order_id !== orderId) throw new Error("This payment does not belong to the booking.");
  if (payment.status === "authorized") {
    payment = await razorpay(`/payments/${encodeURIComponent(paymentId)}/capture`, {
      method: "POST",
      body: JSON.stringify({ amount: payment.amount, currency: payment.currency }),
    });
  }
  if (payment.status !== "captured") throw new Error("The payment has not gone through. If money was taken, it will be refunded by Razorpay.");
  const { data, error } = await db.rpc("website_booking_paid", {
    p_order_id: orderId,
    p_payment_id: paymentId,
    p_amount_paise: payment.amount,
  });
  if (error) throw Object.assign(new Error(error.message), { db: error });
  return data as { ref: string; amount: number };
}

async function webhook(req: Request, raw: string) {
  if (!WEBHOOK_SECRET || !KEY_ID || !KEY_SECRET) return json({ error: "Webhook not configured" }, 503);
  const expected = await hmacHex(WEBHOOK_SECRET, raw);
  if (!sameText(expected, req.headers.get("X-Razorpay-Signature") ?? "")) return json({ error: "Bad signature" }, 401);
  const event = JSON.parse(raw);
  const payment = event?.payload?.payment?.entity;
  if ((event.event === "payment.captured" || event.event === "order.paid") && payment?.order_id && payment?.id) {
    try {
      await settle(payment.order_id, payment.id);
    } catch (e) {
      // An order this site did not open (another integration on the same account) is not ours to settle.
      console.error("webhook settle", payment.order_id, (e as Error).message);
    }
  }
  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const raw = await req.text();
  if (req.headers.get("X-Razorpay-Signature")) return webhook(req, raw);

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (!KEY_ID || !KEY_SECRET) {
    return json({ error: "Online payment is not available yet. Our team will call you to complete the booking.", code: "PAYMENT_OFF" }, 503);
  }

  try {
    if (body.action === "create") {
      const { data, error } = await db.rpc("website_booking_start", {
        p_token: body.token,
        p_sel: body.selections ?? {},
        p_outlet_id: body.outlet_id ?? null,
        p_email: body.email ?? null,
      });
      if (error) return dbError(error);
      const b = data as { id: string; ref: string; amount: number; name: string; mobile: string; email: string | null; description: string };
      const amountPaise = Math.round(Number(b.amount) * 100);
      const order = await razorpay("/orders", {
        method: "POST",
        body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: b.ref, notes: { booking_ref: b.ref, booking_id: b.id } }),
      });
      const { error: setError } = await db.rpc("website_booking_set_order", { p_id: b.id, p_order_id: order.id });
      if (setError) return dbError(setError);
      return json({
        key_id: KEY_ID,
        order_id: order.id,
        amount_paise: amountPaise,
        currency: "INR",
        ref: b.ref,
        name: b.name,
        mobile: b.mobile,
        email: b.email,
        description: b.description,
      });
    }

    if (body.action === "verify") {
      const orderId = String(body.razorpay_order_id ?? "");
      const paymentId = String(body.razorpay_payment_id ?? "");
      const signature = String(body.razorpay_signature ?? "");
      if (!orderId || !paymentId || !signature) return json({ error: "Payment details are missing" }, 400);
      const expected = await hmacHex(KEY_SECRET, `${orderId}|${paymentId}`);
      if (!sameText(expected, signature)) return json({ error: "We could not confirm this payment. Please call us with your payment reference." }, 400);
      const done = await settle(orderId, paymentId);
      return json({ ref: done.ref, amount: done.amount });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    const err = e as Error & { db?: { code?: string; message: string; hint?: string } };
    if (err.db) return dbError(err.db);
    return json({ error: err.message }, 502);
  }
});

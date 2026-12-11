# 17 — Public website and the consultant mobile app

## A. Public website — rajeshmotors.in

**Users:** car buyers. **Goal:** turn visitors into leads and online bookings.
Today: models, car page (colour gallery from Toyota photos, brochures), test drive, **on-road price**
(customer gives name + mobile first, no OTP → a 7-day session; picks variant, colour, insurance
option, offers by ticking exchange / corporate / existing Toyota / scrap; price computed by the same
server engine, no dealer discount; EMI estimate; WhatsApp share; sticky price bar on phones),
**online booking** with Razorpay (booking amount by ex-showroom slab: up to ₹25 lakh ₹5,100, up to
₹50 lakh ₹11,000, above that ₹1,00,000; falls back to a call-back request without payment keys),
service, finance (EMI calculator), exchange, showrooms (from the branches master), contact,
booking terms. Every form becomes a Website Lead (brief 02).

Design: home, model page, price & book flow (mobile first), confirmation, and the lead forms — fast,
trustworthy, Toyota-correct but our own dealership brand (no copying Toyota's site look).

## B. Consultant mobile app (Expo, iOS/Android)

**Users:** Sales Consultants (main), TLs, RMs, PDI. Sign in with CRM login. Today home is a list of
sections: Today (Follow-ups, Tasks, Test Drives, Reception, Website Leads) · Sell (New Enquiry, My
Enquiries, New Quotation, My Quotes, New Booking, My Bookings, Pending Approvals) · Stock (Free Stock,
Search, Yard) · Delivery (My Deliveries, PDI) · Me; a "This month" card. Screens shown by module right.
Booking wizard with docket, signature pad, offline upload queue, quote PDF / WhatsApp.

Design: a tab bar (Today · Customers · Sell · Stock · Me), the "My day" list (brief 03), customer
page, quote builder (brief 05), booking wizard (brief 06), approvals (brief 05), stock lookup (brief 07),
my numbers / incentive (brief 15). Large touch targets, works on cheap Android phones and poor networks.

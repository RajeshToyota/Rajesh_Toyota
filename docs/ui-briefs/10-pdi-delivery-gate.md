# 10 — PDI, delivery day and gate pass

**Users:** PDI Technician / manager, RM and consultant, delivery coordinator, Gate Security.
**Goal:** every allotted car is inspected, fixed if needed, washed and parked in a delivery bay on time,
and the customer gets a memorable handover; security lets the car out only with a valid gate pass.

## How it works today

- **PDI flow** per car: no vehicle → PDI pending → (failed) to rework in the workshop yard → re-inspect
  → (passed) move to the delivery branch's yard → wash → ready. Inspection: scheduled within branch
  working hours, checklist of 15 items, photos, passed / failed / cancelled.
- **PDI Board** (`/pdi-board`): today's inspections + checklist; the flow tab with every allotted car.
- **Delivery Scheduler** (`/delivery-scheduler`): bays per branch × 20-minute slots inside branch
  hours (up to 3 per bay), a week view and a day board; each car's readiness ("all stages done" or
  "N left"); bulk WhatsApp to customers, logged, with a warning if the slot changed after sending;
  delivered today / month counts.
- **Gate Pass** (`/ops-billing/gate-pass`): views In process / Queue / Delivered; due amount; gate pass
  PDF and No-Dues certificate; mark delivered; record the car leaving; revert delivered (reason).
- **Delivery checklist** (booking → Delivery tab, and mobile): PDI done, accessories fitted, FASTag,
  documents explained, demo, handover photo, customer signature; outstanding must be 0 (BH override).
- Mobile: My Deliveries, PDI checklist.

## What to design

1. **PDI technician (tablet)**: today's cars, big checklist with pass/fail per item and photo, result.
2. **Delivery day board**: bays × time grid with car cards (customer, car, readiness ring, RM); drag to
   reschedule; WhatsApp confirmation status.
3. **Readiness card** for a car: everything that must be true before handover, ticking live.
4. **Handover flow (mobile/tablet)** for the RM: checklist, photo with the customer, signature, done.
5. **Gate screen** (security, phone): scan/enter gate-pass no. → shows car, VIN, customer, photo →
   "Let out" (records time) or "Stop" with reason.

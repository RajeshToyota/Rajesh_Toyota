// Run: node --test src/pages/crm/rto/rtoLostSalesData.test.js (from web/)
import assert from "node:assert/strict";
import test from "node:test";
import {
  avgDays,
  cleanName,
  fmtAvgDays,
  customerExportRow,
  groupByModel,
  groupBySalesperson,
  groupCompetitors,
  pct,
  totals,
  visibleRows,
  withEnquiries,
} from "./rtoLostSalesData.js";

const row = (name, model, n) => ({
  salesperson_id: null,
  salesperson_name: name,
  enquiry_model: model,
  vehicles: n,
  lost_toyota: n - 1,
  lost_brand: 1,
  ctdms: n,
  enquiry: 0,
  walkin: 1,
  test_drive: 0,
  quoted: n,
  web: 0,
  booked: 1,
  on_hold: 0,
  cancelled: 1,
  live_booking: 0,
});

test("visibleRows keeps every row", () => {
  assert.equal(visibleRows([row("A", "Glanza", 3), row(null, "Unknown", 2)]).length, 2);
  assert.deepEqual(visibleRows(null), []);
});

test("group by salesperson and model roll up counts", () => {
  const rows = [
    row("Tarun  Sharma", "Fortuner", 10),
    row("Tarun  Sharma", "Glanza", 5),
    row("Tarun Sharma", "Fortuner", 2),
    row(null, "Fortuner", 4),
  ];
  const sp = groupBySalesperson(rows);
  assert.equal(sp.length, 2);
  assert.equal(sp[0].label, "Tarun Sharma");
  assert.equal(sp[0].vehicles, 17);
  assert.equal(sp[0].children.length, 2);
  assert.equal(sp[0].children[0].label, "Fortuner");
  assert.equal(sp[0].children[0].vehicles, 12);
  assert.equal(sp[1].label, "Unassigned");
  assert.equal(sp[1].salesperson_id, "Unassigned");

  const models = groupByModel(rows);
  assert.equal(models[0].model, "Fortuner");
  assert.equal(models[0].vehicles, 16);
  assert.equal(models[0].children.length, 2);

  const t = totals(rows);
  assert.equal(t.vehicles, 21);
  assert.equal(t.cancelled, 4);
  assert.equal(t.lost_toyota, 17);
});

test("pct and cleanName", () => {
  assert.equal(pct(1, 4), "25.0%");
  assert.equal(pct(1, 0), "–");
  assert.equal(cleanName("  A   B "), "A B");
  assert.equal(cleanName(null), "Unassigned");
});

test("groupCompetitors splits Toyota dealers and other brands", () => {
  const g = groupCompetitors([
    { outcome: "lost_toyota", rto_maker: "Toyota", rto_dealer: "X MOTORS", rto_model: "FORTUNER", vehicles: 3 },
    { outcome: "lost_toyota", rto_maker: "Toyota", rto_dealer: "X MOTORS", rto_model: "GLANZA", vehicles: 2 },
    { outcome: "lost_brand", rto_maker: "Maruti Suzuki", rto_dealer: "Y", rto_model: "FRONX", vehicles: 4 },
  ]);
  assert.deepEqual(g.dealers, [{ name: "X MOTORS", count: 5 }]);
  assert.deepEqual(g.brands, [{ name: "Maruti Suzuki", count: 4 }]);
  assert.deepEqual(g.models, [{ name: "Maruti Suzuki — FRONX", count: 4 }]);
});

test("customerExportRow flattens channels and booking state", () => {
  const r = customerExportRow({
    registration_no: "RJ14AB1234", owner_name: "A", phone: "9876543210",
    channels: ["ctdms", "quote", "web"], quote_models: ["Fortuner", "Glanza"], ctdms_count: 2,
    salesperson_name: "B  C", outcome: "lost_toyota", has_hold: true,
    live_booking_status: "hold", live_booking_model: "Fortuner", first_touch_at: "2026-07-01T10:00:00Z",
  });
  assert.equal(r.Channels, "CTDMS enquiry, Quote, Website");
  assert.equal(r.Website, "Yes");
  assert.equal(r["CTDMS enquiries"], 2);
  assert.equal(r["Quoted models"], "Fortuner, Glanza");
  assert.equal(r["Lost to"], "Other Toyota dealer");
  assert.equal(r["Live booking now"], "On hold – Fortuner");
  assert.equal(r["First touch"], "2026-07-01");
  assert.equal(r["Sales Person"], "B C");
});

test("avgDays rolls up as a weighted average", () => {
  const rows = [
    { vehicles: 2, days_sum: 20, days_n: 2 },
    { vehicles: 1, days_sum: 70, days_n: 1 },
  ];
  const t = totals(rows);
  assert.equal(avgDays(t), 30);
  assert.equal(fmtAvgDays(t), "30 d");
  assert.equal(fmtAvgDays({ days_sum: 0, days_n: 0 }), "–");
});

test("withEnquiries rolls enquiries and sold into salesperson and model groups", () => {
  const lost = [row("Kamal Soni", "Glanza", 3)];
  const enq = [
    { salesperson_name: "Kamal Soni", enquiry_model: "Glanza", enquiries: 40, sold: 10 },
    { salesperson_name: "Kamal Soni", enquiry_model: "Fortuner", enquiries: 20, sold: 5 },
    { salesperson_name: "No Loss", enquiry_model: "Fortuner", enquiries: 8, sold: 8 },
  ];
  const rows = withEnquiries(lost, enq);
  const sp = groupBySalesperson(rows);
  assert.equal(sp[0].label, "Kamal Soni");
  assert.equal(sp[0].vehicles, 3);
  assert.equal(sp[0].enquiries, 60);
  assert.equal(sp[0].sold, 15);
  assert.deepEqual(sp[0].children.map((c) => [c.label, c.enquiries, c.sold]), [["Glanza", 40, 10], ["Fortuner", 20, 5]]);
  assert.equal(sp[1].label, "No Loss");
  assert.equal(sp[1].vehicles, 0);
  const t = totals(rows);
  assert.equal(t.enquiries, 68);
  assert.equal(t.sold, 23);
  assert.equal(t.vehicles, 3);
  const fortuner = groupByModel(rows).find((g) => g.model === "Fortuner");
  assert.equal(fortuner.enquiries, 28);
});

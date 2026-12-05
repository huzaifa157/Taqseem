import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ForbiddenError } from "../../auth/permissions";
import { prisma } from "../../db/client";
import { createTenantDb } from "../../db/tenant";
import { getDashboard } from "../dashboard";
import { getDashboardCharts } from "../dashboard-charts";
import { getStockCard } from "../inventory";
import { createArea } from "../master/areas";
import type { ServiceCtx } from "../master/common";
import { createCompany } from "../master/companies";
import { createCustomer } from "../master/customers";
import { createProduct } from "../master/products";
import { createWarehouse } from "../master/warehouses";
import { createCustomerPayment } from "../payments/customer-payments";
import { createGoodsReceipt } from "../purchasing/goods-receipts";
import { dailyReport } from "../reports/daily";
import { productsSold, soldRange } from "../reports/products-sold";
import { getBillView } from "./bills";
import {
  cancelCounterSale,
  counterSalesToBooked,
  createCounterExchange,
  createCounterSale,
  editCounterSale,
} from "./counter";
import { listSalesOrders } from "./orders";
import { customerPending, openOrdersTotal } from "./positions";

async function setup() {
  const suffix = randomUUID().slice(0, 8);
  const tenant = await prisma.tenant.create({ data: { name: `C ${suffix}`, slug: `c-${suffix}` } });
  const owner = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `c-${suffix}@t.local`,
      name: "Owner",
      role: "OWNER",
      passwordHash: "x",
    },
  });
  const ctx: ServiceCtx = {
    db: createTenantDb(tenant.id),
    user: { id: owner.id, role: "OWNER", tenantId: tenant.id },
  };
  const as = (role: "STAFF" | "ACCOUNTANT" | "BOOKER"): ServiceCtx => ({
    ...ctx,
    user: { ...ctx.user, role },
  });
  const main = await createWarehouse(ctx, { name: "Main" });
  const area = await createArea(ctx, { warehouseId: main.id, name: "Shahdara" });
  const crunchy = await createCompany(ctx, {
    warehouseId: main.id,
    name: "Crunchy",
    paymentTermsDays: "15",
  });
  // 228 a dozen less 4 = 224.
  const chips = await createProduct(ctx, {
    companyId: crunchy.id,
    code: "CB01",
    name: "Chips",
    purchaseRate: "100",
    saleRate: "228",
    discountType: "AMOUNT_PER_UNIT",
    discountValue: "4",
    effectiveFrom: "2026-10-01",
  });
  await createGoodsReceipt(ctx, {
    companyId: crunchy.id,
    receivedDate: "2026-10-01",
    lines: [{ productId: chips.id, quantity: "30" }],
  });
  const customer = await createCustomer(ctx, {
    name: "Ali Khan",
    type: "RETAILER",
    areaId: area.id,
    creditLimit: "10000",
    openingBalance: "4000",
  });
  return { ctx, as, main, crunchy, chips, customer };
}

let t: Awaited<ReturnType<typeof setup>>;
// Opening balances are dated "today": keep today on the sale day.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T07:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  t = await setup();
});

const DAY = "2026-10-20";
const sale = (quantity: string, extra: object = {}) => ({
  customerId: t.customer.id,
  saleDate: DAY,
  lines: [{ productId: t.chips.id, quantity }],
  ...extra,
});

const onHand = async () =>
  (
    await t.ctx.db.stockMovement.aggregate({
      where: { productId: t.chips.id, bucket: "SALEABLE" },
      _sum: { quantity: true },
    })
  )._sum.quantity;

describe("counter sale", () => {
  it("takes the stock out, posts the bill and the payment, with no trip or day-end", async () => {
    const requestId = randomUUID();
    // 5 dz × 224 = 1120; 500 paid in cash, 620 on account.
    const input = sale("5", { requestId, paidAmount: "500", method: "CASH" });
    const r = await createCounterSale(t.as("STAFF"), input);
    expect(await createCounterSale(t.as("STAFF"), input)).toMatchObject({
      id: r.id,
      repeated: true,
    });

    const order = await t.ctx.db.salesOrder.findUniqueOrThrow({
      where: { id: r.id },
      include: { bill: true, payments: true },
    });
    expect(order).toMatchObject({ fulfilment: "COUNTER", status: "DELIVERED", tripId: null });
    expect(order.reconciledAt).not.toBeNull();
    expect(order.bill!.postedAt).not.toBeNull();
    expect(order.bill!.netAmount.toFixed(2)).toBe("1120.00");
    expect(order.bill!.previousBalance.toFixed(2)).toBe("4000.00");
    expect(order.payments.map((p) => [p.amount.toFixed(2), p.method, p.collectedVia])).toEqual([
      ["500.00", "CASH", "OFFICE"],
    ]);

    expect(await onHand()).toBe(25 * 12);
    const card = await getStockCard(t.ctx, t.chips.id, {});
    expect(card.rows.at(-1)).toMatchObject({ typeLabel: "Counter sale", quantity: -60 });
    expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4620.00");
    // Delivered at once: it reserves nothing and is never planned on a trip.
    expect((await openOrdersTotal(t.ctx.db, t.customer.id)).toFixed(2)).toBe("0.00");

    const list = await listSalesOrders(t.ctx, { page: 1, fulfilment: "COUNTER" });
    expect(list.rows.map((o) => o.id)).toEqual([r.id]);
    expect((await listSalesOrders(t.ctx, { page: 1, fulfilment: "DELIVERY" })).total).toBe(0);
    const audit = await t.ctx.db.auditLog.count({ where: { entityId: r.id, action: "POST" } });
    expect(audit).toBe(1);
  });

  it("sells past the stock on hand (a purchase entered late): stock goes below zero, noted", async () => {
    const r = await createCounterSale(t.ctx, sale("31", { allowOverCredit: "true" }));
    expect(await onHand()).toBe(-12);
    const audit = await t.ctx.db.auditLog.findFirstOrThrow({
      where: { entityId: r.id, action: "POST" },
    });
    expect(audit.newValue).toMatchObject({
      soldBeyondStock: ["Chips: needed 31 dz, 30 dz on hand"],
    });
    // The late purchase brings it back.
    await createGoodsReceipt(t.ctx, {
      companyId: t.crunchy.id,
      receivedDate: DAY,
      lines: [{ productId: t.chips.id, quantity: "5" }],
    });
    expect(await onHand()).toBe(48);
  });

  it("goes on credit up to the limit; past it only the owner may allow it", async () => {
    // Pending 4000 + 30 dz × 224 = 6720 → 10720, past the 10000 limit.
    await expect(createCounterSale(t.as("STAFF"), sale("30"))).rejects.toThrow(
      /past their credit limit/,
    );
    await expect(createCounterSale(t.ctx, sale("30"))).rejects.toThrow(/Tick "Allow/);
    // Paying 1000 now leaves 5720 on account: 9720, within the limit.
    const paid = await createCounterSale(t.as("STAFF"), sale("30", { paidAmount: "1000" }));
    expect(paid.repeated).toBe(false);
    expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("9720.00");
  });

  it("the owner may allow a sale past the limit", async () => {
    await createCounterSale(t.ctx, sale("30", { allowOverCredit: "true" }));
    expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("10720.00");
  });

  it("a cheque needs its number, bank and date", async () => {
    await expect(
      createCounterSale(t.ctx, sale("1", { paidAmount: "224", method: "CHEQUE" })),
    ).rejects.toThrow(/cheque number/);
    await createCounterSale(
      t.ctx,
      sale("1", {
        paidAmount: "224",
        method: "CHEQUE",
        chequeNo: "123",
        bankName: "HBL",
        chequeDate: DAY,
      }),
    );
    const cheque = await t.ctx.db.cheque.findFirstOrThrow();
    expect([cheque.chequeNo, cheque.status]).toEqual(["123", "PENDING"]);
  });

  it("shows apart from deliveries on the daily report and the dashboard", async () => {
    // 2 dz × 224 = 448, less a special discount of 48 = 400; 150 paid at the counter.
    await createCounterSale(t.ctx, sale("2", { specialDiscount: "48", paidAmount: "150" }));
    const date = new Date(`${DAY}T00:00:00.000Z`);
    const r = await dailyReport(t.ctx, date);
    expect(r.counter.sales).toBe(1);
    expect(r.counter.billed.toFixed(2)).toBe("400.00");
    // Each counter sale with what was paid and its profit (cost 2 dz × 100 = 200).
    expect(
      r.counter.list.map((o) => [
        o.sales.toFixed(2),
        o.paid.toFixed(2),
        o.onAccount.toFixed(2),
        o.cost?.toFixed(2),
        o.profit?.toFixed(2),
      ]),
    ).toEqual([["400.00", "150.00", "250.00", "200.00", "200.00"]]);
    // Profit split: all of it from the counter; sales after the special discount.
    expect([r.profit?.counter.gross?.toFixed(2), r.profit?.delivery.sales.toFixed(2)]).toEqual([
      "200.00",
      "0.00",
    ]);
    expect(r.profit?.sales.toFixed(2)).toBe("400.00");
    expect(r.deliveries.orders).toBe(0);
    expect(r.soldTotals.quantity).toBe(24);
    const d = await getDashboard(t.ctx, { date });
    expect(d.work.day.counter.sales).toBe(1);
    expect(d.work.day.orders).toBe(0);
  });

  it("sells with the customer's own discount, saved for their next sale", async () => {
    // 2 dz at the fixed 228 less the customer's 48 = 180 / dz.
    const r = await createCounterSale(
      t.as("STAFF"),
      sale("2", { lines: [{ productId: t.chips.id, quantity: "2", discount: "48" }] }),
    );
    const bill = await t.ctx.db.bill.findFirstOrThrow({ where: { salesOrderId: r.id } });
    expect(bill.netAmount.toFixed(2)).toBe("360.00");
    const saved = await t.ctx.db.customerProductDiscount.findFirstOrThrow({
      where: { productId: t.chips.id },
    });
    expect(saved.discountPerDozen.toFixed(2)).toBe("48.00");
    const report = await dailyReport(t.ctx, new Date(`${DAY}T00:00:00.000Z`));
    expect(report.discountChanges.map((c) => [c.before, c.after])).toEqual([[null, "48.00"]]);
  });

  it("creates a walk-in customer from name and phone, with no area", async () => {
    const r = await createCounterSale(t.as("STAFF"), {
      newCustomerName: "Walk-in Bilal",
      newCustomerPhone: "3214445566",
      warehouseId: t.main.id,
      saleDate: DAY,
      lines: [{ productId: t.chips.id, quantity: "1" }],
    });
    const order = await t.ctx.db.salesOrder.findUniqueOrThrow({
      where: { id: r.id },
      include: { customer: true },
    });
    expect(order.customer).toMatchObject({
      name: "Walk-in Bilal",
      phone: "+92 3214445566",
      areaId: null,
    });
    // Paid nothing: on their account.
    expect((await customerPending(t.ctx.db, order.customerId)).total.toFixed(2)).toBe("224.00");
  });

  it("feeds the dashboard trends; money trends only for money roles", async () => {
    await createCounterSale(t.ctx, sale("2", { paidAmount: "100" }));
    const date = new Date(`${DAY}T00:00:00.000Z`);
    const c = await getDashboardCharts(t.ctx, date);
    expect(c.sales).toHaveLength(30);
    expect(c.sales.at(-1)).toEqual({ date: DAY, delivery: 0, counter: 448 });
    expect(c.salesByCompany).toEqual([{ name: "Crunchy", amount: 448 }]);
    expect(c.billedVsCollected!.at(-1)).toMatchObject({ billed: 448, collected: 100 });
    // Opening balance 4000 + 448 − 100; we owe Crunchy for the goods received (30 dz × 100).
    expect(c.owed!.at(-1)).toMatchObject({ customers: 4348, companies: 3000 });
    const staff = await getDashboardCharts(t.as("STAFF"), date);
    expect([staff.billedVsCollected, staff.owed]).toEqual([null, null]);
  });

  it("products sold: quantities per product for a day or a week; amounts and reports not for bookers", async () => {
    const other = await createCustomer(t.ctx, { name: "Bilal", type: "RETAILER" });
    await createCounterSale(t.ctx, sale("2"));
    await createCounterSale(t.ctx, sale("1"));
    await createCounterSale(t.ctx, {
      ...sale("3"),
      customerId: other.id,
      warehouseId: t.main.id,
      saleDate: "2026-10-19",
    });
    const day = soldRange("day", new Date(`${DAY}T00:00:00.000Z`));
    const r = await productsSold(t.ctx, day);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({
      code: "CB01",
      quantity: 36, // 3 dz
      counter: 36,
      bills: 2,
      customers: 1,
    });
    expect(r.rows[0]!.amount?.toFixed(2)).toBe("672.00");

    // The week (Mon 19 – Sun 25 Oct 2026) also has the sale of the 19th, to another customer.
    const week = soldRange("week", new Date(`${DAY}T00:00:00.000Z`));
    expect(week.from.toISOString().slice(0, 10)).toBe("2026-10-19");
    const w = await productsSold(t.ctx, week);
    expect(w.rows[0]).toMatchObject({ quantity: 72, bills: 3, customers: 2, days: 2 });
    expect(w.dayCount).toBe(7);

    // A booker sees quantities, never amounts, and cannot open the business reports.
    const booker = t.as("BOOKER");
    const b = await productsSold(booker, day);
    expect([b.rows[0]!.quantity, b.rows[0]!.amount, b.totals.amount]).toEqual([36, null, null]);
    await expect(dailyReport(booker, day.from)).rejects.toThrow(ForbiddenError);
    await expect(getDashboardCharts(booker, day.from)).rejects.toThrow(ForbiddenError);
    // But can sell at the counter.
    await createCounterSale(booker, sale("1"));
  });

  it("deducts damage the customer brought back from this bill", async () => {
    // 5 dz × 224 = 1120; 6 packets of damaged chips at 224 a dozen = 112; the rest, 1008, paid.
    const r = await createCounterSale(
      t.ctx,
      sale("5", {
        damaged: [{ productId: t.chips.id, quantity: "6pk" }],
        paidAmount: "1008",
        method: "CASH",
      }),
    );
    // Opening 4000 + bill 1120 − damage 112 − paid 1008: nothing more owed for this sale.
    expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4000.00");
    const damage = await t.ctx.db.damageReturn.findFirstOrThrow({ where: { salesOrderId: r.id } });
    expect(damage.damagedAmount.toFixed(2)).toBe("112.00");
    const view = await getBillView(t.ctx, r.id);
    expect([view.bill.netAmount.toFixed(2), view.damage.amount.toFixed(2)]).toEqual([
      "1120.00",
      "112.00",
    ]);
    expect(view.damage.numbers).toEqual([damage.number]);
    // The sale's own figures stay the full bill; the damaged packets are in damaged stock.
    const damaged = await t.ctx.db.stockMovement.aggregate({
      where: { productId: t.chips.id, bucket: "DAMAGED" },
      _sum: { quantity: true },
    });
    expect(damaged._sum.quantity).toBe(6);
  });

  it("deducts damage for a customer created with the sale too", async () => {
    // Replacement: 1 dz given (224) for 1 dz damaged at the list rate less discount (224).
    const r = await createCounterSale(t.ctx, {
      newCustomerName: "Walk-in",
      warehouseId: t.main.id,
      saleDate: DAY,
      lines: [{ productId: t.chips.id, quantity: "1" }],
      damaged: [{ productId: t.chips.id, quantity: "1" }],
    });
    const order = await t.ctx.db.salesOrder.findUniqueOrThrow({ where: { id: r.id } });
    const damage = await t.ctx.db.damageReturn.findFirstOrThrow({ where: { salesOrderId: r.id } });
    expect([damage.customerId, damage.damagedAmount.toFixed(2)]).toEqual([
      order.customerId,
      "224.00",
    ]);
    // Nothing owed: the damage paid for the new dozen.
    expect((await customerPending(t.ctx.db, order.customerId)).total.toFixed(2)).toBe("0.00");
  });

  describe("exchanging damage at the counter (no charge)", () => {
    const damagedStock = async () =>
      (
        await t.ctx.db.stockMovement.aggregate({
          where: { productId: t.chips.id, bucket: "DAMAGED" },
          _sum: { quantity: true },
        })
      )._sum.quantity ?? 0;

    it("swaps goods for goods with the sale: the bill and the account are not touched", async () => {
      // 2 dz sold (448, paid); 1 dz damaged chips exchanged for 1 dz good chips.
      const r = await createCounterSale(
        t.ctx,
        sale("2", {
          paidAmount: "448",
          method: "CASH",
          exchanged: [{ productId: t.chips.id, quantity: "1" }],
          given: [{ productId: t.chips.id, quantity: "1" }],
        }),
      );
      // Only the opening balance is owed: the exchange charged nothing and credited nothing.
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4000.00");
      const entry = await t.ctx.db.damageReturn.findFirstOrThrow({ where: { salesOrderId: r.id } });
      expect(entry.noCharge).toBe(true);
      expect(await t.ctx.db.ledgerEntry.count({ where: { referenceType: "DamageReturn" } })).toBe(
        0,
      );
      // The bill shows no damage deducted.
      const view = await getBillView(t.ctx, r.id);
      expect(view.damage.amount.toFixed(2)).toBe("0.00");
      // Stock: 2 + 1 dz out of saleable, 1 dz into damaged; the company is claimed.
      expect(await onHand()).toBe(27 * 12);
      expect(await damagedStock()).toBe(12);
      expect(await t.ctx.db.companyClaim.count({ where: { damageReturnId: entry.id } })).toBe(1);
    });

    it("can be only an exchange, with nothing sold", async () => {
      const r = await createCounterExchange(t.ctx, {
        customerId: t.customer.id,
        saleDate: DAY,
        lines: [],
        exchanged: [{ productId: t.chips.id, quantity: "6pk" }],
        given: [{ productId: t.chips.id, quantity: "6pk" }],
      });
      const entry = await t.ctx.db.damageReturn.findUniqueOrThrow({ where: { id: r.id } });
      expect([entry.noCharge, entry.salesOrderId]).toEqual([true, null]);
      expect(await t.ctx.db.salesOrder.count()).toBe(0);
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4000.00");
      expect(await onHand()).toBe(30 * 12 - 6);
    });

    it("needs what is given, and a bill for damage taken off it", async () => {
      await expect(
        createCounterExchange(t.ctx, {
          customerId: t.customer.id,
          saleDate: DAY,
          lines: [],
          exchanged: [{ productId: t.chips.id, quantity: "1" }],
        }),
      ).rejects.toThrow(/takes in exchange/);
      await expect(
        createCounterSale(t.ctx, {
          customerId: t.customer.id,
          saleDate: DAY,
          lines: [],
          damaged: [{ productId: t.chips.id, quantity: "1" }],
        }),
      ).rejects.toThrow(/Choose Exchange instead/);
    });
  });

  describe("cancelling a sale made by mistake", () => {
    it("puts back the stock, the account, the payment and the damage, on the sale day", async () => {
      // 5 dz = 1120; 6 packets damage (112) deducted; 1008 paid in cash.
      const r = await createCounterSale(
        t.ctx,
        sale("5", {
          damaged: [{ productId: t.chips.id, quantity: "6pk" }],
          paidAmount: "1008",
          method: "CASH",
        }),
      );
      await cancelCounterSale(t.ctx, { id: r.id });

      const order = await t.ctx.db.salesOrder.findUniqueOrThrow({
        where: { id: r.id },
        include: { bill: true, payments: true },
      });
      expect([order.status, order.bill!.status]).toEqual(["CANCELLED", "REVERSED"]);
      expect(order.payments.map((p) => p.status)).toEqual(["REVERSED"]);
      expect(
        (await t.ctx.db.damageReturn.findMany({ where: { salesOrderId: r.id } })).map(
          (d) => d.status,
        ),
      ).toEqual(["REVERSED"]);
      // Only the opening balance is owed again, and all 30 dz are back on the shelf.
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4000.00");
      expect(await onHand()).toBe(30 * 12);
      // The mirror entries are on the sale day.
      const reversals = await t.ctx.db.ledgerEntry.findMany({
        where: { customerId: t.customer.id, reversalOfId: { not: null } },
      });
      expect(reversals.length).toBeGreaterThanOrEqual(3);
      expect(new Set(reversals.map((e) => e.entryDate.toISOString().slice(0, 10)))).toEqual(
        new Set([DAY]),
      );
      // Out of the day's sales.
      const view = await listSalesOrders(t.ctx, { page: 1, status: "CANCELLED" });
      expect(view.rows.map((o) => o.id)).toContain(r.id);
    });

    it("is for the owner and happens once", async () => {
      const r = await createCounterSale(t.ctx, sale("1"));
      await expect(cancelCounterSale(t.as("ACCOUNTANT"), { id: r.id })).rejects.toThrow(
        ForbiddenError,
      );
      await cancelCounterSale(t.ctx, { id: r.id });
      await expect(cancelCounterSale(t.ctx, { id: r.id })).rejects.toThrow(/already cancelled/);
    });
  });

  describe("changing counter sales to booked orders", () => {
    it("cancels each sale and books the same goods for delivery, skipping what cannot change", async () => {
      // 5 dz = 1120, paid 1000 at the counter.
      const r = await createCounterSale(t.ctx, sale("5", { paidAmount: "1000", method: "CASH" }));
      const gone = await createCounterSale(t.ctx, sale("1"));
      await cancelCounterSale(t.ctx, { id: gone.id });

      const { done, skipped } = await counterSalesToBooked(t.ctx, { ids: [r.id, gone.id] });
      expect(done.map((d) => d.from)).toEqual([r.number]);
      expect(skipped).toEqual([{ number: gone.number, reason: "already cancelled" }]);

      const old = await t.ctx.db.salesOrder.findUniqueOrThrow({
        where: { id: r.id },
        include: { bill: true, payments: true },
      });
      expect([old.status, old.bill!.status]).toEqual(["CANCELLED", "REVERSED"]);
      expect(old.payments.map((p) => p.status)).toEqual(["REVERSED"]);

      const booked = await t.ctx.db.salesOrder.findUniqueOrThrow({
        where: { id: done[0]!.id },
        include: { lines: true, bill: true },
      });
      expect([booked.status, booked.fulfilment, booked.customerId]).toEqual([
        "BOOKED",
        "DELIVERY",
        t.customer.id,
      ]);
      expect(booked.lines.map((l) => [l.productId, l.quantity])).toEqual([[t.chips.id, 60]]);
      expect(booked.bill!.netAmount.toFixed(2)).toBe("1120.00");
      expect(booked.note).toContain(`Was counter sale #${r.number}`);
      // The stock is back on the shelf until the booked order is dispatched.
      expect(await onHand()).toBe(30 * 12);
    });

    it("is for the owner", async () => {
      const r = await createCounterSale(t.ctx, sale("1"));
      await expect(counterSalesToBooked(t.as("ACCOUNTANT"), { ids: [r.id] })).rejects.toThrow(
        ForbiddenError,
      );
    });
  });

  it("is not allowed without operations access", async () => {
    const platform: ServiceCtx = { ...t.ctx, user: { ...t.ctx.user, role: "SUPER_ADMIN" } };
    await expect(createCounterSale(platform, sale("1"))).rejects.toThrow(ForbiddenError);
  });

  describe("correcting a saved sale", () => {
    const ledgerFor = (billId: string) =>
      t.ctx.db.ledgerEntry.aggregate({
        where: { referenceType: "Bill", referenceId: billId },
        _sum: { debit: true, credit: true },
      });
    const damageOf = (orderId: string) =>
      t.ctx.db.damageReturn.findMany({
        where: { salesOrderId: orderId },
        orderBy: { number: "asc" },
        select: { status: true, damagedAmount: true },
      });
    const damagedStock = async () =>
      (
        await t.ctx.db.stockMovement.aggregate({
          where: { productId: t.chips.id, bucket: "DAMAGED" },
          _sum: { quantity: true },
        })
      )._sum.quantity ?? 0;

    it("adds damage that was forgotten when the sale was saved", async () => {
      // 5 dz = 1120, all on account; corrected with 1 dz damage (224) deducted.
      const r = await createCounterSale(t.ctx, sale("5"));
      await editCounterSale(
        t.ctx,
        r.id,
        sale("5", { damaged: [{ productId: t.chips.id, quantity: "1" }] }),
      );
      expect((await damageOf(r.id)).map((d) => [d.status, d.damagedAmount.toFixed(2)])).toEqual([
        ["POSTED", "224.00"],
      ]);
      // Opening 4000 + bill 1120 − damage 224.
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4896.00");
      expect(await damagedStock()).toBe(12);
      const view = await getBillView(t.ctx, r.id);
      expect(view.damage.amount.toFixed(2)).toBe("224.00");
    });

    it("keeps unchanged damage, replaces changed damage and removes cleared damage", async () => {
      const damaged = (q: string) => [{ productId: t.chips.id, quantity: q, rate: "224" }];
      const r = await createCounterSale(t.ctx, sale("5", { damaged: damaged("1") }));
      // Same damage, other quantity sold: the damage entry stays.
      await editCounterSale(t.ctx, r.id, sale("4", { damaged: damaged("1") }));
      expect((await damageOf(r.id)).map((d) => d.status)).toEqual(["POSTED"]);
      // Damage changed to 2 dz: the old entry is cancelled, the new one posted.
      await editCounterSale(t.ctx, r.id, sale("4", { damaged: damaged("2") }));
      expect((await damageOf(r.id)).map((d) => [d.status, d.damagedAmount.toFixed(2)])).toEqual([
        ["REVERSED", "224.00"],
        ["POSTED", "448.00"],
      ]);
      expect(await damagedStock()).toBe(24);
      // 4000 + 896 − 448.
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4448.00");
      // Damage taken off: nothing deducted any more.
      await editCounterSale(t.ctx, r.id, sale("4"));
      expect((await damageOf(r.id)).map((d) => d.status)).toEqual(["REVERSED", "REVERSED"]);
      expect(await damagedStock()).toBe(0);
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4896.00");
    });

    it("reverses the old stock and bill, posts the corrected one and keeps the bill number", async () => {
      // 5 dz = 1120, paid 500 cash.
      const r = await createCounterSale(t.ctx, sale("5", { paidAmount: "500", method: "CASH" }));
      const before = await t.ctx.db.bill.findFirstOrThrow({ where: { salesOrderId: r.id } });
      const paymentBefore = await t.ctx.db.customerPayment.findFirstOrThrow({
        where: { salesOrderId: r.id },
      });

      // Should have been 3 dz = 672, same payment.
      await editCounterSale(t.as("STAFF"), r.id, sale("3", { paidAmount: "500", method: "CASH" }));

      const bill = await t.ctx.db.bill.findFirstOrThrow({ where: { salesOrderId: r.id } });
      expect(bill.number).toBe(before.number);
      expect(bill.currentRevision).toBe(2);
      expect(bill.netAmount.toFixed(2)).toBe("672.00");
      expect(bill.previousBalance.toFixed(2)).toBe("4000.00");
      const net = await ledgerFor(bill.id);
      expect(net._sum.debit!.sub(net._sum.credit!).toFixed(2)).toBe("672.00");
      expect(await onHand()).toBe(27 * 12);
      // The payment did not change: kept as it was, not taken again.
      const payments = await t.ctx.db.customerPayment.findMany({ where: { salesOrderId: r.id } });
      expect(payments.map((p) => [p.id, p.status])).toEqual([[paymentBefore.id, "POSTED"]]);
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4172.00");
      const lines = await t.ctx.db.salesOrderLine.findMany({ where: { salesOrderId: r.id } });
      expect(lines.map((l) => l.quantity)).toEqual([36]);
      // Nothing posted was edited: the old entries have mirror entries.
      expect(
        await t.ctx.db.stockMovement.count({ where: { referenceId: r.id, type: "REVERSAL" } }),
      ).toBe(1);
      expect(await t.ctx.db.auditLog.count({ where: { entityId: r.id, action: "UPDATE" } })).toBe(
        1,
      );
    });

    it("a paid-in-full sale is paid in full again: the payment is reversed and taken anew", async () => {
      const r = await createCounterSale(t.ctx, sale("2", { paidAmount: "448", method: "CASH" }));
      await editCounterSale(t.ctx, r.id, sale("4", { paidAmount: "896", method: "CASH" }));
      const payments = await t.ctx.db.customerPayment.findMany({
        where: { salesOrderId: r.id },
        orderBy: { number: "asc" },
      });
      expect(payments.map((p) => [p.amount.toFixed(2), p.status])).toEqual([
        ["448.00", "REVERSED"],
        ["896.00", "POSTED"],
      ]);
      // Old balance 4000 untouched: the sale is paid.
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("4000.00");
      expect(await onHand()).toBe(26 * 12);
    });

    it("can take stock that the sale itself had taken, and more (stock below zero)", async () => {
      const r = await createCounterSale(t.ctx, sale("25", { paidAmount: "5600" }));
      // 30 dz in all: 25 sold, so 30 is still possible when correcting the same sale.
      await editCounterSale(t.ctx, r.id, sale("30", { paidAmount: "6720" }));
      expect(await onHand()).toBe(0);
      await editCounterSale(t.ctx, r.id, sale("31", { paidAmount: "6944" }));
      expect(await onHand()).toBe(-12);
    });

    it("refuses another customer, an order that is not a counter sale, and a later payment that no longer fits", async () => {
      const r = await createCounterSale(t.ctx, sale("5"));
      const other = await createCustomer(t.ctx, { name: "Other", type: "RETAILER" });
      await expect(
        editCounterSale(t.ctx, r.id, { ...sale("5"), customerId: other.id }),
      ).rejects.toThrow(/customer of a sale cannot change/);

      // A later office payment pays the opening balance (4000) and 1000 of this bill.
      await createCustomerPayment(t.ctx, {
        customerId: t.customer.id,
        paymentDate: DAY,
        method: "CASH",
        amount: "5000",
      });
      await expect(editCounterSale(t.ctx, r.id, sale("1"))).rejects.toThrow(
        /Reverse those payments first/,
      );
      // Within what was paid, the correction is fine.
      await editCounterSale(t.ctx, r.id, sale("4.5"));
    });

    it("keeps or changes the special discount on the bill", async () => {
      // 5 dz = 1120, less a special discount of 120 = 1000.
      const r = await createCounterSale(t.ctx, sale("5", { specialDiscount: "120" }));
      let bill = await t.ctx.db.bill.findFirstOrThrow({ where: { salesOrderId: r.id } });
      expect(bill.netAmount.toFixed(2)).toBe("1000.00");
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("5000.00");
      const rev = await t.ctx.db.billRevision.findFirstOrThrow({
        where: { billId: bill.id, revision: 1 },
      });
      expect(rev.discountAmount.toFixed(2)).toBe("140.00");
      expect(rev.companyTotals).toEqual([
        { companyId: t.crunchy.id, netAmount: "1000.00", quantity: 60, specialDiscount: "120.00" },
      ]);

      await editCounterSale(t.ctx, r.id, sale("5", { specialDiscount: "20" }));
      bill = await t.ctx.db.bill.findFirstOrThrow({ where: { salesOrderId: r.id } });
      expect(bill.netAmount.toFixed(2)).toBe("1100.00");
      const order = await t.ctx.db.salesOrder.findUniqueOrThrow({ where: { id: r.id } });
      expect(order.specialDiscount.toFixed(2)).toBe("20.00");
      expect((await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2)).toBe("5100.00");
    });

    it("refuses a special discount more than the bill", async () => {
      await expect(createCounterSale(t.ctx, sale("1", { specialDiscount: "500" }))).rejects.toThrow(
        /special discount cannot be more than the bill/,
      );
    });

    it("needs operations access", async () => {
      const r = await createCounterSale(t.ctx, sale("1"));
      const platform: ServiceCtx = { ...t.ctx, user: { ...t.ctx.user, role: "SUPER_ADMIN" } };
      await expect(editCounterSale(platform, r.id, sale("2"))).rejects.toThrow(ForbiddenError);
    });
  });
});

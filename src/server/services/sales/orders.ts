import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { SalesOrderStatus } from "@/generated/prisma/enums";
import { formatMoney } from "@/lib/format";
import { formatDozens, PACKETS_PER_DOZEN } from "@/lib/units";
import type { DiscountType } from "@/lib/pricing";
import {
  billTotals,
  checkCredit,
  type CreditCheck,
  isOpenOrder,
  type PricedLine,
  priceLineFor,
  readCustomerDiscount,
} from "@/lib/sales";
import { customerSchema, recordIdSchema } from "@/lib/validation/master";
import { salesOrderSchema, type SalesOrderInput } from "@/lib/validation/sales";
import { icontains, matchEveryWord, phoneContains, searchNumber } from "@/lib/list-params";

import { writeAudit } from "../../audit";
import { assertCan, can } from "../../auth/permissions";
import type { TenantTx } from "../../db/tenant";
import { ServiceError } from "../errors";
import { PAGE_SIZE, paged, type ServiceCtx } from "../master/common";
import { createCustomerTx, customerNameTaken, customerWithName } from "../master/customers";
import { found, nextDocumentNumber } from "../posting";
import type { DateRange } from "../purchasing/filters";
import { type DiscountChange, saveDiscountChanges, savedDiscounts } from "./customer-discounts";
import { customerPending, openOrdersTotal, stockPositions } from "./positions";

// Sales orders (SPEC §6). Booking an order, in one transaction:
//  - prices every line from the product: its fixed sale rate, and the customer's own discount for
//    it when there is one, otherwise the company discount or the slab reached;
//  - saves a discount typed (or cleared) on a line as the customer's own for that product;
//  - checks the customer's credit limit (pending + other open orders + this order);
//  - creates the order and its bill (one bill per order, any number of companies) and a bill
//    revision, so every version of the bill is kept.
// Booked and planned orders reserve stock; nothing is posted to the stock or money journals until
// dispatch (Task 8), so edits and cancellations before dispatch touch no journal.

const money = (v: Prisma.Decimal | { toString(): string }) => new Prisma.Decimal(v.toString());

export type OrderResult = {
  id: string;
  number: number;
  credit: CreditCheck;
  needsCreditApproval: boolean;
  /** Products booked beyond available stock (stock may still arrive before dispatch). */
  shortages: { productId: string; name: string; short: number }[];
};

export async function loadProducts(tx: TenantTx, warehouseId: string, productIds: string[]) {
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    include: { company: { select: { warehouseId: true, name: true } }, discountTiers: true },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  for (const id of productIds) {
    const p = byId.get(id);
    if (!p) throw new ServiceError("A product on this order was not found.");
    if (!p.isActive) throw new ServiceError(`${p.name} is deactivated.`);
    if (p.company.warehouseId !== warehouseId) {
      throw new ServiceError(`${p.name} is not stocked in the customer's warehouse.`);
    }
  }
  return byId;
}

type OrderLine = PricedLine;

/** Prices each line: the product's fixed rate, with the customer's discount typed on the line. */
export function priceLines(
  products: Awaited<ReturnType<typeof loadProducts>>,
  input: Pick<SalesOrderInput, "lines">,
): OrderLine[] {
  return input.lines.map((line) => {
    const p = products.get(line.productId)!;
    if (p.wholeDozensOnly && line.quantity % PACKETS_PER_DOZEN !== 0)
      throw new ServiceError(
        `${p.name} is sold in whole dozens only: enter 1, 2, 3 … dozen, not ${formatDozens(line.quantity)}.`,
      );
    const { discount, error } = readCustomerDiscount(line.discount, p.saleRate.toString());
    if (error) throw new ServiceError(`${p.name}: ${error}`);
    return priceLineFor(
      {
        id: p.id,
        companyId: p.companyId,
        saleRate: p.saleRate.toString(),
        discountType: p.discountType as DiscountType,
        discountValue: p.discountValue.toString(),
        tiers: p.discountTiers.map((t) => ({
          minQuantity: t.minQuantity,
          discountType: t.discountType as DiscountType,
          discountValue: t.discountValue.toString(),
        })),
      },
      line.quantity,
      discount,
    );
  });
}

/** The customer's discount on each line (null = the product's own discount applied). */
export const lineDiscount = (l: {
  customerDiscount?: boolean;
  discountValue: { toString(): string };
}) => (l.customerDiscount ? money(l.discountValue) : null);

/** The warehouse comes from the customer's area; customers without an area must name one. */
async function orderWarehouse(
  tx: TenantTx,
  customer: { areaId: string | null },
  requested: string | null,
) {
  if (customer.areaId) {
    const area = await tx.area.findUniqueOrThrow({ where: { id: customer.areaId } });
    return area.warehouseId;
  }
  if (!requested)
    throw new ServiceError("This customer has no area. Choose the warehouse to deliver from.");
  const warehouse = await tx.warehouse.findUnique({ where: { id: requested } });
  if (!warehouse || !warehouse.isActive) throw new ServiceError("Choose an active warehouse.");
  return warehouse.id;
}

/**
 * The bill's totals with the special discount typed for the whole bill (blank: none); refused
 * when it is more than the bill.
 */
export function totalsWithSpecial(lines: PricedLine[], special: string | null | undefined) {
  const amount = special ? money(special) : new Prisma.Decimal(0);
  if (amount.gt(billTotals(lines).total.netAmount.toString()))
    throw new ServiceError("The special discount cannot be more than the bill.");
  return billTotals(lines, amount.toString());
}

/** Bill revision rows: an immutable snapshot of what the bill says at this point. */
export async function writeBillRevision(
  tx: TenantTx,
  ctx: ServiceCtx,
  billId: string,
  revision: number,
  reason: string,
  lines: PricedLine[],
  /** The order's special discount on the whole bill. */
  specialDiscount: Prisma.Decimal | string | number = 0,
) {
  const { total, byCompany } = billTotals(lines, specialDiscount.toString());
  await tx.billRevision.create({
    data: {
      tenantId: ctx.user.tenantId,
      billId,
      revision,
      reason,
      grossAmount: money(total.grossAmount),
      discountAmount: money(total.discountAmount),
      taxAmount: money(total.taxAmount),
      netAmount: money(total.netAmount),
      lines: lines.map((l) => ({
        productId: l.productId,
        companyId: l.companyId,
        quantity: l.quantity,
        rate: l.rate.toFixed(2),
        ...(l.customerDiscount ? { customerDiscount: true } : {}),
        discountType: l.discountType,
        discountValue: l.discountValue.toFixed(2),
        grossAmount: l.grossAmount.toFixed(2),
        discountAmount: l.discountAmount.toFixed(2),
        taxAmount: l.taxAmount.toFixed(2),
        netAmount: l.netAmount.toFixed(2),
      })),
      companyTotals: [...byCompany].map(([companyId, t]) => ({
        companyId,
        netAmount: t.netAmount.toFixed(2),
        quantity: t.quantity,
        ...(t.specialDiscount.gt(0) ? { specialDiscount: t.specialDiscount.toFixed(2) } : {}),
      })),
      createdById: ctx.user.id,
    },
  });
}

export const lineRows = (ctx: ServiceCtx, lines: OrderLine[]) =>
  lines.map((l) => ({
    tenantId: ctx.user.tenantId,
    productId: l.productId,
    companyId: l.companyId,
    quantity: l.quantity,
    rate: money(l.rate),
    discountType: l.discountType,
    discountValue: money(l.discountValue),
    grossAmount: money(l.grossAmount),
    discountAmount: money(l.discountAmount),
    taxAmount: money(l.taxAmount),
    netAmount: money(l.netAmount),
    customerDiscount: l.customerDiscount ?? false,
  }));

/** Credit decision: allowed by the owner, waiting for the owner, or (owner, not ticked) refused. */
export function creditDecision(ctx: ServiceCtx, credit: CreditCheck, allowOverCredit: boolean) {
  if (!credit.over) return { needsCreditApproval: false, override: false };
  if (can(ctx.user.role, "orders.overrideCreditLimit")) {
    if (!allowOverCredit) {
      throw new ServiceError(
        `This order takes the customer ${formatMoney(credit.over)} past their credit limit of ${formatMoney(credit.limit)}. Tick "Allow past the credit limit" to book it anyway.`,
      );
    }
    return { needsCreditApproval: false, override: true };
  }
  return { needsCreditApproval: true, override: false };
}

async function shortages(
  tx: TenantTx,
  warehouseId: string,
  lines: PricedLine[],
  names: Map<string, string>,
  excludeOrderId?: string,
) {
  const positions = await stockPositions(
    tx,
    warehouseId,
    lines.map((l) => l.productId),
    excludeOrderId,
  );
  return lines
    .map((l) => ({
      productId: l.productId,
      name: names.get(l.productId)!,
      short: l.quantity - (positions.get(l.productId)?.available ?? 0),
    }))
    .filter((s) => s.short > 0);
}

/**
 * Creates the order, its bill and the first bill revision, inside the caller's transaction:
 * prices the lines and checks the credit limit. A counter sale (`fulfilment` COUNTER) cannot wait
 * for the owner's approval, so going past the limit is refused unless the owner allows it.
 */
export async function bookOrder(
  tx: TenantTx,
  ctx: ServiceCtx,
  data: Omit<SalesOrderInput, "requestId"> & { requestId?: string },
  opts: { fulfilment?: "DELIVERY" | "COUNTER"; paidNow?: Prisma.Decimal } = {},
) {
  const customer = data.customerId
    ? await tx.customer.findUnique({ where: { id: data.customerId } })
    : await customerForNewOrder(tx, ctx, data, opts.fulfilment ?? "DELIVERY");
  if (!customer || !customer.isActive) throw new ServiceError("Choose an active customer.");
  const warehouseId = await orderWarehouse(tx, customer, data.warehouseId);
  const resentFromId = "resentFromId" in data ? (data.resentFromId ?? null) : null;
  if (resentFromId) await assertCanResend(tx, resentFromId, customer.id);
  const products = await loadProducts(
    tx,
    warehouseId,
    data.lines.map((l) => l.productId),
  );
  const lines = priceLines(products, data);
  const { total, byCompany } = totalsWithSpecial(lines, data.specialDiscount);

  const pending = await customerPending(tx, customer.id);
  // Paid at once (counter sale) does not use up credit.
  const onAccount = Prisma.Decimal.max(money(total.netAmount).sub(opts.paidNow ?? 0), 0);
  const credit = checkCredit({
    creditLimit: customer.creditLimit?.toString() ?? null,
    pending: pending.total.toString(),
    openOrders: (await openOrdersTotal(tx, customer.id)).toString(),
    thisOrder: onAccount.toString(),
  });
  const decision = creditDecision(ctx, credit, data.allowOverCredit);
  if (opts.fulfilment === "COUNTER" && decision.needsCreditApproval)
    throw new ServiceError(
      `This sale takes the customer ${formatMoney(credit.over)} past their credit limit of ${formatMoney(credit.limit)}. Take more payment now, or ask the owner to allow it.`,
    );

  const order = await tx.salesOrder.create({
    data: {
      tenantId: ctx.user.tenantId,
      number: await nextDocumentNumber(tx, ctx, "SALES_ORDER"),
      customerId: customer.id,
      warehouseId,
      orderDate: data.orderDate,
      deliveryDate: data.deliveryDate,
      source: data.source,
      fulfilment: opts.fulfilment ?? "DELIVERY",
      resentFromId,
      note: data.note,
      specialDiscount: money(total.specialDiscount),
      requestId: data.requestId,
      needsCreditApproval: decision.needsCreditApproval,
      creditOverrideById: decision.override ? ctx.user.id : null,
      creditOverrideAt: decision.override ? new Date() : null,
      createdById: ctx.user.id,
      lines: { create: lineRows(ctx, lines).map(({ tenantId: _t, ...l }) => l) },
    },
  });
  const bill = await tx.bill.create({
    data: {
      tenantId: ctx.user.tenantId,
      number: await nextDocumentNumber(tx, ctx, "BILL"),
      salesOrderId: order.id,
      customerId: customer.id,
      billDate: data.deliveryDate,
      grossAmount: money(total.grossAmount),
      discountAmount: money(total.discountAmount),
      taxAmount: money(total.taxAmount),
      netAmount: money(total.netAmount),
      previousBalance: pending.total,
    },
  });
  await writeBillRevision(
    tx,
    ctx,
    bill.id,
    1,
    opts.fulfilment === "COUNTER" ? "Counter sale" : "Booked",
    lines,
    total.specialDiscount.toString(),
  );
  await writeAudit(tx, ctx.user, {
    action: "CREATE",
    entityType: "SalesOrder",
    entityId: order.id,
    newValue: {
      number: order.number,
      fulfilment: order.fulfilment,
      customerId: customer.id,
      deliveryDate: data.deliveryDate,
      lines: lines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        netAmount: l.netAmount,
        ...(l.customerDiscount ? { customerDiscount: l.discountValue } : {}),
      })),
      total: total.netAmount,
      companies: [...byCompany.keys()],
      credit: credit.over
        ? { over: credit.over, overrideBy: decision.override ? ctx.user.id : null }
        : null,
    },
    requestId: data.requestId,
  });
  // A discount typed (or cleared) on a line becomes the customer's own for that product.
  const saved = await savedDiscounts(
    tx,
    customer.id,
    lines.map((l) => l.productId),
  );
  const discountChanges = await saveDiscountChanges(
    tx,
    ctx,
    customer.id,
    lines.map((l) => ({
      productId: l.productId,
      before: saved.get(l.productId) ?? null,
      after: lineDiscount(l),
    })),
    order.id,
  );
  const names = new Map([...products.values()].map((p) => [p.id, p.name]));
  return {
    order,
    bill,
    customer,
    warehouseId,
    lines,
    total,
    credit,
    decision,
    names,
    discountChanges,
  };
}

export async function createSalesOrder(ctx: ServiceCtx, input: unknown): Promise<OrderResult> {
  assertCan(ctx.user.role, "operations.manage");
  const data = salesOrderSchema.parse(input);
  return ctx.db.$transaction(
    async (tx) => {
      if (data.requestId) {
        const existing = await tx.salesOrder.findUnique({
          where: { tenantId_requestId: { tenantId: ctx.user.tenantId, requestId: data.requestId } },
          include: { bill: true },
        });
        if (existing) {
          const credit = checkCredit({
            creditLimit: null,
            pending: 0,
            openOrders: 0,
            thisOrder: existing.bill?.netAmount.toString() ?? 0,
          });
          return {
            id: existing.id,
            number: existing.number,
            credit,
            needsCreditApproval: existing.needsCreditApproval,
            shortages: [],
          };
        }
      }
      const booked = await bookOrder(tx, ctx, data);
      return {
        id: booked.order.id,
        number: booked.order.number,
        credit: booked.credit,
        needsCreditApproval: booked.decision.needsCreditApproval,
        shortages: await shortages(
          tx,
          booked.warehouseId,
          booked.lines,
          booked.names,
          booked.order.id,
        ),
      };
    },
    { timeout: 30_000 },
  );
}

/**
 * A customer typed on the order (name, and a phone if known): the active customer with that phone,
 * else the customer with that name (names are unique, any capitals), otherwise a new retailer
 * created with the order, by anyone who may enter orders. A delivery
 * needs the customer's area (it decides the warehouse and the route).
 */
async function customerForNewOrder(
  tx: TenantTx,
  ctx: ServiceCtx,
  data: Pick<SalesOrderInput, "newCustomerName" | "newCustomerPhone" | "newCustomerAreaId">,
  fulfilment: "DELIVERY" | "COUNTER",
) {
  const phone = data.newCustomerPhone;
  if (phone) {
    const existing = await tx.customer.findFirst({
      where: { isActive: true, OR: [{ phone }, { whatsapp: phone }] },
      orderBy: { createdAt: "asc" },
    });
    if (existing) return existing;
  }
  // Names are unique (any capitals): a name already used is that customer, not a second one.
  const sameName = await customerWithName(tx, data.newCustomerName!);
  if (sameName && !sameName.isActive) throw new ServiceError(customerNameTaken(sameName));
  if (sameName)
    return found(await tx.customer.findUnique({ where: { id: sameName.id } }), "customer");
  if (fulfilment === "DELIVERY" && !data.newCustomerAreaId)
    throw new ServiceError("Choose the new customer's area, so the order can go on a route.");
  return createCustomerTx(
    tx,
    ctx,
    customerSchema.parse({
      name: data.newCustomerName,
      phone: phone ?? "",
      whatsapp: phone ?? "",
      type: "RETAILER",
      areaId: data.newCustomerAreaId ?? "",
    }),
  );
}

/** Edits a booked or planned order (until dispatch). Every edit adds a bill revision and is audited. */
export async function updateSalesOrder(
  ctx: ServiceCtx,
  id: string,
  input: unknown,
): Promise<OrderResult> {
  assertCan(ctx.user.role, "operations.manage");
  const data = salesOrderSchema.parse(input);
  return ctx.db.$transaction(
    async (tx) => {
      const before = found(
        await tx.salesOrder.findUnique({ where: { id }, include: { lines: true, bill: true } }),
        "order",
      );
      if (!isOpenOrder(before.status))
        throw new ServiceError(
          "Only booked or planned orders can be changed. After dispatch, use day-end entry.",
        );
      if (before.customerId !== data.customerId)
        throw new ServiceError(
          "The customer of an order cannot change. Cancel it and book a new one.",
        );
      const products = await loadProducts(
        tx,
        before.warehouseId,
        data.lines.map((l) => l.productId),
      );
      const lines = priceLines(products, data);
      const { total } = totalsWithSpecial(lines, data.specialDiscount);

      const customer = await tx.customer.findUniqueOrThrow({ where: { id: before.customerId } });
      const pending = await customerPending(tx, customer.id);
      const credit = checkCredit({
        creditLimit: customer.creditLimit?.toString() ?? null,
        pending: pending.total.toString(),
        openOrders: (await openOrdersTotal(tx, customer.id, id)).toString(),
        thisOrder: total.netAmount,
      });
      const decision = creditDecision(ctx, credit, data.allowOverCredit);

      // Discounts changed on this edit (compared with the order as it was, or for a product added
      // now, with the customer's saved one) become the customer's own.
      const beforeLine = new Map(before.lines.map((l) => [l.productId, lineDiscount(l)]));
      const saved = await savedDiscounts(
        tx,
        before.customerId,
        lines.filter((l) => !beforeLine.has(l.productId)).map((l) => l.productId),
      );
      const changes: DiscountChange[] = lines.map((l) => ({
        productId: l.productId,
        before: beforeLine.has(l.productId)
          ? beforeLine.get(l.productId)!
          : (saved.get(l.productId) ?? null),
        after: lineDiscount(l),
      }));
      await saveDiscountChanges(tx, ctx, before.customerId, changes, id);

      await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id } });
      await tx.salesOrderLine.createMany({
        data: lineRows(ctx, lines).map((l) => ({ ...l, salesOrderId: id })),
      });
      // A planned order moved to another day leaves its trip and goes back to booked.
      const leavesTrip =
        before.tripId !== null && before.deliveryDate.getTime() !== data.deliveryDate.getTime();
      const after = await tx.salesOrder.update({
        where: { id },
        data: {
          ...(leavesTrip ? { tripId: null, status: "BOOKED" as const } : {}),
          orderDate: data.orderDate,
          deliveryDate: data.deliveryDate,
          source: data.source,
          note: data.note,
          specialDiscount: money(total.specialDiscount),
          needsCreditApproval: decision.needsCreditApproval,
          creditOverrideById: decision.override ? ctx.user.id : null,
          creditOverrideAt: decision.override ? new Date() : null,
        },
      });
      const bill = before.bill!;
      const revision = bill.currentRevision + 1;
      await tx.bill.update({
        where: { id: bill.id },
        data: {
          billDate: data.deliveryDate,
          currentRevision: revision,
          grossAmount: money(total.grossAmount),
          discountAmount: money(total.discountAmount),
          taxAmount: money(total.taxAmount),
          netAmount: money(total.netAmount),
          previousBalance: pending.total,
        },
      });
      await writeBillRevision(
        tx,
        ctx,
        bill.id,
        revision,
        "Edited before dispatch",
        lines,
        total.specialDiscount.toString(),
      );
      await writeAudit(tx, ctx.user, {
        action: "UPDATE",
        entityType: "SalesOrder",
        entityId: id,
        oldValue: {
          deliveryDate: before.deliveryDate,
          lines: before.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
          total: bill.netAmount,
        },
        newValue: {
          deliveryDate: after.deliveryDate,
          lines: lines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            ...(l.customerDiscount ? { customerDiscount: l.discountValue } : {}),
          })),
          total: total.netAmount,
        },
      });
      const names = new Map([...products.values()].map((p) => [p.id, p.name]));
      return {
        id,
        number: after.number,
        credit,
        needsCreditApproval: decision.needsCreditApproval,
        shortages: await shortages(tx, before.warehouseId, lines, names, id),
      };
    },
    { timeout: 30_000 },
  );
}

export async function cancelSalesOrder(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const { id } = recordIdSchema.parse(input);
  return ctx.db.$transaction(async (tx) => {
    const order = found(
      await tx.salesOrder.findUnique({ where: { id }, include: { bill: true } }),
      "order",
    );
    if (!isOpenOrder(order.status))
      throw new ServiceError("Only booked or planned orders can be cancelled.");
    const after = await tx.salesOrder.update({
      where: { id },
      data: { status: "CANCELLED", needsCreditApproval: false, tripId: null },
    });
    // The bill was never posted (that happens at dispatch), so cancelling it touches no ledger.
    if (order.bill)
      await tx.bill.update({ where: { id: order.bill.id }, data: { status: "REVERSED" } });
    await writeAudit(tx, ctx.user, {
      action: "UPDATE",
      entityType: "SalesOrder",
      entityId: id,
      oldValue: { status: order.status },
      newValue: { status: "CANCELLED" },
    });
    return after;
  });
}

/** Owner allows an order that was booked past the customer's credit limit. */
export async function approveCreditOverride(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "orders.overrideCreditLimit");
  const { id } = recordIdSchema.parse(input);
  return ctx.db.$transaction(async (tx) => {
    const order = found(await tx.salesOrder.findUnique({ where: { id } }), "order");
    if (!order.needsCreditApproval) throw new ServiceError("This order does not need approval.");
    const after = await tx.salesOrder.update({
      where: { id },
      data: {
        needsCreditApproval: false,
        creditOverrideById: ctx.user.id,
        creditOverrideAt: new Date(),
      },
    });
    await writeAudit(tx, ctx.user, {
      action: "APPROVE",
      entityType: "SalesOrder",
      entityId: id,
      newValue: { creditOverride: true },
    });
    return after;
  });
}

// ───────────────────────── Reading ─────────────────────────

export type OrderFilters = {
  q?: string;
  status?: string;
  areaId?: string;
  needsApproval?: boolean;
  /** DELIVERY or COUNTER. */
  fulfilment?: string;
  /** Only orders with a customer's own discount on a line (or, before, a changed rate). */
  specialRate?: boolean;
  page: number;
} & DateRange;

const STATUSES: SalesOrderStatus[] = [
  "BOOKED",
  "PLANNED",
  "DISPATCHED",
  "DELIVERED",
  "PARTIALLY_DELIVERED",
  "RETURNED",
  "CANCELLED",
];

/** Orders by delivery date. Status "open" = booked or planned. */
export async function listSalesOrders(ctx: ServiceCtx, f: OrderFilters) {
  assertCan(ctx.user.role, "operations.manage");
  const number = searchNumber(f.q);
  const where: Prisma.SalesOrderWhereInput = {
    ...(f.status === "open"
      ? { status: { in: ["BOOKED", "PLANNED"] } }
      : f.status && STATUSES.includes(f.status as SalesOrderStatus)
        ? { status: f.status as SalesOrderStatus }
        : {}),
    ...(f.from || f.to
      ? { deliveryDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
      : {}),
    ...(f.areaId ? { customer: { areaId: f.areaId } } : {}),
    ...(f.needsApproval ? { needsCreditApproval: true } : {}),
    ...(f.specialRate
      ? {
          lines: {
            some: { OR: [{ standardRate: { not: null } }, { customerDiscount: true }] },
          },
        }
      : {}),
    ...(f.fulfilment === "DELIVERY" || f.fulfilment === "COUNTER"
      ? { fulfilment: f.fulfilment }
      : {}),
    // The order number, the customer (name, shop, phone, area) or a product on the order (code or
    // name); every word must match somewhere. Kept apart from the area filter above, which also
    // filters `customer`.
    ...(number !== undefined
      ? { OR: [{ number }, { customer: { phone: { contains: String(number) } } }] }
      : matchEveryWord(f.q, (w): Prisma.SalesOrderWhereInput[] => [
          { customer: { name: icontains(w) } },
          { customer: { shopName: icontains(w) } },
          { customer: { phone: phoneContains(w) } },
          { customer: { area: { name: icontains(w) } } },
          { lines: { some: { product: { code: icontains(w) } } } },
          { lines: { some: { product: { name: icontains(w) } } } },
        ])),
  };
  const [rows, total, sums] = await Promise.all([
    ctx.db.salesOrder.findMany({
      where,
      orderBy: [{ deliveryDate: "desc" }, { number: "desc" }],
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        customer: { select: { name: true, shopName: true, area: { select: { name: true } } } },
        bill: { select: { id: true, number: true, netAmount: true } },
        lines: { select: { quantity: true } },
      },
    }),
    ctx.db.salesOrder.count({ where }),
    ctx.db.bill.aggregate({ where: { salesOrder: where }, _sum: { netAmount: true } }),
  ]);
  return {
    ...paged(
      rows.map(({ lines, ...o }) => ({
        ...o,
        quantity: lines.reduce((s, l) => s + l.quantity, 0),
      })),
      total,
      f.page,
    ),
    totalAmount: sums._sum.netAmount ?? new Prisma.Decimal(0),
  };
}

export async function getSalesOrder(ctx: ServiceCtx, id: string) {
  assertCan(ctx.user.role, "operations.manage");
  const order = found(
    await ctx.db.salesOrder.findUnique({
      where: { id },
      include: {
        customer: { include: { area: { select: { name: true } } } },
        warehouse: { select: { name: true } },
        trip: { select: { id: true, number: true, tripDate: true } },
        // Taken with the order (a counter sale's "paid now"), to correct the sale.
        payments: {
          where: { status: "POSTED" },
          select: {
            amount: true,
            method: true,
            reference: true,
            cheque: { select: { chequeNo: true, bankName: true, chequeDate: true } },
          },
        },
        lines: {
          include: {
            product: { select: { code: true, name: true } },
            company: { select: { name: true } },
          },
          orderBy: [{ company: { name: "asc" } }, { product: { code: "asc" } }],
        },
        bill: {
          include: {
            revisions: {
              orderBy: { revision: "desc" },
              select: { revision: true, reason: true, netAmount: true, createdAt: true },
            },
          },
        },
      },
    }),
    "order",
  );
  const positions = isOpenOrder(order.status)
    ? await stockPositions(
        ctx.db,
        order.warehouseId,
        order.lines.map((l) => l.productId),
        order.id,
      )
    : new Map();
  return {
    ...order,
    lines: order.lines.map((l) => ({
      ...l,
      available: positions.get(l.productId)?.available ?? null,
    })),
  };
}

// ───────────────────────── Order entry screen ─────────────────────────

/** Customers for the picker (name, shop, phone, area). */
export function customersForOrders(ctx: ServiceCtx) {
  assertCan(ctx.user.role, "operations.manage");
  return ctx.db.customer.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      shopName: true,
      phone: true,
      area: { select: { name: true, warehouseId: true } },
    },
  });
}

/**
 * Everything the order screen needs once a customer is chosen: pending (total and per company),
 * credit limit and open orders, the warehouse's products with prices and available stock, and the
 * customer's last order for "repeat last order".
 */
export async function orderEntryContext(
  ctx: ServiceCtx,
  customerId: string,
  opts: { warehouseId?: string; excludeOrderId?: string } = {},
) {
  assertCan(ctx.user.role, "operations.manage");
  // No customer id: a new customer typed on the order (nothing owed yet; the warehouse is given).
  const customer = customerId
    ? found(
        await ctx.db.customer.findUnique({
          where: { id: customerId },
          include: { area: { select: { name: true, warehouseId: true } } },
        }),
        "customer",
      )
    : null;
  const warehouseId = customer?.area?.warehouseId ?? opts.warehouseId ?? null;
  const [pending, openOrders, companies, posted] = await Promise.all([
    customer ? customerPending(ctx.db, customer.id) : { total: new Prisma.Decimal(0) },
    customer ? openOrdersTotal(ctx.db, customer.id, opts.excludeOrderId) : new Prisma.Decimal(0),
    ctx.db.company.findMany({ select: { id: true, name: true } }),
    opts.excludeOrderId ? postedCounterSale(ctx, opts.excludeOrderId) : null,
  ]);
  const companyName = new Map(companies.map((c) => [c.id, c.name]));
  // Correcting a counter sale: show the balance and the stock as they were before it (its bill,
  // its payment and its stock are put back when it is saved again).
  if (posted) pending.total = pending.total.sub(posted.ledger);

  let products: {
    id: string;
    code: string;
    name: string;
    companyId: string;
    companyName: string;
    saleRate: string;
    discountType: DiscountType;
    discountValue: string;
    tiers: { minQuantity: number; discountType: DiscountType; discountValue: string }[];
    available: number;
    onHand: number;
    /** This customer's own discount per dozen on the product (null = the product's discount). */
    customerDiscount: string | null;
    /** Sold in whole dozens only (no 0.5). */
    wholeDozensOnly: boolean;
  }[] = [];
  if (warehouseId) {
    const rows = await ctx.db.product.findMany({
      where: { isActive: true, company: { warehouseId, isActive: true } },
      include: { discountTiers: { orderBy: { minQuantity: "asc" } } },
      orderBy: { code: "asc" },
    });
    const [positions, discounts] = await Promise.all([
      stockPositions(ctx.db, warehouseId, undefined, opts.excludeOrderId),
      customer ? savedDiscounts(ctx.db, customer.id) : new Map<string, Prisma.Decimal>(),
    ]);
    products = rows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      companyId: p.companyId,
      companyName: companyName.get(p.companyId) ?? "",
      saleRate: p.saleRate.toFixed(2),
      discountType: p.discountType as DiscountType,
      discountValue: p.discountValue.toFixed(2),
      tiers: p.discountTiers.map((t) => ({
        minQuantity: t.minQuantity,
        discountType: t.discountType as DiscountType,
        discountValue: t.discountValue.toFixed(2),
      })),
      available: (positions.get(p.id)?.available ?? 0) + (posted?.stock.get(p.id) ?? 0),
      onHand: (positions.get(p.id)?.onHand ?? 0) + (posted?.stock.get(p.id) ?? 0),
      customerDiscount: discounts.get(p.id)?.toFixed(2) ?? null,
      wholeDozensOnly: p.wholeDozensOnly,
    }));
  }

  const last = !customer
    ? null
    : await ctx.db.salesOrder.findFirst({
        where: {
          customerId,
          status: { not: "CANCELLED" },
          ...(opts.excludeOrderId ? { id: { not: opts.excludeOrderId } } : {}),
        },
        orderBy: [{ orderDate: "desc" }, { number: "desc" }],
        include: { lines: { select: { productId: true, quantity: true } } },
      });

  return {
    customer: customer
      ? {
          id: customer.id,
          name: customer.name,
          shopName: customer.shopName,
          areaName: customer.area?.name ?? null,
          creditLimit: customer.creditLimit?.toFixed(2) ?? null,
          isFlagged: customer.isFlagged,
          flagReason: customer.flagReason,
        }
      : {
          id: "",
          name: "New customer",
          shopName: null,
          areaName: null,
          creditLimit: null,
          isFlagged: false,
          flagReason: null,
        },
    warehouseId,
    pending: pending.total.toFixed(2),
    openOrders: openOrders.toFixed(2),
    products,
    lastOrder: last
      ? {
          number: last.number,
          orderDate: last.orderDate.toISOString().slice(0, 10),
          lines: last.lines,
        }
      : null,
  };
}

export type OrderEntryContext = Awaited<ReturnType<typeof orderEntryContext>>;

/**
 * What a posted counter sale still adds up to: its bill and its own payments in the customer
 * ledger (net) and the packets it took out of stock. Null for any other order.
 */
async function postedCounterSale(ctx: ServiceCtx, orderId: string) {
  const order = await ctx.db.salesOrder.findUnique({
    where: { id: orderId },
    select: {
      fulfilment: true,
      status: true,
      bill: { select: { id: true } },
      payments: { select: { id: true } },
    },
  });
  if (!order || order.fulfilment !== "COUNTER" || order.status !== "DELIVERED" || !order.bill)
    return null;
  const [ledger, stock] = await Promise.all([
    ctx.db.ledgerEntry.aggregate({
      where: {
        partyType: "CUSTOMER",
        OR: [
          { referenceType: "Bill", referenceId: order.bill.id },
          {
            referenceType: "CustomerPayment",
            referenceId: { in: order.payments.map((p) => p.id) },
          },
        ],
      },
      _sum: { debit: true, credit: true },
    }),
    ctx.db.stockMovement.groupBy({
      by: ["productId"],
      where: { referenceType: "SalesOrder", referenceId: orderId, bucket: "SALEABLE" },
      _sum: { quantity: true },
    }),
  ]);
  return {
    ledger: new Prisma.Decimal(ledger._sum.debit ?? 0).sub(ledger._sum.credit ?? 0),
    /** Packets to add back (the sale's movements are negative). */
    stock: new Map(stock.map((g) => [g.productId, -(g._sum.quantity ?? 0)])),
  };
}

/** Number and customer of an order, for the "saved" notice after "Save and enter next". */
export function getOrderSummary(ctx: ServiceCtx, id: string) {
  assertCan(ctx.user.role, "operations.manage");
  return ctx.db.salesOrder.findUnique({
    where: { id },
    select: { id: true, number: true, customer: { select: { name: true } } },
  });
}

/**
 * The goods that came back from a delivered order (returned at day-end), to book them again as a
 * new order (e.g. on the next trip). Null when nothing came back.
 */
export async function returnedGoods(ctx: ServiceCtx, orderId: string) {
  assertCan(ctx.user.role, "operations.manage");
  const order = await ctx.db.salesOrder.findUnique({
    where: { id: orderId },
    include: { lines: { where: { returnedQuantity: { gt: 0 } }, orderBy: { id: "asc" } } },
  });
  if (!order || order.lines.length === 0) return null;
  return {
    number: order.number,
    customerId: order.customerId,
    warehouseId: order.warehouseId,
    lines: order.lines.map((l) => ({
      productId: l.productId,
      quantity: l.returnedQuantity,
      // The customer's own discount on that order (blank: the product's discount applies).
      discount: l.customerDiscount ? l.discountValue.toFixed(2) : "",
    })),
  };
}

/** Returned goods are sent again once, for the same customer. */
async function assertCanResend(tx: TenantTx, orderId: string, customerId: string) {
  const [from, already] = await Promise.all([
    tx.salesOrder.findUnique({
      where: { id: orderId },
      select: { number: true, customerId: true, lines: { where: { returnedQuantity: { gt: 0 } } } },
    }),
    tx.salesOrder.findFirst({
      where: { resentFromId: orderId, status: { not: "CANCELLED" } },
      select: { number: true },
    }),
  ]);
  if (!from || from.lines.length === 0)
    throw new ServiceError("That order has no returned goods to send again.");
  if (from.customerId !== customerId)
    throw new ServiceError(
      `The returned goods of order #${from.number} belong to another customer.`,
    );
  if (already)
    throw new ServiceError(
      `The returned goods of order #${from.number} were already sent again on order #${already.number}.`,
    );
}

import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { TripStatus } from "@/generated/prisma/enums";
import { byRoute, loadByProduct } from "@/lib/delivery";
import { recordIdSchema } from "@/lib/validation/master";
import { icontains, matchEveryWord, searchNumber } from "@/lib/list-params";
import {
  tripDriverSchema,
  tripOrderSchema,
  tripOrdersSchema,
  tripSchema,
} from "@/lib/validation/delivery";

import { writeAudit } from "../../audit";
import { assertCan } from "../../auth/permissions";
import type { TenantTx } from "../../db/tenant";
import { ServiceError } from "../errors";
import { PAGE_SIZE, paged, type ServiceCtx } from "../master/common";
import { customerBalances } from "../master/opening-balances";
import { found, nextDocumentNumber, reverseLedgerFor } from "../posting";
import type { DateRange } from "../purchasing/filters";
import { postOrderBill, shortageNotes, stockOut, stockShortages } from "../sales/post-bill";
import { bookOrder } from "../sales/orders";
import { businessToday } from "@/lib/dates";

// Delivery trips (SPEC §7, Phase 1): staff put a day's booked orders on a bike with a driver (the
// orders become Planned), print the loading sheet and bills, then dispatch. Dispatch, in one
// transaction:
//  - takes the stock out (oldest batches first), also past what is on hand (stock goes below
//    zero until the purchase is entered; recorded in the audit);
//  - posts each bill to the customer ledger, one entry per company slice, and freezes its
//    "previous pending" (overall and per company) for printing;
//  - marks the orders Dispatched.
// Load suggestions, drag-and-drop planning and stop order come in Phase 2.

const D = (v: Prisma.Decimal | number | string) => new Prisma.Decimal(v);

/** The bike, the driver and the orders for a new trip, all checked. */
async function checkTripParts(
  tx: TenantTx,
  input: { tripDate: Date; bikeId: string; driverId: string | null; orderIds: string[] },
  tripWarehouseId?: string,
) {
  const [bike, driver, orders] = await Promise.all([
    tx.bike.findUnique({ where: { id: input.bikeId } }),
    input.driverId ? tx.staff.findUnique({ where: { id: input.driverId } }) : null,
    tx.salesOrder.findMany({
      where: { id: { in: input.orderIds } },
      select: { id: true, number: true, status: true, deliveryDate: true, warehouseId: true },
    }),
  ]);
  if (!bike || !bike.isActive) throw new ServiceError("Choose an active bike.");
  if (input.driverId && (!driver || !driver.isActive))
    throw new ServiceError("Choose an active driver.");
  if (orders.length !== input.orderIds.length)
    throw new ServiceError("Some of the ticked orders were not found. Reload the page.");
  for (const o of orders) {
    if (o.status !== "BOOKED")
      throw new ServiceError(
        `Order #${o.number} is not waiting for delivery (it may already be on a trip).`,
      );
  }
  const warehouseId = tripWarehouseId ?? bike.warehouseId ?? orders[0]?.warehouseId;
  const elsewhere = orders.find((o) => o.warehouseId !== warehouseId);
  if (elsewhere)
    throw new ServiceError(
      `Order #${elsewhere.number} is delivered from another warehouse than this bike's.`,
    );
  return { bike, driver, orders, warehouseId: warehouseId! };
}

export async function createTrip(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = tripSchema.parse(input);
  return ctx.db.$transaction(async (tx) => {
    if (data.requestId) {
      const existing = await tx.deliveryTrip.findUnique({
        where: { tenantId_requestId: { tenantId: ctx.user.tenantId, requestId: data.requestId } },
      });
      if (existing) return existing;
    }
    const { warehouseId } = await checkTripParts(tx, data);
    const trip = await tx.deliveryTrip.create({
      data: {
        tenantId: ctx.user.tenantId,
        number: await nextDocumentNumber(tx, ctx, "DELIVERY_TRIP"),
        tripDate: data.tripDate,
        warehouseId,
        bikeId: data.bikeId,
        driverId: data.driverId,
        note: data.note,
        requestId: data.requestId,
        createdById: ctx.user.id,
      },
    });
    const moved = await planOrders(tx, trip.id, data.orderIds, trip.tripDate);
    await writeAudit(tx, ctx.user, {
      action: "CREATE",
      entityType: "DeliveryTrip",
      entityId: trip.id,
      newValue: { ...trip, orderIds: data.orderIds, ...(moved.length ? { movedDate: moved } : {}) },
      requestId: data.requestId,
    });
    return trip;
  });
}

/**
 * Booked → Planned on this trip. The status condition stops two trips taking the same order. An
 * order booked for another day (one that did not go out, or one sent early) moves to the trip's
 * day; returns those moves for the audit.
 */
async function planOrders(tx: TenantTx, tripId: string, orderIds: string[], tripDate: Date) {
  const moved = await tx.salesOrder.findMany({
    where: { id: { in: orderIds }, status: "BOOKED", deliveryDate: { not: tripDate } },
    select: { number: true, deliveryDate: true },
  });
  const { count } = await tx.salesOrder.updateMany({
    where: { id: { in: orderIds }, status: "BOOKED" },
    data: { status: "PLANNED", tripId, deliveryDate: tripDate },
  });
  if (count !== orderIds.length)
    throw new ServiceError("Some orders were just put on another trip. Reload the page.");
  return moved.map((o) => ({ order: o.number, from: o.deliveryDate, to: tripDate }));
}

async function plannedTrip(tx: TenantTx, id: string) {
  const trip = found(await tx.deliveryTrip.findUnique({ where: { id } }), "trip");
  if (trip.status !== "PLANNED")
    throw new ServiceError("This trip has already left; its orders can no longer change.");
  return trip;
}

export async function addOrdersToTrip(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = tripOrdersSchema.parse(input);
  return ctx.db.$transaction(async (tx) => {
    const trip = await plannedTrip(tx, data.tripId);
    await checkTripParts(tx, { ...trip, orderIds: data.orderIds }, trip.warehouseId);
    const moved = await planOrders(tx, trip.id, data.orderIds, trip.tripDate);
    await writeAudit(tx, ctx.user, {
      action: "UPDATE",
      entityType: "DeliveryTrip",
      entityId: trip.id,
      newValue: { addedOrderIds: data.orderIds, ...(moved.length ? { movedDate: moved } : {}) },
    });
  });
}

/** Sets or changes the driver (or clears it) until the trip's day-end is done. */
export async function setTripDriver(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = tripDriverSchema.parse(input);
  return ctx.db.$transaction(async (tx) => {
    const trip = found(await tx.deliveryTrip.findUnique({ where: { id: data.tripId } }), "trip");
    if (trip.status !== "PLANNED" && trip.status !== "DISPATCHED")
      throw new ServiceError("The driver can no longer change: this trip's day-end is done.");
    if (data.driverId) {
      const driver = await tx.staff.findUnique({ where: { id: data.driverId } });
      if (!driver || !driver.isActive) throw new ServiceError("Choose an active driver.");
    }
    if (trip.driverId === data.driverId) return trip;
    const after = await tx.deliveryTrip.update({
      where: { id: trip.id },
      data: { driverId: data.driverId },
    });
    await writeAudit(tx, ctx.user, {
      action: "UPDATE",
      entityType: "DeliveryTrip",
      entityId: trip.id,
      oldValue: { driverId: trip.driverId },
      newValue: { driverId: data.driverId },
    });
    return after;
  });
}

export async function removeOrderFromTrip(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = tripOrderSchema.parse(input);
  return ctx.db.$transaction(async (tx) => {
    const trip = await plannedTrip(tx, data.tripId);
    const { count } = await tx.salesOrder.updateMany({
      where: { id: data.orderId, tripId: trip.id, status: "PLANNED" },
      data: { status: "BOOKED", tripId: null },
    });
    if (count === 0) throw new ServiceError("This order is not on this trip.");
    await writeAudit(tx, ctx.user, {
      action: "UPDATE",
      entityType: "DeliveryTrip",
      entityId: trip.id,
      newValue: { removedOrderId: data.orderId },
    });
  });
}

/** Calls off a planned trip; its orders go back to booked. */
export async function cancelTrip(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const { id } = recordIdSchema.parse(input);
  return ctx.db.$transaction(async (tx) => {
    const trip = await plannedTrip(tx, id);
    await tx.salesOrder.updateMany({
      where: { tripId: id, status: "PLANNED" },
      data: { status: "BOOKED", tripId: null },
    });
    await tx.deliveryTrip.update({ where: { id }, data: { status: "CANCELLED" } });
    await writeAudit(tx, ctx.user, {
      action: "UPDATE",
      entityType: "DeliveryTrip",
      entityId: id,
      oldValue: { status: trip.status },
      newValue: { status: "CANCELLED" },
    });
  });
}

// ───────────────────────── Dispatch ─────────────────────────

export async function dispatchTrip(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const { id } = recordIdSchema.parse(input);
  return ctx.db.$transaction(
    async (tx) => {
      const trip = await plannedTrip(tx, id);
      const orders = await tx.salesOrder.findMany({
        where: { tripId: id, status: "PLANNED" },
        orderBy: { number: "asc" },
        include: { lines: { include: { product: { select: { name: true } } } }, bill: true },
      });
      if (orders.length === 0) throw new ServiceError("Add at least one order before dispatch.");
      const waiting = orders.filter((o) => o.needsCreditApproval);
      if (waiting.length > 0)
        throw new ServiceError(
          `Order ${waiting.map((o) => `#${o.number}`).join(", ")} ${waiting.length === 1 ? "waits" : "wait"} for the owner to allow it past the credit limit. Approve or remove ${waiting.length === 1 ? "it" : "them"} first.`,
        );

      // More than is on hand is allowed (a purchase not entered yet); it is noted in the audit.
      const allLines = orders.flatMap((o) => o.lines);
      const beyondStock = await stockShortages(tx, trip.warehouseId, allLines);
      const load = loadByProduct(allLines);

      // Claim the trip first, so a double click cannot dispatch it twice.
      const claimed = await tx.deliveryTrip.updateMany({
        where: { id, status: "PLANNED" },
        data: { status: "DISPATCHED", dispatchedAt: new Date() },
      });
      if (claimed.count === 0) throw new ServiceError("This trip was already dispatched.");

      const batchLeft = new Map<string, { id: string; available: number }[]>();
      for (const order of orders) {
        for (const line of order.lines) {
          await stockOut(
            tx,
            ctx,
            {
              productId: line.productId,
              warehouseId: trip.warehouseId,
              quantity: line.quantity,
              orderId: order.id,
              at: trip.tripDate,
            },
            batchLeft,
          );
        }
        await postOrderBill(tx, ctx, order, trip.tripDate);
        await tx.salesOrder.update({ where: { id: order.id }, data: { status: "DISPATCHED" } });
      }
      await writeAudit(tx, ctx.user, {
        action: "POST",
        entityType: "DeliveryTrip",
        entityId: id,
        oldValue: { status: "PLANNED" },
        newValue: {
          status: "DISPATCHED",
          orders: orders.map((o) => ({ id: o.id, number: o.number, bill: o.bill?.netAmount })),
          load: Object.fromEntries(load),
          ...(beyondStock.length ? { sentBeyondStock: shortageNotes(beyondStock) } : {}),
        },
      });
      return { orders: orders.length };
    },
    // Serializable: two trips dispatched at once must not both take the same stock.
    { timeout: 60_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/**
 * Takes a dispatched trip back to Planned so its orders and stops can be changed, then dispatched
 * again (e.g. a wrong order was loaded). Only before any day-end is entered: undo those first.
 * Nothing posted is edited (CLAUDE.md rule 2): each order's stock movements get mirror movements
 * and its bill's ledger entry is reversed, dated on the trip day, so that day's figures read as if
 * it had not been dispatched; the bills are unposted until the next dispatch.
 */
export async function undoDispatch(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "payments.manage");
  const { id } = recordIdSchema.parse(input);
  return ctx.db.$transaction(
    async (tx) => {
      const trip = found(await tx.deliveryTrip.findUnique({ where: { id } }), "trip");
      if (trip.status === "PLANNED") throw new ServiceError("This trip has not been dispatched.");
      const orders = await tx.salesOrder.findMany({
        where: { tripId: id, status: { not: "CANCELLED" } },
        orderBy: { number: "asc" },
        include: { bill: true },
      });
      const reconciled = orders.filter((o) => o.reconciledAt || o.status !== "DISPATCHED");
      if (trip.status !== "DISPATCHED" || reconciled.length > 0)
        throw new ServiceError(
          `Day-end is already entered for order ${reconciled.map((o) => `#${o.number}`).join(", ") || "this trip"}. Undo that day-end first, then undo the dispatch.`,
        );
      const paid = await tx.customerPayment.findFirst({
        where: { salesOrderId: { in: orders.map((o) => o.id) }, status: "POSTED" },
        select: { number: true },
      });
      if (paid)
        throw new ServiceError(
          `Payment #${paid.number} was taken against an order on this trip. Reverse it first.`,
        );

      const claimed = await tx.deliveryTrip.updateMany({
        where: { id, status: "DISPATCHED" },
        data: { status: "PLANNED", dispatchedAt: null },
      });
      if (claimed.count === 0) throw new ServiceError("This trip is no longer dispatched.");
      const note = `Trip #${trip.number} dispatch undone`;

      for (const order of orders) {
        const moves = await tx.stockMovement.findMany({
          where: {
            referenceType: "SalesOrder",
            referenceId: order.id,
            type: "DISPATCH",
            reversedBy: { none: {} },
          },
        });
        for (const m of moves)
          await tx.stockMovement.create({
            data: {
              tenantId: ctx.user.tenantId,
              type: "REVERSAL",
              productId: m.productId,
              warehouseId: m.warehouseId,
              batchId: m.batchId,
              bucket: m.bucket,
              quantity: -m.quantity,
              occurredAt: m.occurredAt,
              referenceType: "SalesOrder",
              referenceId: order.id,
              reversalOfId: m.id,
              note,
              createdById: ctx.user.id,
            },
          });
        if (order.bill) {
          await reverseLedgerFor(
            tx,
            ctx,
            { type: "Bill", id: order.bill.id },
            trip.tripDate,
            `Bill #${order.bill.number}: ${note}`,
          );
          await tx.bill.update({ where: { id: order.bill.id }, data: { postedAt: null } });
        }
        await tx.salesOrder.update({ where: { id: order.id }, data: { status: "PLANNED" } });
      }
      await writeAudit(tx, ctx.user, {
        action: "REVERSE",
        entityType: "DeliveryTrip",
        entityId: id,
        oldValue: { status: "DISPATCHED" },
        newValue: { status: "PLANNED", orders: orders.map((o) => o.number) },
      });
      return { orders: orders.length };
    },
    { timeout: 60_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

// ───────────────────────── Reading ─────────────────────────

const TRIP_STATUSES: TripStatus[] = ["PLANNED", "DISPATCHED", "RECONCILED", "CANCELLED"];

export async function listTrips(
  ctx: ServiceCtx,
  f: { status?: string; q?: string; page: number } & DateRange,
) {
  assertCan(ctx.user.role, "operations.manage");
  const where: Prisma.DeliveryTripWhereInput = {
    ...(searchNumber(f.q) !== undefined
      ? { number: searchNumber(f.q) }
      : matchEveryWord(f.q, (w): Prisma.DeliveryTripWhereInput[] => [
          { bike: { name: icontains(w) } },
          { driver: { name: icontains(w) } },
          { orders: { some: { customer: { name: icontains(w) } } } },
        ])),
    ...(f.status === "open"
      ? { status: { in: ["PLANNED", "DISPATCHED"] } }
      : f.status && TRIP_STATUSES.includes(f.status as TripStatus)
        ? { status: f.status as TripStatus }
        : {}),
    ...(f.from || f.to
      ? { tripDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
      : {}),
  };
  const [rows, total] = await Promise.all([
    ctx.db.deliveryTrip.findMany({
      where,
      orderBy: [{ tripDate: "desc" }, { number: "desc" }],
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        bike: { select: { name: true, capacity: true } },
        driver: { select: { name: true } },
        orders: {
          select: {
            reconciledAt: true,
            bill: { select: { netAmount: true } },
            lines: { select: { quantity: true } },
          },
        },
      },
    }),
    ctx.db.deliveryTrip.count({ where }),
  ]);
  return paged(
    rows.map(({ orders, ...t }) => ({
      ...t,
      orderCount: orders.length,
      reconciledCount: orders.filter((o) => o.reconciledAt).length,
      load: orders.reduce((s, o) => s + o.lines.reduce((a, l) => a + l.quantity, 0), 0),
      billTotal: orders.reduce((s, o) => s.add(o.bill?.netAmount ?? 0), D(0)),
    })),
    total,
    f.page,
  );
}

export async function getTrip(ctx: ServiceCtx, id: string) {
  assertCan(ctx.user.role, "operations.manage");
  const trip = found(
    await ctx.db.deliveryTrip.findUnique({
      where: { id },
      include: {
        warehouse: { select: { name: true } },
        bike: { select: { name: true, capacity: true } },
        driver: { select: { name: true, phone: true } },
        orders: {
          include: {
            customer: {
              select: {
                name: true,
                shopName: true,
                address: true,
                phone: true,
                routeSequence: true,
                area: { select: { name: true, sortOrder: true } },
              },
            },
            bill: {
              select: {
                id: true,
                number: true,
                netAmount: true,
                previousBalance: true,
                postedAt: true,
              },
            },
            lines: {
              include: {
                product: { select: { code: true, name: true, shortName: true } },
                company: { select: { name: true } },
              },
            },
            payments: {
              where: { status: "POSTED" },
              select: { method: true, amount: true },
            },
          },
        },
      },
    }),
    "trip",
  );
  // Stops: by area (route order), then customer.
  const orders = [...trip.orders]
    .filter((o) => o.status !== "CANCELLED")
    .sort(byRoute)
    .map((o) => {
      const collected = { CASH: D(0), CHEQUE: D(0), ONLINE: D(0) };
      for (const p of o.payments) collected[p.method] = collected[p.method].add(p.amount);
      return {
        ...o,
        quantity: o.lines.reduce((s, l) => s + l.quantity, 0),
        delivered: o.lines.reduce(
          (s, l) => s + l.quantity - l.returnedQuantity - l.damagedQuantity,
          0,
        ),
        collected,
      };
    });

  // Loading sheet: product totals, by company.
  const products = new Map<
    string,
    { productId: string; code: string; name: string; companyName: string; quantity: number }
  >();
  for (const l of orders.flatMap((o) => o.lines)) {
    const p = products.get(l.productId) ?? {
      productId: l.productId,
      code: l.product.code,
      name: l.product.name,
      companyName: l.company.name,
      quantity: 0,
    };
    p.quantity += l.quantity;
    products.set(l.productId, p);
  }
  const load = [...products.values()].sort(
    (a, b) => a.companyName.localeCompare(b.companyName) || a.code.localeCompare(b.code),
  );
  const totals = {
    load: load.reduce((s, p) => s + p.quantity, 0),
    bills: orders.reduce((s, o) => s.add(o.bill?.netAmount ?? 0), D(0)),
    cash: orders.reduce((s, o) => s.add(o.collected.CASH), D(0)),
    cheque: orders.reduce((s, o) => s.add(o.collected.CHEQUE), D(0)),
    online: orders.reduce((s, o) => s.add(o.collected.ONLINE), D(0)),
  };
  return { ...trip, orders, load, totals };
}

export type TripView = Awaited<ReturnType<typeof getTrip>>;

/**
 * The driver's sheet: every stop in visiting order with its products and what the customer owes,
 * for the driver to fill in by hand (returned, damaged, payment) and the office to enter at day-end.
 * Previous balance as on the bill: frozen on the bill from dispatch, the live balance before it
 * (this bill is not in the ledger yet then). Amounts owed only, never costs or margins.
 */
export async function getDriverSheet(ctx: ServiceCtx, id: string) {
  const trip = await getTrip(ctx, id);
  const live = await customerBalances(ctx.db, [
    ...new Set(trip.orders.filter((o) => !o.bill?.postedAt).map((o) => o.customerId)),
  ]);
  const stops = trip.orders.map((o) => {
    const bill = D(o.bill?.netAmount ?? 0);
    const previous = o.bill?.postedAt
      ? D(o.bill.previousBalance)
      : (live.get(o.customerId) ?? D(0));
    const lines = [...o.lines].sort(
      (a, b) =>
        a.company.name.localeCompare(b.company.name) ||
        a.product.code.localeCompare(b.product.code),
    );
    return { ...o, lines, amounts: { bill, previous, due: previous.add(bill) } };
  });
  const totals = {
    bills: stops.reduce((s, o) => s.add(o.amounts.bill), D(0)),
    due: stops.reduce((s, o) => s.add(o.amounts.due), D(0)),
  };
  return { ...trip, stops, sheetTotals: totals };
}

/** Booked orders for a delivery date (optionally one warehouse), for planning a trip. */
/**
 * Booked orders that can go on a trip for `date`: that day's first, then those booked for another
 * day (not sent yet, or to send early), marked with their date; they move to the trip's day.
 */
export async function bookedOrdersFor(ctx: ServiceCtx, date: Date, warehouseId?: string) {
  assertCan(ctx.user.role, "operations.manage");
  const rows = await ctx.db.salesOrder.findMany({
    where: { status: "BOOKED", ...(warehouseId ? { warehouseId } : {}) },
    include: {
      customer: {
        select: {
          name: true,
          shopName: true,
          routeSequence: true,
          area: { select: { name: true, sortOrder: true } },
        },
      },
      warehouse: { select: { name: true } },
      bill: { select: { netAmount: true } },
      lines: { select: { quantity: true } },
    },
  });
  return rows
    .map((o) => ({
      id: o.id,
      number: o.number,
      warehouseId: o.warehouseId,
      warehouseName: o.warehouse.name,
      customerName: o.customer.name,
      shopName: o.customer.shopName,
      areaName: o.customer.area?.name ?? null,
      areaSort: o.customer.area?.sortOrder ?? 999,
      routeSequence: o.customer.routeSequence,
      needsCreditApproval: o.needsCreditApproval,
      quantity: o.lines.reduce((s, l) => s + l.quantity, 0),
      amount: o.bill?.netAmount ?? D(0),
      /** Booked for another day (YYYY-MM-DD), or null for this day. */
      otherDate:
        o.deliveryDate.getTime() === date.getTime()
          ? null
          : o.deliveryDate.toISOString().slice(0, 10),
    }))
    .sort(
      (a, b) =>
        Number(a.otherDate !== null) - Number(b.otherDate !== null) ||
        (a.otherDate ?? "").localeCompare(b.otherDate ?? "") ||
        a.warehouseName.localeCompare(b.warehouseName) ||
        a.areaSort - b.areaSort ||
        (a.areaName ?? "").localeCompare(b.areaName ?? "") ||
        (a.routeSequence ?? 9999) - (b.routeSequence ?? 9999) ||
        a.customerName.localeCompare(b.customerName),
    );
}

/** Active bikes (with their usual driver) and staff who can drive, for the trip form. */
export async function tripFormOptions(ctx: ServiceCtx) {
  assertCan(ctx.user.role, "operations.manage");
  const [bikes, staff] = await Promise.all([
    ctx.db.bike.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        capacity: true,
        driverId: true,
        warehouse: { select: { id: true, name: true } },
      },
    }),
    ctx.db.staff.findMany({
      where: { isActive: true },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      select: { id: true, name: true, role: true },
    }),
  ]);
  return { bikes, staff };
}

/**
 * Goods returned at day-end (returned or partly delivered orders of this warehouse, last 60 days)
 * that have not been sent again yet: offered on a planned trip to send again.
 */
export async function returnsToResend(ctx: ServiceCtx, warehouseId: string, tripDate: Date) {
  assertCan(ctx.user.role, "operations.manage");
  const since = new Date(tripDate.getTime() - 60 * 86_400_000);
  const rows = await ctx.db.salesOrder.findMany({
    where: {
      warehouseId,
      status: { in: ["RETURNED", "PARTIALLY_DELIVERED"] },
      deliveryDate: { gte: since, lte: tripDate },
      lines: { some: { returnedQuantity: { gt: 0 } } },
    },
    orderBy: [{ deliveryDate: "desc" }, { number: "desc" }],
    include: {
      customer: { select: { name: true, shopName: true, area: { select: { name: true } } } },
      warehouse: { select: { name: true } },
      lines: { where: { returnedQuantity: { gt: 0 } } },
    },
  });
  const resent = new Set(
    (
      await ctx.db.salesOrder.findMany({
        where: { resentFromId: { in: rows.map((o) => o.id) }, status: { not: "CANCELLED" } },
        select: { resentFromId: true },
      })
    ).map((o) => o.resentFromId),
  );
  return rows
    .filter((o) => !resent.has(o.id))
    .map((o) => ({
      id: o.id,
      number: o.number,
      warehouseId: o.warehouseId,
      warehouseName: o.warehouse.name,
      customerName: o.customer.name,
      shopName: o.customer.shopName,
      areaName: o.customer.area?.name ?? null,
      needsCreditApproval: false,
      quantity: o.lines.reduce((s, l) => s + l.returnedQuantity, 0),
      // What the returned goods were billed at (the line's amount per packet).
      amount: o.lines
        .reduce(
          (s, l) => s.add(l.netAmount.mul(l.returnedQuantity).div(Math.max(l.quantity, 1))),
          D(0),
        )
        .toFixed(2),
      returnedOn: o.deliveryDate.toISOString().slice(0, 10),
    }));
}

/**
 * Sends returned goods again on a planned trip: for each ticked returned order, a new order for
 * the same customer with exactly the returned quantities (and their discounts), dated the trip's
 * day and planned on it. The earlier order, its bill and stock stay as they are.
 */
export async function resendReturnsOnTrip(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = tripOrdersSchema.parse(input);
  return ctx.db.$transaction(
    async (tx) => {
      const trip = await plannedTrip(tx, data.tripId);
      const today = businessToday();
      const created: { from: number; order: number }[] = [];
      for (const id of data.orderIds) {
        const from = found(
          await tx.salesOrder.findUnique({
            where: { id },
            include: { lines: { where: { returnedQuantity: { gt: 0 } }, orderBy: { id: "asc" } } },
          }),
          "order",
        );
        if (from.warehouseId !== trip.warehouseId)
          throw new ServiceError(`Order #${from.number} is from another warehouse.`);
        const { order } = await bookOrder(tx, ctx, {
          customerId: from.customerId,
          newCustomerName: null,
          newCustomerPhone: null,
          newCustomerAreaId: null,
          warehouseId: from.warehouseId,
          orderDate: today.getTime() <= trip.tripDate.getTime() ? today : trip.tripDate,
          deliveryDate: trip.tripDate,
          source: "OFFICE",
          note: `Returned goods of order #${from.number}, sent again`,
          allowOverCredit: false,
          specialDiscount: null,
          resentFromId: from.id,
          lines: from.lines.map((l) => ({
            productId: l.productId,
            quantity: l.returnedQuantity,
            discount: l.customerDiscount ? l.discountValue.toFixed(2) : null,
          })),
        });
        await planOrders(tx, trip.id, [order.id], trip.tripDate);
        created.push({ from: from.number, order: order.number });
      }
      await writeAudit(tx, ctx.user, {
        action: "UPDATE",
        entityType: "DeliveryTrip",
        entityId: trip.id,
        newValue: { resentReturns: created },
      });
      return created;
    },
    { timeout: 60_000 },
  );
}

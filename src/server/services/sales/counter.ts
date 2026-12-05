import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { businessToday, toDateInput } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { checkCredit } from "@/lib/sales";
import { type CounterSaleInput, counterSaleSchema, salesOrderSchema } from "@/lib/validation/sales";
import { customerSchema, idSchema, recordIdSchema } from "@/lib/validation/master";
import { z } from "zod";

import { writeAudit } from "../../audit";
import { assertCan } from "../../auth/permissions";
import type { TenantTx } from "../../db/tenant";
import { ServiceError } from "../errors";
import type { ServiceCtx } from "../master/common";
import { postCustomerPayment, reversePayment } from "../payments/customer-payments";
import { found, reverseLedgerFor } from "../posting";
import { type DiscountChange, saveDiscountChanges } from "./customer-discounts";
import {
  bookOrder,
  creditDecision,
  lineDiscount,
  lineRows,
  loadProducts,
  priceLines,
  totalsWithSpecial,
  writeBillRevision,
} from "./orders";
import { postDamageReturn, priceDamage, reverseDamageEntry } from "../damage";
import { createCustomerTx } from "../master/customers";
import { customerPending, openOrdersTotal } from "./positions";
import { postOrderBill, shortageNotes, stockOut, stockShortages } from "./post-bill";

// Counter sales: a customer (always a real customer record) collects the goods at the warehouse.
// One transaction does what booking, dispatch and day-end do for a delivery:
//  - books the order and its bill (same pricing, discounts and credit check as an order; going
//    past the credit limit needs the owner, since there is no later approval step);
//  - takes the stock out (allowed past what is on hand: stock goes below zero until the
//    purchase is entered; recorded in the audit) and posts the bill to the customer
//    ledger, one entry per company;
//  - records what was paid at the counter as a customer payment (oldest debt first, like money
//    collected on delivery); the rest stays on the customer's account;
//  - marks the order Delivered, with no trip and no day-end.

const D = (v: Prisma.Decimal | number | string) => new Prisma.Decimal(v);

export async function createCounterSale(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = counterSaleSchema.parse(input);
  // Only an exchange (nothing sold) goes through createCounterExchange.
  if (data.lines.length === 0) throw new ServiceError("Add at least one product");
  const paid = data.paidAmount ? D(data.paidAmount) : D(0);
  return ctx.db.$transaction(
    async (tx) => {
      if (data.requestId) {
        const existing = await tx.salesOrder.findUnique({
          where: { tenantId_requestId: { tenantId: ctx.user.tenantId, requestId: data.requestId } },
          select: { id: true, number: true },
        });
        if (existing) return { ...existing, repeated: true };
      }
      // Damage deducted from this bill: like money paid now, it does not use up credit. A customer
      // created with this sale has no saved discounts, so their damage is priced at list.
      const damage = data.damaged.length
        ? await priceDamage(tx, data.customerId ?? null, {
            damaged: data.damaged,
            replacements: [],
          })
        : null;
      const { order, bill, customer, warehouseId, lines, total, names } = await bookOrder(
        tx,
        ctx,
        {
          customerId: data.customerId,
          newCustomerName: data.newCustomerName,
          newCustomerPhone: data.newCustomerPhone,
          newCustomerAreaId: data.newCustomerAreaId,
          warehouseId: data.warehouseId,
          orderDate: data.saleDate,
          deliveryDate: data.saleDate,
          source: "OFFICE",
          note: data.note,
          requestId: data.requestId,
          allowOverCredit: data.allowOverCredit,
          lines: data.lines,
          specialDiscount: data.specialDiscount,
        },
        { fulfilment: "COUNTER", paidNow: paid.add(damage?.damagedAmount ?? 0) },
      );

      const saleLines = lines.map((l) => ({
        productId: l.productId,
        companyId: l.companyId,
        quantity: l.quantity,
        netAmount: D(l.netAmount.toString()),
        product: { name: names.get(l.productId)! },
      }));
      const beyondStock = await stockShortages(tx, warehouseId, saleLines);
      const batchLeft = new Map<string, { id: string; available: number }[]>();
      for (const l of saleLines)
        await stockOut(
          tx,
          ctx,
          {
            productId: l.productId,
            warehouseId,
            quantity: l.quantity,
            orderId: order.id,
            at: data.saleDate,
          },
          batchLeft,
        );
      await postOrderBill(tx, ctx, { ...order, lines: saleLines, bill }, data.saleDate);
      await tx.salesOrder.update({
        where: { id: order.id },
        data: { status: "DELIVERED", reconciledAt: new Date(), reconciledById: ctx.user.id },
      });

      // The damage the customer brought back comes off this bill: a damage entry linked to the
      // sale (damaged stock, the credit, the company claim), printed on the bill.
      const damageEntry = damage
        ? await postDamageReturn(tx, ctx, {
            customer,
            returnDate: data.saleDate,
            note: `Deducted from counter sale #${order.number}`,
            salesOrderId: order.id,
            damaged: data.damaged,
            replacements: [],
          })
        : null;

      // Exchange (no charge): damaged goods back, other goods out, no money either way.
      const exchange = data.exchanged.length
        ? await postDamageReturn(tx, ctx, {
            customer,
            returnDate: data.saleDate,
            note: `Exchanged at counter sale #${order.number}`,
            salesOrderId: order.id,
            damaged: data.exchanged,
            replacements: data.given,
            noCharge: true,
          })
        : null;

      const payment = paid.gt(0)
        ? await postCounterPayment(tx, ctx, data, paid, customer.id, order)
        : null;

      await writeAudit(tx, ctx.user, {
        action: "POST",
        entityType: "SalesOrder",
        entityId: order.id,
        oldValue: { status: "BOOKED" },
        newValue: {
          status: "DELIVERED",
          fulfilment: "COUNTER",
          bill: total.netAmount,
          paid: payment ? { number: payment.number, amount: paid, method: data.method } : null,
          damage: damageEntry
            ? { number: damageEntry.number, amount: damageEntry.damagedAmount }
            : null,
          ...(exchange ? { exchange: { number: exchange.number } } : {}),
          ...(beyondStock.length ? { soldBeyondStock: shortageNotes(beyondStock) } : {}),
        },
        requestId: data.requestId,
      });
      return { id: order.id, number: order.number, repeated: false };
    },
    // Serializable: like dispatch, two sales at once must not both take the same stock.
    { timeout: 60_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/**
 * A counter visit that is only an exchange: damaged goods come back, other goods go out, and no
 * money changes hands (the customer's account is not touched). Posted as a damage entry marked
 * "no charge"; a new customer typed at the counter is created first.
 */
export async function createCounterExchange(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = counterSaleSchema.parse(input);
  if (data.exchanged.length === 0) throw new ServiceError("Add the damaged items to exchange.");
  return ctx.db.$transaction(
    async (tx) => {
      if (data.requestId) {
        const existing = await tx.damageReturn.findUnique({
          where: { tenantId_requestId: { tenantId: ctx.user.tenantId, requestId: data.requestId } },
          select: { id: true, number: true },
        });
        if (existing) return { id: existing.id, number: existing.number, repeated: true };
      }
      const customer = data.customerId
        ? await tx.customer.findUnique({ where: { id: data.customerId } })
        : await createCustomerTx(
            tx,
            ctx,
            customerSchema.parse({
              name: data.newCustomerName,
              phone: data.newCustomerPhone ?? "",
              whatsapp: data.newCustomerPhone ?? "",
              type: "RETAILER",
              areaId: data.newCustomerAreaId ?? "",
            }),
          );
      if (!customer || !customer.isActive) throw new ServiceError("Choose an active customer.");
      const entry = await postDamageReturn(tx, ctx, {
        customer,
        returnDate: data.saleDate,
        note: data.note ?? "Exchanged at the counter",
        requestId: data.requestId,
        damaged: data.exchanged,
        replacements: data.given,
        noCharge: true,
      });
      return { id: entry.id, number: entry.number, repeated: false };
    },
    { timeout: 30_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/** What was paid at the counter, as a customer payment tied to the sale. */
async function postCounterPayment(
  tx: TenantTx,
  ctx: ServiceCtx,
  data: CounterSaleInput,
  paid: Prisma.Decimal,
  customerId: string,
  order: { id: string; number: number },
) {
  const { payment } = await postCustomerPayment(tx, ctx, {
    customerId,
    paymentDate: data.saleDate,
    method: data.method,
    amount: paid,
    reference: data.method === "ONLINE" ? data.reference : null,
    cheque:
      data.method === "CHEQUE"
        ? { chequeNo: data.chequeNo!, bankName: data.bankName!, chequeDate: data.chequeDate! }
        : undefined,
    collectedVia: "OFFICE",
    salesOrderId: order.id,
    note: `At the counter, order #${order.number}`,
  });
  return payment;
}

type OwnPayment = {
  amount: Prisma.Decimal;
  method: string;
  paymentDate: Date;
  reference: string | null;
  cheque: { chequeNo: string; bankName: string; chequeDate: Date } | null;
};

/** The sale's payment is exactly what the corrected sale says was paid (amount, how, when). */
function samePayment(own: OwnPayment[], data: CounterSaleInput, paid: Prisma.Decimal) {
  if (own.length === 0) return paid.isZero();
  if (own.length > 1) return false;
  const p = own[0]!;
  if (!p.amount.eq(paid) || p.method !== data.method) return false;
  if (p.paymentDate.getTime() !== data.saleDate.getTime()) return false;
  if (p.method === "ONLINE") return (p.reference ?? null) === (data.reference ?? null);
  if (p.method === "CHEQUE")
    return (
      p.cheque?.chequeNo === data.chequeNo &&
      p.cheque?.bankName === data.bankName &&
      p.cheque?.chequeDate.getTime() === data.chequeDate?.getTime()
    );
  return true;
}

/** The damage on the corrected sale is the same as before: same products, quantities and rates. */
function sameDamage(
  before: { productId: string; quantity: number; rate: Prisma.Decimal }[],
  after: { product: { id: string }; quantity: number; rate: Prisma.Decimal }[],
) {
  if (before.length !== after.length) return false;
  const old = new Map(before.map((l) => [l.productId, l]));
  return after.every((l) => {
    const o = old.get(l.product.id);
    return o !== undefined && o.quantity === l.quantity && o.rate.eq(l.rate);
  });
}

/**
 * Corrects a counter sale after it was saved (a wrong item, quantity, discount or payment), so the
 * bill can be printed again. The bill keeps its number and gets a new revision. Nothing posted is
 * edited (CLAUDE.md rule 2): the old stock movements and bill entries get mirror entries dated on
 * the original sale day, then the corrected sale is posted like a new one. The payment taken at
 * the counter stays as it is when "Paid now" did not change; otherwise it is reversed and taken
 * again (a cleared cheque cannot be). Damage deducted from the bill stays as it is when it did not
 * change; otherwise its entry is cancelled and the corrected damage posted. The customer cannot
 * change.
 */
export async function editCounterSale(ctx: ServiceCtx, id: string, input: unknown) {
  assertCan(ctx.user.role, "operations.manage");
  const data = counterSaleSchema.parse(input);
  if (data.lines.length === 0)
    throw new ServiceError("A sale needs at least one item. To undo the whole sale, cancel it.");
  const paid = data.paidAmount ? D(data.paidAmount) : D(0);
  return ctx.db.$transaction(
    async (tx) => {
      const before = found(
        await tx.salesOrder.findUnique({
          where: { id },
          include: {
            lines: true,
            bill: true,
            customer: { select: { name: true } },
            payments: { where: { status: "POSTED" }, include: { cheque: true } },
          },
        }),
        "sale",
      );
      if (before.fulfilment !== "COUNTER" || before.status !== "DELIVERED" || !before.bill)
        throw new ServiceError("Only a saved counter sale can be corrected here.");
      if (data.customerId !== before.customerId)
        throw new ServiceError(
          "The customer of a sale cannot change. Make a new sale for the right customer instead.",
        );
      const bill = before.bill;
      const oldDate = bill.billDate;
      const note = `Counter sale #${before.number} corrected`;
      const customerName = before.customer.name;

      // The corrected lines, priced like a new sale.
      const products = await loadProducts(
        tx,
        before.warehouseId,
        data.lines.map((l) => l.productId),
      );
      const lines = priceLines(products, data);
      const { total } = totalsWithSpecial(lines, data.specialDiscount);
      const netAmount = D(total.netAmount.toString());

      // Payments already put against this bill must still fit in it. The sale's own payment is
      // simply taken again when it no longer fits; another payment has to be reversed first.
      const own = before.payments;
      const ownIds = new Set(own.map((p) => p.id));
      const allocations = await tx.paymentAllocation.findMany({
        where: { billId: bill.id, customerPayment: { status: "POSTED" } },
        select: { customerPaymentId: true, amount: true },
      });
      const allocated = (onlyOthers: boolean) =>
        allocations
          .filter((a) => !onlyOthers || !ownIds.has(a.customerPaymentId))
          .reduce((s, a) => s.add(a.amount), D(0));
      if (allocated(true).gt(netAmount))
        throw new ServiceError(
          `Later payments already paid ${formatMoney(allocated(true))} of this bill, more than the corrected bill. Reverse those payments first.`,
        );
      const keepPayment = samePayment(own, data, paid) && !allocated(false).gt(netAmount);

      // Damage deducted from this bill ("− Damage"): kept when unchanged, else posted again.
      const oldDamage = await tx.damageReturn.findMany({
        where: { salesOrderId: id, status: "POSTED", noCharge: false },
        include: { lines: { where: { kind: "DAMAGED" } } },
      });
      const oldDamageAmount = oldDamage.reduce((s, e) => s.add(e.damagedAmount), D(0));
      const newDamage = data.damaged.length
        ? await priceDamage(tx, before.customerId, { damaged: data.damaged, replacements: [] })
        : null;
      const newDamageAmount = newDamage?.damagedAmount ?? D(0);
      const keepDamage = sameDamage(
        oldDamage.flatMap((e) => e.lines),
        newDamage?.damaged ?? [],
      );

      if (!keepPayment) {
        const cleared = own.find((p) => p.cheque?.status === "CLEARED");
        if (cleared)
          throw new ServiceError(
            `Payment #${cleared.number} is a cheque that has already cleared, so what was paid cannot change. Keep "Paid now" as it was.`,
          );
        for (const p of own) await reversePayment(tx, ctx, p.id, note, "REVERSAL", p.paymentDate);
      }

      // Put the old sale back: its stock returns to the warehouse, its bill leaves the ledger.
      const moves = await tx.stockMovement.findMany({
        where: {
          referenceType: "SalesOrder",
          referenceId: id,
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
            referenceId: id,
            reversalOfId: m.id,
            note,
            createdById: ctx.user.id,
          },
        });
      await reverseLedgerFor(
        tx,
        ctx,
        { type: "Bill", id: bill.id },
        oldDate,
        `Bill #${bill.number}: ${note}`,
      );
      if (!keepDamage)
        for (const e of oldDamage) await reverseDamageEntry(tx, ctx, e.id, note, oldDate);

      // Credit limit: only when more goes on account than before (a smaller bill always passes).
      const oldPaid = own.reduce((s, p) => s.add(p.amount), D(0));
      const oldOnAccount = Prisma.Decimal.max(bill.netAmount.sub(oldPaid).sub(oldDamageAmount), 0);
      const newOnAccount = Prisma.Decimal.max(netAmount.sub(paid).sub(newDamageAmount), 0);
      let decision = { needsCreditApproval: false, override: false };
      if (newOnAccount.gt(oldOnAccount)) {
        const customer = await tx.customer.findUniqueOrThrow({ where: { id: before.customerId } });
        const pending = await customerPending(tx, customer.id);
        const credit = checkCredit({
          creditLimit: customer.creditLimit?.toString() ?? null,
          pending: pending.total.toString(),
          openOrders: (await openOrdersTotal(tx, customer.id)).toString(),
          // A kept payment or kept damage is still in the ledger (in `pending`).
          thisOrder: Prisma.Decimal.max(
            netAmount.sub(keepPayment ? 0 : paid).sub(keepDamage ? 0 : newDamageAmount),
            0,
          ).toString(),
        });
        decision = creditDecision(ctx, credit, data.allowOverCredit);
        if (decision.needsCreditApproval)
          throw new ServiceError(
            `This sale takes the customer ${formatMoney(credit.over)} past their credit limit of ${formatMoney(credit.limit)}. Take more payment now, or ask the owner to allow it.`,
          );
      }

      // The corrected sale: stock out and the bill back in the ledger, on the sale date.
      const names = new Map([...products.values()].map((p) => [p.id, p.name]));
      const saleLines = lines.map((l) => ({
        productId: l.productId,
        companyId: l.companyId,
        quantity: l.quantity,
        netAmount: D(l.netAmount.toString()),
        product: { name: names.get(l.productId)! },
      }));
      const beyondStock = await stockShortages(tx, before.warehouseId, saleLines);
      const batchLeft = new Map<string, { id: string; available: number }[]>();
      for (const l of saleLines)
        await stockOut(
          tx,
          ctx,
          {
            productId: l.productId,
            warehouseId: before.warehouseId,
            quantity: l.quantity,
            orderId: id,
            at: data.saleDate,
          },
          batchLeft,
        );
      if (netAmount.gt(0))
        await tx.ledgerEntry.create({
          data: {
            tenantId: ctx.user.tenantId,
            partyType: "CUSTOMER",
            customerId: before.customerId,
            type: "SALES_BILL",
            entryDate: data.saleDate,
            debit: netAmount,
            description: `Bill #${bill.number} (order #${before.number}), corrected`,
            referenceType: "Bill",
            referenceId: bill.id,
            createdById: ctx.user.id,
          },
        });
      const damageEntry =
        !keepDamage && newDamage
          ? await postDamageReturn(tx, ctx, {
              customer: { id: before.customerId, name: customerName },
              returnDate: data.saleDate,
              note: `Deducted from counter sale #${before.number} (corrected)`,
              salesOrderId: id,
              damaged: data.damaged,
              replacements: [],
            })
          : null;

      // A discount changed on this correction becomes the customer's own, as on an order edit.
      const beforeLine = new Map(before.lines.map((l) => [l.productId, lineDiscount(l)]));
      const changes: DiscountChange[] = lines
        .filter((l) => beforeLine.has(l.productId))
        .map((l) => ({
          productId: l.productId,
          before: beforeLine.get(l.productId)!,
          after: lineDiscount(l),
        }));
      await saveDiscountChanges(tx, ctx, before.customerId, changes, id);

      await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id } });
      await tx.salesOrderLine.createMany({
        data: lineRows(ctx, lines).map((l) => ({ ...l, salesOrderId: id })),
      });
      await tx.salesOrder.update({
        where: { id },
        data: {
          orderDate: data.saleDate,
          deliveryDate: data.saleDate,
          note: data.note,
          specialDiscount: D(total.specialDiscount.toString()),
          ...(decision.override
            ? { creditOverrideById: ctx.user.id, creditOverrideAt: new Date() }
            : {}),
        },
      });
      // The previous balance printed on the bill stays as frozen when the sale was first saved.
      const revision = bill.currentRevision + 1;
      await tx.bill.update({
        where: { id: bill.id },
        data: {
          billDate: data.saleDate,
          currentRevision: revision,
          grossAmount: D(total.grossAmount.toString()),
          discountAmount: D(total.discountAmount.toString()),
          taxAmount: D(total.taxAmount.toString()),
          netAmount,
        },
      });
      await writeBillRevision(
        tx,
        ctx,
        bill.id,
        revision,
        "Corrected after the sale",
        lines,
        total.specialDiscount.toString(),
      );

      const payment =
        !keepPayment && paid.gt(0)
          ? await postCounterPayment(tx, ctx, data, paid, before.customerId, before)
          : null;

      await writeAudit(tx, ctx.user, {
        action: "UPDATE",
        entityType: "SalesOrder",
        entityId: id,
        oldValue: {
          saleDate: oldDate,
          lines: before.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
          bill: bill.netAmount,
          paid: own.map((p) => ({ number: p.number, amount: p.amount, method: p.method })),
          damage: oldDamage.map((e) => ({ number: e.number, amount: e.damagedAmount })),
        },
        newValue: {
          saleDate: data.saleDate,
          lines: lines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            ...(l.customerDiscount ? { customerDiscount: l.discountValue } : {}),
          })),
          bill: netAmount,
          ...(beyondStock.length ? { soldBeyondStock: shortageNotes(beyondStock) } : {}),
          paid: keepPayment
            ? "unchanged"
            : payment
              ? { number: payment.number, amount: paid, method: data.method }
              : null,
          damage: keepDamage
            ? "unchanged"
            : damageEntry
              ? { number: damageEntry.number, amount: damageEntry.damagedAmount }
              : null,
          revision,
        },
      });
      return { id, number: before.number };
    },
    // Serializable: like a new sale, two at once must not both take the same stock.
    { timeout: 60_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/** The damage deducted from a counter sale, as lines for the correction form. */
export async function counterSaleDamage(ctx: ServiceCtx, orderId: string) {
  const entries = await ctx.db.damageReturn.findMany({
    where: { salesOrderId: orderId, status: "POSTED", noCharge: false },
    include: { lines: { where: { kind: "DAMAGED" }, orderBy: { id: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
  return {
    amount: entries.reduce((s, e) => s.add(e.damagedAmount), D(0)),
    lines: entries.flatMap((e) =>
      e.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, rate: l.rate })),
    ),
  };
}

/**
 * Cancels a counter sale made by mistake (owner only; no reason needed). Nothing posted is edited
 * (CLAUDE.md rule 2): the payment taken at the counter and any damage deducted are reversed, the
 * stock comes back to the warehouse and the bill leaves the ledger, all by mirror entries dated on
 * the sale day, so that day's figures read as if the sale never happened. The bill is marked
 * reversed and the sale cancelled; both stay in the lists. A cleared cheque cannot be undone.
 */
export async function cancelCounterSale(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "documents.reverse");
  const { id } = recordIdSchema.parse(input);
  return ctx.db.$transaction((tx) => cancelCounterSaleTx(tx, ctx, id, "made by mistake"), {
    timeout: 60_000,
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  });
}

/** cancelCounterSale inside the caller's transaction. */
async function cancelCounterSaleTx(tx: TenantTx, ctx: ServiceCtx, id: string, reason: string) {
  const order = found(
    await tx.salesOrder.findUnique({
      where: { id },
      include: {
        bill: true,
        payments: { where: { status: "POSTED" }, include: { cheque: true } },
      },
    }),
    "sale",
  );
  if (order.fulfilment !== "COUNTER" || !order.bill)
    throw new ServiceError("Only a counter sale can be cancelled here.");
  if (order.status === "CANCELLED") throw new ServiceError("This sale is already cancelled.");
  if (order.status !== "DELIVERED")
    throw new ServiceError("Only a saved counter sale can be cancelled here.");
  const bill = order.bill;
  const day = bill.billDate;
  const note = `Counter sale #${order.number} cancelled: ${reason}`;

  const cleared = order.payments.find((p) => p.cheque?.status === "CLEARED");
  if (cleared)
    throw new ServiceError(
      `Payment #${cleared.number} is a cheque that has already cleared, so this sale cannot be cancelled. Record a refund instead.`,
    );
  for (const p of order.payments) await reversePayment(tx, ctx, p.id, note, "REVERSAL", day);

  const damage = await tx.damageReturn.findMany({
    where: { salesOrderId: id, status: "POSTED" },
    select: { id: true },
  });
  for (const d of damage) await reverseDamageEntry(tx, ctx, d.id, note, day);

  // The goods go back on the shelf.
  const moves = await tx.stockMovement.findMany({
    where: {
      referenceType: "SalesOrder",
      referenceId: id,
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
        referenceId: id,
        reversalOfId: m.id,
        note,
        createdById: ctx.user.id,
      },
    });
  await reverseLedgerFor(
    tx,
    ctx,
    { type: "Bill", id: bill.id },
    day,
    `Bill #${bill.number}: ${note}`,
  );

  await tx.bill.update({ where: { id: bill.id }, data: { status: "REVERSED" } });
  await tx.salesOrder.update({ where: { id }, data: { status: "CANCELLED" } });
  await writeAudit(tx, ctx.user, {
    action: "REVERSE",
    entityType: "SalesOrder",
    entityId: id,
    oldValue: {
      status: order.status,
      bill: { number: bill.number, amount: bill.netAmount },
      paid: order.payments.map((p) => ({ number: p.number, amount: p.amount })),
    },
    newValue: { status: "CANCELLED" },
  });
  return { id, number: order.number };
}

const toBookedSchema = z.object({
  ids: z.array(idSchema).min(1, "Tick the counter sales to change.").max(100),
});

/**
 * Counter sales entered by mistake that should have been booked for delivery (owner only). Each
 * one, in its own transaction: the sale is cancelled exactly as "Cancel this sale" does (stock
 * back, bill off the account, what was paid reversed, on the sale day), and a booked delivery
 * order is created for the same customer with the same products, quantities, customer discounts
 * and bill discount, dated today, ready for a trip. Rates are fixed and a customer's price is
 * their discount, so the amount comes out the same (unless the product's rate changed since the
 * sale: then today's rate, as for any new order). Sales that cannot be changed are skipped with
 * the reason.
 */
export async function counterSalesToBooked(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "documents.reverse");
  const { ids } = toBookedSchema.parse(input);
  const today = businessToday();
  const done: { from: number; to: number; id: string }[] = [];
  const skipped: { number: number | null; reason: string }[] = [];
  for (const id of [...new Set(ids)]) {
    try {
      const result = await ctx.db.$transaction(
        async (tx) => {
          const sale = found(
            await tx.salesOrder.findUnique({ where: { id }, include: { lines: true } }),
            "sale",
          );
          if (sale.fulfilment !== "COUNTER")
            throw new ServiceError("not a counter sale (it is already a booked order)");
          if (sale.status === "CANCELLED") throw new ServiceError("already cancelled");
          const { number } = await cancelCounterSaleTx(
            tx,
            ctx,
            id,
            "made by mistake, booked for delivery instead",
          );
          // Checked like an order typed on the New order screen.
          const order = salesOrderSchema.parse({
            customerId: sale.customerId,
            warehouseId: sale.warehouseId,
            orderDate: toDateInput(today < sale.orderDate ? sale.orderDate : today),
            deliveryDate: toDateInput(today < sale.orderDate ? sale.orderDate : today),
            source: "OFFICE",
            note: [sale.note, `Was counter sale #${number}`].filter(Boolean).join(" · "),
            // The owner moves an existing sale: no second approval for the same goods.
            allowOverCredit: true,
            specialDiscount: sale.specialDiscount.gt(0)
              ? sale.specialDiscount.toString()
              : undefined,
            lines: sale.lines
              .filter((l) => l.quantity > 0)
              .map((l) => ({
                productId: l.productId,
                quantity: String(l.quantity / 12),
                discount: l.customerDiscount ? l.discountValue.toString() : undefined,
              })),
          });
          const booked = await bookOrder(tx, ctx, order);
          return { from: number, to: booked.order.number, id: booked.order.id };
        },
        { timeout: 60_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      done.push(result);
    } catch (error) {
      const sale = await ctx.db.salesOrder
        .findUnique({ where: { id }, select: { number: true } })
        .catch(() => null);
      skipped.push({
        number: sale?.number ?? null,
        reason: error instanceof ServiceError ? error.message : "could not be changed",
      });
      if (!(error instanceof ServiceError)) console.error("counterSalesToBooked", id, error);
    }
  }
  return { done, skipped };
}

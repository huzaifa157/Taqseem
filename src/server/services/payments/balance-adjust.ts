import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { businessToday } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { balanceAdjustSchema } from "@/lib/validation/payments";

import { writeAudit } from "../../audit";
import { assertCan } from "../../auth/permissions";
import { ServiceError } from "../errors";
import type { ServiceCtx } from "../master/common";
import { found } from "../posting";
import { customerPending } from "../sales/positions";

// "Change balance" on the customer page: the owner or accountant types what the customer should
// owe now, and the difference is posted as one correction entry dated today (up or down, with the
// note). Nothing earlier is edited (CLAUDE.md rule 2); to undo it, change the balance back.

const D = (v: Prisma.Decimal | number | string) => new Prisma.Decimal(v);

const owes = (v: Prisma.Decimal) =>
  v.lt(0) ? `an advance of Rs ${formatMoney(v.neg())}` : `Rs ${formatMoney(v)}`;

export async function adjustCustomerBalance(ctx: ServiceCtx, input: unknown) {
  assertCan(ctx.user.role, "payments.manage");
  const data = balanceAdjustSchema.parse(input);
  return ctx.db.$transaction(
    async (tx) => {
      if (data.requestId) {
        const done = await tx.ledgerEntry.findFirst({
          where: { requestId: data.requestId, customerId: data.customerId },
        });
        if (done) return { from: null, to: D(data.balance), repeated: true };
      }
      const customer = found(
        await tx.customer.findUnique({ where: { id: data.customerId } }),
        "customer",
      );
      const current = (await customerPending(tx, customer.id)).total;
      const wanted = D(data.balance);
      const diff = wanted.sub(current);
      if (diff.isZero())
        throw new ServiceError(`${customer.name} already owes ${owes(current)}. Nothing changed.`);

      const entry = await tx.ledgerEntry.create({
        data: {
          tenantId: ctx.user.tenantId,
          partyType: "CUSTOMER",
          customerId: customer.id,
          companyId: null,
          type: "ADJUSTMENT",
          entryDate: businessToday(),
          debit: diff.gt(0) ? diff : 0,
          credit: diff.lt(0) ? diff.neg() : 0,
          description: `Balance corrected from ${formatMoney(current)} to ${formatMoney(wanted)}${data.note ? `: ${data.note}` : ""}`,
          requestId: data.requestId,
          createdById: ctx.user.id,
        },
      });
      await writeAudit(tx, ctx.user, {
        action: "CREATE",
        entityType: "LedgerEntry",
        entityId: entry.id,
        oldValue: { customerId: customer.id, balance: current },
        newValue: { customerId: customer.id, balance: wanted, note: data.note },
        requestId: data.requestId,
      });
      return { from: current, to: wanted, repeated: false };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/** What the customer owes now (positive) or has paid in advance (negative). */
export async function getCustomerBalance(ctx: ServiceCtx, customerId: string) {
  assertCan(ctx.user.role, "payments.manage");
  return (await customerPending(ctx.db, customerId)).total;
}

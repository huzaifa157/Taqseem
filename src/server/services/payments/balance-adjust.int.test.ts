import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { ForbiddenError } from "../../auth/permissions";
import { prisma } from "../../db/client";
import { createTenantDb } from "../../db/tenant";
import type { ServiceCtx } from "../master/common";
import { createCustomer } from "../master/customers";
import { customerPending } from "../sales/positions";
import { adjustCustomerBalance } from "./balance-adjust";
import { createCustomerPayment } from "./customer-payments";

async function setup() {
  const suffix = randomUUID().slice(0, 8);
  const tenant = await prisma.tenant.create({ data: { name: `B ${suffix}`, slug: `b-${suffix}` } });
  const owner = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `b-${suffix}@t.local`,
      name: "Owner",
      role: "OWNER",
      passwordHash: "x",
    },
  });
  const ctx: ServiceCtx = {
    db: createTenantDb(tenant.id),
    user: { id: owner.id, role: "OWNER", tenantId: tenant.id },
  };
  const customer = await createCustomer(ctx, {
    name: "Ali Khan",
    type: "RETAILER",
    openingBalance: "4000",
  });
  return { ctx, customer };
}

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  t = await setup();
});
const owes = async () => (await customerPending(t.ctx.db, t.customer.id)).total.toFixed(2);

describe("change a customer's balance", () => {
  it("lowers or raises it to the amount typed, with one correction entry", async () => {
    await adjustCustomerBalance(t.ctx, {
      customerId: t.customer.id,
      balance: "2500",
      note: "Old khata checked",
    });
    expect(await owes()).toBe("2500.00");
    await adjustCustomerBalance(t.ctx, { customerId: t.customer.id, balance: "3000" });
    expect(await owes()).toBe("3000.00");
    // To an advance.
    await adjustCustomerBalance(t.ctx, { customerId: t.customer.id, balance: "-200" });
    expect(await owes()).toBe("-200.00");
    const entries = await t.ctx.db.ledgerEntry.findMany({
      where: { customerId: t.customer.id, type: "ADJUSTMENT" },
      orderBy: { createdAt: "asc" },
    });
    expect(entries.map((e) => [e.debit.toFixed(2), e.credit.toFixed(2)])).toEqual([
      ["0.00", "1500.00"],
      ["500.00", "0.00"],
      ["0.00", "3200.00"],
    ]);
    expect(entries[0]!.description).toBe(
      "Balance corrected from 4,000.00 to 2,500.00: Old khata checked",
    );
  });

  it("works after payments, once per request, and not for staff", async () => {
    await createCustomerPayment(t.ctx, {
      customerId: t.customer.id,
      paymentDate: "2026-11-30",
      method: "CASH",
      amount: "1000",
    });
    const requestId = randomUUID();
    await adjustCustomerBalance(t.ctx, { requestId, customerId: t.customer.id, balance: "0" });
    await adjustCustomerBalance(t.ctx, { requestId, customerId: t.customer.id, balance: "0" });
    expect(await owes()).toBe("0.00");
    await expect(
      adjustCustomerBalance(t.ctx, { customerId: t.customer.id, balance: "0" }),
    ).rejects.toThrow(/Nothing changed/);
    await expect(
      adjustCustomerBalance(
        { ...t.ctx, user: { ...t.ctx.user, role: "STAFF" } },
        { customerId: t.customer.id, balance: "10" },
      ),
    ).rejects.toThrow(ForbiddenError);
  });
});

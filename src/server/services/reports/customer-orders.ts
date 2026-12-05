import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { businessToday } from "@/lib/dates";
import { filterParam } from "@/lib/list-params";

import { assertCan } from "../../auth/permissions";
import type { ServiceCtx } from "../master/common";
import { parseDateRange } from "../purchasing/filters";

// How much each customer (party) bought over a month, the last 6 months or any dates: the number of
// bills, month by month, with dozens and amount. For one customer: every bill (bill-wise). Same
// meaning as the other sales reports: posted bills in the dates, at their latest revision, so
// returns and damage are already taken off. Deliveries and counter sales both count.

const D = (v: Prisma.Decimal | number | string) => new Prisma.Decimal(v);
const ZERO = D(0);

export const ORDER_RANGES = [
  "month",
  "last-month",
  "3-months",
  "6-months",
  "year",
  "custom",
] as const;
export type OrderRange = (typeof ORDER_RANGES)[number];
export const ORDER_RANGE_LABELS: Record<OrderRange, string> = {
  month: "This month",
  "last-month": "Last month",
  "3-months": "Last 3 months",
  "6-months": "Last 6 months",
  year: "This year",
  custom: "From – to",
};

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The dates of a range ending today (the last N months include this month). */
export function orderRange(
  range: OrderRange,
  today: Date,
  custom: { from?: Date; to?: Date } = {},
): { from: Date; to: Date } {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  switch (range) {
    case "last-month":
      return { from: utc(y, m - 1, 1), to: utc(y, m, 0) };
    case "3-months":
      return { from: utc(y, m - 2, 1), to: today };
    case "6-months":
      return { from: utc(y, m - 5, 1), to: today };
    case "year":
      return { from: utc(y, 0, 1), to: today };
    case "custom": {
      const from = custom.from ?? custom.to ?? utc(y, m, 1);
      const to = custom.to ?? today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
    default:
      return { from: utc(y, m, 1), to: today };
  }
}

/** The months a range touches, oldest first: key "2026-11", label "Nov 26". */
export function monthsOf(from: Date, to: Date): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  for (
    let d = utc(from.getUTCFullYear(), from.getUTCMonth(), 1);
    d <= to;
    d = utc(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  )
    out.push({
      key: d.toISOString().slice(0, 7),
      label: `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`,
    });
  return out;
}

/** ?range=…&from=…&to=…&customerId=…&q=… (default: this month, all customers). */
export function customerOrdersParams(sp: Record<string, unknown>) {
  const r = filterParam(sp, "range");
  const range: OrderRange = (ORDER_RANGES as readonly string[]).includes(r ?? "")
    ? (r as OrderRange)
    : "month";
  const custom = parseDateRange({ from: sp.from, to: sp.to });
  return {
    range,
    customerId: filterParam(sp, "customerId"),
    q: filterParam(sp, "q"),
    ...orderRange(range, businessToday(), custom),
  };
}

type SnapshotLine = { quantity: number };

export async function customerOrders(
  ctx: ServiceCtx,
  f: { from: Date; to: Date; customerId?: string; q?: string },
) {
  assertCan(ctx.user.role, "reports.view");
  const [bills, customers] = await Promise.all([
    ctx.db.bill.findMany({
      where: {
        billDate: { gte: f.from, lte: f.to },
        postedAt: { not: null },
        status: "POSTED",
        ...(f.customerId ? { customerId: f.customerId } : {}),
      },
      orderBy: [{ billDate: "asc" }, { number: "asc" }],
      select: {
        id: true,
        number: true,
        billDate: true,
        customerId: true,
        salesOrderId: true,
        salesOrder: { select: { number: true, fulfilment: true } },
        revisions: {
          orderBy: { revision: "desc" },
          take: 1,
          select: { netAmount: true, lines: true },
        },
      },
    }),
    ctx.db.customer.findMany({
      select: { id: true, name: true, shopName: true, area: { select: { name: true } } },
      orderBy: { name: "asc" },
    }),
  ]);
  const months = monthsOf(f.from, f.to);
  const customerById = new Map(customers.map((c) => [c.id, c]));

  const billRows = bills.map((b) => {
    const rev = b.revisions[0];
    const lines = (rev?.lines ?? []) as SnapshotLine[];
    return {
      id: b.id,
      number: b.number,
      date: b.billDate,
      month: b.billDate.toISOString().slice(0, 7),
      customerId: b.customerId,
      orderId: b.salesOrderId,
      orderNumber: b.salesOrder.number,
      counter: b.salesOrder.fulfilment === "COUNTER",
      quantity: lines.reduce((s, l) => s + Math.max(l.quantity, 0), 0),
      amount: rev ? D(rev.netAmount) : ZERO,
    };
  });

  // One row per customer who has a bill in the dates.
  type Row = {
    customerId: string;
    name: string;
    shopName: string | null;
    area: string | null;
    bills: number;
    perMonth: Record<string, number>;
    quantity: number;
    amount: Prisma.Decimal;
    lastBill: Date;
  };
  const byCustomer = new Map<string, Row>();
  for (const b of billRows) {
    const c = customerById.get(b.customerId);
    const r = byCustomer.get(b.customerId) ?? {
      customerId: b.customerId,
      name: c?.name ?? "",
      shopName: c?.shopName ?? null,
      area: c?.area?.name ?? null,
      bills: 0,
      perMonth: {},
      quantity: 0,
      amount: ZERO,
      lastBill: b.date,
    };
    r.bills += 1;
    r.perMonth[b.month] = (r.perMonth[b.month] ?? 0) + 1;
    r.quantity += b.quantity;
    r.amount = r.amount.add(b.amount);
    if (b.date > r.lastBill) r.lastBill = b.date;
    byCustomer.set(b.customerId, r);
  }
  const q = f.q?.trim().toLowerCase();
  const rows = [...byCustomer.values()]
    .filter((r) => !q || [r.name, r.shopName, r.area].some((v) => v?.toLowerCase().includes(q)))
    // Biggest buyers first.
    .sort(
      (a, b) => b.amount.comparedTo(a.amount) || b.bills - a.bills || a.name.localeCompare(b.name),
    );

  const perMonthTotal: Record<string, number> = {};
  for (const r of rows)
    for (const [k, n] of Object.entries(r.perMonth)) perMonthTotal[k] = (perMonthTotal[k] ?? 0) + n;

  // Bill-wise, for one customer: subtotals per month.
  const customer = f.customerId ? (customerById.get(f.customerId) ?? null) : null;
  const monthGroups = f.customerId
    ? months
        .map((m) => {
          const list = billRows.filter((b) => b.month === m.key);
          return {
            ...m,
            bills: list,
            quantity: list.reduce((s, b) => s + b.quantity, 0),
            amount: list.reduce((s, b) => s.add(b.amount), ZERO),
          };
        })
        .filter((g) => g.bills.length > 0)
    : [];

  return {
    from: f.from,
    to: f.to,
    months,
    customers: customers.map((c) => ({ id: c.id, name: c.name, shopName: c.shopName })),
    customer: customer
      ? {
          id: f.customerId!,
          name: customer.name,
          shopName: customer.shopName,
          area: customer.area?.name ?? null,
        }
      : null,
    rows,
    monthGroups,
    totals: {
      customers: rows.length,
      bills: rows.reduce((s, r) => s + r.bills, 0),
      perMonth: perMonthTotal,
      quantity: rows.reduce((s, r) => s + r.quantity, 0),
      amount: rows.reduce((s, r) => s.add(r.amount), ZERO),
    },
  };
}

export type CustomerOrders = Awaited<ReturnType<typeof customerOrders>>;

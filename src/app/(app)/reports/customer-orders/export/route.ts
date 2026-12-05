import { toDateInput } from "@/lib/dates";
import { formatDozens } from "@/lib/units";
import { requireTenantContext } from "@/server/auth/session";
import { customerOrders, customerOrdersParams } from "@/server/services/reports/customer-orders";
import { xBold, xlsxResponse, xMoney } from "@/server/xlsx";

/** Customer orders as an Excel file: the same rows as the page (bill-wise for one customer). */
export async function GET(request: Request) {
  const ctx = await requireTenantContext("reports.view");
  const q = customerOrdersParams(Object.fromEntries(new URL(request.url).searchParams));
  const r = await customerOrders(ctx, { from: q.from, to: q.to, customerId: q.customerId, q: q.q });
  const title = `Customer orders ${toDateInput(r.from)} to ${toDateInput(r.to)}${
    r.customer ? ` · ${r.customer.name}` : ""
  }`;
  type Rows = Parameters<typeof xlsxResponse>[0];
  const file = `customer-orders-${toDateInput(r.from)}-${toDateInput(r.to)}`;

  if (r.customer) {
    const rows: Rows = [
      [xBold(title)],
      [],
      ["Date", "Bill", "Order", "Type", "Dozens", "Amount"].map(xBold),
      ...r.monthGroups.flatMap((g) => [
        ...g.bills.map((b) => [
          { value: toDateInput(b.date) },
          { value: b.number },
          { value: b.orderNumber },
          { value: b.counter ? "Counter" : "Delivery" },
          { value: formatDozens(b.quantity) },
          xMoney(b.amount),
        ]),
        [
          xBold(`${g.label}: ${g.bills.length} bills`),
          null,
          null,
          null,
          xBold(formatDozens(g.quantity)),
          xMoney(g.amount),
        ],
      ]),
      [
        xBold(`Total: ${r.totals.bills} bills`),
        null,
        null,
        null,
        xBold(formatDozens(r.totals.quantity)),
        xMoney(r.totals.amount),
      ],
    ];
    return xlsxResponse(rows, [12, 8, 8, 10, 12, 14], file);
  }

  const months = r.months.length > 1 && r.months.length <= 12 ? r.months : [];
  const rows: Rows = [
    [xBold(title)],
    [],
    [
      "Customer",
      "Shop",
      "Area",
      ...months.map((m) => m.label),
      "Bills",
      "Dozens",
      "Amount",
      "Last bill",
    ].map(xBold),
    ...r.rows.map((c) => [
      { value: c.name },
      { value: c.shopName ?? "" },
      { value: c.area ?? "" },
      ...months.map((m) => ({ value: c.perMonth[m.key] ?? 0 })),
      { value: c.bills },
      { value: formatDozens(c.quantity) },
      xMoney(c.amount),
      { value: toDateInput(c.lastBill) },
    ]),
    [
      xBold(`Total · ${r.totals.customers} customers`),
      null,
      null,
      ...months.map((m) => xBold(String(r.totals.perMonth[m.key] ?? 0))),
      xBold(String(r.totals.bills)),
      xBold(formatDozens(r.totals.quantity)),
      xMoney(r.totals.amount),
      null,
    ],
  ];
  return xlsxResponse(rows, [26, 22, 16, ...months.map(() => 8), 8, 12, 14, 12], file);
}

import type { Metadata } from "next";
import Link from "next/link";

import { RequirePermission } from "@/components/layout/no-access";
import { Letterhead, PrintStyles, PrintToolbar } from "@/components/print/print-frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDate, toDateInput } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { statementPageCss } from "@/lib/print";
import { formatDozens } from "@/lib/units";
import { requireTenantContext } from "@/server/auth/session";
import {
  customerOrders,
  customerOrdersParams,
  ORDER_RANGE_LABELS,
  ORDER_RANGES,
} from "@/server/services/reports/customer-orders";
import { getPrintProfile } from "@/server/services/settings";

export const metadata: Metadata = { title: "Customer orders" };

const th = "border-b border-black py-[0.2em] pr-[0.8em] text-left font-semibold";
const td = "border-b border-dotted border-black/60 py-[0.15em] pr-[0.8em] align-top";
const num = "text-right tabular-nums whitespace-nowrap";

export default function CustomerOrdersPage(props: PageProps<"/reports/customer-orders">) {
  return (
    <RequirePermission permission="reports.view">
      <Report {...props} />
    </RequirePermission>
  );
}

async function Report({ searchParams }: PageProps<"/reports/customer-orders">) {
  const sp = await searchParams;
  const ctx = await requireTenantContext("reports.view");
  const q = customerOrdersParams(sp);
  const [r, profile] = await Promise.all([
    customerOrders(ctx, { from: q.from, to: q.to, customerId: q.customerId, q: q.q }),
    getPrintProfile(ctx),
  ]);
  const base = {
    range: q.range,
    ...(q.range === "custom" ? { from: toDateInput(q.from), to: toDateInput(q.to) } : {}),
  };
  const href = (extra: Record<string, string> = {}) =>
    `/reports/customer-orders?${new URLSearchParams({ ...base, ...extra })}`;
  const query = new URLSearchParams({
    ...base,
    ...(q.customerId ? { customerId: q.customerId } : {}),
    ...(q.q ? { q: q.q } : {}),
  });
  const dates = `${formatDate(r.from)} – ${formatDate(r.to)}`;
  // A count per month when the dates span 2 to 12 months.
  const monthCols = r.months.length > 1 && r.months.length <= 12 ? r.months : [];

  return (
    <div className="print-root">
      <PrintStyles css={statementPageCss(profile.print)} />
      <PrintToolbar back={{ href: "/reports", label: "Reports" }} hint="Prints on A4">
        <Button asChild variant="outline" size="sm">
          <a href={`/reports/customer-orders/export?${query}`}>Download Excel</a>
        </Button>
      </PrintToolbar>

      <nav aria-label="Period" className="mb-2 flex flex-wrap gap-1 print:hidden">
        {ORDER_RANGES.filter((x) => x !== "custom").map((x) => (
          <Button key={x} asChild size="sm" variant={q.range === x ? "default" : "outline"}>
            <Link
              href={`/reports/customer-orders?${new URLSearchParams({
                range: x,
                ...(q.customerId ? { customerId: q.customerId } : {}),
              })}`}
            >
              {ORDER_RANGE_LABELS[x]}
            </Link>
          </Button>
        ))}
      </nav>
      <form
        method="get"
        className="mb-4 flex flex-wrap items-end gap-2 print:hidden"
        aria-label="Report filters"
      >
        <input type="hidden" name="range" value="custom" />
        <div className="space-y-1">
          <label htmlFor="from" className="text-muted-foreground text-xs font-medium">
            From
          </label>
          <Input
            id="from"
            name="from"
            type="date"
            defaultValue={toDateInput(q.from)}
            className="w-40"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="to" className="text-muted-foreground text-xs font-medium">
            To
          </label>
          <Input id="to" name="to" type="date" defaultValue={toDateInput(q.to)} className="w-40" />
        </div>
        <div className="space-y-1">
          <label htmlFor="customerId" className="text-muted-foreground text-xs font-medium">
            Customer
          </label>
          <NativeSelect
            id="customerId"
            name="customerId"
            defaultValue={q.customerId ?? ""}
            className="w-64"
          >
            <option value="">All customers</option>
            {r.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.shopName ? ` · ${c.shopName}` : ""}
              </option>
            ))}
          </NativeSelect>
        </div>
        {!q.customerId ? (
          <div className="space-y-1">
            <label htmlFor="q" className="text-muted-foreground text-xs font-medium">
              Search
            </label>
            <Input
              id="q"
              name="q"
              defaultValue={q.q ?? ""}
              placeholder="Name, shop or area"
              className="w-48"
            />
          </div>
        ) : null}
        <Button type="submit" variant="secondary" size="sm">
          Show
        </Button>
        {q.customerId ? (
          <Button asChild variant="outline" size="sm">
            <Link href={href()}>All customers</Link>
          </Button>
        ) : null}
      </form>

      <article className="print-sheet space-y-[1.2em] text-sm leading-snug">
        <Letterhead
          business={profile.business}
          right={
            <>
              <p className="font-bold">CUSTOMER ORDERS</p>
              <p>
                {q.range !== "custom" ? `${ORDER_RANGE_LABELS[q.range]} · ` : ""}
                {dates}
              </p>
              {r.customer ? (
                <p>
                  {r.customer.name}
                  {r.customer.shopName ? ` · ${r.customer.shopName}` : ""}
                </p>
              ) : null}
            </>
          }
        />

        <p>
          <strong>{r.totals.bills}</strong> {r.totals.bills === 1 ? "bill" : "bills"}
          {r.customer
            ? ""
            : ` from ${r.totals.customers} ${r.totals.customers === 1 ? "customer" : "customers"}`}
          {" · "}
          {formatDozens(r.totals.quantity)} ·{" "}
          <strong className="tabular-nums">{formatMoney(r.totals.amount)}</strong>
          {r.totals.bills > 0 ? (
            <> · average bill {formatMoney(r.totals.amount.div(r.totals.bills).toFixed(2))}</>
          ) : null}
          . After returns and damage; deliveries and counter sales.
        </p>

        {r.totals.bills === 0 ? (
          <p>No bills in these dates.</p>
        ) : r.customer ? (
          /* Bill-wise for one customer, a subtotal per month. */
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Bill</th>
                <th className={th}>Order</th>
                <th className={th}>Type</th>
                <th className={`${th} ${num}`}>Dozens</th>
                <th className={`${th} ${num}`}>Amount</th>
              </tr>
            </thead>
            {r.monthGroups.map((g) => (
              <tbody key={g.key}>
                {g.bills.map((b) => (
                  <tr key={b.id}>
                    <td className={td}>{formatDate(b.date)}</td>
                    <td className={td}>{b.number}</td>
                    <td className={td}>
                      <Link href={`/orders/${b.orderId}`} className="print:no-underline">
                        #{b.orderNumber}
                      </Link>
                    </td>
                    <td className={td}>{b.counter ? "Counter" : "Delivery"}</td>
                    <td className={`${td} ${num}`}>{formatDozens(b.quantity)}</td>
                    <td className={`${td} ${num}`}>{formatMoney(b.amount)}</td>
                  </tr>
                ))}
                {r.monthGroups.length > 1 ? (
                  <tr className="font-semibold">
                    <td className={td} colSpan={4}>
                      {g.label}: {g.bills.length} {g.bills.length === 1 ? "bill" : "bills"}
                    </td>
                    <td className={`${td} ${num}`}>{formatDozens(g.quantity)}</td>
                    <td className={`${td} ${num}`}>{formatMoney(g.amount)}</td>
                  </tr>
                ) : null}
              </tbody>
            ))}
            <tfoot>
              <tr className="font-bold">
                <td className={td} colSpan={4}>
                  Total: {r.totals.bills} {r.totals.bills === 1 ? "bill" : "bills"}
                </td>
                <td className={`${td} ${num}`}>{formatDozens(r.totals.quantity)}</td>
                <td className={`${td} ${num}`}>{formatMoney(r.totals.amount)}</td>
              </tr>
            </tfoot>
          </table>
        ) : (
          /* Overall: one row per customer, biggest first. */
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Customer</th>
                {monthCols.map((m) => (
                  <th key={m.key} className={`${th} ${num}`}>
                    {m.label}
                  </th>
                ))}
                <th className={`${th} ${num}`}>Bills</th>
                <th className={`${th} ${num}`}>Dozens</th>
                <th className={`${th} ${num}`}>Amount</th>
                <th className={`${th} ${num}`}>Last bill</th>
              </tr>
            </thead>
            <tbody>
              {r.rows.map((c) => (
                <tr key={c.customerId}>
                  <td className={td}>
                    <Link
                      href={href({ customerId: c.customerId })}
                      className="font-medium print:no-underline"
                      title="Bill-wise"
                    >
                      {c.name}
                    </Link>
                    {c.shopName ? ` · ${c.shopName}` : ""}
                    {c.area ? <span className="text-muted-foreground"> · {c.area}</span> : null}
                  </td>
                  {monthCols.map((m) => (
                    <td key={m.key} className={`${td} ${num}`}>
                      {c.perMonth[m.key] ?? "—"}
                    </td>
                  ))}
                  <td className={`${td} ${num} font-semibold`}>{c.bills}</td>
                  <td className={`${td} ${num}`}>{formatDozens(c.quantity)}</td>
                  <td className={`${td} ${num}`}>{formatMoney(c.amount)}</td>
                  <td className={`${td} ${num}`}>{formatDate(c.lastBill)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className={td}>Total · {r.totals.customers} customers</td>
                {monthCols.map((m) => (
                  <td key={m.key} className={`${td} ${num}`}>
                    {r.totals.perMonth[m.key] ?? "—"}
                  </td>
                ))}
                <td className={`${td} ${num}`}>{r.totals.bills}</td>
                <td className={`${td} ${num}`}>{formatDozens(r.totals.quantity)}</td>
                <td className={`${td} ${num}`}>{formatMoney(r.totals.amount)}</td>
                <td className={td} />
              </tr>
            </tfoot>
          </table>
        )}
      </article>
    </div>
  );
}

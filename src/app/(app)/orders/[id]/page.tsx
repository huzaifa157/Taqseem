import type { Metadata } from "next";
import Link from "next/link";

import { Prisma } from "@/generated/prisma/client";

import { ConfirmAction } from "@/components/form/confirm-action";
import { DataTable, Td, Th } from "@/components/list/data-table";
import { BackLink, PageHeader } from "@/components/layout/page-header";
import { Notice } from "@/components/master/notice";
import { LinkButton, orNotFound } from "@/components/master/page-helpers";
import { OrderStatusBadge } from "@/components/sales/order-badges";
import { Badge } from "@/components/ui/badge";
import { formatDate, toDateInput } from "@/lib/dates";
import { formatDateTime, formatDiscount, formatMoney } from "@/lib/format";
import { isOpenOrder } from "@/lib/sales";
import { formatDozens } from "@/lib/units";
import { can } from "@/server/auth/permissions";
import { requireTenantContext } from "@/server/auth/session";
import {
  approveCreditAction,
  cancelCounterSaleAction,
  cancelSalesOrderAction,
} from "@/server/sales-actions";
import { getSalesOrder } from "@/server/services/sales/orders";

export const metadata: Metadata = { title: "Order" };

const SOURCE = { OFFICE: "office", WHATSAPP: "WhatsApp", BOOKER_APP: "booker app" } as const;

export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[id]">) {
  const [{ id }, { notice }] = await Promise.all([params, searchParams]);
  const ctx = await requireTenantContext("operations.manage");
  const order = await orNotFound(getSalesOrder(ctx, id));
  const open = isOpenOrder(order.status);
  const companies = [...new Set(order.lines.map((l) => l.company.name))];
  const counter = order.fulfilment === "COUNTER";
  const where = `${order.customer.name}${order.customer.shopName ? `, ${order.customer.shopName}` : ""} · ${order.customer.area?.name ?? order.warehouse.name}`;

  return (
    <div className="space-y-6">
      <div>
        <BackLink href="/orders">Orders</BackLink>
        <PageHeader
          title={counter ? `Counter sale #${order.number}` : `Order #${order.number}`}
          description={
            counter
              ? `${where} · collected at ${order.warehouse.name} on ${formatDate(order.deliveryDate)}`
              : `${where} · deliver ${formatDate(order.deliveryDate)} · via ${SOURCE[order.source]}`
          }
          actions={
            <>
              {order.bill ? (
                <LinkButton href={`/orders/${order.id}/bill`} variant="outline">
                  Bill #{order.bill.number}
                </LinkButton>
              ) : null}
              {open ? <LinkButton href={`/orders/${order.id}/edit`}>Edit</LinkButton> : null}
              {counter && order.status === "DELIVERED" ? (
                <LinkButton href={`/orders/${order.id}/edit`}>Correct sale</LinkButton>
              ) : null}
              {/* Goods came back at day-end: book them again for the next trip. */}
              {order.lines.some((l) => l.returnedQuantity > 0) ? (
                <LinkButton href={`/orders/new?again=${order.id}`} variant="outline">
                  Book returned goods again
                </LinkButton>
              ) : null}
            </>
          }
        />
        <Notice
          notice={notice}
          next={
            notice === "sold" || notice === "corrected"
              ? [
                  { href: `/orders/${id}/bill`, label: "Print bill" },
                  { href: "/orders/counter", label: "Another counter sale" },
                ]
              : notice === "booked" || notice === "saved"
                ? [
                    { href: `/orders/${id}/bill`, label: "Print bill" },
                    {
                      href: `/orders/new?date=${toDateInput(order.deliveryDate)}`,
                      label: "Book another",
                    },
                  ]
                : []
          }
        />
        <OrderStatusBadge
          status={order.status}
          needsCreditApproval={order.needsCreditApproval}
          counter={counter}
        />
        {order.trip ? (
          <p className="mt-2 text-sm">
            On{" "}
            <Link href={`/delivery/${order.trip.id}`} className="underline underline-offset-4">
              trip #{order.trip.number}
            </Link>{" "}
            ({formatDate(order.trip.tripDate)})
            {order.status === "DISPATCHED" ? (
              <>
                {" · "}
                <Link
                  href={`/delivery/${order.trip.id}/day-end/${order.id}`}
                  className="underline underline-offset-4"
                >
                  enter day-end
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        {order.creditOverrideAt ? (
          <p className="mt-2 text-sm">
            Allowed past the credit limit on {formatDateTime(order.creditOverrideAt)}.
          </p>
        ) : null}
        {order.note ? <p className="mt-2 text-sm">{order.note}</p> : null}
      </div>

      <DataTable>
        <thead>
          <tr>
            <Th>Code</Th>
            <Th>Product</Th>
            {companies.length > 1 ? <Th>Company</Th> : null}
            <Th className="text-right">Dozens</Th>
            {open ? <Th className="text-right">Available</Th> : null}
            {order.reconciledAt ? <Th className="text-right">Delivered</Th> : null}
            <Th className="text-right">Rate / dz</Th>
            <Th>Discount</Th>
            <Th className="text-right">Amount</Th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id}>
              <Td className="font-mono">{l.product.code}</Td>
              <Td>{l.product.name}</Td>
              {companies.length > 1 ? <Td>{l.company.name}</Td> : null}
              <Td className="text-right tabular-nums">{formatDozens(l.quantity)}</Td>
              {order.reconciledAt ? (
                <Td className="text-right tabular-nums">
                  {formatDozens(l.quantity - l.returnedQuantity - l.damagedQuantity)}
                </Td>
              ) : null}
              {open ? (
                <Td className="text-right tabular-nums">
                  {l.available !== null ? formatDozens(l.available) : "—"}
                  {l.available !== null && l.quantity > l.available ? (
                    <Badge variant="destructive" className="ml-1">
                      Short {formatDozens(l.quantity - l.available)}
                    </Badge>
                  ) : null}
                </Td>
              ) : null}
              <Td className="text-right tabular-nums">
                {formatMoney(l.rate)}
                {l.standardRate ? (
                  <div className="text-xs">
                    <Badge variant="secondary">Special rate</Badge>{" "}
                    <span className="text-muted-foreground line-through">
                      {formatMoney(l.standardRate)}
                    </span>
                    {l.rateNote ? <div className="text-muted-foreground">{l.rateNote}</div> : null}
                  </div>
                ) : null}
              </Td>
              <Td>
                {l.discountAmount.gt(0)
                  ? `${formatDiscount(l)} (−${formatMoney(l.discountAmount)})`
                  : "—"}
                {l.customerDiscount ? (
                  <Badge variant="secondary" className="ml-1" title="This customer's own discount">
                    Customer&apos;s
                  </Badge>
                ) : null}
              </Td>
              <Td className="text-right tabular-nums">{formatMoney(l.netAmount)}</Td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {order.specialDiscount.gt(0) ? (
            <tr>
              <td
                className="border-b px-3 py-2"
                colSpan={
                  5 + (companies.length > 1 ? 1 : 0) + (open ? 1 : 0) + (order.reconciledAt ? 1 : 0)
                }
              >
                Special discount on the bill
              </td>
              <Td className="text-right tabular-nums">−{formatMoney(order.specialDiscount)}</Td>
            </tr>
          ) : null}
          <tr className="font-medium">
            <Td>Total</Td>
            <Td />
            {companies.length > 1 ? <Td /> : null}
            <Td className="text-right tabular-nums">
              {formatDozens(order.lines.reduce((s, l) => s + l.quantity, 0))}
            </Td>
            {open ? <Td /> : null}
            {order.reconciledAt ? (
              <Td className="text-right tabular-nums">
                {formatDozens(
                  order.lines.reduce(
                    (s, l) => s + l.quantity - l.returnedQuantity - l.damagedQuantity,
                    0,
                  ),
                )}
              </Td>
            ) : null}
            <Td />
            <Td />
            <Td className="text-right tabular-nums">
              {order.reconciledAt
                ? formatMoney(
                    order.lines
                      .reduce((s, l) => s.add(l.netAmount), new Prisma.Decimal(0))
                      .sub(order.specialDiscount),
                  )
                : formatMoney(order.bill?.netAmount)}
            </Td>
          </tr>
        </tfoot>
      </DataTable>
      {order.reconciledAt && !counter ? (
        <p className="text-sm">
          Amounts above are as booked. After returns and damage the bill is{" "}
          <strong className="tabular-nums">{formatMoney(order.bill?.netAmount)}</strong>.
        </p>
      ) : null}

      {order.bill && order.bill.revisions.length > 0 ? (
        <section aria-labelledby="revisions-heading" className="max-w-xl">
          <h2 id="revisions-heading" className="mb-2 font-medium">
            Bill revisions
          </h2>
          <ul className="space-y-1 text-sm">
            {order.bill.revisions.map((r) => (
              <li key={r.revision} className="flex justify-between gap-3">
                <span>
                  Revision {r.revision}: {r.reason}{" "}
                  <span className="text-muted-foreground">({formatDateTime(r.createdAt)})</span>
                </span>
                <span className="tabular-nums">{formatMoney(r.netAmount)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {open ? (
        <div className="flex flex-wrap gap-2 print:hidden">
          {order.needsCreditApproval && can(ctx.user.role, "orders.overrideCreditLimit") ? (
            <ConfirmAction
              action={approveCreditAction.bind(null, order.id)}
              label="Approve past credit limit"
              confirm={`Allow order #${order.number} past the customer's credit limit?`}
            />
          ) : null}
          <ConfirmAction
            action={cancelSalesOrderAction.bind(null, order.id)}
            label="Cancel order"
            confirm={`Cancel order #${order.number}? Its stock is released.`}
          />
        </div>
      ) : null}

      {/* A counter sale made by mistake: undone by reversal (owner only). */}
      {counter && order.status === "DELIVERED" && can(ctx.user.role, "documents.reverse") ? (
        <div className="print:hidden">
          <ConfirmAction
            action={cancelCounterSaleAction.bind(null, order.id)}
            label="Cancel this sale"
            confirm={`Cancel counter sale #${order.number}? The stock goes back, bill #${order.bill?.number ?? ""} comes off the customer's account and what was paid is reversed, on the sale day. It stays in the list, marked cancelled.`}
          />
        </div>
      ) : null}
    </div>
  );
}

import type { Metadata } from "next";

import { Notice } from "@/components/master/notice";
import { OrderEntry } from "@/components/sales/order-entry";
import { addDays } from "@/server/services/purchasing/calc";
import { businessToday, toDateInput } from "@/lib/dates";
import { can } from "@/server/auth/permissions";
import { requireTenantContext } from "@/server/auth/session";
import { filterParam } from "@/lib/list-params";
import { saveSalesOrderAction } from "@/server/sales-actions";
import { parseDateRange } from "@/server/services/purchasing/filters";
import { areasForOrders } from "@/server/services/master/areas";
import { warehouseOptions } from "@/server/services/master/warehouses";
import { customersForOrders, returnedGoods } from "@/server/services/sales/orders";
import { quantityText } from "@/lib/units";
import { addToBalanceAction } from "@/server/payment-actions";

export const metadata: Metadata = { title: "New order" };

export default async function NewOrderPage({ searchParams }: PageProps<"/orders/new">) {
  const sp = await searchParams;
  const { notice, last } = sp;
  const ctx = await requireTenantContext("operations.manage");
  const lastId = filterParam(sp, "last");
  // "Book returned goods again" from a returned order: its customer and what came back.
  const againId = filterParam(sp, "again");
  const [customers, warehouses, lastOrder, areas, again] = await Promise.all([
    customersForOrders(ctx),
    warehouseOptions(ctx),
    lastId
      ? ctx.db.salesOrder.findUnique({
          where: { id: lastId },
          select: { id: true, number: true, customer: { select: { name: true } } },
        })
      : null,
    areasForOrders(ctx),
    againId ? returnedGoods(ctx, againId) : null,
  ]);
  const today = businessToday();
  // ?date= keeps the delivery date of the order just saved; ?customerId= starts with a customer.
  const date = parseDateRange({ from: sp.date }).from;
  const customerId = again?.customerId ?? filterParam(sp, "customerId");
  return (
    <>
      <OrderEntry
        header={{
          backHref: "/orders",
          backLabel: "Orders",
          title: "New order",
          description:
            "Usually for tomorrow's delivery, as reported by the company's order booker.",
        }}
        notice={
          <Notice
            notice={notice}
            text={
              lastOrder
                ? `Order #${lastOrder.number} for ${lastOrder.customer.name} booked.`
                : undefined
            }
            next={
              lastOrder
                ? [
                    { href: `/orders/${lastOrder.id}`, label: "Open it" },
                    { href: `/orders/${lastOrder.id}/bill`, label: "Print its bill" },
                  ]
                : []
            }
          />
        }
        key={`${String(last ?? "")}:${customerId ?? ""}:${againId ?? ""}`}
        action={saveSalesOrderAction.bind(null, null)}
        customers={customers}
        warehouses={warehouses}
        areas={areas}
        canOverrideCredit={can(ctx.user.role, "orders.overrideCreditLimit")}
        addToBalance={can(ctx.user.role, "payments.manage") ? addToBalanceAction : undefined}
        initial={{
          orderDate: toDateInput(today),
          deliveryDate: toDateInput(date ?? addDays(today, 1)),
          customerId: customers.some((c) => c.id === customerId) ? customerId : undefined,
          ...(again
            ? {
                note: `Returned goods of order #${again.number}, sent again`,
                resentFromId: againId ?? undefined,
                lines: again.lines.map((l) => ({
                  productId: l.productId,
                  qty: quantityText(l.quantity),
                  discount: l.discount,
                })),
              }
            : {}),
        }}
      />
    </>
  );
}

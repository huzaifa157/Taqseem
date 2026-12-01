import type { Metadata } from "next";
import { FileSpreadsheet } from "lucide-react";
import Link from "next/link";

import { ReasonAction } from "@/components/form/reason-action";
import { DATE_VIEW_KEYS, DateBar } from "@/components/list/date-bar";
import { PrintButton } from "@/components/layout/print-button";
import { RequirePermission } from "@/components/layout/no-access";
import { PageHeader } from "@/components/layout/page-header";
import { DataTable, EmptyRow, Td, Th } from "@/components/list/data-table";
import { ListToolbar } from "@/components/list/list-toolbar";
import { Pagination } from "@/components/list/pagination";
import { Notice } from "@/components/master/notice";
import { LinkButton } from "@/components/master/page-helpers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { resolveDateView } from "@/lib/date-view";
import { businessToday, formatDate, toDateInput } from "@/lib/dates";
import { PAYMENT_METHOD_LABEL } from "@/lib/expenses";
import { formatMoney } from "@/lib/format";
import { filterParam, listParamsSchema } from "@/lib/list-params";
import { requireTenantContext } from "@/server/auth/session";
import { reverseExpenseAction } from "@/server/expense-actions";
import { expenseFormOptions, listExpenses } from "@/server/services/expenses";

export const metadata: Metadata = { title: "Expenses" };

export default function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  return (
    <RequirePermission permission="expenses.manage">
      <PageHeader
        title="Expenses"
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <LinkButton href="/expenses/repeating" variant="outline">
              Repeating
            </LinkButton>
            <LinkButton href="/expenses/categories" variant="outline">
              Categories
            </LinkButton>
            <LinkButton href="/expenses/new">Add expense</LinkButton>
          </div>
        }
      />
      <Expenses searchParams={searchParams} />
    </RequirePermission>
  );
}

const FILTER_KEYS = ["q", "categoryId", "method", "warehouseId", "bikeId", "expenseStatus"];

async function Expenses({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const { q, page } = listParamsSchema.parse(sp);
  const ctx = await requireTenantContext("expenses.manage");
  // Today's expenses first; the date bar moves to another day, week, month or range.
  const dates = resolveDateView(sp, businessToday());
  const filters = {
    q,
    categoryId: filterParam(sp, "categoryId"),
    method: filterParam(sp, "method"),
    warehouseId: filterParam(sp, "warehouseId"),
    bikeId: filterParam(sp, "bikeId"),
    status: filterParam(sp, "expenseStatus"),
    from: dates.from,
    to: dates.to,
  };
  const [list, options] = await Promise.all([
    listExpenses(ctx, { ...filters, page }),
    expenseFormOptions(ctx),
  ]);
  const exportQuery = new URLSearchParams([
    ...FILTER_KEYS.flatMap((k) => {
      const v = filterParam(sp, k);
      return v ? [[k, v]] : [];
    }),
    ...(dates.from ? [["from", toDateInput(dates.from)]] : []),
    ...(dates.to ? [["to", toDateInput(dates.to)]] : []),
  ]).toString();
  // The date bar's params, kept when the search or a filter changes (and by "Clear").
  const dateParams = Object.entries(sp).flatMap(([k, v]) => {
    const value = Array.isArray(v) ? v[0] : v;
    return value && DATE_VIEW_KEYS.includes(k) ? [[k, value] as [string, string]] : [];
  });
  const periodWord =
    dates.view === "day"
      ? "on this day"
      : dates.view === "week"
        ? "in this week"
        : dates.view === "month"
          ? "in this month"
          : dates.view === "range"
            ? "in these dates"
            : "yet";
  const filtered = Boolean(
    q ||
    filters.categoryId ||
    filters.method ||
    filters.warehouseId ||
    filters.bikeId ||
    filters.status,
  );

  return (
    <>
      <Notice notice={sp.notice} />
      {/* One bar: which dates, then what was spent and the exports. */}
      <DateBar basePath="/expenses" searchParams={sp} current={dates}>
        <h2 id="totals-heading" className="flex items-baseline gap-2 px-1">
          <span className="text-muted-foreground text-sm">Spent</span>
          <span className="text-xl font-bold tracking-tight tabular-nums">
            {formatMoney(list.totalAmount)}
          </span>
          <span className="text-muted-foreground text-sm">
            {list.total} expense{list.total === 1 ? "" : "s"}
          </span>
        </h2>
        <div className="flex gap-1.5 print:hidden">
          <Button asChild variant="outline" size="sm" title="Download these expenses as Excel">
            <a href={`/expenses/export?${exportQuery}`}>
              <FileSpreadsheet aria-hidden />
              Excel
            </a>
          </Button>
          <PrintButton label="Print" size="sm" />
        </div>
      </DateBar>
      <div className="print:hidden">
        <ListToolbar
          basePath="/expenses"
          hidden={dateParams}
          clearHref={`/expenses?${new URLSearchParams(dateParams).toString()}`}
          params={{ q, status: "all" }}
          showStatus={false}
          compact
          searchPlaceholder="Search expenses"
          filters={[
            {
              name: "categoryId",
              label: "Category",
              value: filters.categoryId,
              options: options.categories.map((c) => ({ value: c.id, label: c.name })),
            },
            {
              name: "method",
              label: "Paid by",
              value: filters.method,
              options: Object.entries(PAYMENT_METHOD_LABEL).map(([value, label]) => ({
                value,
                label,
              })),
            },
            {
              name: "warehouseId",
              label: "Warehouse",
              value: filters.warehouseId,
              options: options.warehouses.map((w) => ({ value: w.id, label: w.name })),
            },
            {
              name: "bikeId",
              label: "Bike",
              value: filters.bikeId,
              options: options.bikes.map((b) => ({ value: b.id, label: b.name })),
            },
            {
              name: "expenseStatus",
              label: "Status",
              value: filters.status,
              options: [
                { value: "POSTED", label: "Posted" },
                { value: "REVERSED", label: "Reversed" },
              ],
            },
          ]}
        />
      </div>

      {list.byCategory.length > 0 ? (
        <ul aria-label="Spent by category" className="mb-3 flex flex-wrap gap-1.5 text-xs">
          {list.byCategory.map((c) => (
            <li key={c.categoryId} className="bg-muted rounded px-2 py-0.5">
              {c.name} <strong className="tabular-nums">{formatMoney(c.amount)}</strong>
            </li>
          ))}
        </ul>
      ) : null}

      <DataTable>
        <thead>
          <tr>
            <Th>No.</Th>
            <Th>Date</Th>
            <Th>Category</Th>
            <Th>Details</Th>
            <Th>For</Th>
            <Th>Paid by</Th>
            <Th className="text-right">Amount</Th>
            <Th>
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {list.rows.length === 0 ? (
            <EmptyRow colSpan={8}>
              No expenses {periodWord}
              {filtered ? " with this search and these filters" : ""}.{" "}
              <Link href="/expenses/new" className="underline">
                Add one
              </Link>
              .
            </EmptyRow>
          ) : null}
          {list.rows.map((e) => {
            const reversed = e.status === "REVERSED";
            return (
              <tr key={e.id} className={reversed ? "text-muted-foreground" : undefined}>
                <Td className="font-medium">#{e.number}</Td>
                <Td className="whitespace-nowrap">{formatDate(e.expenseDate)}</Td>
                <Td>
                  {e.category.name}
                  {e.company ? (
                    <div className="text-xs font-medium">
                      For {e.company.name}: paid back
                      {e.claim
                        ? ` (claim #${e.claim.number}${e.claim.status === "APPLIED" ? ", deducted" : ""})`
                        : ""}
                    </div>
                  ) : null}
                </Td>
                <Td>
                  {e.paidTo ? <div>{e.paidTo}</div> : null}
                  {e.note ? <div className="text-muted-foreground">{e.note}</div> : null}
                  {reversed ? (
                    <div className="text-xs">
                      <Badge variant="outline">Reversed</Badge> {e.reversalReason}
                    </div>
                  ) : null}
                </Td>
                <Td>
                  {[
                    e.warehouse?.name,
                    e.bike?.name,
                    e.trip ? `Trip #${e.trip.number}` : null,
                    e.staff?.name,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Td>
                <Td>{PAYMENT_METHOD_LABEL[e.method]}</Td>
                <Td className={`text-right tabular-nums ${reversed ? "line-through" : ""}`}>
                  {formatMoney(e.amount)}
                </Td>
                <Td className="print:hidden">
                  {reversed ? null : (
                    <ReasonAction
                      action={reverseExpenseAction.bind(null, e.id)}
                      label="Reverse"
                      description={`Reverse expense #${e.number}? It stays in the list, marked reversed, and no longer counts in the totals.`}
                    />
                  )}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </DataTable>
      <div className="print:hidden">
        <Pagination
          basePath="/expenses"
          searchParams={sp}
          page={list.page}
          pageCount={list.pageCount}
          total={list.total}
        />
      </div>
    </>
  );
}

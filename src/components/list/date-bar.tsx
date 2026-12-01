import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type ResolvedDateView } from "@/lib/date-view";
import { toDateInput } from "@/lib/dates";

type Params = Record<string, string | string[] | undefined>;

/** The URL keys the date bar owns; the rest (search, filters) are kept as they are. */
export const DATE_VIEW_KEYS = ["view", "date", "from", "to"];

/** The list's other params (search and filters), without the page and a one-time notice. */
export function keptParams(sp: Params, drop: string[] = DATE_VIEW_KEYS): [string, string][] {
  return Object.entries(sp).flatMap(([k, v]) => {
    const value = Array.isArray(v) ? v[0] : v;
    return value && !drop.includes(k) && k !== "page" && k !== "notice" ? [[k, value]] : [];
  });
}

const STEP = { day: "day", week: "week", month: "month" } as const;

/**
 * Today / This week / This month / Range / All, and arrows to the day, week or month before and
 * after. Plain links (a GET form for the range), so it works without JavaScript and keeps the
 * search and filters.
 */
export function DateBar({
  basePath,
  searchParams,
  current,
  children,
}: {
  basePath: string;
  searchParams: Params;
  current: ResolvedDateView;
  /** Shown at the right end (e.g. the total and the export buttons). */
  children?: React.ReactNode;
}) {
  const kept = keptParams(searchParams);
  const href = (set: Record<string, string>) =>
    `${basePath}?${new URLSearchParams([...kept, ...Object.entries(set)]).toString()}`;
  const tabs: { label: string; set: Record<string, string>; active: boolean }[] = [
    { label: "Today", set: {}, active: current.view === "day" },
    { label: "This week", set: { view: "week" }, active: current.view === "week" },
    { label: "This month", set: { view: "month" }, active: current.view === "month" },
    {
      label: "Range",
      set: {
        view: "range",
        // Start the range from what is on screen.
        ...(current.from ? { from: toDateInput(current.from) } : {}),
        ...(current.to ? { to: toDateInput(current.to) } : {}),
      },
      active: current.view === "range",
    },
    { label: "All", set: { view: "all" }, active: current.view === "all" },
  ];
  const step = current.view in STEP ? STEP[current.view as keyof typeof STEP] : null;
  const at = (date: string) =>
    href({ ...(current.view === "day" ? {} : { view: current.view }), date });

  return (
    <div className="bg-card mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border p-1.5">
      <nav
        aria-label="Dates shown"
        className="bg-muted flex flex-wrap gap-0.5 rounded-md p-0.5 print:hidden"
      >
        {tabs.map((t) => (
          <Link
            key={t.label}
            href={href(t.set)}
            replace
            scroll={false}
            aria-current={t.active ? "page" : undefined}
            className={`rounded px-2.5 py-1 text-sm font-medium transition-colors ${
              t.active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {step ? (
        <div className="flex items-center gap-1">
          <Button asChild variant="outline" size="icon" className="size-8 print:hidden">
            <Link
              href={at(current.prev!)}
              replace
              scroll={false}
              aria-label={`Previous ${step}`}
              title={`Previous ${step}`}
            >
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <p className="min-w-40 px-1 text-center font-semibold tabular-nums" aria-live="polite">
            {current.label}
          </p>
          {current.next ? (
            <Button asChild variant="outline" size="icon" className="size-8 print:hidden">
              <Link
                href={at(current.next)}
                replace
                scroll={false}
                aria-label={`Next ${step}`}
                title={`Next ${step}`}
              >
                <ChevronRight aria-hidden />
              </Link>
            </Button>
          ) : (
            <Button
              variant="outline"
              size="icon"
              className="size-8 print:hidden"
              disabled
              aria-label={`Next ${step}`}
            >
              <ChevronRight aria-hidden />
            </Button>
          )}
          {current.current ? null : (
            <Link
              href={href(current.view === "day" ? {} : { view: current.view })}
              replace
              scroll={false}
              className="text-muted-foreground hover:text-foreground ml-1 text-xs underline print:hidden"
            >
              Back to {current.view === "day" ? "today" : `this ${step}`}
            </Link>
          )}
        </div>
      ) : null}

      {current.view === "range" ? (
        <form action={basePath} className="flex flex-wrap items-center gap-2 print:hidden">
          {kept.map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <input type="hidden" name="view" value="range" />
          <label className="text-muted-foreground flex items-center gap-1 text-sm">
            From
            <Input
              type="date"
              name="from"
              defaultValue={current.from ? toDateInput(current.from) : ""}
              className="h-8 w-36"
            />
          </label>
          <label className="text-muted-foreground flex items-center gap-1 text-sm">
            to
            <Input
              type="date"
              name="to"
              defaultValue={current.to ? toDateInput(current.to) : ""}
              className="h-8 w-36"
            />
          </label>
          <Button type="submit" variant="secondary" size="sm" className="h-8">
            Show
          </Button>
        </form>
      ) : null}

      {children ? (
        <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}

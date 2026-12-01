import { formatDate, toDateInput } from "./dates";

// The date bar of a list (Expenses): one day (the default, today), a week, a month, a typed range
// or everything, with arrows to the period before and after. Kept in the URL: `view`, `date`
// (any day inside the day / week / month shown), `from` and `to` (a range).

export const DATE_VIEWS = {
  day: "Day",
  week: "Week",
  month: "Month",
  range: "Range",
  all: "All",
} as const;
export type DateView = keyof typeof DATE_VIEWS;

export type ResolvedDateView = {
  view: DateView;
  /** The day the day / week / month view is on. */
  date: Date;
  from?: Date;
  to?: Date;
  /** e.g. "Today · Sat 28 Nov 2026", "23 – 29 Nov 2026", "November 2026". */
  label: string;
  /** The `date` of the period before / after (null: after would be in the future). */
  prev: string | null;
  next: string | null;
  /** The period shown holds today. */
  current: boolean;
};

const DAY_MS = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const parseDay = (v: unknown): Date | null => {
  if (typeof v !== "string" || !ISO.test(v)) return null;
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);
const monday = (d: Date) => addDays(d, -((d.getUTCDay() + 6) % 7));
const monthStart = (d: Date, shift = 0) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, 1));
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const weekday = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(d);
const monthName = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(d);

/** The view from the URL; no view (or a bad one) is today. */
export function resolveDateView(
  sp: Record<string, string | string[] | undefined>,
  today: Date,
): ResolvedDateView {
  const asked = first(sp.view);
  let view: DateView = asked && asked in DATE_VIEWS ? (asked as DateView) : "day";
  // Old links (and the Excel export) carry only from / to: a range.
  if (!asked && (first(sp.from) || first(sp.to))) view = "range";
  const date = parseDay(first(sp.date)) ?? today;
  const iso = toDateInput;
  const notFuture = (d: Date) => (d.getTime() <= today.getTime() ? iso(d) : null);

  if (view === "day") {
    const yesterday = addDays(today, -1).getTime() === date.getTime();
    const name =
      date.getTime() === today.getTime() ? "Today" : yesterday ? "Yesterday" : weekday(date);
    return {
      view,
      date,
      from: date,
      to: date,
      label: `${name} · ${name === weekday(date) ? "" : `${weekday(date)} `}${formatDate(date)}`,
      prev: iso(addDays(date, -1)),
      next: notFuture(addDays(date, 1)),
      current: date.getTime() === today.getTime(),
    };
  }
  if (view === "week") {
    const from = monday(date);
    const to = addDays(from, 6);
    const sameMonth = from.getUTCMonth() === to.getUTCMonth();
    const fromText = sameMonth
      ? String(from.getUTCDate())
      : formatDate(from).replace(/ \d{4}$/, "");
    return {
      view,
      date,
      from,
      to,
      label: `${fromText} – ${formatDate(to)}`,
      prev: iso(addDays(from, -7)),
      next: notFuture(addDays(from, 7)),
      current: from.getTime() <= today.getTime() && today.getTime() <= to.getTime(),
    };
  }
  if (view === "month") {
    const from = monthStart(date);
    const to = addDays(monthStart(date, 1), -1);
    return {
      view,
      date,
      from,
      to,
      label: monthName(from),
      prev: iso(monthStart(date, -1)),
      next: notFuture(monthStart(date, 1)),
      current: from.getTime() <= today.getTime() && today.getTime() <= to.getTime(),
    };
  }
  if (view === "range") {
    let from = parseDay(first(sp.from)) ?? undefined;
    let to = parseDay(first(sp.to)) ?? undefined;
    if (from && to && from > to) [from, to] = [to, from];
    const label =
      from || to
        ? `${from ? formatDate(from) : "…"} – ${to ? formatDate(to) : "…"}`
        : "Choose the dates";
    return { view, date, from, to, label, prev: null, next: null, current: false };
  }
  return { view, date, label: "All dates", prev: null, next: null, current: false };
}

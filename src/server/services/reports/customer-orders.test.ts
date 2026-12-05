import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { monthsOf, orderRange } = await import("./customer-orders");

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (r: { from: Date; to: Date }) =>
  [r.from, r.to].map((x) => x.toISOString().slice(0, 10));

describe("customer orders dates", () => {
  const today = d("2026-12-04");

  it("this month, last month, last 3 and 6 months (including this one), this year", () => {
    expect(iso(orderRange("month", today))).toEqual(["2026-12-01", "2026-12-04"]);
    expect(iso(orderRange("last-month", today))).toEqual(["2026-11-01", "2026-11-30"]);
    expect(iso(orderRange("3-months", today))).toEqual(["2026-10-01", "2026-12-04"]);
    expect(iso(orderRange("6-months", today))).toEqual(["2026-07-01", "2026-12-04"]);
    expect(iso(orderRange("year", today))).toEqual(["2026-01-01", "2026-12-04"]);
  });

  it("last month in January is December of the year before", () => {
    expect(iso(orderRange("last-month", d("2027-01-10")))).toEqual(["2026-12-01", "2026-12-31"]);
  });

  it("from – to, swapped when typed backwards", () => {
    expect(
      iso(orderRange("custom", today, { from: d("2026-10-05"), to: d("2026-09-01") })),
    ).toEqual(["2026-09-01", "2026-10-05"]);
  });

  it("lists the months a range touches", () => {
    expect(monthsOf(d("2026-07-01"), d("2026-12-04")).map((m) => m.label)).toEqual([
      "Jul 26",
      "Aug 26",
      "Sep 26",
      "Oct 26",
      "Nov 26",
      "Dec 26",
    ]);
    expect(monthsOf(d("2026-12-01"), d("2026-12-04")).map((m) => m.key)).toEqual(["2026-12"]);
  });
});

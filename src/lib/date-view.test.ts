import { describe, expect, it } from "vitest";

import { resolveDateView } from "./date-view";

const TODAY = new Date("2026-11-28T00:00:00.000Z"); // a Saturday
const iso = (d?: Date) => d?.toISOString().slice(0, 10);

describe("date view", () => {
  it("opens on today, with yesterday behind the left arrow and nothing ahead", () => {
    const v = resolveDateView({}, TODAY);
    expect([v.view, iso(v.from), iso(v.to), v.label]).toEqual([
      "day",
      "2026-11-28",
      "2026-11-28",
      "Today · Sat 28 Nov 2026",
    ]);
    expect([v.prev, v.next, v.current]).toEqual(["2026-11-27", null, true]);
  });

  it("names yesterday and other days", () => {
    expect(resolveDateView({ date: "2026-11-27" }, TODAY).label).toBe(
      "Yesterday · Fri 27 Nov 2026",
    );
    const v = resolveDateView({ view: "day", date: "2026-11-26" }, TODAY);
    expect([v.label, v.next, v.current]).toEqual(["Thu · 26 Nov 2026", "2026-11-27", false]);
  });

  it("shows the week from Monday to Sunday", () => {
    const v = resolveDateView({ view: "week" }, TODAY);
    expect([iso(v.from), iso(v.to), v.label, v.prev, v.next, v.current]).toEqual([
      "2026-11-23",
      "2026-11-29",
      "23 – 29 Nov 2026",
      "2026-11-16",
      null,
      true,
    ]);
    // A week across two months.
    expect(resolveDateView({ view: "week", date: "2026-12-01" }, TODAY).label).toBe(
      "30 Nov – 6 Dec 2026",
    );
  });

  it("shows the whole month", () => {
    const v = resolveDateView({ view: "month", date: "2026-10-15" }, TODAY);
    expect([iso(v.from), iso(v.to), v.label, v.prev, v.next, v.current]).toEqual([
      "2026-10-01",
      "2026-10-31",
      "October 2026",
      "2026-09-01",
      "2026-11-01",
      false,
    ]);
    expect(resolveDateView({ view: "month" }, TODAY).next).toBeNull();
  });

  it("takes a range (old links with only from / to too), swapped when reversed", () => {
    const v = resolveDateView({ from: "2026-11-20", to: "2026-11-10" }, TODAY);
    expect([v.view, iso(v.from), iso(v.to), v.label]).toEqual([
      "range",
      "2026-11-10",
      "2026-11-20",
      "10 Nov 2026 – 20 Nov 2026",
    ]);
  });

  it("shows everything for All, and today for a view it does not know", () => {
    const all = resolveDateView({ view: "all", from: "2026-11-01" }, TODAY);
    expect([all.from, all.to]).toEqual([undefined, undefined]);
    expect(resolveDateView({ view: "year", date: "bad" }, TODAY).label).toBe(
      "Today · Sat 28 Nov 2026",
    );
  });
});

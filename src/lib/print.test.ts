import { describe, expect, it } from "vitest";

import {
  billLayout,
  billPagination,
  billPageCss,
  COPY_LABELS,
  copyFontPt,
  DEFAULT_PRINT_SETTINGS,
  paperHint,
  paginateBill,
  paperSize,
  statementPageCss,
  toSheets,
  tripSheetCss,
  usesCompactBill,
} from "./print";

describe("paper and layout", () => {
  it("knows the paper sizes, with A5 as the default and fallback", () => {
    expect(paperSize({ paper: "A5" })).toEqual({ widthMm: 148, heightMm: 210 });
    expect(paperSize({ paper: "HALF_A4" })).toEqual({ widthMm: 210, heightMm: 148.5 });
    expect(paperSize({ paper: "CUSTOM", widthMm: 80, heightMm: 200 })).toEqual({
      widthMm: 80,
      heightMm: 200,
    });
    expect(paperSize({ paper: "CUSTOM" })).toEqual({ widthMm: 148, heightMm: 210 });
  });

  it("puts two bills on an A4 sheet when asked", () => {
    expect(billLayout({ ...DEFAULT_PRINT_SETTINGS, twoPerA4: true })).toEqual({
      sheet: { widthMm: 210, heightMm: 297 },
      bill: { widthMm: 210, heightMm: 148.5 },
      perSheet: 2,
      copies: 1,
      sideBySide: false,
    });
    expect(billLayout({ ...DEFAULT_PRINT_SETTINGS, paper: "A6" }).perSheet).toBe(1);
  });

  it("groups bills into sheets", () => {
    expect(toSheets([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    expect(toSheets([1, 2], 1)).toEqual([[1], [2]]);
  });
});

describe("print CSS", () => {
  it("one bill per page: the paper size and margin go on @page", () => {
    const css = billPageCss({ ...DEFAULT_PRINT_SETTINGS, marginMm: 6, fontSizePt: 9 });
    expect(css).toContain("@page { size: 148mm 210mm; margin: 6mm; }");
    expect(css).toContain(".print-root { font-size: 9pt; }");
  });

  it("two per A4: A4 page with no margin, each half padded and separated by a cut line", () => {
    const css = billPageCss({ ...DEFAULT_PRINT_SETTINGS, twoPerA4: true });
    expect(css).toContain("@page { size: 210mm 297mm; margin: 0; }");
    expect(css).toContain(".print-bill { height: 148.5mm; padding: 8mm;");
    expect(css).toContain("border-top: 1px dashed #000");
  });

  it("two copies per A5: A5 sideways, the same bill side by side, compact, bigger text", () => {
    const s = { ...DEFAULT_PRINT_SETTINGS, twoPerA4: true, twoCopiesPerA5: true };
    expect(billLayout(s)).toEqual({
      sheet: { widthMm: 210, heightMm: 148 },
      bill: { widthMm: 105, heightMm: 148 },
      perSheet: 2,
      copies: 2,
      sideBySide: true,
    });
    const css = billPageCss(s);
    expect(css).toContain("@page { size: 210mm 148mm; margin: 0; }");
    expect(css).toContain("flex-direction: row;");
    // Thin margins, whatever the margin setting (8 mm here).
    expect(css).toContain(".print-bill { width: 105mm; height: 148mm; padding: 4mm;");
    expect(css).toContain(".print-bill + .print-bill { border-left: 1px dashed #000; }");
    // Larger text than the 10 pt setting; a larger setting is kept.
    expect(css).toContain(".print-root { font-size: 11pt; }");
    expect(copyFontPt({ fontSizePt: 12 })).toBe(12);
    expect(COPY_LABELS).toEqual(["ORIGINAL", "DUPLICATE"]);
    expect(usesCompactBill(s)).toBe(true);
    expect(usesCompactBill(DEFAULT_PRINT_SETTINGS)).toBe(false);
    expect(toSheets(["a", "b"], 2, 2)).toEqual([
      ["a", "a"],
      ["b", "b"],
    ]);
    expect(paperHint(s)).toBe("Prints 2 copies of each bill side by side on A5, sideways");
  });

  it("trip sheets leave paper and layout to the print dialog; the loading sheet fits a landscape page", () => {
    const css = tripSheetCss("A4");
    // No size: the dialog keeps its paper and portrait / landscape choices.
    // Room at the sides, where printers cut off the edge.
    expect(css).toContain("@page { margin: 10mm 14mm; }");
    expect(css).not.toMatch(/@page {[^}]*size/);
    expect(css).toContain(".loading-page { width: 269mm; height: 189mm;");
    expect(css).toContain(".loading-page { break-after: page; }");
    expect(css).toContain(
      "@media print and (orientation: portrait) { .print-root { font-size: 6.5pt; } }",
    );
  });

  it("statements always print on A4", () => {
    expect(statementPageCss({ ...DEFAULT_PRINT_SETTINGS, paper: "A6", marginMm: 4 })).toContain(
      "@page { size: 210mm 297mm; margin: 8mm; }",
    );
  });
});

describe("paperHint", () => {
  it("names the paper", () => {
    expect(paperHint(DEFAULT_PRINT_SETTINGS)).toBe("Prints on A5 (148 × 210 mm)");
    expect(paperHint({ ...DEFAULT_PRINT_SETTINGS, twoPerA4: true })).toBe(
      "Prints 2 bills per A4 sheet",
    );
    expect(
      paperHint({ ...DEFAULT_PRINT_SETTINGS, paper: "CUSTOM", widthMm: 100, heightMm: 200 }),
    ).toBe("Prints on 100 × 200 mm paper");
  });
});

describe("bill pages", () => {
  const A5 = DEFAULT_PRINT_SETTINGS;
  const A4 = { ...DEFAULT_PRINT_SETTINGS, paper: "A4" as const };

  it("paginates only bills printed one per sheet in the full layout", () => {
    expect(billPagination(A5)).not.toBeNull();
    expect(billPagination({ ...A5, twoPerA4: true })).toBeNull();
    expect(billPagination({ ...A5, compact: true })).toBeNull();
    expect(billPagination({ ...A5, twoCopiesPerA5: true })).toBeNull();
  });

  it("fits more rows on A4 than A5 and fewer at a bigger font; the tick column only on A4", () => {
    const a5 = billPagination(A5)!;
    const a4 = billPagination(A4)!;
    expect(a4.firstRows).toBeGreaterThan(a5.firstRows);
    expect(a5.nextRows).toBeGreaterThan(a5.firstRows); // the short header leaves more room
    expect(billPagination({ ...A5, fontSizePt: 14 })!.firstRows).toBeLessThan(a5.firstRows);
    expect(a5.wide).toBe(false);
    expect(a4.wide).toBe(true);
    expect(a5.pageHeightMm).toBe(210 - 16);
  });

  it("splits lines into pages, keeping room for the totals on the last", () => {
    const p = { firstRows: 30, nextRows: 36, totalsRows: 8 };
    const lines = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    const sizes = (n: number) => paginateBill(lines(n), p).map((page) => page.length);
    expect(sizes(1)).toEqual([1]);
    expect(sizes(23)).toEqual([23]); // 30 + 1 − 8: the totals fit on page 1
    expect(sizes(24)).toEqual([23, 1]); // one more: page 2 gets a line and the totals
    expect(sizes(50)).toEqual([30, 20]);
    expect(sizes(59)).toEqual([30, 29]);
    expect(sizes(60)).toEqual([30, 29, 1]);
    expect(sizes(120)).toEqual([30, 36, 36, 18]);
    // Every line once, in order.
    expect(paginateBill(lines(120), p).flat()).toEqual(lines(120));
  });

  it("still makes progress on tiny pages", () => {
    const sizes = paginateBill([1, 2, 3, 4], { firstRows: 1, nextRows: 1, totalsRows: 8 });
    expect(sizes.flat()).toEqual([1, 2, 3, 4]);
    expect(sizes.every((page) => page.length >= 1)).toBe(true);
  });
});

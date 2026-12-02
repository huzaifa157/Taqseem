import type { Metadata } from "next";

import { PaperSwitch } from "@/components/delivery/paper-switch";
import { DriverSheet } from "@/components/delivery/trip-sheets";
import { orNotFound } from "@/components/master/page-helpers";
import { FitText } from "@/components/print/fit-copies";
import { PrintStyles, PrintToolbar } from "@/components/print/print-frame";
import { TRIP_SHEET_PAGES, tripPaper, tripSheetCss, tripSheetInnerWidthMm } from "@/lib/print";
import { requireTenantContext } from "@/server/auth/session";
import { getDriverSheet } from "@/server/services/delivery/trips";
import { getPrintProfile } from "@/server/services/settings";

export const metadata: Metadata = { title: "Driver sheet" };

/** The sheet the driver fills in at each shop: one table, A5 or A4 sideways, shrunk to fit a page. */
export default async function DriverSheetPage({
  params,
  searchParams,
}: PageProps<"/delivery/[id]/driver-sheet">) {
  const { id } = await params;
  const paper = tripPaper((await searchParams).paper);
  const page = TRIP_SHEET_PAGES[paper];
  const ctx = await requireTenantContext("operations.manage");
  const [trip, profile] = await Promise.all([
    orNotFound(getDriverSheet(ctx, id)),
    getPrintProfile(ctx),
  ]);
  return (
    <div className="print-root">
      <PrintStyles css={tripSheetCss(paper)} />
      <FitText
        selector=".driver-page[data-fit-page]"
        fontPt={page.driverFontPt}
        minPt={page.driverMinPt}
      />
      <PrintToolbar
        back={{ href: `/delivery/${id}`, label: `Trip #${trip.number}` }}
        hint={`In the print dialog choose ${paper}, Layout: Landscape (the browser remembers it). For two-sided and all printer options: Print using system dialog (Ctrl+Shift+P). Enter it at day-end in the same order.`}
      >
        <PaperSwitch href={`/delivery/${id}/driver-sheet`} paper={paper} />
      </PrintToolbar>
      {/* On a narrow screen the sheet scrolls sideways instead of squeezing its columns. */}
      <div className="overflow-x-auto print:overflow-visible">
        <div style={{ minWidth: `${tripSheetInnerWidthMm(paper)}mm` }} className="print:!min-w-0">
          <DriverSheet trip={trip} business={profile.business} />
        </div>
      </div>
    </div>
  );
}

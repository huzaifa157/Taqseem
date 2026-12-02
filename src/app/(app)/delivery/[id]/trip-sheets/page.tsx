import type { Metadata } from "next";

import { PaperSwitch } from "@/components/delivery/paper-switch";
import { DriverSheet, LoadingSheet } from "@/components/delivery/trip-sheets";
import { orNotFound } from "@/components/master/page-helpers";
import { FitText } from "@/components/print/fit-copies";
import { PrintStyles, PrintToolbar } from "@/components/print/print-frame";
import { TRIP_SHEET_PAGES, tripPaper, tripSheetCss, tripSheetInnerWidthMm } from "@/lib/print";
import { requireTenantContext } from "@/server/auth/session";
import { getDriverSheet } from "@/server/services/delivery/trips";
import { getPrintProfile } from "@/server/services/settings";

export const metadata: Metadata = { title: "Loading and driver sheet" };

/**
 * Both trip sheets in one print, for the two sides of one sheet: the loading sheet on page 1 (it
 * always fits one page, so the driver sheet always starts on the back), then the driver sheet.
 * Both A4 sideways, so double-sided printing flips them the same way.
 */
export default async function TripSheetsPage({
  params,
  searchParams,
}: PageProps<"/delivery/[id]/trip-sheets">) {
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
        selector=".loading-page[data-fit-page]"
        fontPt={page.loadingFontPt}
        minPt={page.loadingMinPt}
      />
      <FitText
        selector=".driver-page[data-fit-page]"
        fontPt={page.driverFontPt}
        minPt={page.driverMinPt}
      />
      <PrintToolbar
        back={{ href: `/delivery/${id}`, label: `Trip #${trip.number}` }}
        hint={`Page 1 loading sheet, then the driver sheet. Choose ${paper}, Layout: Landscape, and Two-sided (flip on short edge). No two-sided option? Use Print using system dialog (Ctrl+Shift+P), or print page 1, turn the sheet over, then print the rest.`}
      >
        <PaperSwitch href={`/delivery/${id}/trip-sheets`} paper={paper} />
      </PrintToolbar>
      <div className="overflow-x-auto print:overflow-visible">
        <div
          style={{ minWidth: `${tripSheetInnerWidthMm(paper)}mm` }}
          className="space-y-8 print:!min-w-0 print:space-y-0"
        >
          <LoadingSheet trip={trip} business={profile.business} />
          <DriverSheet trip={trip} business={profile.business} />
        </div>
      </div>
    </div>
  );
}

import type { Metadata } from "next";

import { PaperSwitch } from "@/components/delivery/paper-switch";
import { LoadingSheet } from "@/components/delivery/trip-sheets";
import { orNotFound } from "@/components/master/page-helpers";
import { FitText } from "@/components/print/fit-copies";
import { PrintStyles, PrintToolbar } from "@/components/print/print-frame";
import { TRIP_SHEET_PAGES, tripPaper, tripSheetCss } from "@/lib/print";
import { requireTenantContext } from "@/server/auth/session";
import { getTrip } from "@/server/services/delivery/trips";
import { getPrintProfile } from "@/server/services/settings";

export const metadata: Metadata = { title: "Loading sheet" };

/** What to load on the bike and the stops in visiting order: one page, A5 or A4 sideways. */
export default async function LoadingSheetPage({
  params,
  searchParams,
}: PageProps<"/delivery/[id]/loading-sheet">) {
  const { id } = await params;
  const paper = tripPaper((await searchParams).paper);
  const page = TRIP_SHEET_PAGES[paper];
  const ctx = await requireTenantContext("operations.manage");
  const [trip, profile] = await Promise.all([orNotFound(getTrip(ctx, id)), getPrintProfile(ctx)]);
  return (
    <div className="print-root">
      <PrintStyles css={tripSheetCss(paper)} />
      <FitText
        selector=".loading-page[data-fit-page]"
        fontPt={page.loadingFontPt}
        minPt={page.loadingMinPt}
      />
      <PrintToolbar
        back={{ href: `/delivery/${id}`, label: `Trip #${trip.number}` }}
        hint={`In the print dialog choose ${paper}, Layout: Landscape (the browser remembers it). For two-sided and all printer options: Print using system dialog (Ctrl+Shift+P).`}
      >
        <PaperSwitch href={`/delivery/${id}/loading-sheet`} paper={paper} />
      </PrintToolbar>
      <div className="overflow-x-auto print:overflow-visible">
        <LoadingSheet trip={trip} business={profile.business} />
      </div>
    </div>
  );
}

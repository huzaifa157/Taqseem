import Link from "next/link";

import { TRIP_PAPERS, type TripPaper } from "@/lib/print";
import { cn } from "@/lib/utils";

/** A5 / A4 for the trip sheets: links back to the same sheet laid out for the other paper. */
export function PaperSwitch({ href, paper }: { href: string; paper: TripPaper }) {
  return (
    <div role="group" aria-label="Paper" className="bg-muted flex rounded-lg p-1 text-sm">
      {TRIP_PAPERS.map((p) => (
        <Link
          key={p}
          href={`${href}?paper=${p.toLowerCase()}`}
          aria-current={p === paper ? "true" : undefined}
          className={cn(
            "rounded-md px-3 py-1",
            p === paper
              ? "bg-background font-semibold shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {p}
        </Link>
      ))}
    </div>
  );
}

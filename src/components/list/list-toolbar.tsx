import Form from "next/form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { NativeSelect } from "@/components/ui/native-select";
import type { ListParams } from "@/lib/list-params";

import { AutoSubmit, ClearFilters } from "./auto-submit";

export type FilterConfig = {
  name: string;
  label: string;
  value?: string;
  options: { value: string; label: string }[];
  /** No "All" option. */
  required?: boolean;
};

/**
 * Search + filters as a GET form: keeps filters in the URL so lists can be bookmarked. Applies
 * itself as you type (search) or choose (filters); Enter still works, and so does the form without
 * JavaScript.
 */
export function ListToolbar({
  basePath,
  params,
  filters = [],
  searchPlaceholder = "Search",
  showStatus = true,
  showSearch = true,
  dateRange,
  allOption = "All",
  hidden = [],
  clearHref,
  compact = false,
}: {
  basePath: string;
  params: Pick<ListParams, "q" | "status">;
  filters?: FilterConfig[];
  searchPlaceholder?: string;
  /** The Active / Deactivated filter of master-data lists. */
  showStatus?: boolean;
  showSearch?: boolean;
  /** Adds From / To date inputs (transaction lists). */
  dateRange?: { from?: string; to?: string; label?: string };
  /** First option of each filter. */
  allOption?: string;
  /** Params set elsewhere on the page (e.g. the date bar), kept when the filters apply. */
  hidden?: [string, string][];
  /** Where "Clear" goes (default: the list with nothing set). */
  clearHref?: string;
  /**
   * One slim row: no labels above the boxes (each dropdown names itself, "Category: All"), no
   * Apply button (it applies itself; Enter still works).
   */
  compact?: boolean;
}) {
  const label = compact ? "sr-only" : "text-muted-foreground text-xs font-medium";
  return (
    // next/form: a GET form that navigates without a full page load, so the list updates in place
    // while typing (AutoSubmit) and focus stays in the search box.
    <Form
      action={basePath}
      replace
      scroll={false}
      role="search"
      className={`flex flex-wrap items-end ${compact ? "mb-3 gap-1.5" : "mb-4 gap-2"}`}
    >
      <AutoSubmit />
      {hidden.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {showSearch ? (
        <div className={`min-w-48 flex-1 ${compact ? "" : "space-y-1"}`}>
          <label
            htmlFor="q"
            className={
              compact
                ? "sr-only"
                : "text-muted-foreground flex items-center gap-2 text-xs font-medium"
            }
          >
            Search
            {compact ? null : (
              <span className="font-normal pointer-coarse:hidden" aria-hidden>
                just type · <Kbd>↓</Kbd> to the list · <Kbd>Esc</Kbd> clears
              </span>
            )}
          </label>
          {/* Typing anywhere on the page lands here (components/layout/keyboard-shortcuts). */}
          <Input
            id="q"
            name="q"
            type="search"
            data-list-search
            autoComplete="off"
            defaultValue={params.q ?? ""}
            placeholder={searchPlaceholder}
            className={compact ? "h-8" : undefined}
          />
        </div>
      ) : null}
      {filters.map((filter) => (
        <div key={filter.name} className={compact ? "" : "space-y-1"}>
          <label htmlFor={`filter-${filter.name}`} className={label}>
            {filter.label}
          </label>
          <NativeSelect
            id={`filter-${filter.name}`}
            name={filter.name}
            defaultValue={filter.value ?? ""}
            className={compact ? "h-8 w-40 text-sm" : "w-44"}
          >
            {filter.required ? null : (
              <option value="">{compact ? `${filter.label}: ${allOption}` : allOption}</option>
            )}
            {filter.options.map((o) => (
              <option key={o.value} value={o.value}>
                {compact ? `${filter.label}: ${o.label}` : o.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      ))}
      {dateRange ? (
        <>
          <div className="space-y-1">
            <label htmlFor="filter-from" className="text-muted-foreground text-xs font-medium">
              {dateRange.label ?? "Date"} from
            </label>
            <Input
              id="filter-from"
              name="from"
              type="date"
              defaultValue={dateRange.from ?? ""}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="filter-to" className="text-muted-foreground text-xs font-medium">
              to
            </label>
            <Input
              id="filter-to"
              name="to"
              type="date"
              defaultValue={dateRange.to ?? ""}
              className="w-40"
            />
          </div>
        </>
      ) : null}
      {showStatus ? (
        <div className="space-y-1">
          <label htmlFor="filter-status" className="text-muted-foreground text-xs font-medium">
            Status
          </label>
          <NativeSelect
            id="filter-status"
            name="status"
            defaultValue={params.status}
            className="w-32"
          >
            <option value="active">Active</option>
            <option value="inactive">Deactivated</option>
            <option value="all">All</option>
          </NativeSelect>
        </div>
      ) : null}
      <Button type="submit" variant="secondary" className={compact ? "sr-only" : undefined}>
        Apply
      </Button>
      <ClearFilters href={clearHref ?? basePath} size={compact ? "sm" : undefined} />
    </Form>
  );
}

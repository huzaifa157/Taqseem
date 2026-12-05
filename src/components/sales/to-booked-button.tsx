"use client";

import { useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action-state";
import { counterSalesToBookedAction } from "@/server/sales-actions";

/**
 * Orders list (owner): the ticked counter sales become booked delivery orders. Reads the ticked
 * boxes of the list's form (name "ids"); orders that are not counter sales are skipped and named.
 */
export function ToBookedButton() {
  const ref = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<ActionState | null>(null);
  const [pending, start] = useTransition();
  const run = () => {
    const form = ref.current?.form;
    const ids = form
      ? [...form.querySelectorAll<HTMLInputElement>('input[name="ids"]:checked')].map(
          (i) => i.value,
        )
      : [];
    if (ids.length === 0) {
      setState({ status: "error", message: "Tick the counter sales to change first." });
      return;
    }
    const ok = window.confirm(
      `Change ${ids.length} ticked ${ids.length === 1 ? "sale" : "sales"} to booked orders?\n\n` +
        "Each counter sale is cancelled (stock back, bill off the account, any payment taken at the counter reversed, on the sale day) " +
        "and booked again for delivery with the same customer and items, dated today. Then add them to a trip.",
    );
    if (!ok) return;
    start(async () => {
      const result = await counterSalesToBookedAction(ids);
      setState(result);
      if (result.status === "success" && form)
        form
          .querySelectorAll<HTMLInputElement>('input[name="ids"]:checked')
          .forEach((i) => (i.checked = false));
    });
  };
  return (
    <>
      <Button ref={ref} type="button" variant="outline" size="sm" disabled={pending} onClick={run}>
        {pending ? "Changing…" : "Change to booked order"}
      </Button>
      {state && state.status !== "idle" && state.message ? (
        <p
          role={state.status === "success" ? "status" : "alert"}
          className={`basis-full text-sm ${state.status === "success" ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}`}
        >
          {state.message}
        </p>
      ) : null}
    </>
  );
}

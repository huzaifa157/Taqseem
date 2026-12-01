"use client";

import { useActionState, useState } from "react";

import { FieldError, FormMessage } from "@/components/form/form-message";
import { useRequestId } from "@/components/form/use-request-id";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type ActionState, fieldError, idleState } from "@/lib/action-state";
import { formatMoney } from "@/lib/format";

/**
 * Customer page: what the customer owes now, and "Change balance" to set it to the right figure
 * (up or down). The difference is posted as one correction entry with the note; the statement
 * shows it as "Balance corrected from … to …".
 */
export function ChangeBalanceForm({
  action,
  balance,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  /** Current balance: positive = owes us, negative = advance. */
  balance: string;
}) {
  const [round, setRound] = useState(0);
  return (
    <Inner key={round} action={action} balance={balance} onDone={() => setRound((r) => r + 1)} />
  );
}

function Inner({
  action,
  balance,
  onDone,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  balance: string;
  onDone: () => void;
}) {
  const [state, formAction, saving] = useActionState(action, idleState);
  const withRequestId = useRequestId();
  const [open, setOpen] = useState(false);
  const n = Number(balance);
  const now =
    n < 0 ? `Advance Rs ${formatMoney((-n).toFixed(2))}` : `Owes Rs ${formatMoney(balance)}`;

  if (state.status === "success")
    return (
      <div className="space-y-2">
        <FormMessage state={state} />
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Change again
        </Button>
      </div>
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-2xl font-bold tabular-nums">{now}</p>
        {open ? null : (
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            Change balance
          </Button>
        )}
      </div>
      {open ? (
        <form
          action={(fd) => formAction(withRequestId(fd))}
          className="flex max-w-3xl flex-wrap items-end gap-2 rounded-lg border p-3"
        >
          <div className="space-y-1">
            <label htmlFor="balance" className="text-sm font-medium">
              Should owe now (Rs)
            </label>
            <Input
              id="balance"
              name="balance"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              defaultValue={balance}
              onFocus={(e) => e.currentTarget.select()}
              className="w-40 text-right tabular-nums"
              aria-describedby="balance-hint"
              aria-invalid={fieldError(state, "balance") ? true : undefined}
            />
            <FieldError id="balance-error" message={fieldError(state, "balance")} />
          </div>
          <div className="min-w-56 flex-1 space-y-1">
            <label htmlFor="balance-note" className="text-sm font-medium">
              Note (optional)
            </label>
            <Input
              id="balance-note"
              name="note"
              maxLength={200}
              autoComplete="off"
              placeholder="e.g. Settled with the customer, old khata checked"
            />
          </div>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save balance"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <p id="balance-hint" className="text-muted-foreground w-full text-xs">
            Type the full amount the customer should owe (0 to clear it, minus for an advance). The
            difference is posted today as a correction, shown on their statement.
          </p>
          {state.status === "error" ? <FormMessage state={state} /> : null}
        </form>
      ) : null}
    </div>
  );
}

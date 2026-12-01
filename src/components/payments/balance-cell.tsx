"use client";

import { Check, Pencil, X } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";

import { useRequestId } from "@/components/form/use-request-id";
import { type ActionState, fieldError, idleState } from "@/lib/action-state";
import { formatMoney } from "@/lib/format";

/**
 * A balance in a list row (Customers, Ledgers) that can be changed in place: click it → type what
 * the customer should owe now (0 clears, minus = advance) → Enter. Esc closes. The difference is
 * posted as one correction entry, like "Change balance" on the customer page.
 */
export function BalanceCell({
  action,
  balance,
  name,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  /** Current balance: positive = owes us, negative = advance. */
  balance: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  // A new form (and request id) each time the box opens.
  const [round, setRound] = useState(0);
  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          setRound((r) => r + 1);
          setOpen(true);
        }}
        title={`Change ${name}'s balance`}
        aria-label={`${name} owes ${formatMoney(balance)}: change balance`}
        className="hover:bg-muted group inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium tabular-nums"
      >
        {formatMoney(balance)}
        <Pencil
          aria-hidden
          className="text-muted-foreground size-3.5 opacity-40 group-hover:opacity-100"
        />
      </button>
    );
  return (
    <BalanceBox
      key={round}
      action={action}
      balance={balance}
      name={name}
      onClose={() => setOpen(false)}
    />
  );
}

function BalanceBox({
  action,
  balance,
  name,
  onClose,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  balance: string;
  name: string;
  onClose: () => void;
}) {
  const [state, formAction, saving] = useActionState(action, idleState);
  const withRequestId = useRequestId();
  const amount = useRef<HTMLInputElement>(null);
  useEffect(() => {
    amount.current?.select();
  }, []);
  // Saved: the list shows the new balance (the page is refreshed by the action).
  useEffect(() => {
    if (state.status === "success") onClose();
  }, [state, onClose]);
  const error = state.status === "error" ? (fieldError(state, "balance") ?? state.message) : null;

  return (
    <form
      action={(fd) => formAction(withRequestId(fd))}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
      className="bg-background inline-flex flex-col items-end gap-1 rounded-md border p-1.5 text-left shadow-sm"
    >
      <div className="flex items-center gap-1">
        <input
          ref={amount}
          name="balance"
          defaultValue={balance}
          inputMode="decimal"
          autoComplete="off"
          aria-label={`${name} should owe now (Rs)`}
          title="What the customer should owe now: 0 clears it, minus for an advance"
          className="border-input focus-visible:ring-ring/50 h-8 w-28 rounded border px-2 text-right text-sm tabular-nums outline-none focus-visible:ring-2"
          aria-invalid={error ? true : undefined}
        />
        <input
          name="note"
          maxLength={200}
          autoComplete="off"
          placeholder="Note (optional)"
          aria-label="Note"
          className="border-input focus-visible:ring-ring/50 h-8 w-36 rounded border px-2 text-sm outline-none focus-visible:ring-2"
        />
        <button
          type="submit"
          disabled={saving}
          aria-label="Save balance"
          title="Save (Enter)"
          className="bg-primary text-primary-foreground inline-flex size-8 items-center justify-center rounded disabled:opacity-50"
        >
          <Check aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel"
          title="Cancel (Esc)"
          className="hover:bg-muted inline-flex size-8 items-center justify-center rounded"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-destructive max-w-72 text-xs">
          {error}
        </p>
      ) : (
        <p className="text-muted-foreground text-[11px]">
          {saving ? "Saving…" : "Should owe now · Enter saves · Esc closes"}
        </p>
      )}
    </form>
  );
}

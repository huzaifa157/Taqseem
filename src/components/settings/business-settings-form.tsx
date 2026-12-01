"use client";

import { useActionState, useState } from "react";

import { SelectField, TextField } from "@/components/form/field";
import { FieldError, FormMessage } from "@/components/form/form-message";
import { Button } from "@/components/ui/button";
import { type ActionState, fieldError, idleState, submittedValue } from "@/lib/action-state";
import { contentBox, removeBackground } from "@/lib/logo-cleanup";
import { PAPER_LABEL, PAPER_SIZES, type PaperSize } from "@/lib/print";

type Values = {
  name: string;
  address: string | null;
  phone: string | null;
  billPaper: PaperSize;
  billPaperWidthMm: number | null;
  billPaperHeightMm: number | null;
  printMarginMm: number;
  printFontSizePt: number;
  twoBillsPerA4: boolean;
  twoCopiesPerA5: boolean;
  compactBills: boolean;
  printBusinessName: boolean;
  billNote: string | null;
};

export function BusinessSettingsForm({
  action,
  values,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  values: Values;
}) {
  const [state, formAction, pending] = useActionState(action, idleState);
  const [paper, setPaper] = useState<string>(
    submittedValue(state, "billPaper") ?? values.billPaper,
  );
  const twoPerA4 = submittedValue(state, "twoBillsPerA4");
  const twoCopies = submittedValue(state, "twoCopiesPerA5");
  const compact = submittedValue(state, "compactBills");
  const printName = submittedValue(state, "printBusinessName");
  return (
    <form action={formAction} className="space-y-6" noValidate>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-medium">Letterhead</legend>
        <TextField
          state={state}
          name="name"
          label="Business name"
          defaultValue={values.name}
          required
          maxLength={120}
          autoFocus
        />
        <TextField
          state={state}
          name="phone"
          label="Phone"
          type="tel"
          defaultValue={values.phone}
        />
        <TextField
          state={state}
          name="address"
          label="Address"
          defaultValue={values.address}
          maxLength={200}
          className="sm:col-span-2"
        />
        <TextField
          state={state}
          name="billNote"
          label="Note on bills (optional)"
          defaultValue={values.billNote}
          maxLength={200}
          placeholder="e.g. Returns and claims within one week, against this bill."
          className="sm:col-span-2"
        />
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            name="printBusinessName"
            defaultChecked={
              state.status === "error" ? printName === "on" : values.printBusinessName
            }
            className="mt-0.5 size-4"
          />
          <span>
            <span className="font-medium">Print the business name next to the logo</span>
            <span className="text-muted-foreground block">
              Off: bills and reports show only the logo (with the address and phone). The name is
              always printed when there is no logo.
            </span>
          </span>
        </label>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-4">
        <legend className="mb-2 font-medium">Bill printing</legend>
        <div
          className="sm:col-span-2"
          onChange={(e) => {
            const t = e.target;
            if (t instanceof HTMLSelectElement && t.name === "billPaper") setPaper(t.value);
          }}
        >
          <SelectField
            state={state}
            name="billPaper"
            label="Paper size"
            defaultValue={values.billPaper}
            options={PAPER_SIZES.map((p) => ({ value: p, label: PAPER_LABEL[p] }))}
            hint="Statements and reports always print on A4."
          />
        </div>
        {paper === "CUSTOM" ? (
          <>
            <TextField
              state={state}
              name="billPaperWidthMm"
              label="Width (mm)"
              inputMode="numeric"
              defaultValue={values.billPaperWidthMm}
              required
            />
            <TextField
              state={state}
              name="billPaperHeightMm"
              label="Height (mm)"
              inputMode="numeric"
              defaultValue={values.billPaperHeightMm}
              required
            />
          </>
        ) : null}
        <TextField
          state={state}
          name="printMarginMm"
          label="Margin (mm)"
          inputMode="numeric"
          defaultValue={values.printMarginMm}
          hint="0 to 30"
          className="sm:col-start-1"
        />
        <TextField
          state={state}
          name="printFontSizePt"
          label="Font size (pt)"
          inputMode="numeric"
          defaultValue={values.printFontSizePt}
          hint="7 to 16"
        />
        <label className="flex items-start gap-2 text-sm sm:col-span-4">
          <input
            type="checkbox"
            name="twoBillsPerA4"
            defaultChecked={state.status === "error" ? twoPerA4 === "on" : values.twoBillsPerA4}
            className="mt-0.5 size-4"
          />
          <span>
            <span className="font-medium">Print 2 bills per A4 sheet</span>
            <span className="text-muted-foreground block">
              Two half-A4 bills on one sheet with a cut line; overrides the paper size above.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm sm:col-span-4">
          <input
            type="checkbox"
            name="twoCopiesPerA5"
            defaultChecked={state.status === "error" ? twoCopies === "on" : values.twoCopiesPerA5}
            aria-describedby="twoCopiesPerA5-error"
            className="mt-0.5 size-4"
          />
          <span>
            <span className="font-medium">Print 2 copies of each bill per A5 sheet</span>
            <span className="text-muted-foreground block">
              A5 turned sideways with the same bill twice side by side: ORIGINAL on the left,
              DUPLICATE on the right, a cut line between. Always the compact bill, in larger text
              with thin margins; a long bill shrinks its text to fit. Overrides the paper size
              above.
            </span>
            <FieldError id="twoCopiesPerA5-error" message={fieldError(state, "twoCopiesPerA5")} />
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm sm:col-span-4">
          <input
            type="checkbox"
            name="compactBills"
            defaultChecked={state.status === "error" ? compact === "on" : values.compactBills}
            className="mt-0.5 size-4"
          />
          <span>
            <span className="font-medium">Compact bills</span>
            <span className="text-muted-foreground block">
              A short bill for small paper (A6, or an 80 mm receipt roll as a custom size): short
              product names, the discount in the rate, no company column, and the totals in a few
              lines.
            </span>
          </span>
        </label>
      </fieldset>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </Button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function LogoForm({
  upload,
  remove,
  logoUrl,
}: {
  upload: (state: ActionState, formData: FormData) => Promise<ActionState>;
  remove: (state: ActionState) => Promise<ActionState>;
  logoUrl: string | null;
}) {
  const [upState, uploadAction, uploading] = useActionState(upload, idleState);
  const [rmState, removeAction, removing] = useActionState(remove, idleState);
  const last =
    rmState.status !== "idle" && (upState.status === "idle" || removing) ? rmState : upState;
  // The cleaned logo that will be uploaded: background removed, edges trimmed.
  const [preview, setPreview] = useState<{ url: string; note: string } | null>(null);
  const [cleaning, setCleaning] = useState(false);

  async function onPick(input: HTMLInputElement) {
    const file = input.files?.[0];
    setPreview(null);
    if (!file) return;
    setCleaning(true);
    try {
      const { blob, note } = await cleanLogo(file);
      const cleaned = new File([blob], "logo.png", { type: "image/png" });
      const list = new DataTransfer();
      list.items.add(cleaned);
      input.files = list.files;
      setPreview({ url: URL.createObjectURL(cleaned), note });
    } catch {
      // Not an image the browser can read: the original goes up and the server checks it.
    } finally {
      setCleaning(false);
    }
  }

  return (
    <div className="space-y-3">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a stored data: URL
        <img src={logoUrl} alt="Current logo" className="h-16 w-auto rounded border bg-white p-1" />
      ) : (
        <p className="text-muted-foreground text-sm">No logo: bills show the business name only.</p>
      )}
      <form action={uploadAction} className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <label htmlFor="logo" className="text-sm font-medium">
            {logoUrl ? "Replace logo" : "Upload logo"}
          </label>
          <input
            id="logo"
            name="logo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="block text-sm"
            aria-describedby="logo-hint"
            onChange={(e) => void onPick(e.currentTarget)}
          />
          <p id="logo-hint" className="text-muted-foreground text-xs">
            PNG, JPEG or WebP. A plain background around the logo is removed and the empty edges
            trimmed, so the logo fills its space on the bill.
          </p>
        </div>
        <Button type="submit" variant="secondary" disabled={uploading || cleaning}>
          {uploading ? "Uploading…" : "Upload"}
        </Button>
      </form>
      {cleaning ? <p className="text-muted-foreground text-sm">Preparing the logo…</p> : null}
      {preview ? (
        <div className="space-y-1">
          <p className="text-sm font-medium">This will be printed on the bill:</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview (blob: URL) */}
          <img
            src={preview.url}
            alt="Logo to upload"
            className="h-24 w-auto max-w-full border border-dashed bg-white"
          />
          <p className="text-muted-foreground text-xs">{preview.note} Press Upload to save it.</p>
        </div>
      ) : null}
      {logoUrl ? (
        <form action={removeAction}>
          <Button type="submit" variant="outline" size="sm" disabled={removing}>
            Remove logo
          </Button>
        </form>
      ) : null}
      <FormMessage state={last} />
    </div>
  );
}

/** Largest side of the stored logo: sharp on a bill, small enough to store. */
const LOGO_MAX_SIDE = 800;
/** Under the server's 200 KB limit. */
const LOGO_MAX_BYTES = 190 * 1024;

/** Removes a plain background, trims the empty edges and saves the logo as a PNG. */
async function cleanLogo(file: File): Promise<{ blob: Blob; note: string }> {
  const bitmap = await createImageBitmap(file);
  // Work on at most 1600 px so a large photo stays quick.
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const work = document.createElement("canvas");
  work.width = Math.round(bitmap.width * scale);
  work.height = Math.round(bitmap.height * scale);
  const ctx = work.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, work.width, work.height);
  const pixels = ctx.getImageData(0, 0, work.width, work.height);
  const img = { data: pixels.data, width: work.width, height: work.height };
  const removed = removeBackground(img);
  ctx.putImageData(pixels, 0, 0);
  const box = contentBox(img) ?? { x: 0, y: 0, width: work.width, height: work.height };
  const trimmed = box.width < work.width * 0.97 || box.height < work.height * 0.97;

  let side = Math.min(LOGO_MAX_SIDE, Math.max(box.width, box.height));
  for (;;) {
    const k = side / Math.max(box.width, box.height);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(box.width * k));
    out.height = Math.max(1, Math.round(box.height * k));
    out
      .getContext("2d")!
      .drawImage(work, box.x, box.y, box.width, box.height, 0, 0, out.width, out.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      out.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/png"),
    );
    if (blob.size <= LOGO_MAX_BYTES || side <= 200) {
      const note =
        removed && trimmed
          ? "Background removed and empty edges trimmed."
          : removed
            ? "Background removed."
            : trimmed
              ? "Empty edges trimmed."
              : "No plain background found; the logo is kept as it is.";
      return { blob, note };
    }
    side = Math.round(side * 0.8);
  }
}

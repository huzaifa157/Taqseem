import { z } from "zod";

import {
  blankToUndefined,
  dateSchema,
  dozensSchema,
  idSchema,
  optionalDateSchema,
  optionalMoneySchema,
  optionalText,
  phoneSchema,
  requestIdSchema,
} from "./master";
import { damageLineSchema } from "./damage";
import { PAYMENT_METHODS } from "./purchasing";

export const ORDER_SOURCES = ["OFFICE", "WHATSAPP", "BOOKER_APP"] as const;

export const salesOrderLineSchema = z.object({
  productId: idSchema,
  quantity: dozensSchema("quantity", { min: 0.5 }),
  /**
   * The customer's own discount per dozen on this product (rates are fixed); blank = the product's
   * discount and slabs. Saved for the customer when the order is saved. At most the rate (checked
   * against the product on the server).
   */
  discount: optionalMoneySchema("discount"),
});

const noRepeats = (lines: { productId: string }[], ctx: z.RefinementCtx) => {
  const seen = new Set<string>();
  lines.forEach((l, i) => {
    if (seen.has(l.productId))
      ctx.addIssue({ code: "custom", path: [i, "productId"], message: "A product appears twice" });
    seen.add(l.productId);
  });
};

/** A counter sale may have no bill lines when it is only an exchange of damaged goods. */
const counterLinesSchema = z.array(salesOrderLineSchema).max(200).superRefine(noRepeats);

const orderLinesSchema = z
  .array(salesOrderLineSchema)
  .min(1, "Add at least one product")
  .max(200)
  .superRefine((lines, ctx) => {
    const seen = new Set<string>();
    lines.forEach((l, i) => {
      if (seen.has(l.productId))
        ctx.addIssue({
          code: "custom",
          path: [i, "productId"],
          message: "A product appears twice",
        });
      seen.add(l.productId);
    });
  });

/** The owner ticked "allow past the credit limit". */
const allowOverCreditSchema = z
  .preprocess((v) => v === true || v === "true" || v === "on", z.boolean())
  .default(false);

/** Only needed when the customer has no area (the area decides the warehouse). */
const warehouseIdSchema = z
  .preprocess(blankToUndefined, idSchema.optional())
  .transform((v) => v ?? null);

/** The chosen customer, or blank with a new customer's name and optional phone (created with the order). */
const customerFields = {
  customerId: z.preprocess(blankToUndefined, idSchema.optional()).transform((v) => v ?? null),
  newCustomerName: optionalText(120),
  newCustomerPhone: phoneSchema,
  /** Area of the new customer (decides the warehouse; needed for deliveries). */
  newCustomerAreaId: z
    .preprocess(blankToUndefined, idSchema.optional())
    .transform((v) => v ?? null),
};

/** A new customer needs a name; the phone is optional. */
function requireCustomer(
  o: { customerId: string | null; newCustomerName: string | null },
  ctx: z.RefinementCtx,
) {
  if (o.customerId) return;
  if (!o.newCustomerName)
    ctx.addIssue({
      code: "custom",
      path: ["newCustomerName"],
      message: "Choose a customer, or enter the new customer's name",
    });
}

export const salesOrderSchema = z
  .object({
    requestId: requestIdSchema,
    ...customerFields,
    warehouseId: warehouseIdSchema,
    orderDate: dateSchema("order date"),
    deliveryDate: dateSchema("delivery date"),
    source: z.enum(ORDER_SOURCES).default("OFFICE"),
    note: optionalText(500),
    allowOverCredit: allowOverCreditSchema,
    lines: orderLinesSchema,
    /** Rupees off the whole bill (blank: none). */
    specialDiscount: optionalMoneySchema("special discount"),
    /** Returned goods of this earlier order, sent again ("Book returned goods again"). */
    resentFromId: z.preprocess(blankToUndefined, idSchema.optional()),
  })
  .refine((o) => o.deliveryDate >= o.orderDate, {
    path: ["deliveryDate"],
    message: "Delivery cannot be before the order date",
  })
  .superRefine(requireCustomer);

export type SalesOrderInput = z.infer<typeof salesOrderSchema>;

/**
 * A counter sale: the customer collects the goods at the warehouse. Anything not paid now goes
 * on the customer's account.
 */
export const counterSaleSchema = z
  .object({
    requestId: requestIdSchema,
    ...customerFields,
    warehouseId: warehouseIdSchema,
    saleDate: dateSchema("sale date"),
    note: optionalText(500),
    allowOverCredit: allowOverCreditSchema,
    lines: counterLinesSchema,
    /** Rupees off the whole bill (blank: none). */
    specialDiscount: optionalMoneySchema("special discount"),
    /** Damaged goods the customer brought back, deducted from this bill ("− Damage"). */
    damaged: z.array(damageLineSchema).max(100).default([]),
    /** Exchange (no charge): damaged goods brought back … */
    exchanged: z.array(damageLineSchema).max(100).superRefine(noRepeats).default([]),
    /** … and the goods given for them. No money either way. */
    given: z.array(damageLineSchema).max(100).superRefine(noRepeats).default([]),
    /** Paid at the counter (blank: all on account). */
    paidAmount: optionalMoneySchema("amount paid"),
    method: z.enum(PAYMENT_METHODS).default("CASH"),
    reference: optionalText(80),
    chequeNo: optionalText(30),
    bankName: optionalText(60),
    chequeDate: optionalDateSchema("cheque date"),
  })
  .superRefine((s, ctx) => {
    requireCustomer(s, ctx);
    if (s.lines.length === 0 && s.exchanged.length === 0)
      ctx.addIssue({ code: "custom", path: ["lines"], message: "Add at least one product" });
    if (s.lines.length === 0 && s.damaged.length > 0)
      ctx.addIssue({
        code: "custom",
        path: ["damaged"],
        message:
          "Damage can come off a bill only when the bill has items. Choose Exchange instead.",
      });
    if (s.exchanged.length > 0 && s.given.length === 0)
      ctx.addIssue({
        code: "custom",
        path: ["given"],
        message: "Add what the customer takes in exchange",
      });
    if (s.exchanged.length === 0 && s.given.length > 0)
      ctx.addIssue({
        code: "custom",
        path: ["exchanged"],
        message: "Add the damaged items the customer brought back",
      });
    if (!s.paidAmount || Number(s.paidAmount) <= 0 || s.method !== "CHEQUE") return;
    if (!s.chequeNo)
      ctx.addIssue({ code: "custom", path: ["chequeNo"], message: "Enter the cheque number" });
    if (!s.bankName)
      ctx.addIssue({ code: "custom", path: ["bankName"], message: "Enter the bank" });
    if (!s.chequeDate)
      ctx.addIssue({ code: "custom", path: ["chequeDate"], message: "Enter the cheque date" });
  });

export type CounterSaleInput = z.infer<typeof counterSaleSchema>;

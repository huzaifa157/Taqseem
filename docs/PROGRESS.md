# Progress

Running log of what has been built, decisions taken, and open items. Newest first.

## Counter sales entered by mistake → booked orders — done

Owner's request (2026-12-05): orders entered as counter sales by mistake should be selectable on
the Orders list and changed to booked.

- Orders list: "Change to booked order" next to "Print selected bills" (owner, `documents.reverse`).
  It asks to confirm, then for each ticked counter sale (`counterSalesToBooked`, one transaction
  each): the sale is cancelled exactly as "Cancel this sale" does (`cancelCounterSaleTx`: stock
  back, bill off the account, payment and damage reversed, on the sale day), and a booked delivery
  order is created for the same customer with the same products, quantities, customer discounts and
  bill discount, dated today, note "Was counter sale #N". Rates are fixed and a customer's price
  is their discount, so the booked order comes to the same amount (unless the product's rate was
  changed since the sale: then today's rate, like any new order).
- Orders that are not counter sales, or already cancelled, are skipped and named in the message.
  Integration tests in counter.int.test.ts.

## Customer orders report — done

Owner's request (2026-12-04): see how many orders each party made this month or over the last 6
months, bill-wise and overall.

- Reports → Customer orders (`/reports/customer-orders`, `reports.view`): This month, Last month,
  Last 3 months, Last 6 months (these include the current month), This year, or From – to.
- All customers: bills per month (columns when the dates span 2–12 months), bills, dozens, amount
  and last bill, biggest buyers first, with totals; search by name, shop or area. A click on a name
  opens that customer bill-wise: date, bill, order, delivery or counter, dozens, amount, with a
  subtotal per month and the total.
- Same meaning as the other sales reports: posted bills, latest revision (after returns and
  damage). Print/PDF and Excel. The customer page has an "Orders (bill-wise)" button (6 months).

## Restore from the Neon backup failed ("unrecognized parameter pg_attver") — fixed

Seen 2026-12-04 installing with "Restore my business from the cloud backup": Neon keeps its own
column setting (`pg_attver`), pg_dump writes it as `ALTER TABLE … ALTER COLUMN … SET
(pg_attver=…)`, and plain PostgreSQL refuses it, so pg_restore stopped at the first table.

- `restoreFromCloud` now restores in three parts: pre-data as SQL with Neon's option removed
  (`withoutNeonOptions`, also dropping pg_restore 17.6+'s `estrict` lines), run on the local
  connection; the data with pg_restore; post-data as SQL again. Any failure still puts the old
  data back. Unit test for the filter; the sync integration tests pass on PostgreSQL 17.
- Installer: the error box showed only the first line of the reason (here a Node SSL warning).
  `Fail` now joins the reason into one line, and tools run with `NODE_NO_WARNINGS=1`.
- Installer: where Taqseem is already installed, the first page now also offers "Restore my
  business from the cloud backup" (no DELETE to type; the restore backs up what is there first).
  Before, a failed restore left an empty database, and the default Update kept it empty.

## Trip sheets on A5 (default) or A4; no Sign column — done

Owner's request (2026-12-02): the loading and driver sheets should fit A5 properly (the office
uses A5 more); the driver sheet's Sign column goes, to save space.

- `TripPaper` "A5" | "A4" (lib/print.ts `TRIP_SHEET_PAGES`): page size, margins (A5 9 × 7 mm)
  and text sizes for each. The sheets open on A5; an A5 / A4 switch in the toolbar (`?paper=a4`).
  No @page size is set, so the print dialog keeps its paper, layout and two-sided controls; the
  hint says which paper to choose.
- Driver sheet: no Sign column (its width went to cash, online and cheque). Handwriting rows
  stay at least 3.9 mm tall on small text. A5: up to 9 shops on one page (7 pt down to 5.5 pt),
  then a second page; A4 unchanged (13 shops). Loading sheet: A5 starts at 10 pt, shrinks to
  5.5 pt for a big load.

## Counter sale: clearer damage / exchange panel; change a given item — done

Owner's request (2026-12-02): a better layout under Damage / exchange, and in an exchange a
click on the item given should let it be changed, suggesting items that start the same way.

- Take off the bill: a table with headings (damaged item, dozens, rate / dz, off the bill).
- Exchange (no charge): two columns, "Brought back (damaged)" in red and "Given in exchange" in
  green, each with its own search box.
- A click on a given item's name opens a search pre-filled with the name's first word
  ("Wavy Chips Rs20" → "Wavy", selected so typing replaces it), listing look-alikes; picking one
  swaps the item and keeps its quantity. Esc or clicking away keeps the old item. Given lines
  remember the damaged item they were offered for (`from`), so after a swap the given quantity
  still follows the damaged quantity. `Combobox` gains `initialQuery` and `onClose`.

## Driver sheet on one A4 page; trip date change without a reason — done

Owner's request (2026-12-02): the driver sheet took too many pages, and Change date on a trip
should not ask for a reason.

- Driver sheet: 3 empty rows per stop for returns and damage (was 5), tighter cells, and the
  text shrinks (9 pt down to 7 pt, `FitText` on `.driver-page`) to fit one landscape A4 page.
  Up to 13 stops fit on one page; a longer trip runs on to a second page at 7 pt (the box is
  marked `data-overflow` and grows). Also on the combined loading + driver sheet print.
- Change date on a trip asks only the right date (`ReasonAction askReason={false}`); the ledger
  and stock notes read "Date corrected from X to Y".

## Trips take orders booked for other days — done

Owner's report (2026-12-01): orders could be removed from a trip but earlier orders could not be
added back. A trip only offered and accepted booked orders dated the trip's own day.

- Plan a trip and a planned trip's "Add booked orders" now also list booked orders for other days
  (not sent on their day, or to send early), after the day's own under "Booked for other days",
  each marked "for 21 Nov". Ticking one moves its delivery date to the trip's day (the audit keeps
  the old date). Another warehouse is still refused.
- **Book returned goods again** (owner, 2026-12-01: "can trip 15 take trip 14's returned order?"):
  a returned or partly delivered order cannot go on another trip (its goods are back in stock and
  its bill was cut at day-end). The order page ("Book returned goods again") and the trip's stop
  list ("Book again") open a new order for the same customer with exactly the returned quantities
  and a note; once booked it can be added to the next trip (`returnedGoods`, tested).
- A planned trip's stops have an **Edit** button next to Remove (the order's items and dozens);
  before, only the order number was a link.
- **Send returns straight on a trip** (owner, 2026-12-02): a planned trip lists "Returned from
  earlier trips: send again" (returned / partly delivered orders of its warehouse, last 60 days,
  not re-sent yet, tagged "returned 29 Nov"). Ticking and sending creates a new order per return
  (same customer, returned dozens and discounts, the trip's day) and plans it on the trip
  (`resendReturnsOnTrip`). `SalesOrder.resentFromId` (migration
  `20261202120000_order_resent_from`) links it to the earlier order, so returns are re-sent once
  (also checked for "Book returned goods again"). The earlier order, bill and stock are untouched.

## Counter sale damage: take off the bill, or exchange with no charge — done

Owner's report (2026-12-01): a customer exchanging damage for other items was being charged (the
item had to go on the bill as a sale), and deducting damage should be simple.

- The counter's **Damage / exchange** box has two modes:
  - **Take off the bill**: as before, the damaged value comes off this bill.
  - **Exchange (no charge)**: damaged items back, items given out, no money either way. Each
    damaged item is offered back as the same item and quantity (follows until changed); another
    item can be added instead. Works with nothing on the bill ("Save exchange" → the damage entry).
- `DamageReturn.noCharge` (migration `20261201120000_damage_no_charge`): no ledger entry, the
  bill and its "− Damage" ignore it, the damage page says "goods for goods, no charge". Stock and
  company claims as for any damage. `createCounterExchange` for a visit that is only an exchange;
  with a sale, the exchange is posted alongside it (cancelled with the sale).
- The correction screen keeps only "Take off the bill".

## Purchase rate follows purchases; warning when nothing is paid — done

Owner's request (2026-12-01).

- Saving a purchase (or goods receipt) sets each product's purchase rate to the rate paid, with a
  price-history row from the purchase date and an audit row (`followPurchaseRates` in
  `goods-receipts.ts`). A purchase dated before a newer purchase of the product does not change
  it. Staff cannot type rates, so their purchases never change it.
- New purchase: pressing Save (or Ctrl+Enter) with Paid now blank or 0 first shows "Nothing is paid
  now. The whole bill, Rs …, goes on <company>'s account." with **Save without payment** (focused,
  Enter saves) and **Enter payment** (goes to the Paid now box).

## Change a customer's balance — done

Owner's report (2026-12-01): unable to edit a customer's balance. The opening balance field only
holds what they owed at the start, and "+ Add to balance" can only add.

- Customer page → **Balance**: what they owe now (or their advance), and **Change balance**: type
  what they should owe now (0 clears it, minus = advance) and an optional note. The difference is
  posted today as one `ADJUSTMENT` entry ("Balance corrected from 10,356.50 to 5,000.00: note"),
  up or down; nothing earlier is edited. Owner and accountant (`payments.manage`), request id,
  audit (`src/server/services/payments/balance-adjust.ts`, tested).
- The opening balance hint now points to Change balance.
- Follow-up (2026-12-01): the balance in each row of the Customers list and the Ledgers page is a
  button (owner and accountant): click → a small box in the row (should owe now, note, ✓ / ✕),
  Enter saves, Esc closes; same correction entry (`BalanceCell`). On the Customers list the
  statement moved to a small "Ledger" link next to the balance.

## Purchase company from the product; cancel a counter sale — done

Owner's request (2026-11-28).

- **Purchase:** no need to choose the company first. The product search offers every product (with
  its company) until the first line is added; that product sets the company, and after that only
  that company's products are offered (one purchase is one company's bill). Choosing a company by
  hand still works and clears the lines.
- **Cancel a counter sale made by mistake** (sale page → "Cancel this sale", owner only,
  `documents.reverse`, with a reason): `cancelCounterSale` reverses the counter payment and any
  damage deducted, puts the stock back and takes the bill off the customer's account, all by
  mirror entries dated on the sale day; the bill becomes REVERSED and the sale CANCELLED (kept in
  the lists, out of every report). Refused for a cleared cheque.
- Orders still booked or planned were already cancellable ("Cancel order" on the order page).
- Follow-up (2026-12-01): no reason asked when cancelling a counter sale (a plain confirm).
- **Undo dispatch** (trip page, owner and accountant, `payments.manage`): a dispatched trip with no
  day-end entered goes back to Planned. Each order's stock movements are mirrored and its bill's
  ledger entry reversed, dated on the trip day; the bills are unposted until the next dispatch.
  Then orders can be added, removed or edited, the trip cancelled, or dispatched again. With a
  day-end entered: undo that day-end first.

## Business name on print is optional — done

Owner's request (2026-11-28): with a logo, the name should not have to print.

- Settings → Printing: "Print the business name next to the logo" (`Tenant.printBusinessName`,
  default off; migration `20261128120000_print_business_name`). `PrintProfile.business.showName`
  = no logo, or ticked. Off: bills (page 1, later pages, compact) and report letterheads show only
  the logo with the address and phone. On: the name beside the logo. The name itself stays
  required (used inside the app).

## Expenses: today first, with a date bar — done

Owner's request (2026-11-28): show only today's expenses first, an arrow to go to yesterday, and
buttons for this week, this month and a date range.

- Date bar above the list (`src/components/list/date-bar.tsx`, reusable): Today / This week /
  This month / Range / All, with ‹ › arrows stepping a day, week (Monday–Sunday) or month, the
  period's name between them ("Yesterday · Fri 27 Nov 2026"), no going into the future, and
  "Back to today / this week / this month". In the URL as `view`, `date`, `from`, `to`
  (`src/lib/date-view.ts`, unit-tested); old links with only from / to open as a range.
- The search and filters keep the dates (`ListToolbar` `hidden` and `clearHref`); the Excel
  export follows the dates shown. The total is shown large ("Spent 500.00 · 1 expense · Today").
- After saving an expense the list opens on that expense's day.
- Owner's follow-up (too much space at the top): no page description; the date bar holds the
  total ("Spent 500.00 · 1 expense") and Excel / Print at its right end; the filters are one slim
  row (`ListToolbar compact`: no labels above, each dropdown says "Category: All", no Apply
  button, it applies itself); category totals are small chips. The list starts about half as
  far down.

## Logo cleanup on upload — done

Owner's report (2026-11-25, bill #111): the logo printed as a small mark inside a grey square.

- Settings → Printing → Upload logo now cleans the picture in the browser before it is sent
  (`src/lib/logo-cleanup.ts`, unit-tested): a plain background colour running around the edge
  becomes transparent (flood fill from the border, so white inside the logo stays; soft edges),
  the empty edges are trimmed, and it is saved as a PNG of at most 800 px, under 200 KB. A preview
  shows what will print before Upload.
- A logo already stored is not changed: upload it again once to get the cleaned version.
- Owner's follow-up: the 8 em logo with the name beside it looked wrong. Now, when there is a logo,
  the bill shows the logo (5 em tall) in place of the business name, with the address and phone
  under it (the compact bill: 3 em logo, no name). The name is still required: reports and later
  bill pages use it. `FIRST_HEAD_EM` 14.1 → 12.6 (measured 11.75).

## Bigger logo on the bill — done

Owner's request (2026-11-25). A5/A4 bill logo 4.4 → 8 em tall (max width 12 → 20 em), with the
business name beside it, centred on its height, at 1.6 em (was 1.25); compact bill logo 2.6 →
3.6 em. `FIRST_HEAD_EM` 10.5 → 14.1 (measured head 13.6 em), so page 1 holds about two lines fewer
and still never spills.

## Counter sale damage: corrections and new customers — done

Owner's report (2026-11-25): replacing damage with another item, and deducting damage from the
bill, did not work on the counter sale.

- **Correct counter sale** showed "− Damage" but the correction ignored it. `editCounterSale` now
  loads the damage already deducted (`counterSaleDamage`, shown in the form), keeps it when
  unchanged, and otherwise cancels the old damage entry (mirror entries on the sale day, through
  the new `reverseDamageEntry`) and posts the corrected one. The credit check and "Full" payment
  count the damage.
- **New customer** typed on the counter: "− Damage" was disabled ("save the customer first"). Now
  allowed; the damage is priced at the list rate (a new customer has no saved discounts).
- Replacement = the new items as bill lines + the damaged items under "− Damage"; damage worth as
  much as the new goods or more leaves nothing to pay (the extra stays as credit).

## Sign-in no longer ends during the day — done

Owner's report (2026-11-25): the app showed an error and logged out about once a day.

- Cause: the session cookie was set for 8 hours at login and never renewed, because server
  components cannot set cookies and the proxy only checked that a cookie existed. So the session
  ended 8 hours after login, even while people were working.
- `src/proxy.ts` now runs through Auth.js `auth()`, which renews the cookie on every page visit and
  action, and sends a missing or invalid session to the login page.
- The idle timeout is now 7 days (`src/auth.ts`). Signing out, a password change or deactivating
  the user still ends the session at once.
- Open: an action sent with an already-ended session still shows the error screen rather than the
  login page; rare now.

## Cash book: opening cash, running balance, cash in / out, nightly count — done

Owner's request (2026-11-25): a place to enter cash in hand, all four parts.

- **Cash book** page (`/cash`, sidebar after Payments, no Alt+number; owner and accountant,
  payments.manage). Migration `20261125120000_cash_book`: `CashEntry` (numbered, kind OPENING /
  ADDED / TAKEN_OUT / BANK_DEPOSIT / BANK_WITHDRAWAL / COUNT_DIFFERENCE, direction IN / OUT,
  cancelled with a reason, never edited, request id) and `CashCount` (one per day, a recount
  replaces it, keeps what the book said).
- **Running balance** (`services/cash-book.ts`, `computeCashBook`): each day opens with the day
  before's closing; closing = opening + customer payments in cash − cash expenses − cash company
  payments + put in / from bank − taken out / to bank ± count differences. Sales, payments and
  expenses are read from their own tables (no second entry). Days before the opening cash are
  left out; without opening cash the book starts at zero on the first cash day.
- **Opening cash**: one at a time; saving a new one cancels the old and restarts the book from
  its date. No future dates.
- **Count**: the night's total; shows short / extra against the book. "Set the book to the
  count" (ticked by default) posts the difference as a COUNT_DIFFERENCE entry so the next day
  starts from the real cash.
- **Daily report**: with opening cash set, the Cash in hand box shows opening cash, the day's
  cash, put in / taken out, closing cash, cash counted and short / extra; the figure at the top
  becomes "Cash in hand (end of day)". Attention list: book below zero (instead of "more cash
  went out than came in"), and a count that did not match. Excel export adds opening, closing,
  counted.
- Clear entries keeps cash entries and counts (like expenses).

## Trip date correction, repeating and monthly expenses, selling past stock — done

- **Change a trip's date** (trip page, documents.reverse; `services/delivery/trip-date.ts`):
  also after dispatch and day-end. The trip, its orders' delivery date, bills, payments
  collected, returns of earlier goods, damage claims and the trip's expenses move to the right
  day; every ledger entry and stock movement dated on the old day gets a mirror on the old day
  and a copy on the new day (rule 2). Balances and stock do not change; both days' reports do.
  `ReasonAction` can now also ask for a date.
- **Repeating daily expenses** (Expenses → Repeating; `RecurringExpense`, migration
  `20261125090000_recurring_expenses`): category, amount a day, paid by / to, note, from date.
  Each day's entry is a normal Expense (`recurringExpenseId`, unique per item and date, so a day
  is never added twice and a cancelled day is not re-added), filled in up to today (at most 62
  days back) by `RecurringExpensesRunner` once a day when someone with expense access opens the
  app, and at once when the item is added or started again. Stop / start again.
- **Monthly costs** (rent, salary): "Monthly cost" tick on the expense form
  (`Expense.spreadOverMonth`, own costs only). Cash in hand counts it on the day paid; the daily
  report's profit counts month total ÷ days in month each day (`expenses.forProfit`, shown under
  Expenses); the business analysis spreads it over the days of each period. Decisions (owner,
  2026-11-25): daily items added automatically; monthly costs paid once and spread.
- **Selling past the stock on hand** (owner's request: purchases are sometimes entered late):
  counter sales, their corrections, trip dispatch and damage replacements no longer refuse;
  stock goes below zero until the goods receipt brings it back. `assertStockOnHand` became
  `stockShortages`; the shortfall is written in the audit entry (`soldBeyondStock`,
  `sentBeyondStock`, `givenBeyondStock`). On screen: "Out of stock" / "Short …" in red on the
  line and in the product search, a red note above the save buttons; Inventory shows negative
  stock in red with "Below zero"; the daily report's attention list points to New purchase.

## Old customers added from the Ledgers box — done

- In "Add to a customer's balance" (Ledgers), a name not in the list offers "+ New customer":
  name (as typed), phone and area (both optional), then the amount → Add. `addToBalanceAction`
  creates the customer (`createCustomerTx`: unique names, audit, retry-safe by request id) with
  the amount as their opening balance, and says "… added as a new customer, owing Rs X".
- Enter in the customer search now only picks (it no longer also sends the form, which made a
  stray "Choose the customer" error); Enter in the new customer's name / phone goes to the amount.

## Damage deducted from a counter sale's bill — done

- The customer chooses: goods in exchange (Damage screen, or add them to the sale) or the damage
  taken off this bill. **"− Damage"** on the counter-sale screen (next to Special discount) opens
  a panel inside the grid's section: damaged items (search, dozens or "6pk", rate = what the
  customer pays, editable), "Bill − damage = to pay". "Paid now → Full" and "Goes on account"
  use the bill less the damage; the credit check counts the damage like money paid.
- Saved with the sale (`createCounterSale` → `postDamageReturn`, after the bill is posted so its
  frozen previous balance is unchanged): a damage entry linked to the sale
  (`DamageReturn.salesOrderId`, migration `20261124150000_damage_on_sale`) with damaged stock,
  the customer credit and an AWAITING company claim. The sale's own amounts (sales, profit) stay
  the full bill.
- The bill (full and compact) prints "Damage returned (#N) −X" in the account block and takes it
  off the balance due (and the minimum payment).
- Only for customers already in the list. Delivery orders: damage the driver brings back is
  entered at day-end (returns of earlier goods). Correcting a counter sale leaves its damage
  entry as it is (cancel it on the Damage screen if needed).
- `postDamageReturn` / `priceDamage` split out of `createDamageReturn` for this.

## Whole-dozen products, bigger logo on bills, F2 / F3 on order screens — done

- **Sold in whole dozens only**: `Product.wholeDozensOnly` (migration
  `20261124120000_whole_dozens_only`), a "Sold in" choice on the product form. `priceLines`
  refuses half a dozen for such a product (orders, counter sales and their corrections, bulk
  orders). On the order / counter screen such a product starts at 1 dozen (not 0.5) and 0.5 is
  marked "Whole dozens only" before saving.
- **Logo**: 4.4 em tall on the full bill (was 2.6), and now on the compact bill too. Page 1's
  allowance went 9.5 → 10.5 em to match (an 18-line A5 bill with a logo still prints on one page).
- **Keys** on order, counter sale and their edit / correct screens: **F2** saves and prints the
  bill (new "Book & print" button on orders; the bill opens with the print dialog), **F3** saves
  and starts the next one (new only). "Change customer" moved from F2 to **F4**. Keys work from
  anywhere on the screen; buttons show them; the shortcut list is updated. After printing a
  delivery order's bill, the back link is "Next order".

## Customer damage screen, and counter sales in the daily report — done

- **Damage** in the sidebar (`/damage`, `/damage/new`, `/damage/[id]`; `services/damage.ts`,
  migration `20261124090000_customer_damage`: `DamageReturn` + `DamageReturnLine`, claim type
  `CUSTOMER_DAMAGE`, stock movement `DAMAGE_REPLACEMENT`, `CompanyClaim.damageReturnId`).
  One entry: customer, damaged items (into DAMAGED stock), optional items given in exchange (out
  of saleable stock, refused when short). The customer's account changes by damaged value −
  exchange value: a credit (CUSTOMER_RETURN) when positive, a charge (ADJUSTMENT) when the
  exchange is worth more, nothing for an equal swap. Values default to what the customer pays
  (sale rate less their own discount or the slabs, `priceLineFor`), editable. Each damaged line
  claims its company at the purchase rate as AWAITING (settle under Purchases → Claims), as the
  owner chose. Cancel = reversal (documents.reverse), refused once the damaged stock went back
  to the company or a claim was deducted. Included in Clear entries. Decisions (owner,
  2026-11-24): credit at what they paid; a dearer exchange is charged to the account; company
  claims wait for approval.
- **Daily report**: a Counter sales section (each sale: dozens, bill, paid at the counter, on
  account, cost and profit for cost roles, with totals; also in the Excel export), a "Whole day /
  Counter sales only" switch, and the Profit block split Deliveries / Counter / Total. Profit
  sales are now what the bills came to (after any special discount), not the sum of lines.
  Replacements for damage count as stock out in the stock section.

## Add to a customer's balance (Ledgers, order and counter sale) — done

- **Ledgers**: "Add to a customer's balance" box at the top: search the customer → amount →
  note → Add (Enter); it stays on the page with "Rs X added … Now owes Rs Y" and is ready for
  the next customer.
- **Order / counter sale / correct sale**: "+ Add to balance" next to the customer's balance;
  amount + note, added at once, and the panel reloads, so the bill prints it in "Previous
  balance". (Inputs have no names, so nothing goes with the order form.)
- Both use `addToBalanceAction` → `createOldBill` (old-balance entry dated today): payments clear
  it first, it can be removed by reversal on the Old balance page, and it is audited. On the
  statement an entry with no paper-bill number reads "Added to balance: <note>". Owner and
  accountant only (payments.manage), as for old balances.

## Purchase in one step — done

- New screen **Purchases → New purchase** (`/purchases/new`, `components/purchasing/
  purchase-entry.tsx`): company, date (today), company invoice no., sacks; products added by
  search (code or name → Enter → dozens → Enter → rate → Enter, back to the search), amount per
  line and bill total; **Paid now** (blank or 0 = all on account, any part, "Full"; cash /
  cheque / online). Ctrl+Enter saves; "Save & next" for the next purchase.
- `createPurchase` (`services/purchasing/purchases.ts`), one transaction: a goods receipt with no
  purchase order (stock as a new batch, company bill less pending claims, advance applied) and,
  when paid, a company payment that pays this bill first, then older bills; the rest is an
  advance. Retries with the same request id post nothing twice. Paying needs payments.manage
  (staff can enter what came in). `postGoodsReceipt` / `postCompanyPayment` were split out of
  the existing services for this.
- Purchase orders and "Receive goods" are out of the way: `/purchases` opens the purchase list
  (was the goods receipts list, now titled Purchases), the Purchase orders tab is gone, the old
  receive page redirects to New purchase, the dashboard shortcut is "New purchase". Old orders
  stay viewable at `/purchases/orders`.

## Correct a product's company after it has stock — done

- Editing a product's company was refused once it had stock or orders. Now (`moveToCompany`
  in `services/master/products.ts`) it is allowed when the new company uses the same warehouse
  (stock belongs to product + warehouse, so it stays put), or when the product has no stock and
  no open orders. Booked / planned orders' lines move too. Bills are never rewritten: the
  dashboard's sales by company (`salesPerCompany`) and the business analysis read each product's
  current company, so its sales count for the right company. Posted purchases, company bills and
  claims keep the company they were recorded with. Refused while the product is on an open
  purchase order. Audited with the old and new company names.

## Bills fill the page before going to page 2 — done

- A printed bill broke to page 2 too early (an 18-line A5 bill used two-thirds of page 1 and put
  one line and the totals on page 2). The page-break sums in `lib/print.ts` assumed more room for
  the header, footer and totals than they take. Measured: page 1 head 8.3 em (was 11), later head
  4.9 (6), footer 1.45 (2.4), totals 9.3, up to 10.6 with every optional line (12). New values
  9.5 / 5.5 / 1.8 / 11. On A5 at 10 pt, up to 20 lines now print on one page with the totals
  (17 before); a longer bill fills page 1 with 26 lines. Checked in print emulation that the
  largest totals block never reaches the footer.

## One account per customer (no company split) — done

Decision (owner, 2026-11-23): the customer ledger is not company-wise; each customer has one
account with their own credit limit. CLAUDE.md rule 3 rewritten.

- Migration `20261123090000_customer_single_account`: the LedgerEntry party CHECK no longer asks
  customer entries for a company; `PaymentAllocation.companyId` is nullable.
- Posting: a bill (dispatch, counter sale, correction), a day-end bill revision, a return of
  earlier goods and a payment each post one customer entry with no company. Old entries keep
  their company; every read sums them as one account.
- Payments (`lib/payments.ts`, rewritten): oldest debt first: debt with no bill (old balance and
  opening balance), then bills oldest first, allocated per bill; the rest is an advance (no
  longer refused when nothing is owed). The payment screen shows one table; "Split by company"
  is gone, as is "Credited per company" on a payment.
- `customerPending` is one total. The order screen's "Balances by company", the bill's
  per-company previous balance and "Split by company" printing (single and bulk) are removed.
- Customer statement: no company filter, column or "Balance by company" box; entries posted per
  company before this change show as one row (same reference, type, date and text). Excel export
  the same. The company "Customer balances" page (`/companies/[id]/receivables`) is removed.
- Customers: one opening balance (blank = leave it) on the form and in the Excel import (a
  single "Opening balance" column; older "Opening: company" columns are added up).
- Old balance page: what is unpaid of the paper bills = debt with no bill less the opening
  balance (the old balance is paid first), never more than the bills.
- Dashboard "sales by company" comes from posted bills' `companyTotals`.
- Seed posts one account per customer. Tests rewritten for one account (payments, delivery,
  journals, printing, master, import).

## Printed stock report (Inventory) — done

- Inventory's print button is now "Print stock report": `/inventory/print?print=1` (same
  filters as the list), opening the print dialog at once. Every matching product, not one
  screen page, grouped by company with each company's totals and a grand total; LOW marks
  below minimum; a blank Count column and "Checked by / Date" line for stock-taking. Value at
  the purchase rate only for roles with `financials.view` (`stockReport` in
  `services/inventory.ts`).
- A4 portrait with `@page { margin: 0 }`, so Chrome prints no header or footer (date, title,
  URL). The white border is the sheet's side padding plus spacer rows in the table's head and
  foot, which repeat on every page together with the business name, title, date and column
  headings. About 5.5 mm per row: around 45 products per page, so 58 products print on two pages.

## Special discount on the whole bill — done

- A "Special discount" box (Rs) under the order / counter sale grid, before Total qty. The bill
  total and "Paid now" follow it as you type; Enter in it goes to "Paid now" on the counter.
  Saved on the order (`SalesOrder.specialDiscount`, migration `20261122090000`), kept when the
  order is edited or a counter sale corrected.
- Customer ledger entries need a company (rule 3), so `splitSpecialDiscount` (`lib/sales.ts`)
  splits it over the bill's companies in proportion to their amounts, in paisa, with the
  rounding difference on the largest. `billTotals(lines, special)` takes each share off its
  company's slice and counts it in the discount (gross − discount = net still holds). Bill
  revisions store each company's share in `companyTotals[].specialDiscount`.
- Posted at dispatch / counter sale with the shares; at day-end the same amount stays (never
  more than what was kept) and the shares move with returns (a few paisa may post as a debit
  BILL_REVISION); undo puts it back. Never more than the bill (refused).
- Printed: a "Special discount" row under Discount on the full and compact bills, and each
  company's share on a split bill. Business analysis takes each company's share off its sales.

## Correct a saved counter sale; Enter goes to the discount — done

- "Correct sale" on a counter sale's page and on its bill opens `/orders/[id]/edit` in counter
  mode with the lines, date and payment as saved. "Save & print" saves and opens the bill to
  print again; the bill keeps its number and gets a new revision ("Revision 2" on the bill page).
- `editCounterSale` (`services/sales/counter.ts`): mirror entries, nothing edited. Its
  DISPATCH stock movements get REVERSAL movements and its bill ledger entries are reversed, both
  dated on the original sale day. The corrected sale is then posted: stock out (checked against
  stock on hand) and SALES_BILL entries per company. The previous balance printed on the bill
  stays as frozen at the first save.
- Payment: kept as it is when "Paid now" did not change (amount, method, date, cheque or
  reference). Otherwise it is reversed (on its own date) and taken again; "Full" stays on for a
  sale paid in full, so the payment follows the new total. A cleared cheque cannot change. A
  later payment already allocated to the bill must still fit, or the correction is refused.
- Credit limit is checked only when more goes on account than before. The customer cannot change.
- The correction screen shows the balance and stock as they were before the sale
  (`orderEntryContext` adds back the sale's own ledger and stock).
- Order and counter grid: Enter in dozens now goes to the discount, and Enter in the discount
  goes to the next item (as Tab does).

## Colour themes: Taqseem, Black & white, Black — done

- Picker at the bottom of the sidebar (three swatches; `components/layout/theme-picker.tsx`).
  Kept per computer in localStorage (`taqseem.theme`) and set on `<html data-theme>` by an inline
  script in the root layout's `<head>` before the first paint, so pages never flash.
- `globals.css`: `:root` is the default (Taqseem green). `[data-theme=mono]` is ink on paper:
  black actions and brand, darker greys for secondary text, stronger borders, focus rings in
  black, greyscale charts. `[data-theme=black]` is a charcoal dark theme with white actions.
  Red (errors) and amber (warnings) stay in every theme because they carry meaning. In both new
  themes the current sidebar page is an inverted ink pill and the logo is shown in greyscale.
- Screen only: the theme blocks and the `dark:` variant sit in `@media screen`, so printing is
  always black on white. Printable sheets (`.paper` on bills, statements, trip sheets and
  receivables; `.print-sheet` on reports) reset to the default tokens, and in the Black theme
  they show as white paper on the dark page.
- Order grid lines use new `--grid-line` / `--grid-strong` tokens (near-black on light themes,
  soft white on Black).
- Checked with screenshots of the dashboard, counter sale (with the suggestion list), a bill and
  the daily report in all three themes, and print emulation in the Black theme.

## Order grid: voucher-style lines (0.1.4) — done

- Counter sale / order entry grid: dark row and column lines (85% of the text colour), a black
  outer border, header rule and totals rule, solid header with black text.
- Wider Price and Amount columns; the remove × is red.
- The product search box stays inside the Item column, so the In stock divider runs unbroken.

## Settings → Clear entries: a clean start before going live — done

- Owner only (`settings.manage`). The page shows what will go (orders, bills, payments, goods
  receipts, company bills and payments, stock entries) and asks you to type CLEAR.
- `src/server/services/clear-entries.ts`, all in one transaction: sales orders, bills and their
  revisions, customer returns, damage claims, purchase orders, goods receipts, company bills and
  payments, every stock movement, batch and stock adjustment (opening stock too), customer
  payments taken with an order or put against a bill, and the ledger entries of all of these and
  their reversals. Document numbers restart at 1 where their table is now empty.
- Kept: master data (companies, products, rates, customers, areas, warehouses, bikes, staff,
  users), customer old balances and the payments that only settle them, opening balances,
  delivery trips, expenses and the audit log. The clear itself writes one audit row.
- **Approved exception to rule 2** (append-only journals): the user asked to remove trial data
  and keep master data. The append-only triggers are switched off with `ALTER TABLE … DISABLE
  TRIGGER USER` inside the transaction only (a rollback undoes it), then switched on again.
  Needs the app's database user to own the tables (true for the installer and for dev).
- Cloud backup: the cloud's journals are append-only too, so the deletes are not replayed. The
  clear drops the waiting changes and forgets `copied_to`, so the next agent check (within a
  minute) makes a fresh full copy, replacing the cloud copy.
- Test: `clear-entries.int.test.ts` (another business is untouched; numbers restart; journals
  locked again).
- Open: not yet tried against the real Neon backup; check Settings → Cloud sync shows "Full
  copy made" after the first clear on the office laptop.

## Faster entry: clear suggestion highlight, Tab picks, day-end cash filled — done (0.1.2)

- **Suggestion highlight** (`Combobox`, every search list): the option ↑/↓ or the mouse is on has a green tint, a solid green bar on the left and bold text (`ACTIVE_OPTION`); the theme's accent grey was nearly white.
- **Tab picks** the highlighted product (`Combobox` `tabPicks`, on the order / counter product box): code → Tab → dozens → Tab Tab → next code. With no suggestions showing, Tab moves on as usual. "All shortcuts" says "Enter or Tab".
- **Trip day-end:** "All delivered" fills Cash with the bill amount, "Refused all" sets Cash to 0 (0 is the same as no payment); type over it when they paid less, more, or old dues.
- Browser-checked on localhost: Tab after one letter (`d` → Daal Moth) and after a full code, ↓ then Tab; day-end trip #2 (956.00 / 0 / typed 500, totals follow).
- Version 0.1.2.

## Cloud backup on a weak connection: no stuck first copy — done

Seen on the office laptop when it switched to the new Neon project: the first full copy lost its connection halfway (weak internet). Neon kept that `pg_restore` session open, "idle in transaction" with its locks, and the laptop's next try waited behind it with no end (fixed by hand by ending the orphan session; the copy then finished: 41 tables, 1 business, 56 products).
- **Session limits on every cloud session** (`connectCloud`, and `pg_restore` via `PGOPTIONS`, `CLOUD_SESSION_OPTIONS`): `lock_timeout` 1 minute, `idle_in_transaction_session_timeout` 2 minutes. An orphaned session now closes itself, and a try waits at most a minute for a lock, then fails and is tried again later. Neon accepts these startup options (checked).
- **A failed first copy waits** 15 minutes before the next try (`failedRecently`, shared with the daily backup), instead of a try every minute. Turning backup on (or changing the database) clears the previous database's error time, so its first copy starts at once.
- The sync integration tests now also skip themselves when the test server is not PostgreSQL 17 (they started running against the usual PostgreSQL 16 test database once a built installer put pg_dump in `dist\package`).
- Tests: `failedRecently` unit test; integration tests for the session limits and the first-copy wait (13 sync tests pass on PostgreSQL 17; skipped on 16).
- The office laptop needs this installer as an **update** (keeps data).

## Installer built: TaqseemSetup-0.1.0.exe — done

- `pnpm package:windows` → `dist\TaqseemSetup-0.1.0.exe` (60 MB): Next.js 16.4.6 standalone, Node 24.14, PostgreSQL 17.10 with pg_dump / pg_restore 17.10, tools including the new `restore.mjs`, all migrations up to `20261121090000_tenant_bill_note`. Inno Setup 6.7.3 installed for the user by winget; the new wizard page compiled.
- **Build fix:** the first try ran out of memory on this 7.4 GB laptop: the build started one worker per core (11) to collect page data and Windows' commit limit was reached ("Zone Allocation failed - process out of memory"). Installer builds (`TAQSEEM_STANDALONE`) now use `experimental.cpus: 2` (`next.config.ts`); other builds are unchanged.
- Checked in the package: node runs `tools\restore.mjs`, `pgsql\tools\pg_dump.exe` is 17.10, migrations present. Not yet installed on a computer.

## Restore from the cloud in the installer; a restored computer takes over the backup — done

- **Wizard** (`installer/taqseem.iss`): on a new computer (or a fresh start) a third choice, "Restore my business from the cloud backup", then a page for the connection string (hidden like a password). It goes to the setup script in a file in the setup's own temp folder (deleted by the script on reading, and by the wizard after), never on a command line.
- **Setup** (`installer/setup/install.ps1` `-Mode restore -CloudUrlFile`): after the database is created and migrated, and before the website starts, runs the new bundled tool `tools\restore.mjs` (`installer/tools/restore.ts`, added to `package.ps1`): the same `restoreFromCloud` as Settings → Cloud sync, with the connection string in the environment only and passwords blanked in any error. The first-sign-in note says to sign in with the usual email and password.
- **Take-over** (`restoreFromCloud`): the restored computer gets a **new installation id** and becomes the cloud copy's owner (`takeOverCloud`, only if the old owner still owns it). The computer it came from is refused if it ever backs up again ("…restored on another computer, which now does the backups. To back up from this computer again, use Restore from the cloud here first…") and the cloud copy is not touched; before, both kept the same id and the old one could have sent its changes into the copy.
- **Version guard**: `pg_dump` refuses a newer server, so a restore from a cloud database newer than the installer's PostgreSQL 17 tools would fail. Turning backup on and restoring now refuse such a database with a clear message (`newerThanTools`, `pgToolsMajor`). Found with the owner's Neon project, which is PostgreSQL 18 (checked: `pg_dump 17` against it fails with "server version mismatch"). **Fixed on the way:** the "PostgreSQL 17 or newer" check read `SHOW server_version_num` under the wrong column and never actually checked.
- Tests: `engine.test.ts` (version guard); `engine.int.test.ts` restore test now checks the new id and owner, and that the old computer is refused with the cloud copy unchanged (11 sync tests pass on PostgreSQL 17). By hand with the bundled `migrate.mjs` and `restore.mjs` on a PostgreSQL 17 server: office copy → stand-in Neon (38 customers) → fresh "new laptop" restored (38 customers, 39 orders, safety backup file) → old laptop's change refused, not in the cloud.
- **Not yet run:** the wizard page and `install.ps1 -Mode restore` themselves (Inno Setup is not installed here; they need a real install as administrator). Checked when the installer is built and installed.
- **Neon for the office:** a new project `taqseem-backup` (`silent-mouse-08853069`), PostgreSQL 17.12, Singapore (`aws-ap-southeast-1`). Checked: empty, `pg_dump 17` reads it, the app's check accepts it. The earlier project (`orange-brook-09251655`, PostgreSQL 18) is not used.

## Cloud backup once a day (7 pm), automatic — done

Owner's decision: back up to Neon once a day, automatically, to stay well inside Neon's free compute (the 30-second sync kept a free Neon database awake all day, ~90 of 100 free compute-hours a month; daily is a few hours).
- **Schedule** (`src/lib/backup-schedule.ts`, unit-tested): a backup is due when the last good one is older than the most recent backup time (7 pm Pakistan time by default), so a day missed because the laptop was off or offline is caught up as soon as possible; after a failed try it waits 15 minutes (`BACKUP_RETRY_MS`); "overdue" once a whole scheduled backup was missed.
- **Engine** `syncIfDue` (`src/server/sync/engine.ts`): looks at this computer's database only and contacts the cloud just when there is work: the first full copy at once; otherwise only when due, and when due with nothing new (no recorded changes, and the cloud already has the newest database update, `cloud_schema`) it is marked backed up without contacting the cloud. New tables from an update start being recorded on every check, so nothing is missed between backups.
- **Agent** (`src/server/sync/agent.ts`): a local check every minute instead of a cloud run every 30 s; "Back up now" runs a full backup straight away.
- **Settings → Cloud sync:** Last backup, Next backup (automatic, every day), "Daily backup at" time (stored as `backup_time` in `taqseem_sync.config`, audited), **Back up now**, a "Backup overdue" badge and warning. The connection-string hint says to keep a copy somewhere safe (needed to restore on another laptop).
- **Dashboard** (owner): "Cloud backup: last … · next … · details", or a red warning with a link when a backup is overdue; nothing when backup is off.
- Tests: `backup-schedule.test.ts`; `engine.int.test.ts` "backs up once a day…" (not due → no contact, proven by refusing connections to the cloud database; due with nothing new → marked without contact; failed try → waits; caught up; off). The sync integration tests need a PostgreSQL 17 test server and pg_dump 17: with the usual PostgreSQL 16 test database they are skipped. Run on PostgreSQL 17 here: all 10 pass.
- Browser-checked against a throwaway PostgreSQL 17 database standing in for Neon: turned on (full copy), change waiting, Back up now (3 changes sent), time changed to 18:30 (next backup moved), dashboard line; then turned off and the test database removed.

## Next.js 16.4.6 (security) — done

- `next` and `eslint-config-next` 16.4.3 → 16.4.6: fixes two moderate advisories (GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8; `'use cache'` leaks across root params, patched in 16.4.5). Lint, typecheck, 356 tests and `pnpm build` pass; the dev server starts without the security notice.
- Open: `pnpm audit --prod` still reports one high advisory in `effect` (ReDoS in `Schema.TemplateLiteral`, GHSA-7589-6fvf-x4pw), reached only through Prisma's CLI config loader (`@prisma/client` > `prisma` > `@prisma/config`), which runs at build / migrate time, not in the website. Fixed by a Prisma update that pulls `effect` ≥ 3.22.1.

## Bill pages: carried / brought forward, page numbers, bill note — done

Built from the designer's A5 and A4 mockups.

- **Page by page** (one bill per sheet, full layout): `billPagination` (lib/print.ts) works out from the paper height, margin and font size how many lines fit on page 1 and on later pages; `paginateBill` splits the lines, filling pages and keeping room on the last for the totals (never totals alone). Every line is one row of a fixed height (`BILL_ROW_EM`; a long name is cut, full name on hover), so the sums hold. Tested.
- **Page 1**: compact letterhead (name; address · phone) with **BILL #n** and date · order; **Bill to** (name · shop; address · area · phone) with "Counter sale · Cash" or "Delivery · date". **Later pages**: business name and customer, "BILL #n / date · continued", then **Brought forward from page n**. Every page but the last ends with **Carried forward to page n+1** (dozens, discount, amount so far).
- **Last page**: totals row (items, dozens, discount, amount); **Account** (previous balance or old balance + previous pending, this bill +, paid now (method) −, **Balance due**, minimum payment when there is one); subtotal, discount and **This bill** boxed.
- **Footer** on every page: the business's **bill note** on the last page ("Continued on page 2 — totals on the last page" before it) and **Page x of y**.
- **A4 (wide paper)**: a ✓ box per line to check the goods, and the Company column on bills with several companies (left out on A5 for room).
- **Bill note**: new tenant column `billNote` (migration `20261121090000_tenant_bill_note`), "Note on bills (optional)" under Settings → Business & printing; the demo seed sets "Returns and claims within one week, against this bill."
- Two to a sheet and compact bills are unchanged (one block, fitted by FitBills); `billDocuments` now takes the print settings.
- Checked by printing to PDF: A5 10 pt (15 lines, one page), A5 13 pt (14 + 1 lines over two pages, carried / brought forward, footer at the page bottom), A4 10 pt (one page with ✓ and Company).
- Open: at 14 pt or more on A5 the table is wider than the page and the browser shrinks the page to fit (complete, but the page has spare room); NTN on the letterhead (the A4 mockup) needs a tax number setting first.

## Bill: no signature lines or amount in words — done

- To keep long bills short, the full bill drops the "Received by (customer)" / "For <business>" signature lines and the amount in words (its helper is gone too); the compact bill drops "Received by". The account block now sits beside the boxed "This bill", and the bill ends with "Thank you for your business."

## Bill redesigned as a standard invoice — done

- `BillDocument` (A5 / A4, black and white, sizes in em): letterhead left and **BILL** with bill no., date and order no. right; a **Bill to** band (name, shop, address, phone) with Sale (Counter / Delivery), delivery date and area; numbered lines (item name with code, company when several, Qty (dz), Rate, Disc., Amount) and a totals row (items, dozens, discount, subtotal); **Amount in words** (`amountInWords`, lakh / crore, paisa; tested); an **Account** block (previous balance or old balance + previous pending, this bill, total due, paid, balance due, minimum payment); **This bill** boxed on the right under subtotal and discount; signature lines "Received by (customer)" and "For <business>", and "Thank you for your business."
- **Paid and balance due**: `getBillView` adds `paid` (posted payments taken with the order, and their methods) and `order.fulfilment`. A counter sale's bill now shows "Paid (cash) −…" and "Balance due" instead of only the total due. On the full bill only (company slices and the split bills leave it out). The compact bill shows them too.
- Checked by printing to A5 PDF: a counter sale paid partly by cheque (6,000 + 371 = 6,371; paid 200; balance 6,171) and a delivery order with an old balance.
- Open: two bills to a sheet (`FitBills`) — the new bill is a little taller, so long bills may move to full pages sooner; check with real bills.

## New customer offered beside partial matches; lines start at half a dozen — done

- **Bug**: typing "ali" listed Ali Ansari, Ali Mughal… but no "+ New customer", because it was only offered when nothing matched. `Combobox` has `isExact`: when none of the items is exactly what was typed, "+ New customer “ali”" is offered under the matches (↓ to it, then Enter, or click). Plain Enter still picks the top match. For customers, exact = the same name (any capitals or spacing) or the same phone (`isSameCustomer`). Other comboboxes are unchanged.
- **New lines start at 0.5 dz, selected** (`DEFAULT_QTY`): Enter keeps half a dozen and goes to the next product; typing a number replaces it (no Backspace). Same on new and edit order.
- Browser-checked: "Ali Ansari" typed exactly offers no new customer; "ali" offers it last and it opens the new-customer box with "ali"; lines 0.5 (Enter) and 1 (typed).

## Counter sale: room for lines with a new customer; total qty by the bill total — done

- The new-customer note ("Saved as a retailer… goes to them instead") is no longer a line under the fields; it shows on hover over "New customer".
- The grid never gets shorter than five rows (`MIN_GRID_HEIGHT` 200 px); below that the page scrolls. At 1366×600 with a new customer it shows seven rows.
- **Total qty** moved to the right of the totals bar, large, just before **Bill total**; items, discount given and "All shortcuts" stay on the left.

## Counter sale: no "From" box at all; optional area for a walk-in — done

- The counter sale never shows "From": it sells from the customer's area warehouse, else the one remembered on this computer, else the first. (Orders still show it when there are two or more warehouses.) If a second warehouse is ever used for counter sales, a way to pick it there would be needed again.
- A new walk-in customer has **Area · optional** again ("No area" by default); a chosen area is saved on the customer. The warehouse after each area name shows only when areas are in more than one warehouse.
- Browser-checked with the demo's two warehouses: no From box; walk-ins saved with an area (Shahdara Town) and without.

## One warehouse: no "From" box; Repeat last order back — done

- With a single active warehouse (the first tenant today) the "From" box is not shown and that warehouse is used for everything, on orders too. With two or more it comes back.
- The counter sale's top bar has **Repeat last order** (Alt+L) again, where "From" was: Counter sale · Note · Repeat last order · Date.
- Browser-checked with one active warehouse (the demo's second turned off for the check, then on again): no From box, Repeat filled the customer's last sale, the sale saved.

## Counter sale: no area needed — done

- **Bug**: a counter sale for an existing customer without an area failed with "This customer has no area. Choose the warehouse to deliver from." The screen showed the warehouse (the order-entry context had resolved it from the remembered one), but the hidden `warehouseId` was only sent when the screen thought a choice was still needed, so the server got none. Now it is always sent for a customer without an area (`customerWithoutArea`), and "From" stays a choice for them.
- The counter's warehouse is never empty: chosen here, else remembered on this computer, else the first warehouse. The counter's new-customer box has no Area field any more (name and optional phone); the area can be set later under Customers. Orders still ask for it (deliveries need the route).
- The remembered warehouse is read with `useSyncExternalStore` (server value null), so a saved choice no longer risks a hydration mismatch now that "From" is drawn on first render.
- Browser-checked: counter sales saved for a customer without an area and for a new walk-in; a chosen warehouse survives a reload with no hydration error.

## Counter sale: slimmer header, more lines — done

- Counter sale top bar is now: title, **Note** (a box filling the line), **From**, **Date**. The "← Orders" link is hidden (Esc still goes back through it), the explanation line and the "Repeat last order" button are gone (Alt+L still repeats it). New and edit order keep their top bar.
- Customer card shorter: "Balance after", the amount, what is left and the limit on one line, then the credit bar, then the figures with "Balances by company" (now a popover) at the end of that line.
- Grid rows about 33 px (were 41); the shortcut line moved into the totals bar ("All shortcuts"); smaller totals bar and pinned bar.
- After adding a line the grid scrolls only as far as needed (`focusEntryBox`), so the entry row sits at the bottom edge and the most lines stay in view.
- Lines in view with 8 on the bill: 1366×768 about 12 rows (was 9); 1366×600: 6 lines plus the entry row (was 3). No page scroll. Fixed a hydration error from the shortcuts popup sitting inside a paragraph.

## Order / counter sale: designed layout — done

Built from the designer's mockup (counter sale; new and edit order share it). Layout only: field names, validation and saving are unchanged.

- **Top bar** (rendered by `OrderEntry`, pages pass `header` and the saved `notice`): back, title, short note; on the right **From** (warehouse: fixed by the customer's or new customer's area, otherwise chosen and remembered), **Repeat last order** (Alt+L) and the date(s) as labelled boxes. Order and edit also show Delivery and Via. `CompactPageHeader` is gone again.
- **Customer card**: initials badge, name, shop · area, **Change (F2)** (the search comes back; the customer stays until another is picked, "Keep …" cancels). Right side: **balance after this order** large, "still available" or "over the limit", a credit bar (green, amber past 80 %, red past the limit), then pending, other open orders, this order; "Balances by company" opens the split. "+ Add a note" under the customer (open when the order has a note). A new customer is Name, Phone (optional), Area in the card.
- **Grid**: # / Item (name, code, company) / In stock as a pill (amber under 10 dz, red when none, "Short" badge) / Qty / Unit / Price / Disc / Amount; qty and discount boxes look like text until hovered or focused; the entry row is tinted with a green edge. Footer: items · total qty · discount given, and **BILL TOTAL** large. A shortcut line under it with "All shortcuts".
- **Pinned bar**: Paid now (Rs box with a **Full** toggle), Cash / Cheque / Online as a segmented choice (radio buttons; cheque and reference boxes appear inline), **Goes on account**, then Cancel, Save & next, Save & print and the green **Save sale** (the total on it on wide screens).
- New theme tokens: `--brand` (Taqseem green), `--warning`, light and dark.
- Not taken from the mockup: the next bill number (it is only given when saving, so a preview could be wrong), and Bank / Easypaisa as methods (the app has Cash, Cheque, Online; Online's reference holds the bank or Easypaisa).
- Browser-checked at 1366×768 and 1366×657 (no page scroll): a counter sale with F2 change of customer, two lines, part payment by cheque and a note saved (cheque 778899, HBL, Rs 200 recorded); a new order booked; its edit page.

## Order / counter sale: bigger bill grid — done

- The grid now **fills** the free space (a fixed height from `fitGridToWindow`, not just a maximum), with empty numbered rows to the bottom like a Busy voucher (`GRID_ROWS` 25; rows past the window scroll). Rows are slimmer (about 33 px).
- **Paid now** is one compact strip in the pinned bar, on the same line as the buttons (labels read out, placeholders shown; "Paid in full", "On account"). Buttons are "Save & print" and "Save & next" / "Book & next" (full wording on hover).
- "Repeat last order" moved to the totals bar; the keyboard hints became a **Shortcuts** popup there.
- Result at 1366×768: 12 grid rows visible (was 7–8); at 1366×657: 9. No page scrolling in either.
- **Lines per bill**: up to 200 (`orderLinesSchema`), each product once; long bills print over several pages with the totals at the end.

## Order / counter sale: tidier header, grid fitted to the window — done

- **Header** on a 12-column grid so its rows line up. A new customer is a titled box ("New customer · saved as a retailer…", Cancel on the right) with Name, Phone · optional (+92 on hover), Area and Warehouse; the zero balance boxes are not shown for a new customer. A customer without an area gets a Warehouse row with one line of explanation.
- **Bill grid fitted to the window**: `fitGridToWindow` sets the grid's height after every render and on resize, from where it starts down to the pinned bar, so header, grid, total and bar fit without page scrolling however big the header is; more lines scroll inside the grid with the entry row in view (minimum about three rows; phones scroll the page as before).
- **One-row lines**: long item names are cut with the full name on hover; the discount note shows only when the saved discount changes (the line's discount amount is on hover; the total discount is in the totals bar). Qty box has a fixed width.
- **Fix (Combobox)**: leaving the box started a 150 ms close; coming back and typing within it (pick, dozens, Enter, next code quickly) closed the list and Enter did nothing. Focus or typing now cancels that close.
- Browser-checked at 1366×768 and 1366×657 with a new customer and with 8 lines typed fast: no page scroll in any of the four cases.

## Customers: unique names, phone optional, remembered warehouse — done

- **Customer names are unique** in a business, ignoring capitals and extra spaces ("Ali Traders" = "ali  traders"). Saved names are tidied (trimmed, single spaces). Creating or renaming a customer onto a name in use is refused with the existing name in the message (an inactive customer still holds its name). Migration `20261120090000_customer_name_unique` adds a hand-written unique index on the tenant and the lower-cased, tidied name (like the other hand-written indexes, Prisma does not track or drop it).
  - **Deploying:** the migration first renames existing duplicates, keeping the oldest name and adding " (2)", " (3)" … to later ones, so it cannot fail on old data. Check the customer list for such names after deploying (the demo seed had two pairs; the seed now picks distinct names).
- **Import**: a row with the name of an existing customer (another phone), or a name repeated in the file, is an error in the preview; same name and phone is still skipped as already there.
- **New customer on an order or counter sale**: the phone is optional. The customer is found by phone first, then by name (any capitals), so typing an existing name uses that customer instead of making a second one.
- **Warehouse remembered**: the warehouse last chosen on the order / counter screen (for a new customer, or one without an area) comes back on this computer until changed (browser storage, key `taqseem.orderWarehouse`).
- Tests: unique names on create, rename, inactive and at the database; phone-less new customer reused by name; import name clashes. Browser-checked: counter sale with a phone-less customer, the warehouse coming back on the next sale, and a different-capitals name going to the existing customer.

## Order and counter sale screens: voucher layout — done

- Laid out like a desktop accounting voucher (Busy/Tally style) so the bill is the main thing on the screen (`components/sales/order-entry.tsx`, used by counter sale, new order and edit order). Layout only: field names, validation and saving are unchanged.
- **Header band**: customer, sale date (or order date, delivery date, taken via) and note in one dense band with small labels and inputs. A new customer's phone, name, area and warehouse appear inline in the same band (no separate box), with one line of notes and "Cancel new customer". The customer's balance (pending, other open orders, this order, after this order, credit limit) is one line under it, like "Cur. Bal."; "By company" opens the split.
- **Bill grid**: numbered S.N. column; Item, Available, Qty, Unit, Price, Disc. / dz, Amount (numbers right-aligned); always 10 rows (lines, the entry row, then empty ones) in its own scroll area with a sticky header and a stronger border. The product search is the entry row under the last line (its list floats over the grid). Totals bar under the grid: total qty on the left, total amount large and bold on the right.
- **Pinned bottom bar**: Paid now (counter sale), the credit-limit warning, errors and the save / cancel / repeat-last-order buttons stay at the bottom of the window.
- **Keyboard**: picking the customer goes to the entry row; Enter in a header box goes to the next one and from the last into the grid; Enter in a quantity or discount goes to the entry row; Tab Tab after the dozens reaches the next row.
- **Page title** on these three pages is one line (`CompactPageHeader`: back link, title, short note cut to the line with the full text on hover).
- **Customer balance**: the customer on the left, then one small box per figure (label over the amount); "After this order" is highlighted, red with "over by …" past the credit limit.
- Browser-checked at 1366×768 and 1366×657: header, grid, total, Paid now and the buttons fit without scrolling. Saved a counter sale by keyboard only.

## Imports in batches (online timeout) — done

- Online, a customer import failed with "Transaction API error … expired transaction" (P2028): the whole import was one transaction (120 s limit), and the Vercel functions ran in Washington (iad1) while the Neon database is in Singapore, so every query crossed the world. Nothing was saved.
- `commitImport` now saves IMPORT_BATCH (25) rows per transaction (60 s each), new areas first. If a batch fails, the batches before it stay saved and the message says how many rows were imported and to import the same file again; the per-row `requestId` (and per new area, now keyed by its warehouse and name instead of its position) finds what was made, and customers already there are skipped, so nothing is doubled.
- Test: 60 customers with a new area in three batches, then the same import again adds nothing.
- **Deployment note:** set the Vercel project's Function Region to the database's region (Singapore, sin1, for ap-southeast-1); every page makes several queries, so this speeds up the whole online site.

## Bulk orders: customer suggestions visible, Alt+B — done

- The customer suggestions on the sheet were drawn but covered: each customer cell is pinned (sticky) for sideways scrolling, so it is its own layer, and the rows below (and the totals) painted over the list. `Combobox` has a `floating` option: the list goes into the page body (portal) at a fixed place under the box, or above it when there is more room there, and follows the box while the page or the sheet scrolls. Used on the sheet only; the order screen is unchanged.
- **Alt+B** opens Bulk orders (a letter, like Alt+C for Counter sale; shown in the menu and the `?` list).
- Browser-checked: row 1 lists below the box, row 12 above it, no suggestion covered; picking by Enter and by click both fill the row and move to its first product.

## Print fixes: driver sheet, trip sheet margins, long bills, bill totals — done

- **Driver sheet**: no "Sent dz" column and no products printed. Each stop has 5 empty rows (`RETURN_ROWS`) where the driver writes the product that came back, returned packets and damaged packets: returns can be from an earlier delivery, so the sheet does not list this delivery's products. Customer, amounts and payment boxes as before.
- **Trip sheet margins** (loading and driver sheet): `@page { margin: 10mm 14mm }` instead of 7 mm, which most printers cut off at the sides. The loading sheet's on-screen fit uses the printable 269 × 189 mm, so it still prints on one page.
- **Long bills, two to a sheet** (two copies per A5, or two bills per A4): a bill too long for its half was cut off (its totals lost), and could push the cut line onto another page. `FitBills` (components/print/fit-copies.tsx) measures each sheet in the preview: copies first shrink their text as before (down to 7 pt); a sheet that still does not fit is marked `data-long` and prints its bills one after the other on full pages, at the normal size, each copy starting on a new page, margins repeated on every page (`box-decoration-break: clone`). The preview shows a note on such a sheet. Short bills print side by side as before. Checked by printing to PDF: 15 lines stay on one sheet; 40 and 60 lines flow over pages with the totals at the end.
- **Bill totals**: "This bill" is bigger (1.3×, bold); previous, total due and minimum payment are smaller (0.85×), on the full and the compact bill.

## Bulk orders (sheet entry) — done

- **Orders → Bulk orders** (`/orders/bulk`, also in the side menu under Counter sale, no Alt number): the order booker's whole list at once, one warehouse per sheet. Customers down (suggestions from the database as you type: name, shop, phone or area; only the warehouse's customers and those without an area; a customer already on the sheet is not offered again), products across (short name, else code; rate under it), dozens in the cells (whole or half).
- **Columns**: which products the sheet shows and in which order, saved per warehouse for everyone (`BulkOrderLayout`, new table; audited). Never arranged = all products by company. A **Company** filter narrows the columns on screen; quantities in hidden columns still belong to the row ("+ N in other companies").
- **Live figures**: each row's amount (fixed rate with the customer's own discount, cells with one underlined), and per product the dozens to book against the stock free to sell (red when short). Customer and amount stay pinned while the products scroll across.
- **Keyboard**: pick the customer with Enter → first product cell; Enter/↓ down, ↑ up, Tab/→ across, Ctrl+Enter books; Backspace on a chosen customer changes it.
- **Booking** (`services/sales/bulk-orders.ts`, `bookBulkOrders`): each row is booked as an ordinary order through `createSalesOrder` (pricing, credit, audit, shortages exactly as the order screen), one by one; a row's problem (credit limit, another warehouse, the same customer twice, a bad quantity) is reported on that row and the others are booked. Each row has its own `requestId`, so pressing Book again after a dropped connection never books a row twice. Lines carry the customer's saved discount, so booking from the sheet never changes or clears a saved discount. The owner can tick "Allow past the credit limit"; staff rows past the limit wait for approval as usual. At most 100 rows per request (the screen sends 50 at a time).
- After booking: booked rows lock and show their order number and amount; "Print the N booked bills" opens them together; "Clear booked rows".
- **Unsaved sheet** is kept in this browser (localStorage, per warehouse); on return it is offered back ("Restore it" / "Discard").
- Tests: `bulk-orders.int.test.ts` (7). Browser-checked: menu, columns order saved, suggestions, keyboard moves, totals, booking two orders, print link, credit and stock problems per row, restore offer.
- **Database update**: one new table (`BulkOrderLayout`). Online deployments need `pnpm db:deploy`; the Windows setup applies it, and cloud sync carries it.
- **Open:** fill a sheet from the last orders of its customers; import a booker's Excel into the sheet.

## Vercel deployment fix — done

- On Vercel every request failed at start: `Cannot find module 'next/dist/server/node-environment'`, then `'../patch-error-inspect'`. Every Node function starts with `next/setup-node-env`, which loads `node-environment`, `require-hook` and `node-polyfill-crypto` (about 55 files with what they load). Next 16.4's Vercel adapter (`next/dist/build/adapter/build-complete.js`) adds those itself only for webpack builds ("Turbopack traces these itself"), but Turbopack leaves them out of the route traces.
- `next.config.ts` (now an async config) traces that startup file with Next's own tracer (`@vercel/nft`) during `next build` and adds the result to every route through `outputFileTracingIncludes`: no hand-kept list. Checked against the build: all 104 page/API routes and the proxy have every file (the proxy's trace already had them; instrumentation's files are shared into every function).
- Also: `prisma.config.ts` reads `process.env.DATABASE_URL` instead of `env()`, so `pnpm install` (postinstall `prisma generate`) works without the variable (Vercel preview builds failed at install).
- **Root cause (PR #49):** `outputFileTracingExcludes` (`dist/**`, `test/**`, `docs/**`, `.backups/**`, meant for our installer and docs folders). With Turbopack those patterns match anywhere in a path, so on Linux they removed `node_modules/next/dist/**` (and other packages' `dist`/`test`/`docs`): 108 of the login page's 672 files, including `app-page-turbo.runtime.prod.js`. Windows paths use backslashes, so it never showed locally or in the setup file. The excludes are removed; a build without them traces no project folder at all (the cloud sync's run-time lookups carry `turbopackIgnore`). The startup includes stay (harmless, and the adapter does not add those files for Turbopack builds).
- Windows setup file not affected (standalone output, its own launcher).
- **Vercel setup:** `DATABASE_URL` (Neon pooled string) and `AUTH_SECRET` as environment variables; `pnpm db:deploy` with the direct string for each release with database updates. Cloud sync and backups are for the Windows install only.
- **Open:** remove the include once a Next.js release puts `node-environment.js` back in the minimal trace.

## Fixed rates, discount per customer per product; Counter sale in the menu — done

- **Rates are fixed** (the product's sale rate) on orders and counter sales; the rate box on order lines is gone. In its place, **Discount / dz**: the customer's own discount on that product, in PKR per dozen. It **replaces** the product's discount and quantity slabs for that customer (0 = no discount at all); blank = the product's discount and slabs as before.
- **Saved per customer** in the new `CustomerProductDiscount` table (`services/sales/customer-discounts.ts`): a discount typed on a line is saved when the order or counter sale is saved; clearing it removes it; the next order starts with it. Only real changes are written (an edit of an older order changes the saved discount only if that line's discount was changed). Every change is in the audit log.
- Order lines get `customerDiscount` (true when the customer's discount was used). Shown as "Customer's" on the order page; the order list filter "Discount" finds them (and old changed-rate orders).
- **Customer page**: "Discounts for this customer" (rate, normal discount, theirs, what they pay).
- **Daily report**: "Customer discounts changed" (before → now, bill, who) from the audit log, with a line at the top; also in the Excel export.
- **Older data is not changed**: posted bills, revisions and lines that had a changed rate keep it (`standardRate`, `rateNote`) and still show as "Special rate"; old days' "Rates changed on bills" still works. No saved discounts were made from old rates (by choice: start fresh). Editing an old open order with a changed rate re-prices it at the fixed rate.
- **Counter sale** is in the side menu under Dashboard, without an Alt number so the other sections keep Alt+1 … Alt+0; the menu highlights the most specific match.
- Open: saved discounts can be seen on the customer page but are changed only from orders; no per-customer percent discounts.

## Customer export (to move customers to another Taqseem) — done

- **Customers → Export** downloads the customers the list shows (same search, area, type and status filters) as Excel, in the customer import's own columns plus **Warehouse** (the area's warehouse). No balances: money is not moved between installations. Owners only (`masterData.manage`).
- **Customer import, areas** (`matchArea` in `import-rows.ts`): an area is matched by name (any case/spacing) in the named warehouse, or in any warehouse when that warehouse name is unknown here. An area this business does not have is **created** on import, in the named warehouse or the only warehouse; rows naming it in another spelling share it. The check screen lists the areas that will be made. Errors only when it cannot tell: the same name in two warehouses with no usable Warehouse, a new area with several warehouses and none named, or a turned-off area.
- **Customers already there** (same name and phone) are now **skipped** (shown as "Skipped · Already there"), not errors, so an export can be imported again safely.
- Tests: row rules in `import-rows.test.ts`; export from one tenant → xlsx → import into another (different warehouse name, area in other case) in `import.int.test.ts`.
- Open: no update of customers already there (skipped by choice); turned-off areas are not reactivated automatically.

## Cloud sync: record new tables before reaching the cloud — done

- New tables from an update (e.g. `CustomerReturn`) get their change-recording trigger at the start of every sync run, before connecting to the cloud. Before, this happened only after a successful connection, so rows entered after an update while the internet was down were never sent.
- Test: `engine.int.test.ts` "records a table added by an update while the internet is down, and sends it later" (fails without the fix).

## Day-end: returns of earlier goods (any product, or Other at a custom rate) — done

- **Day-end (one order and whole trip)** has a new "Returns of earlier goods" part under the order's products, for goods the customer gives back from an earlier bill:
  - **Any product** (also inactive ones), picked by code or name. The rate per dozen starts at what this customer last paid for it (net of discount), or the product's normal rate, and can be changed. It goes back to saleable or damaged stock in its company's warehouse.
  - **Other (not in the list)**, e.g. a discontinued product: a description, the company it is credited to, quantity and rate. No stock moves.
  - The credit (quantity × rate) lowers "still owes" and the minimum payment as you type.
- **Posting** (`services/delivery/extra-returns.ts`), in the day-end transaction:
  - one new `CustomerReturn` row each;
  - a `CUSTOMER_RETURN` stock movement for a product;
  - a customer ledger credit of the new type `CUSTOMER_RETURN` ("Return") with the company (rule 3), posted before the cash is split by company.
  - Today's bill, the order status, the driver's sheet and the loading sheet do not change.
- **Undo day-end** reverses these too: stock back out (refused if already used), credit reversed, rows marked `reversedAt`.
- The entered day-end page lists the returns (item, quantity, rate, where it went, credit).
- Migration `20261108090000_day_end_other_returns`: the enum value, the table and CHECKs (a product has a stock bucket; Other has a description and no bucket). Cloud sync picks the new table up by itself.
- Tested:
  - `delivery.int.test.ts`: a product from another warehouse, damaged chips and an Other; credits per company, stock per warehouse and bucket, the picker's last rate; undo puts it all back;
  - browser: trip day-end with a product (rate prefilled from last time) and an Other, saved, and shown on the entered order.
- Open: a dashboard "sales" figure still counts only bills and bill revisions (returns of earlier goods are not taken off it).

## Sync sends changes in written order; remembered customer rates; Alt+L repeat last order — done

- **Cloud sync bug** ("insert or update on table SalesOrderLine violates foreign key constraint"):
  - **Cause:** the outbox was filtered on `xid < pg_snapshot_xmin(...)`. Transaction numbers are handed out at a transaction's first write, not at commit. So with a transaction still running, a finished child (an order line) could go while its finished parent (the order), which had a higher number, was held back, and the cloud refused the child on every run.
  - **Fix:** send in outbox id order with no xid filter. Running transactions are invisible, and a change can only refer to rows saved before it, with lower ids.
  - **Safety net:** if the cloud still refuses a change for a missing row (FK violation 23503), the cloud copy is made again from this computer's data, once.
  - Tests in `engine.int.test.ts`:
    - the exact three-transaction case (failed before: "violates foreign key constraint");
    - a cloud copy put out of step by hand is copied again.
- **Remembered customer rates:** a new order for a customer starts each product at the rate typed for that customer last time.
  - This uses the customer's most recent order of that product; if that order went back to the normal rate, so does the new one (`orderEntryContext` `lastSpecialRate`).
  - Adding a product and repeating the last order both use it. The line shows "Special rate … as last time (date)".
  - The reason box is skipped by Tab, so Tab Tab still reaches the next product.
- **Alt+L** repeats the customer's last order (shown on the button, in the order key guide and in `?`).
- Tested:
  - `sales.int.test.ts`: the remembered rate, and normal again after a normal order;
  - browser: CB07 at the remembered 558 with "as last time", Tab Tab to the next product, CB01 normal, Alt+L repeats with the remembered rate.

## Rates sheet: quick and bulk edit of rates, discounts, slabs and minimum stock — done

- **Products → Edit rates** (`/products/rates`, owner: `rates.manage`): every active product in one grid with purchase rate (only with `financials.view`), sale rate, discount, quantity slabs and minimum stock.
  - Filter by company and search.
  - Tab moves across; Enter, ↓ and ↑ move down and up the column.
  - Changed cells are highlighted; "Save N changes" (Ctrl+Enter) or "Undo all". Plain Enter never saves.
- **Cell formats** (`lib/rate-sheet.ts`, unit-tested):
  - discount `5%` (percent), `5` or `Rs 5` (Rs per dozen), blank for none;
  - slabs `25=3, 50=5` (from N dozen, in the discount's unit), blank for none.
- **Bulk changes** on the selected rows (or all shown): sale or purchase rate up / down by Rs, set to Rs, and set a discount. They fill the cells, to check before saving.
- **Saving** (`services/master/rate-sheet.ts`): every changed product goes through `updateProductTx` in one transaction (all or nothing), so it gets the same checks, audit row and price-history row (effective today) as editing the product itself.
  - A wrong cell saves nothing; its problem is shown under it.
  - Switching a discount between Rs and % with slabs left untouched asks for the slabs to be retyped. Before, Rs 15 slabs would silently have become 15%.
- New rates apply to orders from now on; booked orders keep theirs (as on the product page).
- Tests:
  - `master.int.test.ts` "rates sheet": cells; save with history and audit; a wrong cell saves nothing; slab retyping; owner only.
  - Browser: Enter / ↑; one company, select all, +10 and 5%, Ctrl+Enter saves 8 products; a wrong cell shows its message.

## Previous / next on record pages; driver sheet without the result column — done

- **Previous / next** on a record's page (order, trip, product, customer, company, payment …), in the order of the list it was opened from, with that list's search and filters (`components/layout/record-pager.tsx`).
  - Opening a row from any list (click, or `↓` and `Enter`) remembers the list's rows for this browser tab (sessionStorage).
  - The record's page shows "‹ Previous · 3 of 50 · Next ›" next to its back link.
  - Keys: `Alt+↑` and `Alt+↓`. `Alt+←` and `Alt+→` are the browser's back and forward.
  - A form with unsaved changes asks first, and `Alt+↓` inside a drop-down still opens it.
  - The back link and `Esc` return to that same filtered list.
  - Covers the rows on the list's current page; a record not opened from a list shows no pager.
- **Driver sheet:** the Done / Part / Refused column is removed; its width went to the customer and product columns.
- Tested in the browser:
  - Orders filtered to "Chaudhry" (4): `↓ Enter` gives 1 of 4, `Alt+↓` 2 of 4, `Alt+↑` 1 of 4, and `Esc` returns to the filtered list;
  - Customers: the Next button;
  - an unsaved edit plus `Alt+↓` asks first;
  - a record opened directly shows no pager.

## Trip sheets: loading + driver sheet front and back, A4 sideways — done

- **Delivery → trip → Loading + driver sheet** (`/delivery/[id]/trip-sheets`): one print for the two sides of one sheet.
  - Page 1 is the loading sheet. It always fits one page (its text starts at 13 pt and shrinks only for a big load, `FitText`), so the driver sheet always starts on the back.
  - Then the driver sheet.
  - Both are A4 sideways (`tripSheetCss`), so double-sided printing flips them alike: two-sided, flip on short edge.
- **Loading sheet:** now A4 sideways too, one page, with products to load on the left and the stops on the right. Before, it was drawn 210 mm wide on A4 portrait, wider than the 194 mm between the margins.
- **Driver sheet:**
  - the amount columns have room for 12,345,678.00 (real balances overlapped the next column), and the headings are shorter, in smaller type;
  - on a narrow screen the sheet scrolls sideways instead of squeezing.
- **All print dialog controls:** the trip sheets set no page size or orientation, so the dialog keeps paper, portrait / landscape and (when the printer supports it) two-sided. Landscape A4 is the intended layout; the browser remembers the choice.
  - Upright, the driver sheet's columns (now shares of the page width) shrink with smaller text (6.5 pt), and the loading sheet flows naturally.
  - The loading sheet's fitting is measured on screen only (`FitText` skips the print layout), so it still fits one landscape page.
  - The hint on each sheet: for two-sided and all printer options, use **Print using system dialog** (Ctrl+Shift+P).
- Shared components: `components/delivery/trip-sheets.tsx` (LoadingSheet, DriverSheet); `FitText` in `components/print/fit-copies.tsx`.
- Tested, printed to PDF:
  - 30 products and 15 stops → the loading sheet is 1 page;
  - 15 stops of 5 products with 1,234,567.00 amounts → 3 pages, no overflowing cell.

## Driver sheet: one compact table on A4 sideways — done

- The driver sheet is now **one continuous table on A4 turned sideways** (`driverSheetCss`: 297 × 210 mm, 7 mm margin, 9 pt).
  - A row per product (code and short name, dozens sent, empty Returned / Damaged boxes in packets).
  - The stop's cells beside its products: customer, shop, area, phone, order and bill; this bill, previous, total due; Done / Part / Refused; Cash, Online (ref.), Cheque, Sign.
  - Fixed column widths fill exactly the page width. Before, the sheet was 210 mm wide on A4 with margins (194 mm), so it could be split or scaled across several sheets.
  - The headings repeat on every page, and a stop's rows never split across pages.
  - Trip total (stops, bills, total due, collection boxes, road expenses, cash handed over) and signatures at the end.
- Checked: one stop of 5 products is 1 page with the totals; 15 stops of 5 products are under 2½ pages. Before, each stop was a separate block of about half a page.

## Bills show the discount and deduct it; loading sheet in large text — done

- **Compact bill** (also the bill used for two copies per A5): each line at its full rate and amount; under the total, **Discount −…**, then **This bill** (net, bold), then previous and total due. This is as on the office's old bills (total, "T/O less", net). Before, each line showed the rate after the discount, so the discount was hidden.
- **Full bill** the same way: the Amount column is the full price (rate × dozens), the Disc. column stays, and under the lines come **Total**, **Company discount −…** and **This bill**. Before, the amounts were already after the discount, and "Company discount" was listed without being taken off anything.
- **Loading sheet:** A4 with an 8 mm margin and at least 13 pt text (`loadingSheetCss`, `LOADING_SHEET_FONT_PT`), for reading while loading the bike.
- Tested: unit test for the loading sheet CSS; printed to PDF (bill: 3,403.50 − 48.00 = 3,355.50).

## Keyboard: shortcuts everywhere, type to find, faster order entry — done

- **One listener for the whole website** (`src/components/layout/keyboard-shortcuts.tsx`, mounted in the root layout):
  - `Esc`: leave the box you are in; on a list, reset its search first; with nothing to leave or reset, back to the page above (the page's back link), asking first when a form has unsaved changes.
  - `Alt+1` … `Alt+0`: the side menu's sections in order. Not `G` + letter: that would clash with typing a name.
  - `Alt+N`: the page's main "New …" button.
  - `Ctrl+Enter`: save the form you are in.
  - `?`: the list of shortcuts.
- **Type to find:**
  - On a list, letters go into its search box, which filters as you type. `↓` moves into the rows, `↑ ↓` between them, `Enter` opens one, and `Esc` resets the list.
  - Letters typed while a list is still appearing (just after `Alt+2`) are held and put into its box once it is there.
  - On the trip and day-end pages, typing finds a customer (`data-find`): `Enter` for the next match, `Tab` into its boxes, `Esc` to close.
- **Only what is on screen counts:** Next.js keeps the previous pages in the document, hidden (instant back), so every lookup skips hidden elements.
- **Order entry:**
  - the product box sits under the last product, so the next product is always `Tab Tab` (dozens, rate) or `Enter` away;
  - `Alt+R` goes to the line's rate, and `Ctrl+Delete` removes the line;
  - the ✕ and "last time" rate buttons are out of the Tab order;
  - a one-line key guide sits under the product box.
- **Keys written next to the actions** (`components/ui/kbd.tsx`, hidden on touch screens and in print): main submit buttons `Ctrl+Enter`, the back link `Esc`, main "New" buttons `Alt+N`, the side menu `Alt+1…`, and the list search ("just type · ↓ · Esc").
- **Tested** in the browser with the keyboard only:
  - sign in, `Alt+2`, type a name (filters), `↓ Enter` opens the order, `Esc` back, `Esc` resets the list;
  - `Alt+N`, then three products by `Tab Tab`, `Alt+R`, `Ctrl+Delete`, `Esc Esc` (asks), `?`, and find on a trip page.
  - Production build passes.

## Two copies per A5: sideways, side by side (ORIGINAL / DUPLICATE) — done

- "Print 2 copies of each bill per A5 sheet" now prints **A5 turned sideways** (210 × 148 mm) with the two copies **side by side**: ORIGINAL on the left, DUPLICATE on the right, and a dashed cut line between them. This replaces the stacked layout, where each copy was a short A6 half.
- Each copy is a tall 105 × 148 mm half: about 40% more height for products than before.
- **Always the compact bill** (`usesCompactBill`), with a thin 4 mm edge (`COPY_MARGIN_MM`), whatever the margin setting.
- **Text:** at least 11 pt (`COPY_FONT_PT`; a larger font setting is kept). A long bill shrinks its text just enough to fit its half, down to 7 pt (`components/print/fit-copies.tsx`, on screen and before printing), instead of being cut off.
- Tested:
  - a 5-line bill prints at 11 pt;
  - 30 lines fit at 7.5 pt, with the totals and signature line;
  - PDF printed in the browser, A5 sideways.

## Driver sheet (printed, per trip) — done

- **Delivery → trip → Driver sheet** (also offered after planning and after dispatch): the sheet the driver takes on the trip and fills in by hand. It is in the same order as day-end entry, so the office types it in from top to bottom. A4, black and white.
- Per stop, in visiting order:
  - customer, shop, area, phone and address; order and bill number;
  - every product with the quantity sent (dozens), and empty Returned / Damaged boxes (packets);
  - this bill, previous balance (old balance included) and total due;
  - Delivered / Partly / Refused; Cash, Online (ref.), Cheque (no., bank, date); note and customer signature.
- Previous balance as on the bill: the live balance before dispatch, the figure frozen on the bill from dispatch, so the sheet always matches the printed bill (`getDriverSheet` in `services/delivery/trips.ts`).
- Trip total: stops, bills and total due, with boxes for cash, cheques and online collected, road expenses (fuel, toll / other), cash handed over, and driver / receiver signatures.
- Test: `delivery.int.test.ts` "driver sheet" (products in order, amounts before and after dispatch, equal to the bill).
- **Open (decided: not now):** entering cash handed over at day-end, with short / excess against the driver. Today it is written on the sheet and checked by hand. Road expenses can already be entered as expenses linked to the trip.

## Cloud sync (semi-online): office → its own cloud database — done

The office installation stays the master and works fully without internet. Its data is copied one
way to the business's own cloud PostgreSQL (free Neon or Supabase project, PostgreSQL 17+), kept up
to date whenever the internet is up: an off-site backup and a copy that can be read from anywhere.
Only the office changes data (owner's answer), so there are no conflicts. It is all open source:
PostgreSQL, `pg`, pg_dump / pg_restore, our code.
- **Settings → Cloud sync** (owner): paste the connection string. Taqseem checks it (reachable,
  PostgreSQL 17+, empty or already this installation's), then turns sync on. The page shows the
  target (host and database, never the password), last sent, changes waiting, the last problem,
  **Sync now** and **Turn off**. It is refused where several businesses share the database.
- **Engine** (`src/server/sync/engine.ts`, plain `pg`): the first run makes a full copy (pg_dump of
  `public` → pg_restore in one transaction; the capture triggers are left out). After that, a
  trigger on every table records each insert, update and delete with the full row in
  `taqseem_sync.outbox`. Each run applies missing database updates (migrations) to the cloud,
  then sends finished transactions' changes in order, in batches of 500, and deletes them once the
  cloud has them. Sending is idempotent (insert-if-missing, upsert on the real primary key, delete),
  only the columns a row has are sent (so rows from before an update are fine), and an advisory
  lock keeps one run at a time.
- **Installations stay apart:** each one has an id written into its cloud database
  (`taqseem_sync_target.installation`). A cloud database holding another installation's data, or
  any other data, is refused. Turning sync off and on again remakes the copy.
- **Agent** (`src/server/sync/agent.ts`, started by `src/instrumentation.ts`): inside the website
  process, a run every 30 s (sooner while a lot is waiting), nothing while sync is off. The
  installer gives it `PG_BIN` and `TAQSEEM_MIGRATIONS_DIR`.
- **Installer fix found on the way:** the bundled PostgreSQL (npm `@embedded-postgres`) has no
  pg_dump / pg_restore, so the backup before database updates could not run and **every update
  with database changes failed after copying the files**. This is the failure that needed the data
  folder deleted. `package:windows` now adds pg_dump / pg_restore 17.10 with their DLLs from the
  official PostgreSQL Windows build (EDB zip, downloaded once into `dist/cache`) in
  `pgsql\tools`. The backup and sync use them.
- Test: `src/server/sync/engine.int.test.ts`, two throwaway databases: full copy, inserts,
  updates, deletes, a two-column key, an append-only table, a database update before the changes
  needing it, refusing another installation, and catching up after no internet.
- **The cloud structure is checked on every run**, not only remembered:
  - a full copy (tables, keys, data) is made when the cloud database has no mark of this installation or no Taqseem tables (emptied, recreated under the same name, first copy never finished);
  - after the cloud's database updates, `missingInCloud` compares every table, column and primary key with the office; anything missing means a fresh copy instead of failing inserts.
  - Tested in the sync integration test (emptied database, dropped column).
- **Restore from the cloud copy** (Settings → Cloud sync, owner, type RESTORE): for a new or
  repaired office computer. `restoreFromCloud` in the engine:
  - refuses a database without a Taqseem copy, and a copy made by a newer Taqseem (migrations this
    program does not have: update first);
  - backs up this computer's database (`pg_dump`, custom format) to `TAQSEEM_BACKUP_DIR` (the
    installer's `backups` folder; `.backups` in development) as `taqseem-before-restore-*.dump`;
  - downloads the cloud copy, renames `public` aside, loads the copy in one transaction, and drops
    the old tables only after that worked (put back if loading fails);
  - applies this program's newer migrations (recorded in `_prisma_migrations` with Prisma's
    checksum), then links this installation to the cloud database (its installation id, capture
    triggers, sync on), so sync carries on into the same copy without a new full copy.
  - Users and passwords come from the copy, so it ends on the login page with a notice. The
    advisory lock keeps it from running during a sync. Tested in the sync integration test and in
    the browser (cloud value back, local-only change gone, sign-in, sync on).
- **Open:**
  - a read-only website on the cloud copy;
  - the old `taqseem.bat` route still uses the npm PostgreSQL without pg_dump, so its backup
    before updates fails with a clear message.

## Two copies of each bill on one A5 sheet — done

- **Setting** (Settings → Business & printing, `Tenant.twoCopiesPerA5`, migration
  `20261107090000_two_copies_per_a5`): "Print 2 copies of each bill per A5 sheet". Each bill prints
  twice on one A5 page (top and bottom halves, 148 × 105 mm each, dashed cut line between), e.g. a
  customer copy and an office copy. 16 bills ticked on the orders list print as 16 A5 pages.
  Overrides the paper size; it cannot be on together with "2 bills per A4" (the form says so).
  Single bills and bulk printing both use it (`billLayout` / `toSheets` in `src/lib/print.ts`).
- **Open:** each copy is A6-sized and cut off at the half like the two-per-A4 layout, so a bill
  with many lines loses its last rows; compact bills fit more. No warning when a bill does not fit.
  The print integration test for this setting was not run (no test database on this machine).

## Product short names and a compact bill for small paper — done

- **Short name** (`Product.shortName`, optional, up to 24 letters, e.g. "Masala 10"): on the
  product form and as a "Short name" column in the products import and its sample sheet. The
  compact bill prints it; blank means the full name.
- **Compact bills** (Settings → Business & printing, `Tenant.compactBills`, migration
  `20261106090000_short_names_compact_bills`): a short bill for A6 or a receipt roll (custom size,
  e.g. 80 mm wide). It has a one-line letterhead (name, phone, bill number and date), the customer
  on two short lines, short names, Dz / Rate / Amt with the rate after the company discount and no
  company column, a total row, and Previous / Total due / Minimum payment. Same figures as the full
  bill; split-by-company prints one compact bill per company. Off by default, so the A5 bill is
  unchanged.

## Booker salaries and company expenses, charged back to the company — done

Order bookers are on the company's payroll, but we pay them and the company deducts it from its
bill. The same goes for other expenses we pay for a company we distribute for. **Expenses → Add
expense** has a new **Who pays for it** choice: our own expense, **Booker salary, for a company**,
or **Expense for a company** (also buttons on the company ledger and Company claims pages, with the
company filled in). For the last two:
- It is an expense (cash or bank out, in cash in hand and the expense list, "For <company>: paid
  back"). A booker salary gets its own category, "Booker salary (company pays back)", made on
  first use, with the company's order booker filled in as Paid to.
- In the same save it is charged back: a company claim (`BOOKER_SALARY` / `COMPANY_EXPENSE`,
  linked by `CompanyClaim.expenseId`, migration `20261105090000_company_chargebacks`). This lowers
  what we owe the company now (company ledger and statement: "Claim #n: Booker salary paid for the
  company (…)") and is deducted on its next bill like any claim.
- It is not our cost: the daily report's profit and the analysis leave it out (`Expense.companyId`);
  the daily report shows how much of the day's expenses were for companies.
- Reversing the expense cancels its claim. It is refused once a bill has deducted it. Such a claim
  cannot be cancelled on its own.

## Logo on the website, installer and shortcuts — done

The logo is `Taqseem Logo.png` in the project root. `node scripts/make-brand-assets.mjs` makes
every image from it, using the `sharp` that comes with Next.js; run it again after changing the
logo. Small icons use only the cube, because the name is unreadable at 16-48 px.
- **Website:** browser tab icon (`src/app/favicon.ico`, `icon.png`) and home-screen icon
  (`apple-icon.png`); the full logo on the sign-in page and the cube before the name in the sidebar
  (`public/brand/`, served unoptimized so the installed copy needs no image tools).
- **Installer** (`installer/assets/`): the setup file's icon, the icon in Windows "Apps", the
  Start menu and desktop "Taqseem" shortcuts (and `Taqseem.url`), and the Start menu
  **Start Taqseem** / **Stop Taqseem** icons: the cube with a green play / red stop badge.

## Import from Excel: companies, products, areas, customers, with sample sheets — done

One page, **Import from Excel** (`/import`, owner; also under Settings and as the Import button on
the Companies, Products, Areas and Customers lists), lists the imports in the order they depend
on each other: companies → products → areas → customers.
- **New: companies** (name, warehouse, contact, phone, address, order booker and phone, payment
  terms, sack price, opening balance, which posts to the company ledger with its opening bill) and
  **areas** (name, warehouse, visiting order). Both create only; an existing name is skipped with a
  message. `createCompanyTx` / `createAreaTx` let the import save them in its transaction.
- **Sample sheet** (`/import/template/<kind>`, .xlsx): an "Import" sheet with the columns and two
  example rows using this business's own warehouse, company and area names, and a "How to fill"
  sheet with the rules and the names to choose from. Rows starting with `EXAMPLE` are never
  imported, so a forgotten example cannot become data. A file with only examples is refused.
- Unchanged: check first (every row with its status and errors, nothing saved), then import the
  valid rows in one transaction. The server re-reads the file, there is an error report, and
  phones are saved as +92. The old `/products/import` and `/customers/import` redirect to the new
  pages.

## Booker role and the Products sold report — done

**Booker** (new `Role.BOOKER`, migration `20261104090000_booker_role`; owners give it under
Settings → Users): orders, counter sales, delivery and day-end, purchases (goods receipts),
inventory and customers, the same daily work as data entry staff, but no business reports.
- New permission `reports.view` protects the daily, analysis and damage reports, their Excel
  files, the dashboard's trends and the rupee totals of the day. Owner, accountant and staff have
  it; the booker does not.
- On the dashboard a booker sees "Sent out" in dozens and the number of counter sales, never
  rupees. Like staff, the booker never sees money, ledgers, expenses, cost or profit.
- Demo login: `booker@demo.test` / `Demo@12345`.

**Products sold** (`/reports/products-sold`, new permission `reports.productsSold` for every
tenant role): per product for a day, week, month or any dates, optionally for one company. It shows
the quantity sold after returns and damage (same meaning as the daily report), how much of it was
at the counter, bills, customers and days it sold. Most sold comes first. The sales value is shown
only with `reports.view`, so bookers see quantities only. It has print, PDF and Excel, previous and
next period, and is linked from the daily report's Products sold section and the dashboard.

## Installer: updates no longer need the data folder deleted — done

Updating could fail after the files were copied. When the data folder's ownership or permissions
kept the setup from reading `settings.env`, it wrote new database passwords that the existing
database did not accept, and every later run failed the same way. Deleting
`C:\ProgramData\Taqseem` (all data) was the only way out. Now (`installer/setup/install.ps1`):
- Administrators take ownership of the data folder first (`takeown /A`), before its permissions
  are set.
- When `settings.env` is lost, the database port is taken from the existing service; the old file
  is kept as `settings.env.bak` before every write.
- If the passwords no longer match ("password authentication failed"), the setup repairs them with
  the data kept: one restart allowing local sign-in without a password, the superuser password set
  from `settings.env` (`db.mjs set-super-password`), then the normal `pg_hba.conf` restored (always,
  even on error) and the database restarted. Tested on a throwaway cluster.
- Any unexpected error ends with one `FAILED:` line, which the setup window shows. The logs,
  including `install-output.txt`, are readable by every user. Replacing the website service's
  program retries while Windows still holds it.

## Dashboard trends, quick counter bills, new customers on orders, +92 phones — done

**Trends on the dashboard** (`dashboard-charts.ts`, `components/dashboard/charts.tsx`): plain
server-drawn SVG, no chart library, so the page stays light. Hovering shows values; each chart has a
"Show as table" view. All end on the dashboard's day:
- sales per day for 30 days (deliveries and counter sales stacked) and sales by company;
- billed vs collected per week for 12 weeks (payments roles);
- what customers owe us and what we owe companies at each week's end (ledger roles).
No profit or cost. Colors are the validated categorical slots 1 and 2 (`--series-1/2` in
`globals.css`, light and dark).

**Quick counter bill:** "Paid in full" is ticked by default (untick to take part or nothing), and
**Save and print bill** opens the bill with the print dialog. Back leads to the next counter sale.

**New customer on the order** (counter sale and delivery order): type the phone or name in the
customer box, and if nothing matches, Enter offers "+ New customer". Fill in name and phone (and
the area, required for a delivery and optional at the counter). Anyone who enters orders can do
this. The customer is created as a retailer, with WhatsApp set to the same number, in the same
save (`customerForNewOrder` in `orders.ts`). If an active customer already has that phone, the
order goes to them instead.

**Phones are always +92:** every phone (customers, WhatsApp, companies, bookers, staff, business)
is stored as `+92 3001234567` (`src/lib/phone.ts`). Numbers typed as 0300-…, 300…, +92 300 … or
0092 … all become that, and other countries are refused. Searches match however the number is
typed (`phoneContains`). Pickers also match the 0300… form. The import's duplicate check compares
normalized numbers. Migration `20261103090000_phone_plus92` converts existing numbers and leaves
anything that is not a Pakistani number as it was.

## Changed rate on an order line — done

Sometimes a product is sold to one customer at another rate. On the order screen (new order, edit,
counter sale), **Rate / dz** is editable on each line:

- Blank uses the product's rate and the company discount or slab, as before. A typed rate is the
  final price per dozen, with no discount (`priceLineAt` in `src/lib/sales.ts`, used by the screen
  and the server). The line shows **Special rate** with the normal rate struck through, and an
  optional reason.
- Anyone who can enter orders may change it (owner's choice). Every change is listed instead:
  the daily report has a **Rates changed on bills** section (bill, customer, product, normal rate,
  charged, difference, reason, who entered the order), also in the Excel export, and a line in
  "Needs attention". The Orders list has a **Rate: Changed rate** filter.
- `SalesOrderLine.standardRate` (the normal rate, set only when changed) and `rateNote`.
  `rate` stays what is charged, so the bill prints the changed rate, and day-end returns and
  damage re-price at it. Edits before dispatch keep it. Bill revisions and the audit log record it.
- Hint: when the customer got a changed rate for a product before, the line shows "Last time 100
  (27 Oct)". Clicking it fills that rate. Otherwise the normal rate is used.

## Counter sales — done

A customer (always a real customer record) collects goods at the warehouse instead of a delivery.
**Orders → Counter sale** (`/orders/counter`, also on the dashboard's quick actions) uses the
order screen: same customer and product search, prices, discounts and credit panel, plus **Paid
now** (amount, cash / cheque / online). One save (`src/server/services/sales/counter.ts`):

- books the order and bill (`bookOrder`, split out of `createSalesOrder`), marked
  `SalesOrder.fulfilment = COUNTER` (new enum; every existing order is `DELIVERY`);
- refuses if the warehouse has less stock on hand, takes it out and posts the bill to the customer
  ledger per company: the same code as trip dispatch, now in `sales/post-bill.ts`
  (`assertStockOnHand`, `stockOut`, `postOrderBill`);
- records the amount paid as a customer payment (oldest debt first, like money collected on
  delivery); the rest stays on the customer's account;
- marks the order Delivered with no trip and no day-end.

Credit: only what is left on account counts toward the limit. Past the limit, staff are refused
(there is no later approval step), and the owner can tick "Allow". Bills share the normal
numbering.

Where counter sales appear: the Orders list (Type filter, "Counter" badge), the order page
("Counter sale #n · collected at …"), the stock card ("Counter sale"), the dashboard (a Counter
sales figure for the chosen day), and the daily report (counted apart from deliveries; products
sold and totals include them). Analysis and ledgers include them automatically, because they are
ordinary posted bills.

**Open:** goods brought back after a counter sale have no return screen yet. Correct them with a
stock adjustment and a customer payment or adjustment for now.

## Sack returns, and ledgers one click away — done

**Sacks.** Companies send goods in sacks and credit each empty sack sent back on the next bill.

- Company form: **Sack price (PKR)**, the credit per sack. Blank means the company does not take
  sacks back. The demo companies have 150.
- Goods receipt: **Sacks received** (optional). It is shown on the receipt.
- **Purchases → Claims → Return sacks** (`/purchases/claims/sacks`, also a button on the company
  ledger): company, date and number of sacks. Roles that see costs may type another price. It is a
  company claim of type `SACK_RETURN` with no product (`CompanyClaim.productId` is now nullable;
  quantity = sacks). It posts the credit at once and is deducted on the company's next bill like
  any accepted claim, so no new money path was added. Cancelling it reverses the credit.
- The company ledger shows sacks received, returned and still to send back (`sackCounts`). Sacks
  from before the app are not counted, so returns are never limited by the count.
- Sack credits are left out of the analysis report's "Damage claimed".

**Ledgers.** Ledgers used to open only by clicking a balance figure. Now:

- **Ledgers** in the sidebar (`/ledgers`, ledger roles only) lists every company with its ledger,
  and the customers with search, each opening their statement.
- The edit pages have **Statement (ledger)** (customer) and **Ledger** (company) buttons.
- The balance figures on the Customers and Companies lists are underlined, so they read as links.

Tests: two integration tests for sack returns. The delivery and payments tests now pin the clock
to 25 Oct 2026, because opening balances are dated "today" and the tests failed once the real date
passed their fixture dates.

## Advances to companies pay later bills — done

Money paid to a company with no bill to match (paid ahead of a delivery, or more than the bills)
was right in the ledger but never matched to the bills that came later, so they stayed "unpaid".
Now (`src/server/services/purchasing/advances.ts`; matching rule `matchAdvances` in `calc.ts`):

- A goods receipt's new company bill is paid from the company's advances straight away, oldest
  payment first.
- A company bill with something owed shows **Advance available** with a **Use advance** button
  when the company has one (for bills from before this change): pays it as far as the advance
  goes.
- Cancelling a goods receipt no longer refuses when its bill has payments: they stay posted and
  are an advance again, for the next bill.
- Only `CompanyPaymentAllocation` rows change (audited on the bill); the ledger is untouched.
- Tested in `calc.test.ts` and `purchasing.int.test.ts`, and in a browser run.

## Windows installer for customers — done

`pnpm package:windows` (`scripts/windows/package.ps1`) builds `dist\TaqseemSetup-<version>.exe` with
Inno Setup (`installer/taqseem.iss`): the Next.js standalone build (compiled only; built into
`.next-package` so packaging never touches a running copy's `.next`), node.exe, PostgreSQL 17,
WinSW, the migrations and four bundled tools (`migrate.mjs`, a Prisma-compatible migration runner
without the Prisma CLI; `seed.mjs`; `create-tenant.mjs`; `db.mjs`). pnpm's linked node_modules are
made flat for the installer (`flatten-modules.mjs`), Turbopack's hashed package aliases become
copies, and no `.env` is shipped.

- Wizard: demo data or my business (name, owner, email) on a new computer; update and keep data,
  or start fresh (type DELETE) where it is installed. `installer/setup/install.ps1` does the work:
  data in `C:\ProgramData\Taqseem` (admins only), the database as a Windows service (Network
  Service), backup then migrations on update, the website as a WinSW service, firewall rule,
  first login shown and saved. `remove.ps1` on uninstall, asking whether to delete the data.
- Checked here without administrator rights: the package's PostgreSQL, the four tools (16
  migrations, then none pending; demo data; a new business) and the compiled website on spare
  ports (sign-in, dashboard, lists, reports, saving an expense, styles, no errors).
- First real installs failed: PostgreSQL's initdb drops administrator rights, so it could not
  write its folder or read its password file in the administrators-only data folder; the log was
  locked the same way. Fixed (#18, #19): the database folder is writable by the installing user and
  Network Service, the password file goes to the user's temp folder, the logs are readable by
  everyone, and the installer's error message shows the last lines of the output. Installed on the
  owner's laptop with demo data: both services running, the website answering on port 3000.
- Start menu: a Taqseem folder with Taqseem, **Stop Taqseem** (stops both services and keeps them
  stopped, also after a restart) and **Start Taqseem** (starts them, back to starting with
  Windows, opens the website). `setup\control.ps1` asks for administrator permission itself and
  reports in a message box. Running the setup again also turns starting with Windows back on.

## Easier day-to-day — done

- **Day-end for a whole trip on one page** (`/delivery/<trip>/day-end`; the trip's "Enter day-end"
  and the dashboard quick action open it). One card per order still to enter, in route order:
  returned and damaged per product, cash, online (reference appears when used), cheque (number,
  bank and date appear when used), note; live bill after returns, still owed and minimum payment.
  A bar at the bottom totals the cash, cheques and online to hand over, with one Save. Each order
  saves on its own (`saveTripDayEndAction`): one with a mistake is held back with its errors and
  what was typed, the rest save; a request id per order means Save twice never posts twice.
  Orders already entered are listed below. The one-order page stays for single entries.
- **Search from anywhere:** "/" or Ctrl+K, or the Search row in the sidebar. Customers, orders
  (number, customer or product), products, companies, trips and payments (by number) in one box,
  while typing; arrow keys and Enter. Links follow the role (`globalSearch`).
- **Phone-friendly:** the trip day-end page is laid out for phones (big boxes, cards, the totals
  bar at the bottom); on narrow screens the sidebar is always the icon strip and pages have
  smaller margins.
- **Fewer clicks after saving:** the saved message offers the usual next step: order booked →
  Print bill, Book another (same delivery date); trip planned → Loading sheet, Print bills, Plan
  another; dispatched → Print bills, Loading sheet; day-end saved → Enter the rest, Day report;
  payment posted → Receive another, Customer statement; goods received → Receive more. "Save and
  next" on orders keeps the delivery date and names the order just booked. New order can start
  with a customer (`?customerId=`): "New order" on the customer page and statement.
- A loading placeholder for all pages, so moving between pages shows something at once.
- Demo data: order lines were 2–12 packets since the switch to packets; now 1 to 6 dozen again.
- Tested (282 tests) and checked in Edge, desktop and phone size, on a separate demo copy.

## Usability round — done

- **Staff form: a driver's bike.** When the role is Driver, the staff form shows a Bike choice
  (fields can now be shown only for one value of another field: `showWhen` in `RecordForm`). It is
  saved on the bike; the driver's earlier bike is freed and a bike taken from another driver
  moves. Changing a driver to another role frees their bike instead of refusing.
- **Quantities typed any way.** One reader for every quantity box (`parseQuantity` in
  `src/lib/units.ts`): a plain number is dozens everywhere (12, 12.5); packets only with "pk"
  (12dz 4pk, 12 dz 4, 4pk). Day-end returns and damage, stock adjustments, claims and damaged stock
  sent back now read "2" as 2 dozen, not 2 packets. Orders, purchases and slabs still need whole or
  half dozens; opening stock, minimum stock and capacity take loose packets. Edit screens show
  saved quantities the same way (`quantityText`).
- **Quick actions on the dashboard,** by role: Enter day-end and Plan trips first and highlighted
  when something is waiting, then New order, Receive payment, Receive goods, Add expense, Adjust
  stock, New customer, Day report.
- **Collapsible sidebar:** icons only with the name on hover; remembered in the browser; the
  sidebar now stays in place while the page scrolls.
- **Daily report: "Needs attention"** at the top, worst first, each linking to the fix: day-ends
  not entered, bounced cheques, stock below zero, more cash out than in (problems); customers over
  their limit, low stock, high returns (10%+, at least half a dozen), damage to settle, sold below
  cost (warnings). Products whose stock did not move are folded away.
- Tested (280 tests) and checked in Edge.

## Business analysis — done

Reports → Business analysis (`/reports/analysis?period=week|month|quarter&date=…`, ◀ ▶ by period,
Print / PDF, Excel; `businessAnalysis` in `src/server/services/reports/analysis.ts`, period maths
in `src/lib/analysis.ts`). Every figure is compared with the previous period of the same length.

- **Overview:** sales, gross profit and margin, net profit (after expenses), payments received,
  orders delivered, customers who bought; a trend chart of the last 12 weeks / 12 months /
  8 quarters (sales and gross profit).
- **Products:** dozens sold and sales against the previous period, profit, returned %, and a
  trend (rising / declining at ±20%, new, stopped, steady); "in demand" and "declining or
  stopped" lists.
- **Companies** (cost roles): sales, cost, gross profit, margin, damage claimed, what we owe now.
- **Customers** (payment roles): bought against the previous period, paid, average days to pay
  (from the bills each payment settled), oldest unpaid bill, bounced cheques, balance, trend;
  "pays late" (over 30 days to pay, a bill unpaid over 30 days, or a bounced cheque), "stopped
  buying" and "growing" lists.
- Staff see quantities and sales only. Cost is at the current purchase rate; customers have no
  credit terms of their own yet, so "late" is a fixed 30 days.
- Tested in `analysis.test.ts` and `delivery.int.test.ts` (two months: rising and stopped
  products and customers, company margin, a late payer, staff), and in Edge as owner and staff.

The daily report's "Payment pending" list now shows each customer's phone (and WhatsApp when
different), also in its Excel file.

## Dashboard: the chosen day's work — done

The dashboard's work panel now follows the chosen date like the money panel does. Before, a past
or future day showed 0 trips and 0 pending even when that day's trip had run and been entered,
because those figures only counted trips out right now. For the chosen day it shows: its trips
(planned / out / day-end done, each listed), orders delivered (delivered / partly / returned /
day-end not entered / not sent yet), the amount billed with dozens sent, returned and damaged,
the next day's orders, and day-end entries still pending on any date. "Full day report" opens
the daily report for that date. Tested in `delivery.int.test.ts` (a future trip entered early).

Found while running on Windows for the first time:

- `taqseem.bat` deleted its saved process number when stopping the website failed, and said
  "Restart the laptop" when the real reason was "access denied" (website started with
  administrator rights, stop run without). It now keeps the number and says so.
- The integration test setup could not start `pnpm` on Windows (`pnpm.cmd` needs the shell).
  All 269 tests now pass on Windows too.

## Windows uninstall — done

`uninstall-windows.bat` (`scripts/windows/uninstall.ps1`), after typing DELETE: stops the website
and its sign-in task, deletes the database (the app's own PostgreSQL and `%LOCALAPPDATA%\SalesApp`
with backups, or only the `sales_app` database and user on an existing PostgreSQL service),
removes the firewall rule, and deletes `.env`, `.setup`, `.backups`, `node_modules`, `.next` and
`src\generated`. The code stays. Optionally uninstalls Node.js, pnpm and Git. Problems (a file
held open) are listed at the end instead of stopping half way. Checked on Windows: parses, and
cancelling changes nothing; the full removal has not been run yet.

## Daily report — done

Reports → Daily report (`/reports/daily?date=…`, previous / next day, Print / PDF, Excel): the
numbers to check at day-end for one business date (`dailyReport` in
`src/server/services/reports/daily.ts`).

- **Key numbers:** sold (billed), orders delivered (and how many day-ends are not entered),
  received from customers, what customers owe at the end of the day, cash in hand, expenses,
  gross and net profit.
- **Orders delivered:** delivered / partly / returned / still out, dozens sent, kept, returned
  and damaged, the amount billed, and each order.
- **Products sold:** each product's quantity and sales on the day's bills (latest revision, so
  returns are off). Cost and profit for owner and accountant, at the current purchase rate.
- **Money** (owner and accountant): payments received by cash / cheque / online, at delivery and
  at the office; cheques bounced that day; expenses by category; paid to companies; goods
  received; cash in hand = cash received − cash expenses − cash paid to companies; profit =
  sales − cost of goods sold − expenses.
- **Payment pending:** what all customers owe at the end of the day, how many are over their
  limit, and the 15 who owe most.
- **Stock left:** each product's opening, received, sent out, returned, adjusted, closing and
  damaged stock for the day; low stock marked.
- Staff see deliveries, products sold (no cost) and stock only. Tested in `delivery.int.test.ts`
  (owner and staff) and in a browser run.
- Stock adjustments now carry the business date, like other movements, so an adjustment made
  after midnight lands on the right day.
- Still open from SPEC §10: profit and loss by month, company and product; the cost of goods sold
  uses the current purchase rate, not the batch's.

**Cheque bounce check:** reported that after a 4,000 cheque against 5,000 owed bounced, the
customer showed 9,000. Not reproduced: the bounce posts one CHEQUE_BOUNCE entry mirroring the
payment (refused twice, and a DB unique key prevents a second reversal), and the balance goes back
to exactly what it was before the cheque on every screen (ledger, statement, payment screen,
customer list, day-end, next bill), also when the day-end is undone afterwards. A regression test
covers it ("a bounced day-end cheque"). Waiting for the screen and steps that showed 9,000.

## Dashboard date and Windows deployment — done

**Dashboard date:** a date box with previous / next day and "Today" (`/dashboard?date=…`). For the
chosen day it shows the next day's orders, money collected and spent, and company bills overdue
or due as of then; trips out, approvals, credit limits and low stock stay as they are now (said
on the page). The next day's order count now includes orders already on a trip or delivered, so
past days are right. Tested in `delivery.int.test.ts` and in a browser run.

**`taqseem.bat`** (`scripts/windows/deploy.ps1`): start the website in the background (closing the
window keeps it running), stop it, update it from GitHub, status, and start at Windows sign-in
(a scheduled task). Start and Update apply what the code needs: packages when the lockfile
changed, database migrations after a `pg_dump` backup to `.backups` in the project folder
(last 10 kept; no backup, no change), and a build when the code is newer than the last one.
Update installs Git if missing, links a folder that came from a ZIP to the repository (keeping
`.env`, `.setup` and data), and refuses to overwrite files changed on the laptop unless told to.

- `setup-windows.bat` now ends by starting the website in the background the same way, and stops
  a running website before it rebuilds. Shared settings and helpers moved to
  `scripts/windows/common.ps1`.
- Tested here with PowerShell 7 on Linux (parse check of all scripts; the update and the
  migration-with-backup steps run against a test repository and a test database). Not yet run
  on a real Windows machine.

## Expenses and stock adjustments — done

Migration `expenses_and_stock_adjustments`.

**Expenses** (SPEC §9; owner and accountant, `expenses.manage`):

- Tables `ExpenseCategory` and `Expense`. Every tenant starts with Rent, Salary, Petrol, Vehicle
  maintenance, Utilities, Loading labour, Tolls and Other (added for existing tenants by the
  migration, for new tenants on creation, and in the seed). Expenses → Categories adds more or
  switches one off; old expenses keep it.
- Expenses → Add expense: date, category, amount, paid by (cash / cheque / online), paid to or
  reference, note, and optionally the warehouse, bike, trip (its bike is filled in) and staff
  member, for reports such as petrol per bike and trip. Keyboard-first (Enter = next box,
  Ctrl+Enter = save and add next); idempotent on retry; audited.
- The list: search as you type, filters (category, paid by, warehouse, bike, status, dates), the
  total and the total per category, Print / PDF and Download Excel.
- A posted expense is never edited or deleted: "Reverse" (with a reason) keeps it in the list,
  marked reversed, out of the totals.
- The dashboard's money section shows what was spent today.
- Still open: recurring expenses (rent posting itself monthly) and payroll (salary sheet,
  advances, incentives, staff ledger) from SPEC §9.

**Stock adjustments** (SPEC §5; Inventory → Adjust stock, also from each product's stock card):

- Short (fewer on the shelf: counting error, theft or other), Extra found (counting error or
  other), or Damaged in warehouse (moved from saleable to damaged stock; our loss, not a company
  claim, but it can still be sent back to the company from damaged stock). Quantities in packets,
  with the stock before and after shown while typing. "Other" needs a note.
- Staff adjustments wait for the owner (`stock.approveAdjustment`), who approves or rejects them
  on Inventory → Adjustments; the dashboard shows how many are waiting. The owner's own apply at
  once. Only an approved adjustment moves stock (`ADJUSTMENT` movements referencing it, out of
  the oldest batches first); more than is in stock can't come out. Audited.
- The seed's pending adjustment was still in half dozens (fixed to 1 dozen = 12 packets) and the
  seed now adds a few days of expenses.
- Tested in `expenses.int.test.ts` and `stock-adjustments.int.test.ts`, and in a browser run
  (accountant entering and reversing expenses; staff requesting damage, owner approving).

## Change list from the owner (round 1)

From the owner's notes after trying Phase 1. Built one item at a time.

1. **Opening stock — done.** Inventory → Opening stock (owner only):
   - every product with its opening stock so far and what is on hand now, and a box for the
     opening stock in dozens; keyboard-first (Enter = next product, Ctrl+Enter = save);
   - no company bill: the goods were bought before the app;
   - saving sets each product's opening stock to the number typed. Only the difference is posted
     (an `OPENING` stock movement), so saving twice changes nothing and a later correction is
     recorded, not overwritten;
   - the stock goes into one opening batch per product and is dispatched oldest batch first like
     any other stock;
   - it can't be lowered below what is left of that batch (stock already sent out);
   - audited. Tested in `journals.int.test.ts`, and in a browser run (owner saves; staff get
     "No access").

2. **Driver chosen later — done.**
   - A trip's driver is optional (migration `trip_driver_optional`). Planning starts with "Not
     decided yet"; the bike's usual driver is not filled in.
   - The trip page has a driver picker while the trip is planned or out; it can be set, changed or
     cleared until day-end is done (audited).
   - With no driver, the trip list says "Not set" and the loading sheet prints
     "Driver: ____________________" to fill in by hand.
   - Tested in `delivery.int.test.ts` and in a browser run.

3. **Bill print spacing — done.** Wider gaps between the bill's columns. Long product and
   company names wrap onto a second line instead of squeezing the numbers; quantities, rates and
   amounts never wrap. Checked in print at A5 width, full bill and one-company slices.

4. **Minimum payment — done.** The least the customer should pay: the balance left from earlier
   bills, or what brings the total due back within their credit limit, whichever is more (just the
   earlier balance when there is no limit; never below zero). `minimumPayment` in `src/lib/sales.ts`.
   - Printed on the full bill under "Total due". Not on one-company slices, because the credit
     limit is the customer's, not a company's.
   - The day-end screen shows it next to the total due, updating with returns, and warns
     "… short of the minimum payment" when less is collected (a warning only; it doesn't block).
   - Uses the customer's credit limit at the time of printing, so a reprint follows a changed limit.
   - Tested in `sales.test.ts` and `sales.int.test.ts`, and in a browser run.

5. **Old balance — done.** Unpaid paper bills from before the app, owed to us and not to any
   company (table `CustomerOldBill`, migration `customer_old_bills`).
   - Customer → Old balance (owner and accountant), also linked from the statement: date, optional
     bill number, unpaid amount, note. A list shows each old bill with how much is paid (payments
     go to the oldest first). "Remove" (with a reason) posts a reversal; refused once payments have
     used the bill up.
   - Each posts a customer `OPENING_BALANCE` ledger entry with **no company**: the approved
     exception to CLAUDE.md rule 3 (noted there). The `LedgerEntry_party_check` constraint now
     allows a null company on customer entries only for opening balance, payment, cheque bounce
     and reversal entries.
   - Counts in the customer's total (credit limit, pending, minimum payment). Shows as "Old
     balance" on the printed bill (apart from the company "Previous pending"), on the statement
     (rows and the by-company summary), on order entry and on the payment screen. Left out of
     every company figure: bill slices, company receivables, a one-company statement.
   - Payments: oldest debt first now pays the old balance before anything else (then company
     opening balances, then bills). "Split by company" has an "Old balance" box; more than is owed
     there is refused.
   - The demo seed gives 5 customers an old bill.
   - Tested in `payments.test.ts` and `payments.int.test.ts` (incl. idempotent retry, bounce,
     removal rules, DB check, permissions), and in a browser run.

6. **Damage and returns in packets — done.** The base unit is now the **packet** (12 = 1 dozen;
   a half dozen = 6), instead of the half dozen. `PACKETS_PER_DOZEN` in `src/lib/units.ts`; rates
   stay per dozen, so a loose packet is priced at rate ÷ 12.
   - Migration `packets_base_unit` multiplies every stored quantity by 6: stock movements and
     adjustments, order lines (incl. returned and damaged), purchase and receipt lines, claims,
     bike capacity, minimum stock, discount slabs, and the quantities inside price-history slabs
     and bill revision snapshots. The append-only triggers on those three tables are switched off
     only for this restatement and back on in the same migration. Unit conversions now read
     PACKET = 1, HALF_DOZEN = 6, DOZEN = 12. Checked on a copy of demo data: every total is
     exactly 6×, and bill snapshots still match their order lines.
   - Orders, purchases, opening stock, slabs and capacity are still entered in whole or half
     dozens.
   - Typed in packets: day-end returned and damaged (with "= 2.5 dz" shown under each box),
     damaged stock sent back to the company, and damage claims.
   - Display: whole and half dozens as before ("3.5 dz"); loose packets as "2 dz 10 pk" (bill,
     loading sheet, day-end, stock screens).
   - Tests updated to packets, plus new ones for loose packets (pricing, re-pricing at day-end,
     display). Checked in a browser: day-end with 5 returned and 3 damaged packets, and the
     revised bill print.

7. **Damage claims settled by the user — done.** (migration `claim_settlement`)
   - Damage entered at day-end now creates a claim **Pending: settle with company** (status
     `AWAITING`), valued at purchase cost, with **no money moved**.
   - On Purchases → Claims (owner and accountant), each pending claim has an "Amount the company
     accepted" box (filled with the claimed value), a note, and **Accept** or **Reject**:
     - Accept (in full or a smaller amount, never more than claimed) posts the credit to the
       company ledger, and the claim is deducted on the company's next bill automatically.
     - Reject moves no money; the damaged stock stays in the damaged bucket.
     - The list shows "claimed X" when less was accepted, and the settlement note. Audited.
   - Claims logged by hand on the claims screen are still posted at once, and existing claims
     stay as they were (`claimedAmount` backfilled).
   - Undo day-end also cancels a still-pending claim; a pending claim can be cancelled (logged by
     mistake) as well as rejected.
   - Tested in `delivery.int.test.ts` (accept less, reject, limits, permissions, deduction on the
     next bill) and in a browser run.

8. **Damage report — done.** Reports → Damage report (`/reports/damage`; anyone with
   operations access).
   - Everything damaged in delivery (from day-end), by trip date: date, trip, driver, order and
     customer, product, company, quantity (dozens and packets). Totals, plus summaries by driver
     and by product.
   - Period buttons: this week / last week (Monday to Sunday) / this month / last month, or any
     from–to dates. Filters: driver, trip, product, company.
   - Owner and accountant also see each claim's value (purchase cost), its status (pending,
     accepted, deducted, rejected) and any smaller accepted amount; staff never see these.
   - Print / PDF on A4, and Download Excel with the same filters and rows.
   - `damageReport` in `src/server/services/reports/damage.ts`, `periodRange` in `src/lib/dates.ts`.
     Tested in `delivery.int.test.ts` and `dates.test.ts`, and in a browser run (owner and staff,
     PDF and Excel).

9. **Search — done.**
   - **As you type:** every list's search box applies itself after a short pause (no Enter);
     dropdowns and dates apply as soon as they change. The list updates in place (`next/form`,
     `AutoSubmit` in `src/components/list/auto-submit.tsx`) and the cursor stays in the box.
     "Clear" empties the boxes too. Without JavaScript the form still works with Enter.
   - **Words in any order, in any field:** "kh ali" finds Ali Khan, "ali kiryana" finds Ali at
     Mughal Kiryana Store (`matchEveryWord` in `src/lib/list-params.ts`, used by every list). The
     customer and product pickers on order entry and payments rank the same way (`rankText`).
   - **More fields:** orders by product code or name on the order, and by the customer's area;
     customers by area; trips by a customer on them; goods receipts and purchase orders by
     product; claims by company. "#12" finds document 12; a number also matches a customer's
     phone (orders) and cheque numbers and references (payments).
   - **Fixed:** on the orders list, choosing an area and searching at the same time ignored the
     area.
   - Tested in `list-params.test.ts`, `combobox.test.ts` and `sales.int.test.ts`, and in a
     browser run.

10. **Dashboard — done.** (`src/server/services/dashboard.ts`; every number links to its list)
    - **Today's work** (everyone): orders for tomorrow and how many are not on a trip yet; trips
      out, each with how many day-end entries are left (late ones in red); day-end entries
      pending.
    - **Money today** (owner and accountant only): cash, cheques and online collected today;
      cheques waiting to clear; company bills overdue and due in the next 7 days, with the list.
    - **Over their credit limit** (everyone): customers whose balance (incl. old balance) is above
      their limit, most over first, with flagged customers marked.
    - **Low stock** (everyone): products below their minimum level.
    - Staff never see profit, cost or company bills. Tested in `delivery.int.test.ts` (owner and
      staff) and in a browser run.

Round 1 of the owner's change list is complete.

## Name: Taqseem — done

- The product is now **Taqseem** (تقسیم, Urdu for _distribution_), with the tagline "Orders,
  delivery, stock and khata in one place". It shows in browser tab titles, the sidebar, the
  sign-in page (with the Urdu name), the copied sign-in details for new users, the Windows setup
  window and the docs.
- The name lives in one place: `src/lib/brand.ts` (`APP_NAME`, `APP_NAME_URDU`, `TAGLINE`).
- Unchanged on purpose: the repository, package and database names (`sales-app`, `sales_app`)
  and the Windows data folder `%LOCALAPPDATA%\SalesApp`, so existing installations keep working
  and keep their data. The Windows setup replaces its old "Sales App" firewall rule with a
  "Taqseem" one.
- Windows setup also got a **fresh installation** option: when already installed, it asks
  1 = start and keep data (Enter) or 2 = delete all data and start empty (type DELETE).

## Day-end correction — done

A day-end saved with a mistake can now be undone and entered again. It was the main gap from the
Phase 1 review.

**Built**

- **"Undo day-end"** on a saved day-end (`/delivery/[trip]/day-end/[order]`), for the owner and
  accountant (`payments.manage`), with a reason. Staff see a note to ask them.
- In one serializable transaction, all by reversal (CLAUDE.md rule 2), nothing edited or deleted:
  - the return and damage stock movements get mirror `REVERSAL` movements, so stock is back as
    dispatched;
  - the order's damage claims are cancelled, with their company ledger credit reversed;
  - the bill goes back to what was dispatched as a new revision ("Day-end undone: reason"), and
    its day-end `BILL_REVISION` credits are reversed (the original sale stays);
  - the payments collected at that delivery are reversed;
  - the order is Dispatched again, its returned and damaged quantities are cleared, and its trip
    is open again;
  - one audit row records what was undone and why.
- The day-end form then opens again for the order, to enter it correctly.
- **Refused, with a clear message, when undoing would break something already done since:**
  - the damaged stock from the order was already sent back to the company, or the returned stock
    was already used;
  - a damage claim was already deducted on a company bill;
  - a cheque collected at that delivery has cleared.
- `reverseLedgerFor` can now reverse only some entry types, used to keep the sale and reverse the
  day-end revision.
- **Fix:** "Cheques waiting to clear" no longer lists cheques whose payment was reversed.

**Tests:** 225 in total.

- Integration (2 new, in `delivery.int.test.ts`):
  - undo restores the stock, damaged stock, claim, company ledger, bill (new revision), customer
    balance, payment, order and trip status; staff are refused; a second undo is refused;
  - entering the order again then gives the right balances;
  - refusals: damaged stock already sent back, claim already deducted, cheque already cleared.
- Browser run of the production build:
  - staff see the note, not the button;
  - the owner undid a refused order paid by cheque and a delivered order, then entered both again,
    and the trip closed again;
  - an order whose damaged stock had already been sent back was refused with the reason.

## Task 10: Phase 1 review — done

I reviewed the whole codebase against the CLAUDE.md rules and Phase 1 of `docs/SPEC.md`. Fixes and
additions in this task are marked **fixed** or **added**.

### Findings and fixes

**Bugs fixed**

1. **Double credit for damaged stock returned to a company.** The claim form offered "Damaged
   stock returned to company", which credited the company again for goods that day-end had
   already claimed, and never took them out of damaged stock. **Fixed:** that claim type is gone
   from the form. Damaged stock is now sent back from the product's stock card ("Send back"): it
   leaves the damaged bucket with a `RETURN_TO_COMPANY` movement, and no money moves. It is
   audited and idempotent.
2. **Two trips dispatched at the same moment could both take the same stock**, and two day-end
   saves could both pay off the same bill slice. **Fixed:** dispatch and day-end now run as
   serializable transactions, like the other payment and receipt posts.
3. **A concurrent-write abort showed an error page.** **Fixed:** `runAction` now turns it into
   "Someone saved related records at the same moment. Nothing was saved; please try again", and
   keeps the typed values.
4. **The printed bill added discounts with JavaScript floats.** **Fixed:** it now uses decimals
   (rule 5).
5. **"Plan a trip" (and the new stock card) read today's date before the session**, which
   Next.js flags while prerendering. **Fixed:** the session is read first.
6. **Trip stops ignored the customer's visiting order** (`routeSequence`, set on the customer form
   and in the import). **Fixed:** stops, the loading sheet, the planning list and day-end's "next
   order" now go by area route order, then visiting order, then name (`byRoute`, unit-tested).
7. **There was no way to create a real tenant**: only the demo seed made one, and the super admin
   panel is Phase 5. **Added:** `pnpm tenant:create "Business name" "Owner name" owner@email`.
   It creates the tenant, the owner (with a one-time password to change at first sign-in), the
   unit conversions and an audit row. It is integration-tested.

**Missing Phase 1 pieces, added**

8. **Inventory screen** (`/inventory`, all roles; no costs shown):
   - on hand, reserved, available, minimum and damaged per product;
   - search, warehouse, company and "below minimum" filters;
   - totals, and print.
9. **Stock card** (`/inventory/[productId]`): every movement in a date range with running saleable
   and damaged balances and links to the receipt or order. Damaged stock can be sent back here.
10. **Audit log viewer** (Settings → Audit log, owner only, `audit.view`): filter by record type,
    action, user, record id and date range; old and new values expand per row.
11. **Search** on company bills, claims and delivery trips. Every transaction list now has search,
    filters and a date range.

**Rules hardened**

12. **Append-only journals in the data layer.** The tenant data layer now refuses update, upsert
    and delete on `LedgerEntry`, `StockMovement`, `BillRevision`, `AuditLog` and
    `ProductPriceHistory`, with a clear error. Database triggers already enforced this; a new test
    proves that even the raw client is refused.

**Checked and found consistent (no change needed)**

- Rule 1: raw Prisma is used only in the auth code (login, session, account). Every business
  query goes through `createTenantDb`, and raw SQL is blocked there.
- Rule 2:
  - no code edits or deletes a journal row;
  - corrections are reversal rows (`reverseLedgerFor`, stock `REVERSAL`, `CHEQUE_BOUNCE`);
  - company bills post at gross with claims credited separately, so nothing is counted twice.
- Rule 3: every customer ledger entry has `companyId`, enforced by a CHECK constraint and checked
  again in the new journal test.
- Rule 4: quantities are integer half dozens everywhere. `UnitConversion` exists and is seeded.
- Rule 5: money is `Decimal(14,2)` in the database and `decimal.js` / `Prisma.Decimal` in code.
  The only float uses left are Excel cell values (a display format) and text-box parsing in the
  company payment form.
- Rule 6: every create, update, post and reversal in the services writes an audit row in the
  same transaction.
- Rule 7: every create form sends a `requestId`, and services return the existing record on retry.
  Order, payment and trip claims use status conditions so double clicks cannot post twice.
- Rule 8:
  - every service checks the permission (`assertCan`), and every page checks it too;
  - staff never get purchase rates (products, purchase orders, receipts and claims hide them
    without `financials.view`);
  - the claims, company bills, company ledger, statement and payments pages are for owner and
    accountant only.
- Rule 9: `Batch` has batch number, manufacturing and expiry dates; tax fields exist and are off;
  `SalesOrder.source` is OFFICE, WHATSAPP or BOOKER_APP.

**Tests added**

- `journals.int.test.ts` (9 tests) runs a realistic week through every posting path:
  - receipts and a cancelled receipt;
  - orders and a cancelled order;
  - dispatch;
  - day-end with returns and damage;
  - office and delivery payments, a bounced cheque and a reversed payment;
  - a company payment, and a damage claim deducted on the next company bill;
  - damaged stock sent back.

  It then checks against hand-worked totals that:
  - stock on hand = received − dispatched + returned per product, damage sits in its own bucket,
    and reserved counts only open orders;
  - the inventory screen and the stock card (running balances and opening from a date) agree with
    the journal;
  - every customer entry has a company and no entry is zero;
  - customer pending = opening + revised bills − payments that still stand;
  - each bill's ledger postings = the bill after day-end = the sum of its company sections;
  - allocations never exceed a bill slice, and the bill-by-bill debt adds up to the ledger balance;
  - statements (all companies and per company) and company receivables add up to the same totals;
  - company payable = opening + bills − payments − claims, on the ledger and its screen, with the
    claim deducted on the next bill.

- `actions.test.ts`: the concurrent-write message, business errors, and that unexpected errors are
  rethrown.
- `tenant.test.ts` and `tenant.int.test.ts`: append-only checks in the data layer and in the
  database.

**Tests:** 223 in total, all passing; the suite was also run three times in a row to check that
serializable transactions don't make it flaky.

### Phase 1 completion checklist

SPEC §16, Phase 1: "tenant and user setup, roles, master data with Excel import, purchase receipts
and company bills, inventory, sales orders, A5 bill printing, day-end entry of deliveries, returns,
damage and payments, customer and company ledgers, audit log."

| Item                                           | Status          | Where                                                                                                                                                                                            |
| ---------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tenant and user setup                          | Done            | `pnpm tenant:create` for a new tenant and owner (Task 10); Settings → Users (invite, role, deactivate, reset password)                                                                           |
| Roles: owner, accountant, staff, super admin   | Done            | `src/server/auth/permissions.ts`, checked on the server                                                                                                                                          |
| Master data                                    | Done            | Warehouses, areas, bikes, staff, companies (opening balance, booker, terms), products (rates with history, discount slabs, minimum level), customers (opening balance per company, credit limit) |
| Excel import                                   | Done            | Products and customers, with preview (Task 4)                                                                                                                                                    |
| Purchase orders, receipts, company bills       | Done            | Purchases; due dates, claims deducted on the next bill                                                                                                                                           |
| Company payments and ledger                    | Done            | Oldest bills first or manual; bill-wise status; overdue; Excel                                                                                                                                   |
| Inventory                                      | Done            | Stock per product (Task 10), stock card, damaged stock sent back                                                                                                                                 |
| Stock adjustments (request / approve)          | Phase 2         | `StockAdjustment` table exists; the seed has one pending                                                                                                                                         |
| Sales orders                                   | Done            | Keyboard-first entry, credit limit with owner approval, stock reservation                                                                                                                        |
| A5 bill printing                               | Done            | A5 default; A4, half A4, A6, custom; 2 per A4; logo; split by company; bulk print                                                                                                                |
| Dispatch                                       | Done (simple)   | Trips per bike and driver, loading sheet; load suggestions are Phase 2                                                                                                                           |
| Day-end: deliveries, returns, damage, payments | Done            | Bills revised automatically, claims, payments split by company                                                                                                                                   |
| Customer payments, cheques                     | Done            | Office payments, cleared or bounced cheques, reversal, flag                                                                                                                                      |
| Customer ledger (all companies, per company)   | Done            | Statement with print, PDF and Excel                                                                                                                                                              |
| Company ledger and company × all customers     | Done            | Company ledger, statement, customer balances                                                                                                                                                     |
| Audit log                                      | Done            | Written on every change; viewer added in Task 10                                                                                                                                                 |
| Seed demo tenant                               | Done            | 2 warehouses, 3 companies, 20 products, 30 customers, 4 bikes, plus a trip and orders                                                                                                            |
| Before go-live: one real week matches paper    | **Owner to do** | SPEC §16 "done when"                                                                                                                                                                             |

### Open items, by phase

**Not Phase 1 (planned later):**

- Phase 2:
  - delivery planning with load suggestions and drag-and-drop stop ordering (stops follow area
    route order and each customer's visiting order today);
  - driver cash hand-in with short or excess against the driver;
  - expenses and payroll (placeholder page);
  - stock adjustment approval screens;
  - cheque register by due date;
  - one-click rescheduling of undelivered orders.
- Phase 3: dashboard (placeholder page), reports (placeholder page), suggested order quantities,
  profit and loss, ageing.
- Phase 4: WhatsApp notifications.
- Phase 5:
  - self sign-up, setup wizard, subscriptions, super admin panel;
  - per-tenant time zone (Pakistan time is the default today);
  - database row-level security. Isolation today is the tenant data layer plus composite
    foreign keys that refuse cross-tenant references.

**Worth doing before real use:**

- ~~Correcting a saved day-end~~: done ("Undo day-end", see the section above).
- **Login lockout** after repeated wrong passwords, and 2-step verification for owners
  (SPEC §13), are not built.
- **Refunds** of a customer advance are not built.
- **Auto-save of draft forms** (SPEC §13 weak internet) is not built. Retries are safe
  (`requestId`), but a closed tab loses a half-typed order.
- **Daily backups** belong to the hosting setup (Neon or Supabase point-in-time restore); a
  "tenant exports all data" button is not built.
- **CI:** there is no GitHub Actions workflow yet. lint, typecheck, test and build run only
  locally.

**Owner questions still open** (SPEC §17): driver cash short policy, ageing buckets, suggested
order rule, the slab discount after returns, target tenants and price.

## Task 9: Customer ledgers and payments — done

**Built**

- **Receive payment** (`/payments/new`, owner and accountant):
  - pick the customer (type name, shop, phone or area); the screen shows what they owe in total
    and per company, a flag warning (bounced cheque), and every unpaid debt: opening balance per
    company and each bill's company slices;
  - cash, cheque (number, bank, date) or online transfer (reference), date and note;
  - **Oldest debt first** (default): the screen previews exactly how the amount will be applied,
    using the same code as the server (`src/lib/payments.ts`);
  - **Split by company** (manual override): an amount per company, which must add up to the
    payment; within each company it pays the opening balance, then that company's bills oldest
    first;
  - "Post and receive next" for a pile of payments; retries never post twice (`requestId`).
- **Allocation rule** (SPEC §8), shared with day-end payments:
  1. Debt the bills don't explain (opening balances) is the oldest, so it is paid first, split by
     company in proportion.
  2. Then posted bills, oldest first. Paying part of a bill with several companies splits it in
     proportion to each company's unpaid amount on that bill.
  3. Anything left is an advance with the companies of the customer's latest bill (or the order's
     companies at day-end). When the customer has never had a bill, the screen asks for a split by
     company.
  4. An earlier advance counts as paying the oldest bill slices first, so it is never applied twice.
- **Payments list** (`/payments`): search (number, customer, shop, cheque number, reference),
  method, cheque status, received at office or at delivery, posted or reversed, date range, and
  the total. "Cheques waiting to clear" is one click.
- **Payment page** (`/payments/[id]`): amount credited per company, bills it was applied to, the
  order it was collected on.
  - **Cheque cleared:** marks the cheque cleared.
  - **Cheque bounced** (with a reason): reverses the payment with `CHEQUE_BOUNCE` ledger entries,
    so the customer owes it again and the bills are unpaid again. The customer is **flagged** with
    the reason, and the flag shows on the customers list, the order screen and the payment screen.
  - **Reverse payment** (with a reason): for a payment entered by mistake. Not allowed once a
    cheque has cleared.
  - "Remove flag" on the customer page (owner and accountant), audited.
- **Ledger views**, all with a date range, print / PDF and Excel:
  - **Customer, all companies** and **customer × company:** the statement from Task 7
    (`/customers/[id]/statement`), now with "Download Excel" and "Receive payment";
  - **Company, all customers** (`/companies/[id]/receivables`, "Customer balances" on the company
    ledger): each customer's opening, bills, received and what they owe for that company, with
    totals. Each name opens that customer's statement for the company.
- Every post, reversal, cheque status change and flag change is audited.

**Changed:** day-end payments now use the same oldest-debt-first rule (before, they were split by
each company's balance). The day-end test was updated.

**Tests:** 207 in total.

- Unit (`payments.test.ts`, 7): effective debt with opening balance and with an earlier advance;
  oldest first across opening balance, full and part bills; split of a part bill by company; advance;
  manual company split; split must add up.
- Integration (`payments.int.test.ts`, 7):
  - office cash across opening balance and a two-company bill, to the paisa, until everything is
    paid;
  - manual company split, with an advance that shows as negative owed;
  - advance needs a company when nothing was ever billed; idempotency; staff refused;
  - bounced cheque reverses, restores the debt and the bill, flags the customer, cannot bounce
    twice; flag removed (staff refused);
  - cleared cheque cannot bounce or be reversed; cash reversal; list filters;
  - customer statement (all and one company) and company receivables (with an opening date) agree
    with the ledger; staff refused.
- Browser run of the production build as the accountant:
  - cash payment with the preview matching what was posted;
  - a cheque (the form won't send without its number), then bounced; the customer is flagged;
  - statement and customer balances downloaded as Excel, customer balances printed as an A4 PDF;
  - staff get "No access" on payments.

### Design choices that are not obvious

1. **Opening balances are paid first.** They are older than any bill, and they have no bill to
   allocate to, so the payment credits the company's ledger without an allocation row.
2. **The manual override is per company, not per bill.** What matters to the ledgers is how much
   each company gets. Within a company, bills are still paid oldest first.
3. **A bounced cheque is a reversal, not a new negative payment.** The mirror entries point back to
   the original (`reversalOfId`) and use the `CHEQUE_BOUNCE` type, so the statement says why the
   balance went up.

**Open / next**

- Cheques are tracked by status only. A cheque register by due date and reminders come with
  Phase 2 cheque tracking.
- Refunds of an advance to a customer are not built.

## Task 8: Simple dispatch and day-end reconciliation — done

**Built**

- **Delivery trips** (`/delivery`): one bike's run on a date, with a driver.
  - **Plan a trip** (`/delivery/new`): pick the date, the bike and the driver. The bike's usual
    driver is filled in, and only orders from the bike's warehouse are listed.
  - Tick that date's booked orders, grouped by area. The load updates while you tick, against the
    bike's capacity, and turns red when over it.
  - The ticked orders become **Planned**. Until dispatch, orders can be added or removed (back to
    Booked) and the trip can be cancelled.
  - Moving a planned order to another delivery date takes it off its trip.
  - The trip list has status and date filters, and shows load, orders, bill total and how many
    orders have their day-end entered.
- **Loading sheet** (`/delivery/[id]/loading-sheet`, A4):
  - product totals by company, with a tick box to mark each loaded;
  - stops in visiting order (by area route order, then customer) with address, phone, order,
    dozens and bill amount.
  - "Print bills" opens all the trip's bills in one print run (the Task 7 bulk print page).
- **Dispatch** (one transaction):
  - refuses if the warehouse is short of any product (naming each, with what is needed and on
    hand), or if an order still waits for owner credit approval;
  - takes stock out oldest batch first;
  - posts each bill to the customer ledger, one `SALES_BILL` entry per company slice;
  - freezes "previous pending" (overall and per company, in the new `Bill.previousByCompany`);
  - marks the orders **Dispatched**;
  - the trip is claimed first, so a double click never dispatches twice.
- **Day-end entry** (`/delivery/[id]/day-end/[orderId]`, one order at a time from its signed bill):
  - per product: returned and damaged dozens (halves allowed). "Customer refused all" fills every
    line as returned;
  - cash, online (with reference) and cheque (number, bank, date) collected;
  - the screen shows the bill after returns and damage, previous pending, total due, collected and
    still pending while you type;
  - keyboard-first: Enter goes to the next box, Ctrl+Enter saves;
  - saving opens the trip's next order still to enter, and returns to the trip after the last one.
- **What saving an order's day-end does** (one transaction, audited):
  - returned stock goes back to saleable stock (to the batch it left from);
  - damaged stock moves to the damaged bucket, and a **company claim** is created at purchase cost
    (SPEC §17), crediting the company ledger, with the claim linked to the order;
  - the **bill is revised automatically**: lines are re-priced on what the customer kept, a new
    `BillRevision` is saved, and the reduction is credited per company (`BILL_REVISION`);
  - **payments** are posted as customer payments (collected via delivery, with a cheque record for
    cheques), split by company with the oldest-debt-first rule (Task 9 changed this from a split
    by each company's balance). When nothing is owed (an advance), it is split over this order's
    companies;
  - the order becomes **Delivered**, **Partly delivered** or **Returned**, and the trip becomes
    **Day-end done** once every order is entered;
  - a retried save (same `requestId`) does nothing, and a second entry for the same order is refused.
- The order page shows its trip, a link to day-end, and delivered quantities once entered.
- Seed: the delivered demo order now sits on a finished trip with a revised bill. Tomorrow's 13
  booked orders are ready to plan.

**Tests:** 193 in total.

- Unit (`delivery.test.ts`): day-end quantity checks, re-pricing on what was kept, order status,
  payment split to the paisa, oldest-batch stock out, load per product.
- Integration (`delivery.int.test.ts`, 7 tests):
  - planning, adding, removing and cancelling; the same order on two trips; other date or
    warehouse refused; trip idempotency;
  - dispatch stock, ledger per company and frozen previous pending (bill view);
  - short stock and credit approval block dispatch;
  - day-end with returns, damage claim, bill revision, cash split by company and the running
    balance;
  - refused order with a cheque as an advance; trip closes; retries and double entry;
  - quantity validation.
- Browser run of the production build as staff:
  - planned 9 orders on a bike (over capacity shown), loading sheet as an A4 PDF;
  - removed an order and added it back, then dispatched;
  - day-end by keyboard with returns, damage and cash;
  - a refused order with a cheque, where the missing cheque number is caught and typed values kept;
  - the remaining orders saved in a row, and the trip closed;
  - the revised bill checked.

### Design choices that are not obvious

1. **Re-pricing keeps the booked rate and per-dozen discount.** If returns take a line below a
   discount slab, the customer keeps the slab's discount on what they kept. This is simpler to
   explain on the bill. If the company withdraws the slab in that case, this needs the owner's
   answer (open question below).
2. **Damage is not charged to the customer.** It is our delivery loss, claimed from the company at
   purchase cost, so the bill drops by the damaged quantity just like a return.
3. **Payments pay the oldest debt, not this bill.** Customers usually pay the previous bill when
   the next order arrives (SPEC §8). Since Task 9 this follows the shared oldest-debt-first rule
   (see Task 9).
4. **Over capacity is a warning, not a block.** Bikes are sometimes loaded heavier, and Phase 2
   brings load suggestions.

**Open / next**

- **Driver cash hand-in** (expected vs handed in, short or excess against the driver) is Phase 2.
  The trip page already totals cash, cheque and online collected.
- **Correcting a saved day-end:** done later ("Undo day-end").
- **Rescheduling undelivered orders** in one click is not built; book the order again (Repeat last
  order).
- **Question for the owner:** when returns take a line below a discount slab, should the slab
  discount be removed?

## Task 7: Bill printing — done

**Built**

- **Settings → Business & printing** (`/settings/printing`, owner only):
  - business name, address and phone for the letterhead;
  - logo upload: PNG, JPEG or WebP up to 200 KB. The type is checked from the file's bytes, not
    its name, and the logo is stored as a data URL on the tenant. It can be replaced or removed.
  - bill paper: **A5 (default)**, A4, half A4, A6 or a custom size in mm;
  - margin (0–30 mm), font size (7–16 pt) and **"2 bills per A4"**;
  - every change is audited. The database also checks the ranges (CHECK constraints).
- **Letterhead:** logo, name, address and phone when set; the business name alone otherwise.
- **Customer bill** (`/orders/[id]/bill`), full or split by company:
  - laid out on the tenant's paper;
  - on screen it is shown at the real paper size, so the preview matches the print;
  - with 2 per A4, two half-A4 bills share a sheet with a dashed cut line, and split pages pair up
    the same way;
  - sizes are in `em`, so the font-size setting scales the whole bill;
  - black and white only.
- **Print bills for selected orders:**
  - the orders list has a tick box per order (and "select all on this page");
  - "Print selected bills" and "Print selected, split by company" open `/orders/print` in a new
    tab with every bill in one print run (up to 200);
  - orders without a bill are skipped and counted.
- **Customer statement** (`/customers/[id]/statement`, from the balance on the customers list):
  - all companies or one company, for a date range (default: 1st of last month to today);
  - opening balance, every entry with its company and a running balance, and the closing balance;
  - "balance by company" when showing all companies.
- **Company statement** (`/companies/[id]/statement`, "Printable statement" on the company
  ledger):
  - same layout, showing what we owe;
  - statements always print on A4 with the tenant's margin (at least 8 mm) and font size.
- Print CSS lives in `src/lib/print.ts` (pure and unit-tested): `@page` size and margin, and page
  breaks between bills. The app's sidebar, toolbars and filters are hidden when printing.

**Tests:** 179 in total.

- Unit: paper sizes, layouts, sheet grouping and page CSS for each mode; settings validation;
  logo type sniffing.
- Integration (`printing.int.test.ts`, 10 tests):
  - default profile;
  - saving settings, with the audit row, custom-size rules and range errors;
  - owner-only access;
  - logo accepted, wrong type, too large and removal;
  - statement running balance, company filter and opening carried forward;
  - statement hidden from staff and other tenants;
  - bulk bills order, de-duplication, skipped ids, tenant isolation and the 200 limit.
- Browser run of the production build:
  - select all / select two and bulk print (2 A5 pages in the PDF);
  - the settings form error keeps typed values; save with 2 per A4;
  - logo upload, and a rejected fake image;
  - split bill on one A4 sheet with the logo;
  - customer statement with the company filter, and the company statement as an A4 PDF;
  - staff get "No access" on statements and settings.

### Design choices that are not obvious

1. **Print CSS, no PDF library.** The browser's print dialog prints and saves as PDF, which keeps
   pages light (CLAUDE.md UX rules). Paper size comes from the `@page` rule the page writes from
   the tenant settings, so most browsers pick the right paper automatically.
2. **2 per A4 overrides the paper size.** With it on, the page is A4 with no page margin, and each
   half gets the margin as padding, so the cut line sits exactly at 148.5 mm. A bill too long for
   half a page is clipped. Use a single-bill size for very long orders.
3. **Logo as a data URL in the database.** There is no file storage yet, and a 200 KB cap keeps
   rows small. SVG is refused because it can carry scripts.
4. **Statements read the journals directly.** The customer statement sums `LedgerEntry` rows (with
   `companyId`, CLAUDE.md rule 3), and the company statement reuses the company ledger service, so
   printed figures always match the ledger screens.

**Open / next**

- Bills that are not dispatched still show "previous pending" live (see Task 6). They are frozen
  at dispatch in Task 8.
- "Print all bills of a trip" was added to the trip page in Task 8.
- Excel export of the customer statement comes with the reports in a later task. The company
  ledger already exports.

## Task 6: Sales orders and bills — done

**Built**

- **Keyboard-first order entry** (`/orders/new`):
  - type the customer (name, shop, phone or area) and press Enter;
  - type a product code or name, Enter, type dozens (3.5 = 3½ dozen), Enter; you're back in the
    product search for the next line;
  - **Ctrl+Enter** books the order. "Book and enter next" opens a blank order straight away, and
    "Repeat last order" copies the customer's previous order.
  - Plain Enter never submits by accident.
- **Customer panel:**
  - pending now (total and per company), other open orders, this order (per company), "after this
    order" and the credit limit;
  - flagged customers (bounced cheque) are marked.
- **Lines:**
  - products from any company in the customer's warehouse (from their area; customers without an
    area choose a warehouse);
  - **available stock** (on hand − reserved) beside each line, with a "Short" badge when booking
    more;
  - sale rate from the product with the **company discount applied automatically**, including the
    quantity slab the line reaches;
  - amounts update while typing. The browser and the server use the same pricing code
    (`src/lib/pricing.ts`, `src/lib/sales.ts`, now on plain `decimal.js`), and the server prices
    again when saving.
- **Credit limit:** the check is pending + other open orders + this order.
  - Staff can still book past the limit; the order is marked **"Needs owner approval"** and the
    owner approves it on the order page.
  - The owner booking past the limit must tick "Allow past the credit limit".
  - Overrides are stored (`creditOverrideById/At`) and audited.
- **Statuses:** Booked → Planned → Dispatched → Delivered / Partly delivered / Returned (or
  Cancelled). The state machine is in `src/lib/sales.ts`; Planned and Dispatched are set by
  delivery (Task 8). Booked and planned orders **reserve stock** and can be edited or cancelled;
  after dispatch only day-end entry changes them.
- **Bills:**
  - one bill per order (several companies allowed), created at booking;
  - every version is kept as a **bill revision** (booked, each edit, later each delivery
    correction), and the order page lists them;
  - the bill page (`/orders/[id]/bill`) prints as A5, **full or split by company** (one page per
    company), showing **previous pending, this bill and total due**; in the split view each figure
    is that company's slice of the customer ledger.
- **Orders list:** search (number, customer, shop, phone), status (including "open"), area,
  "needs owner approval", delivery date range, and a count and amount total.
- **Idempotency:** new orders carry a client `requestId`, so a retried "Book order" returns the
  order already booked. Every create, edit, cancel and approval is audited, with old and new lines.

**Tests:** 159 in total.

- Unit: line pricing with slabs, bill totals per company, credit check, status machine.
- Integration (`sales.int.test.ts`, 12 tests):
  - pricing and company snapshot, and nothing posted at booking;
  - reservation (book / edit / cancel);
  - shortages;
  - warehouse rules;
  - idempotency;
  - staff-versus-owner credit rules and approval;
  - edits adding revisions, and no edits after dispatch;
  - bill view totals overall and per company;
  - the entry-screen context.
- Browser run of the production build covering:
  - a keyboard-only order;
  - the credit warning for staff and for the owner, and approval;
  - an edit with a revision and "repeat last order";
  - full and split bills;
  - cancel.

### Design choices that are not obvious

1. **The bill posts to the customer ledger at dispatch, not at booking.** Booking creates the bill
   (number, printable, revision 1), but nothing goes into the stock or money journals until goods
   leave (Task 8 sets `Bill.postedAt`, posts `SALES_BILL` per company and the dispatch stock
   movements). So edits and cancellations before dispatch need no reversals. Until posting, the
   bill shows "Draft until dispatch" and its "previous pending" is the live balance; at dispatch it
   is frozen (overall in `Bill.previousBalance`, per company in the revision's `companyTotals`).
2. **The credit check counts open orders.** Booked/planned bills that are not yet posted count
   towards the limit, so two orders in a row can't each slip under it.
3. **Booking beyond available stock is allowed, with a warning.** Stock often arrives the next
   morning before dispatch. Dispatch (Task 8) will refuse to send more than is on hand.
4. **Edits replace the order lines but never the bill history.** The lines table is current state;
   `BillRevision` (append-only) keeps every version, and the audit log keeps old and new lines.
5. **Previous pending per company.** The split bill uses the customer × company ledger slice, so
   each company's page shows what the customer owes for that company only (CLAUDE.md rule 3).

**Open / next**

- Paper sizes, margins, 2 bills per A4 and the logo were done in Task 7.
- Dispatch and the Planned status were done in Task 8.
- Two orders for the same customer booked at the same moment could each pass the credit check.
  This is rare at one office; dispatch can re-check later.

## Task 5: Purchasing and company ledger — done

**Built** (all under **Purchases**, with tabs; services in `src/server/services/purchasing/`)

- **Purchase orders:**
  - create by typing quantities (dozens) against the company's product list;
  - edit or cancel while nothing has been received; close a partly received order once the rest
    won't come;
  - the order page shows ordered vs received per product (+2 dz over, −2 dz short): the variance
    report from SPEC §4;
  - status is Open → Partly received → Received (or Closed / Cancelled).
- **Goods receipts:**
  - from a purchase order (remaining quantities pre-filled) or without one; received quantities
    can be less or more than ordered;
  - posting, in one transaction: saves the receipt, adds a **batch** and a `GOODS_RECEIPT` **stock
    movement** per line, creates the **company bill** at the purchase rate with **due date =
    received date + payment terms** (owner/accountant may type another), **deducts pending
    damage claims**, **credits the company ledger**, and updates the purchase order's status;
  - a mistaken receipt can be **cancelled by reversal** (owner only, with a reason): mirror stock
    movements, a reversing ledger entry, bill marked cancelled, claims back to pending. It is
    refused once any of that stock was used or anything was paid on the bill.
- **Company bills:**
  - paid / partial / unpaid / overdue with "due N days ago" (derived, never stored);
  - list filters for open, overdue, paid, company and date range, with outstanding and overdue
    totals;
  - the bill page shows lines, claims deducted, payments and a due-date change (audited).
- **Company payments:**
  - cash, cheque (number, bank, date) or online (reference); full, partial or more than owed
    (the rest is kept as an advance);
  - applied to the **oldest due bills first** by default, or split by hand ("Choose bills", with
    a "Fill oldest first" helper);
  - a payment can be **reversed** with a reason (mistake or bounced cheque), which makes its bills
    unpaid again.
- **Damage claims:**
  - a credit against the company at purchase cost (owner's answer), debited to the ledger when
    logged, and **deducted on the company's next bill**;
  - pending claims can be cancelled (by reversal).
- **Company ledger** (`/companies/[id]/ledger`, linked from the Payable column on Companies):
  - every bill, payment, claim, opening balance and reversal with a running "we owe" balance;
  - date range (default: 1st of last month to today) with the opening balance brought forward;
  - summary (we owe now, open bills, overdue, claims waiting) and bill-wise status;
  - **Print / PDF** (print layout) and **Download Excel** (.xlsx).
- **Permissions:**
  - staff can create purchase orders and receive goods, but never see rates, amounts or bills
    (purchase cost), and their rates/due dates are ignored;
  - bills, payments, claims and ledgers are for owner and accountant;
  - cancelling a receipt needs the new owner-only `documents.reverse` permission.
- **Every post and reversal is audited; every create takes a `requestId`** (idempotent).

**Tests:** 142 in total.

- Unit (`calc.test.ts`): oldest-first allocation, manual allocation checks, bill status and
  days overdue, claim deduction, purchase order status, running balance.
- Integration (`purchasing.int.test.ts`, 22 tests):
  - receipts: stock, batches, bills and due dates;
  - staff can't set rates or due dates;
  - claims deducted on the next bill;
  - payments: auto/manual/advance, reversal;
  - receipt cancellation and its guards;
  - document numbering, idempotency, cross-tenant attempts;
  - the ledger, plus an invariant check: ledger balance = open bills − pending claims − advances.
- Browser run of the production build covering:
  - owner PO → staff receipt with over/under delivery;
  - claim deducted on the next bill;
  - manual payment split;
  - ledger and Excel download;
  - payment reversal and receipt cancellation;
  - the staff view.

### Design choices that are not obvious

1. **The opening balance is a bill.** A company's opening balance is a `CompanyBill` of kind
   `OPENING_BALANCE`, kept equal to the opening balance, due on the date it was entered. Without
   it, payments "oldest first" skipped the oldest debt (found in browser testing: the ledger
   showed 185,000 more owed than the open bills).
   - The opening balance can't be lowered below what was already paid against it.
   - A migration created these bills for existing data.
   - Customer opening balances (Task 9) should get the same treatment.
2. **The ledger is credited with the bill's gross amount, not the net.** Claims are already debited
   when logged, so the deduction on the bill is only for matching. Ledger balance = open bills −
   pending claims − unallocated payments (tested).
3. **Claims are applied whole, oldest first, never more than the bill.** A claim bigger than the bill
   waits for the next one. Claims do not move stock here; damaged stock movements come with
   day-end reconciliation (Task 8).
4. **Receipt posting and payments run in serializable transactions.** Two at once can't deduct
   the same claim or over-pay the same bill; Postgres aborts one, and a retry is harmless thanks
   to `requestId`.
5. **Document numbers** come from `DocumentSequence` via an upsert-increment inside the posting
   transaction (row-locked until commit).
6. **Staff and rates.** Staff purchase orders and receipts are priced at the PO line rate or
   the product's purchase rate. The rate inputs are not even sent to their browser.
7. **Reversals.** Reversal ledger entries are type `REVERSAL` with `reversalOfId` (unique, so
   nothing is reversed twice). Bill and payment rows keep their history with status `REVERSED`.

**Open / next**

- Damaged stock returned to the company is logged as a claim type, but the stock movement
  (−damaged stock) comes with Task 8 / inventory.
- Cheque clearing for issued cheques (pending → cleared) is Phase 2 cheque tracking; cheques are
  recorded now.
- A company-wide "ordered vs received" report across purchase orders (SPEC §4 reports) can join
  the Reports section in Phase 3; per order it's on the order page now.
- The daily owner report listing overdue bills comes with the dashboard (Phase 3); the overdue
  filter and "due N days ago" already exist.

## Task 4: Master data screens — done

**Built**

- **List, create and edit screens** for:
  - Customers, Companies and Products (in the sidebar);
  - Warehouses, Areas / routes, Delivery bikes and Staff (under Settings).
- **Lists:** search, filters (status plus per-list filters such as company, area, type, warehouse,
  role) and pagination (50 per page). Filters are a plain GET form, so they work without
  JavaScript and stay in the URL.
- **Forms:** one shared, keyboard-first form (`src/components/master/record-form.tsx`). The first
  field gets focus and Enter saves. New records also get "Save and add another". Validation
  errors show under each field and keep what was typed.
- **Companies:** warehouse, contact, order booker name and phone, payment terms in days, and an
  opening balance.
- **Products:**
  - purchase and sale rate per dozen, minimum stock in dozens;
  - company discount (Rs per dozen, percent, or none) plus up to 10 quantity slabs;
  - every change to rates, discount or slabs appends a `ProductPriceHistory` row with its
    effective date, shown on the product page. Name or stock changes don't.
- **Customers:** type, area and visiting order, credit limit (blank = no limit), and an opening
  balance per company. The list shows each customer's current balance.
- **Bikes:** capacity in dozens, warehouse, and a driver chosen from active staff with the Driver
  role.
- **Deactivate instead of delete.** Every record can be deactivated or reactivated. Delete is
  offered, but the database refuses it once the record is referenced (ledger entries, price
  history, orders, …), and the user is told to deactivate instead. Products always have price
  history, so they show no Delete button. Deactivated records drop out of pick lists, but an edit
  form keeps the record's current choice selectable.
- **Excel/CSV import** for products and customers (`/products/import`, `/customers/import`):
  - **Upload:** .xlsx (first sheet) or .csv, up to 2 MB and 2,000 rows. There's a downloadable
    template; the customer template has one "Opening: <company>" column per company.
  - **Check file:** shows every row as New / Update / Error with readable messages. Nothing is
    saved at this step. "Download error report" exports the bad rows as a CSV.
  - **Import:** the server re-reads and re-validates the file, then saves the valid rows in one
    transaction. Error rows are skipped.
  - **Products:** an existing code updates that product (new rates go into price history).
  - **Customers:** create only; a name + phone that already exists is reported as a duplicate.
- **Permissions:**
  - Everyone can view Customers, Companies and Products, which order entry needs.
  - Creating, editing, deactivating and importing need `masterData.manage` (owner), and rate
    changes also need `rates.manage`.
  - Staff never see purchase rates (the service removes them) or company payables.
- **Audit:** every create, update, deactivate, delete and import row writes an audit entry with old
  and new values (changed fields only).
- **Idempotency:** master tables gained `requestId` (unique per tenant). A retried Save returns the
  record already created; import rows use `<importId>:<row>`.

**Tests:** 108 in total.

- Unit tests: validation (money, half dozens, slabs, defaults), CSV and .xlsx reading
  (including restoring leading zeros on phone numbers), import row validation, formatting.
- Integration tests:
  - idempotent creates and duplicate messages;
  - price history only on rate changes;
  - purchase rates hidden from staff, and owner-only editing;
  - opening balances posting only the difference;
  - delete-versus-deactivate rules;
  - drivers on bikes;
  - cross-tenant attempts;
  - import preview and commit.
- Browser run of the production build covering:
  - forms: duplicate name, a validation error that keeps typed values, three "Save and add
    another" customers in a row;
  - records: product slabs and price history, customer opening balance, deactivate and delete;
  - customer import with an error report;
  - the staff view.

### Design choices that are not obvious

1. **Opening balances post the difference.** Changing a customer's or company's opening balance
   adds an `OPENING_BALANCE` ledger entry for the difference (e.g. 5,000 → 4,000 posts a 1,000
   credit), so the ledger stays append-only and every change is visible. A customer's opening
   balance can be negative (an advance).
2. **Slabs use the base discount's unit:** Rs per dozen, or percent if the base is percent. A zero
   discount with no slabs is stored as "no discount".
3. **Delete is decided by the database.** Delete attempts the deletion and turns a
   foreign-key/append-only refusal into "deactivate instead". This stays correct as later tasks
   add more tables that reference master data, with no "is it used?" lists to maintain.
4. **Changing a company's warehouse, or a product's company, is blocked once there are purchases,
   stock or orders.** Moving them would mix stock between warehouses.
5. **Request ids for new records are created in the browser on the first Save** and reused on
   retries. After "Save and add another" the page redirects with the new record's id, which gives
   the next blank form a fresh id.
6. **Customer import area names must be unique.** An area name used in two warehouses is reported
   as unknown rather than guessed.
7. **Master-data lists have no date-range filter.** CLAUDE.md asks for one on every list, but it
   isn't meaningful for master records; it will be on transaction lists and reports.

**Also fixed**

- Session reads now call `connection()`. Auth.js re-encrypts the session cookie with random bytes,
  which Next.js flagged during prerendering; the server log is now clean.
- The sidebar's active-page highlight now loads with the session. Dynamic routes like
  `/customers/[id]` can't read the URL at build time.
- ESLint allows `_`-prefixed unused names (used to drop fields from objects).

**Open / next**

- Visiting order is a number on each customer; a drag-to-reorder route screen can come with
  delivery planning (Phase 2).
- Slabs can't be imported yet; they're added on the product page.
- `UnitConversion` (cartons/pieces) has no screen yet; only the half dozen / dozen defaults exist.

## Task 3: Auth, tenants and roles — done

**Built**

- **Login** with Auth.js v5 (credentials, JWT sessions): `src/auth.ts`, login page `/login`, sign out
  in the sidebar.
  - The token holds only the user id and a session version. Every request re-reads the user from
    the database (`src/server/auth/session.ts`), so role changes, deactivation, password resets
    and a suspended tenant take effect immediately.
  - Sessions end after 8 hours without activity.
  - Wrong-password responses take the same time whether or not the email exists.
- **Tenant-scoped data layer** (`src/server/db/tenant.ts`).
  - `createTenantDb(tenantId)` adds `tenantId` to every Prisma operation: filters, unique lookups,
    creates, upserts and updates. It refuses another tenant's id and blocks raw SQL, including
    inside transactions.
  - App code gets it through `requireTenantContext(permission?)`, which takes the tenant from the
    session.
  - A unit test fails if a model with `tenantId` is added to the schema without being registered.
- **Permissions** (`src/server/auth/permissions.ts`): a role → permission table plus `can` and
  `assertCan`, checked in services and server actions.
  - Staff never get `financials.view` (profit, margin, purchase cost), `ledgers.view` or
    `rates.manage`.
  - Owner only: users, settings, stock-adjustment approval, credit-limit override, audit log.
  - The sidebar hides items the role can't use, and pages check again on the server
    (`RequirePermission`).
- **Users page** (`/settings/users`, owner only): add a user, change role, deactivate or reactivate,
  reset password.
  - There's no email yet, so adding a user creates a one-time temporary password (shown once, with
    "Copy for WhatsApp"). The user must choose their own password at first sign-in
    (`/account/password`).
  - Owners can't change their own role or deactivate themselves. The last active owner can't be
    removed; these checks run in serializable transactions so two owners can't race.
- **Audit log helper** (`src/server/audit.ts`): `writeAudit(tx, user, {...})` runs inside the same
  transaction as the change. It strips secrets (password hashes, tokens) and turns Decimals and
  dates into strings. User changes and sign-ins are audited.
  **Rule from now on: every mutation calls `writeAudit` in its transaction.**
- **Server-action helpers.** `runAction()` (`src/server/actions.ts`) turns validation, permission and
  business-rule errors into form messages and re-shows what the user typed (never passwords).
  Shared Zod schemas live in `src/lib/validation/*`.
- **Super admin** signs in to a placeholder `/admin` (the panel comes in Phase 5) and cannot open
  tenant pages.
- **Schema:** `User.mustChangePassword`, `User.sessionVersion`, and `Staff.userId` is now a
  tenant-checked composite foreign key (two migrations).

**Tests:** 72 in total.

- Unit tests: permissions, scoping rules, audit sanitising, password policy, temporary passwords,
  form helpers.
- Integration tests run against a real Postgres test database (`TEST_DATABASE_URL`):
  - `src/server/db/tenant.int.test.ts` proves tenant A can never read or change tenant B's data,
    for every kind of operation: findMany, findFirst, findUnique by id and compound key, count,
    aggregate, groupBy, includes, update, updateMany, delete, deleteMany, upsert, create and
    nested create, raw SQL and transactions. It also shows that the database refuses cross-tenant
    references.
  - `src/server/services/users.int.test.ts` covers invites, roles, deactivation, resets, the
    last-owner rule, cross-tenant user management and login.
- Browser check of the production build (Playwright, run by hand):
  - login, wrong password, invite, first-login password change;
  - staff menus and "No access" pages;
  - deactivation ending an open session immediately;
  - sign out, and the super admin redirect;
  - on a shared PC, the next user never sees the previous user's cached pages.

### Design choices that are not obvious

1. **Services pass `tenantId` in create data.** Prisma's generated types still require it, and
   making them optional would take fragile type-level tricks. The data layer checks that it equals
   the session's tenant and refuses anything else. So write
   `tx.customer.create({ data: { tenantId: ctx.user.tenantId, ... } })`. Nested creates inherit it
   automatically.
2. **Next.js 16 Cache Components is on.** A page that reads the session must sit inside a
   `<Suspense>` boundary. The `(app)` layout already wraps every page in one, after a session
   check, so pages can call `requireTenantContext()` directly. The sidebar is part of the static
   shell and loads instantly.
3. **Sign-in and sign-out do a full page load** (`window.location.assign`) instead of a client-side
   navigation. This throws away Next's client cache, so a cached page or redirect from one user
   can never show to the next user on a shared office PC (found and fixed during browser testing).
4. **After a password change the user signs in again.** Changing a password bumps
   `sessionVersion`, which ends every session, including the current one. Re-issuing a session
   inside the same action proved unreliable with Auth.js: its session read re-wrote the old cookie
   after the new one. One extra sign-in is simple and predictable.
5. **Pages use a "No access" message, not `forbidden()`**, because Next's `forbidden()` is still
   experimental.
6. **Email is globally unique** because login is by email alone. Adding a user with an email that
   is used in another tenant fails with "already in use". That reveals the email exists somewhere,
   which is acceptable for now.

**Open / next**

- Brute-force protection (rate limiting or lockout after failed sign-ins) is not built yet. Worth
  adding before the app is exposed publicly.
- Optional 2-step verification for owners (SPEC §13) is not built.
- Per-tenant configurable roles (SPEC §2) use a fixed role table for now.
- There are no Playwright tests in the repo yet. The browser checks above were run by hand; turn
  them into Playwright tests with the order-entry flow.
- CI is not set up (the workflow is ready to add once you say so). It should provide a
  `TEST_DATABASE_URL` Postgres service so the integration tests run.
- Postgres row-level security as a second layer is still open.

## Task 2 follow-up: discount slabs — done

- Owner's answers recorded in SPEC §17: discounts are a fixed PKR amount per dozen with quantity
  slabs per product; damage claims are refunded at purchase cost only (already the default).
- New migration `product_discount_tiers`: `ProductDiscountTier` table (with a CHECK constraint)
  and a `discountTiers` snapshot column on `ProductPriceHistory`.
- `resolveDiscount()` in `src/server/services/pricing.ts` picks the slab for a line, with tests.
- Seed now uses per-dozen discounts, has slabs on 5 products, and books a wholesale order
  (30 dz and 25 dz lines) that reaches them.

## Task 2: Database schema — done

**Built**

- Full Phase 1 Prisma schema (`prisma/schema.prisma`, 31 tables) and migration
  `20261024015028_phase1_schema`: platform (Tenant, User, AuditLog, DocumentSequence), master data,
  purchasing, inventory, sales, payments and the ledger.
- Hand-written SQL at the end of that migration for rules Prisma cannot express: CHECK
  constraints, append-only triggers and one partial unique index (details below). Prisma does not
  track these, and a test migration confirmed it will not try to drop them later.
- `src/server/services/pricing.ts`: line amounts (gross, discount, tax, net) with exact decimal
  rounding, plus unit tests. The seed uses it now and order entry (Task 6) will reuse it.
- `src/server/auth/password.ts`: scrypt password hashing from Node's built-in `crypto` (no new
  dependency), with tests. The seed uses it for demo logins; Auth.js (Task 3) will verify with it.
- Realistic seed (`pnpm db:seed`): 2 warehouses, 3 companies, 20 products with price history,
  5 areas, 30 customers, 5 staff, 4 bikes, opening balances, one received purchase order per
  company (batches, stock and company bill), one company payment, one delivered order with bill,
  revision, cash payment split by company and a damage claim, 12 booked orders for tomorrow, and a
  pending stock adjustment. Demo logins (password `Demo@12345`): `owner@demo.test`,
  `accountant@demo.test`, `staff@demo.test`, `admin@platform.test` (super admin).
- Scripts: `db:migrate` now also regenerates the client (Prisma 7 no longer does this
  automatically); new `db:reset` drops the database, re-applies migrations and seeds.

**Verified:** `pnpm lint`, `pnpm typecheck`, `pnpm test` (14 tests), `pnpm build`, and
`prisma migrate deploy` + `pnpm db:seed` on a fresh database. I also ran these checks directly in
SQL:

- UPDATE, DELETE and TRUNCATE on the journals are rejected.
- A customer ledger entry without `companyId` is rejected, and so is an entry with both debit and
  credit.
- A row that points at another tenant's product is rejected.
- A zero-quantity stock movement is rejected.
- A bill's total equals its ledger debits.

### Design choices that are not obvious

1. **Cross-tenant safety in the database.** Every business table has `@@unique([tenantId, id])`, and
   every reference between business tables is a composite foreign key on `(tenantId, xId)`. The
   database itself therefore refuses a row whose product, customer, etc. belongs to another
   tenant, even if application code has a bug. This is a step towards SPEC §12's "enforced at the
   database level"; Postgres row-level security can be added on top later. One side effect: Prisma
   nested `connect` writes don't work on these relations, so services write scalar ids
   (`productId: …`), which is what the tenant data layer will do anyway. The `[tenantId, id]` unique
   index also serves as the `tenantId` index for each table.
2. **Append-only journals are enforced by triggers.** `StockMovement`, `LedgerEntry`, `AuditLog`,
   `ProductPriceHistory` and `BillRevision` reject UPDATE, DELETE and TRUNCATE. Corrections are new
   rows; `reversalOfId` (unique) links a reversal to the original, so nothing can be reversed twice.
   Because of this, the seed only runs on an empty demo tenant; `pnpm db:reset` starts over.
3. **Ledger sign convention.** Balance = `SUM(debit − credit)` per party.
   - Customer: a bill is a debit and a payment is a credit, so a positive balance means they owe us.
   - Company: a company bill is a credit, and payments and claims are debits, so a negative balance
     means we owe them.
   - Staff: advances and cash shorts will be debits; salary will be a credit.
     CHECK constraints make every entry one-sided and non-negative, and require the right party
     columns. A CUSTOMER entry must carry both `customerId` and `companyId` (CLAUDE.md rule 3), so
     "customer × company" and "company × all customers" are plain filtered sums.
4. **Opening balances are ledger entries, not columns.** Company and customer (per company)
   opening balances are `OPENING_BALANCE` ledger rows, so every balance comes from the journal.
   The master-data screens (Task 4) create these rows.
5. **Units and rates.** Quantities are integers in the product's `baseUnit` (`HALF_DOZEN`). Rates
   are per `priceUnit` (`DOZEN`). `UnitConversion` says how many base units a unit holds:
   - `productId = null` rows are the tenant's defaults (DOZEN = 2 HALF_DOZEN).
   - A product row overrides the default, which is how cartons and pieces will be added later.
   - A partial unique index keeps the tenant defaults unique.
     Rates are stored per dozen rather than per half dozen to avoid sub-paisa rates.
     `Bike.capacity` and `Product.minStockLevel` are also in base units.
6. **Company discount: fixed PKR per dozen, with quantity slabs.** (Confirmed by the owner; see
   SPEC §17.)
   - The product's base discount is `discountType` + `discountValue`. The first tenant uses
     `AMOUNT_PER_UNIT` (PKR per dozen); `PERCENT` is kept for other tenants.
   - `ProductDiscountTier` rows add slabs, e.g. "from 25 dozen: Rs 15 per dozen".
   - The highest slab a line reaches replaces the base discount for the whole line. Slabs are counted
     per product line, not across a company's products in the order.
   - `ProductPriceHistory.discountTiers` snapshots the slabs with every rate change, so slab changes
     keep their history too.
   - Order lines snapshot the discount that actually applied, plus the computed amounts.
   - Pricing rounds each component to paisa (half up), so line totals always add up exactly to bill
     totals.
7. **Stock buckets instead of a separate damaged-stock table.** `StockMovement.bucket` is `SALEABLE`
   or `DAMAGED`. Delivery damage is `+DAMAGED`, because the saleable stock already left at dispatch.
   A return to the company is `−DAMAGED`. Batch quantity is not stored: it is the sum of movements
   with that `batchId`. Reserved stock is not a movement; it is derived from lines of BOOKED or
   PLANNED orders (available = on hand − reserved).
8. **Status is derived, not stored, where it would duplicate the journals.** A company bill's paid,
   partial, unpaid or overdue status comes from `netAmount`, its allocations and `dueDate`. Bills,
   payments and company bills only store `POSTED | REVERSED`.
9. **Company claims post to the ledger when logged.** The debit hits the company ledger
   immediately. `appliedToBillId` and `CompanyBill.claimDeduction` record which bill deducted the
   claim, for printing and payment matching. Claims are valued at purchase cost only (confirmed by
   the owner; SPEC §17).
10. **Bills.** There is one `Bill` per sales order, and its totals reflect the current revision.
    - Each revision is an immutable `BillRevision` holding JSON snapshots of the printed lines and
      the per-company totals, so old printouts can be reproduced exactly.
    - `previousBalance` is snapshotted on the bill for printing.
    - `SalesOrderLine.companyId` is copied from the product so splitting a bill by company needs
      no join and stays correct even if a product moves to another company.
11. **One `Cheque` table for both directions** (`RECEIVED` from customers, `ISSUED` to companies),
    linked one-to-one from `CustomerPayment` or `CompanyPayment`. `CompanyPaymentAllocation` was
    added (not in the task list) because company payments can settle several bills.
12. **Document numbers** (`number`) are unique per tenant and come from `DocumentSequence`. Services
    should increment it with `UPDATE … RETURNING` inside the posting transaction so concurrent
    posts never collide.
13. **Idempotency.** Every create/post document (purchase order, goods receipt, company payment,
    claim, stock adjustment, sales order, customer payment) has `requestId` with a unique
    `(tenantId, requestId)` index. A retried request hits the unique index instead of creating a
    duplicate.
14. **Who did it.** `createdById`-style columns are plain user ids without foreign keys, to avoid
    a dozen back-relations on `User`. `AuditLog` (with a real FK) is the authoritative record of
    who changed what. `User.tenantId` is null only for SUPER_ADMIN, and email is globally unique
    for login.
15. **Dates.** Business dates (order, bill, due, ledger entry) are `@db.Date` in tenant-local
    (PKT) terms. Event times are timestamps.
16. **Future-proofing kept but unused:** `Batch.batchNo / mfgDate / expiryDate`,
    `Product.taxRate`, line and bill `taxAmount`, `Tenant.taxEnabled / expiryTrackingEnabled`, and
    `SalesOrder.source`.

**Open / next**

- When a sales order gets its bill (at booking or at dispatch) is a Task 6 decision. The seed
  only bills the delivered order.
- The seeded delivery damage creates a claim but does not revise the bill; the full day-end flow
  is Task 8.
- Phase 2 entities (delivery plans/trips, expenses, payroll, notifications) and staff-ledger entry
  types are not in this schema yet; they will be added by later migrations.
- Postgres row-level security is not set up yet; consider it with or after the tenant data layer
  (Task 3).

## Task 1: Project setup — done

**Built**

- Next.js 16 (App Router) + TypeScript strict, pnpm 10, Tailwind CSS 4.
- shadcn/ui configured by hand (`components.json`, theme tokens in `src/app/globals.css`, `cn`
  helper in `src/lib/utils.ts`, `Button` component), because the shadcn registry was unreachable
  from the build environment. The CLI works for adding more components on a normal network.
- Prisma 7 with PostgreSQL through the `@prisma/adapter-pg` driver adapter. Config lives in
  `prisma.config.ts`; the client is generated to `src/generated/prisma` (git-ignored, regenerated
  on `pnpm install`). The raw client in `src/server/db/client.ts` is marked `server-only`.
- Bootstrap schema with only a `Tenant` table and an `init` migration, plus a seed script that
  upserts a demo tenant. The full Phase 1 schema comes in Task 2.
- Zod installed (used from Task 2 onward).
- Vitest with `@/` path aliases; first unit tests cover half-dozen quantity conversion
  (`src/lib/units.ts`).
- ESLint (Next.js core-web-vitals + TypeScript) with `eslint-config-prettier`; Prettier with the
  Tailwind class-sorting plugin. Spec documents and `CLAUDE.md` are excluded from Prettier.
- Scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `format`, `db:migrate`,
  `db:deploy`, `db:seed`, `db:generate`, `db:studio`.
- App shell: left sidebar (Dashboard, Orders, Delivery, Purchases, Inventory, Customers,
  Companies, Payments, Expenses, Reports, Settings) with active-link highlighting; `/` redirects
  to `/dashboard`; each section has an empty placeholder page. Pages are server components; only
  the nav list is a small client component (for the active link). The sidebar is hidden when
  printing.
- README with local setup steps, and `.env.example`.

**Verified:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm db:migrate` and
`pnpm db:seed` pass against a local PostgreSQL 16.

**Open / next**

- Task 2: full Prisma schema and realistic seed (2 warehouses, 3 companies, 20 products,
  30 customers, 4 bikes).
- Task 3: Auth.js login, `src/server/db/tenant.ts` tenant-scoped data layer, permissions, audit
  log helper. Pages are not protected until then.
- Playwright is not installed yet; add it with the first key flow (login / order entry).
- No CI workflow yet; consider a GitHub Action running lint, typecheck and test.

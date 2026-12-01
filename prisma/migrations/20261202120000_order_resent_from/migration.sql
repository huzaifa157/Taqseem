-- Returned goods sent again: the new order remembers the order they came back on.
-- AlterTable
ALTER TABLE "SalesOrder" ADD COLUMN     "resentFromId" TEXT;

-- CreateIndex
CREATE INDEX "SalesOrder_tenantId_resentFromId_idx" ON "SalesOrder"("tenantId", "resentFromId");

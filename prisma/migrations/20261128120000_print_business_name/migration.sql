-- Bills and reports: with a logo, print the business name beside it only when ticked.
-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "printBusinessName" BOOLEAN NOT NULL DEFAULT false;

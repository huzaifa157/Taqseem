-- Counter exchange: damaged goods for other goods, with no money either way.
-- AlterTable
ALTER TABLE "DamageReturn" ADD COLUMN     "noCharge" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "TuitionPosting" (
  "invoiceId" TEXT PRIMARY KEY,
  "contractId" TEXT NOT NULL,
  "packageId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "purchaseIds" TEXT[] NOT NULL,
  "minutes" INTEGER NOT NULL CHECK ("minutes" > 0),
  "basis" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TuitionPosting_has_purchase" CHECK (cardinality("purchaseIds") > 0)
);
CREATE UNIQUE INDEX "TuitionPosting_contractId_key" ON "TuitionPosting"("contractId");
CREATE INDEX "TuitionPosting_packageId_idx" ON "TuitionPosting"("packageId");

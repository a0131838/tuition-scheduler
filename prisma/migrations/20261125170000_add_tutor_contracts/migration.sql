CREATE TABLE "TutorContract" (
  "id" TEXT PRIMARY KEY,
  "teacherId" TEXT NOT NULL,
  "tutorUserId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "revision" INTEGER NOT NULL DEFAULT 0,
  "draft" JSONB NOT NULL,
  "snapshot" JSONB,
  "snapshotHash" TEXT,
  "signerUserId" TEXT,
  "tutorSignedAt" TIMESTAMP(3),
  "tutorSignedName" TEXT,
  "companySignedAt" TIMESTAMP(3),
  "companySignedName" TEXT,
  "effectiveDate" TEXT,
  "expiryDate" TEXT,
  "finalPdf" BYTEA,
  "pdfHash" TEXT,
  "events" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TutorContract_status_check" CHECK ("status" IN ('DRAFT','SENT','TUTOR_SIGNED','COMPLETE','RETURNED','VOID'))
);
CREATE INDEX "TutorContract_tutorUserId_status_idx" ON "TutorContract" ("tutorUserId","status");
CREATE INDEX "TutorContract_teacherId_createdAt_idx" ON "TutorContract" ("teacherId","createdAt");
CREATE INDEX "TutorContract_status_updatedAt_idx" ON "TutorContract" ("status","updatedAt");
CREATE UNIQUE INDEX "TutorContract_one_open_per_teacher" ON "TutorContract" ("teacherId") WHERE "status" IN ('DRAFT','SENT','TUTOR_SIGNED');

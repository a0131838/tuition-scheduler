-- NULL preserves historical cancellation and payroll rules.
ALTER TABLE "Attendance"
  ADD COLUMN "cancellationStudentMinutes" INTEGER,
  ADD COLUMN "cancellationTutorMinutes" INTEGER,
  ADD CONSTRAINT "Attendance_cancellation_minutes_check" CHECK (
    ("cancellationStudentMinutes" IS NULL AND "cancellationTutorMinutes" IS NULL)
    OR ("cancellationStudentMinutes" IS NOT NULL AND "cancellationTutorMinutes" IS NOT NULL
      AND "status" = 'EXCUSED' AND "cancellationTutorMinutes" >= 0
      AND "cancellationStudentMinutes" >= 0 AND "deductedMinutes" = "cancellationStudentMinutes"
      AND "deductedCount" = 0 AND "excusedCharge" = ("deductedMinutes" > 0)
      AND "waiveDeduction" = NOT "excusedCharge"
      AND ("deductedMinutes" = 0 OR ("packageId" IS NOT NULL AND "cancellationRequestedBy" IS NOT DISTINCT FROM 'PARENT')))
  );

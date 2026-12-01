CREATE TABLE IF NOT EXISTS "Attendance" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "workDate" TEXT NOT NULL,
  "checkInAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checkInLatitude" DOUBLE PRECISION NOT NULL CHECK ("checkInLatitude" BETWEEN -90 AND 90),
  "checkInLongitude" DOUBLE PRECISION NOT NULL CHECK ("checkInLongitude" BETWEEN -180 AND 180),
  "checkInAccuracy" DOUBLE PRECISION NOT NULL CHECK ("checkInAccuracy" BETWEEN 0 AND 100000),
  "checkOutAt" TIMESTAMP(3),
  "checkOutLatitude" DOUBLE PRECISION CHECK ("checkOutLatitude" BETWEEN -90 AND 90),
  "checkOutLongitude" DOUBLE PRECISION CHECK ("checkOutLongitude" BETWEEN -180 AND 180),
  "checkOutAccuracy" DOUBLE PRECISION CHECK ("checkOutAccuracy" BETWEEN 0 AND 100000),
  CONSTRAINT "Attendance_checkout_complete" CHECK (
    ("checkOutAt" IS NULL AND "checkOutLatitude" IS NULL AND "checkOutLongitude" IS NULL AND "checkOutAccuracy" IS NULL)
    OR ("checkOutAt" IS NOT NULL AND "checkOutLatitude" IS NOT NULL AND "checkOutLongitude" IS NOT NULL AND "checkOutAccuracy" IS NOT NULL AND "checkOutAt" >= "checkInAt")
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS "Attendance_userId_workDate_key" ON "Attendance"("userId", "workDate");
CREATE INDEX IF NOT EXISTS "Attendance_workDate_userId_idx" ON "Attendance"("workDate", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "Attendance_one_open_per_user" ON "Attendance"("userId") WHERE "checkOutAt" IS NULL;
000
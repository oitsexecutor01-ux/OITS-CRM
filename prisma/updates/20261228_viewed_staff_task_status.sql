BEGIN;

ALTER TABLE "StaffTask" DROP CONSTRAINT IF EXISTS "StaffTask_status_check";
ALTER TABLE "TaskUpdate" DROP CONSTRAINT IF EXISTS "TaskUpdate_fromStatus_check";
ALTER TABLE "TaskUpdate" DROP CONSTRAINT IF EXISTS "TaskUpdate_status_check";

UPDATE "StaffTask" SET "status" = 'VIEWED' WHERE "status" = 'TODO';
UPDATE "TaskUpdate" SET "fromStatus" = 'VIEWED' WHERE "fromStatus" = 'TODO';
UPDATE "TaskUpdate" SET "status" = 'VIEWED' WHERE "status" = 'TODO';

ALTER TABLE "StaffTask" ALTER COLUMN "status" SET DEFAULT 'VIEWED';
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_status_check" CHECK ("status" IN ('VIEWED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'));
ALTER TABLE "TaskUpdate" ADD CONSTRAINT "TaskUpdate_fromStatus_check" CHECK ("fromStatus" IN ('VIEWED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'));
ALTER TABLE "TaskUpdate" ADD CONSTRAINT "TaskUpdate_status_check" CHECK ("status" IN ('VIEWED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'));

COMMIT;

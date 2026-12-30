import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("Viewed task status migration converts existing tasks and update history", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE "StaffTask" (
        "id" TEXT PRIMARY KEY,
        "status" TEXT NOT NULL DEFAULT 'TODO' CHECK ("status" IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'))
      );
      CREATE TABLE "TaskUpdate" (
        "id" TEXT PRIMARY KEY,
        "fromStatus" TEXT NOT NULL CHECK ("fromStatus" IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED')),
        "status" TEXT NOT NULL CHECK ("status" IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'))
      );
      INSERT INTO "StaffTask" VALUES ('existing', 'TODO');
      INSERT INTO "TaskUpdate" VALUES ('history', 'TODO', 'TODO');
    `);
    const sql = await readFile("prisma/updates/20261228_viewed_staff_task_status.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql);

    assert.deepEqual((await db.query('SELECT "status" FROM "StaffTask" WHERE "id" = \'existing\'')).rows, [{ status: "VIEWED" }]);
    assert.deepEqual((await db.query('SELECT "fromStatus", "status" FROM "TaskUpdate" WHERE "id" = \'history\'')).rows, [{ fromStatus: "VIEWED", status: "VIEWED" }]);
    await db.exec(`INSERT INTO "StaffTask" ("id") VALUES ('new');`);
    assert.deepEqual((await db.query('SELECT "status" FROM "StaffTask" WHERE "id" = \'new\'')).rows, [{ status: "VIEWED" }]);
    await assert.rejects(db.exec(`INSERT INTO "StaffTask" ("id", "status") VALUES ('removed', 'TODO');`));
  } finally {
    await db.close();
  }
});

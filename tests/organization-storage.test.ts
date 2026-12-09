import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("real PostgreSQL migration preserves legacy rows, isolates references and atomically enforces quota", async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile("tests/fixtures/pre-organization-schema.sql", "utf8"));
    await db.exec(`INSERT INTO "User" (id,name,email,"passwordHash",role,"updatedAt") VALUES ('owner','Existing Owner','owner@example.invalid','existing-hash','FOUNDER_ADMIN',NOW());
      INSERT INTO "Company" (id,name,"normalizedName","assignedStaffId","updatedAt") VALUES ('legacy-client','Client A','client a','owner',NOW());`);
    const before = (await db.query(`SELECT id,name,email,"passwordHash",role FROM "User"`)).rows;
    const migration = await readFile("prisma/updates/20261209_organizations.sql", "utf8");
    await db.exec(migration); await db.exec(migration);
    assert.deepEqual((await db.query(`SELECT id,name,email,"passwordHash",role FROM "User"`)).rows, before);
    assert.equal((await db.query<{ organizationId: string }>(`SELECT "organizationId" FROM "Company" WHERE id='legacy-client'`)).rows[0].organizationId, "legacy-sivan-films");
    await db.exec(`INSERT INTO "Organization" (id,name) VALUES ('b','Company B');
      INSERT INTO "User" (id,name,email,"passwordHash","organizationId","updatedAt") VALUES ('staff-b','B','b@example.invalid','hash','b',NOW());
      INSERT INTO "Company" (id,name,"normalizedName","organizationId","updatedAt") VALUES ('b-client','Client A','client a','b',NOW());`);
    await assert.rejects(db.exec(`INSERT INTO "Company" (id,name,"normalizedName","organizationId","assignedStaffId","updatedAt") VALUES ('bad','Bad','bad','b','owner',NOW())`), /CRM_CROSS_COMPANY_REFERENCE/);
    await assert.rejects(db.exec(`UPDATE "Company" SET "organizationId"='b' WHERE id='legacy-client'`), /CRM_TENANT_IMMUTABLE/);
    const usage = async () => (await db.query<{ storageUsedBytes: number }>(`SELECT "storageUsedBytes"::int FROM "Organization" WHERE id='b'`)).rows[0].storageUsedBytes;
    const charged = await usage(); assert(charged > 0);
    await db.exec(`UPDATE "Organization" SET "storageLimitBytes"="storageUsedBytes"+500 WHERE id='b'`);
    // One row fits; the second exceeds quota. The entire bulk statement rolls back.
    await assert.rejects(db.exec(`INSERT INTO "ChatMessage" (id,channel,"senderName",body,"organizationId") VALUES ('m1','department:Sales','B','small','b'),('m2','department:Sales','B',repeat('x',1000),'b')`), /CRM_STORAGE_LIMIT/);
    assert.equal(await usage(), charged);
    assert.equal((await db.query(`SELECT * FROM "ChatMessage" WHERE "organizationId"='b'`)).rows.length, 0);
    await db.exec(`DELETE FROM "Company" WHERE id='b-client'`);
    assert((await usage()) < charged);
    await db.exec(`INSERT INTO "ChatMessage" (id,channel,"senderName",body,"organizationId") VALUES ('m3','department:Sales','B','small','b')`);
    const afterInsert = await usage();
    await db.exec(`UPDATE "Organization" SET "storageLimitBytes"="storageUsedBytes" WHERE id='b'`);
    await assert.rejects(db.exec(`UPDATE "ChatMessage" SET body=repeat('x',2000) WHERE id='m3'`), /CRM_STORAGE_LIMIT/);
    assert.equal(await usage(), afterInsert);
    await db.exec(`UPDATE "ChatMessage" SET body='x' WHERE id='m3'`);
    assert((await usage()) < afterInsert);
    const legacyUsage = (await db.query<{ storageUsedBytes: number }>(`SELECT "storageUsedBytes"::int FROM "Organization" WHERE id='legacy-sivan-films'`)).rows[0].storageUsedBytes;
    assert(legacyUsage > 0);
  } finally { await db.close(); }
});

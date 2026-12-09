import assert from "node:assert/strict";
import { test } from "node:test";
import { scopeTenantQuery } from "../src/lib/tenant-query";
import { currentTenantContext, withOrganization } from "../src/lib/tenant-context";
import { storageSummary, workspaceSignupSchema } from "../src/lib/workspace";
import { requestPermission } from "../src/lib/request-permission";

test("all read/update/delete operations add an unoverrideable company boundary", () => {
  for (const op of ["findUnique", "findFirst", "findMany", "count", "aggregate", "groupBy", "update", "updateMany", "delete", "deleteMany", "upsert"]) {
    const result = scopeTenantQuery("Company", op, { where: { id: "other", organizationId: "other", OR: [{}] } }, "mine");
    assert.equal((result.where as { organizationId: string }).organizationId, "mine");
  }
  assert.deepEqual(scopeTenantQuery("Organization", "findMany", { where: { id: "other" } }, "mine").where, { id: "mine" });
  assert.throws(() => scopeTenantQuery("Organization", "update", {}, "mine"));
});
test("nested creates, bulk writes, connect and upsert stay within the company", () => {
  const query = scopeTenantQuery("DailyLog", "create", { data: { title: "Work", history: { create: [{ actorId: "staff", snapshot: {} }] } } }, "mine");
  const data = query.data as { organizationId: string; history: { create: { organizationId: string }[] } };
  assert.equal(data.organizationId, "mine"); assert.equal(data.history.create[0].organizationId, "mine");
  const bulk = scopeTenantQuery("ChatMessage", "createMany", { data: [{ body: "one" }, { body: "two" }] }, "mine");
  assert.deepEqual((bulk.data as { organizationId: string }[]).map(d => d.organizationId), ["mine", "mine"]);
  const contact = scopeTenantQuery("Contact", "create", { data: { company: { connect: { id: "company" } } } }, "mine");
  assert.deepEqual((contact.data as { company: { connect: object } }).company.connect, { id: "company", organizationId: "mine" });
  assert.throws(() => scopeTenantQuery("User", "create", { data: { organizationId: "other" } }, "mine"), /CROSS_COMPANY/);
  const upsert = scopeTenantQuery("ChatRead", "upsert", { where: { userId_channel: { userId: "staff", channel: "department:Sales" } }, create: { userId: "staff" }, update: { readAt: "now" } }, "mine");
  assert.equal((upsert.create as { organizationId: string }).organizationId, "mine");
});
test("catalogues and concurrent async work cannot cross company contexts", async () => {
  assert.deepEqual(scopeTenantQuery("ServiceCatalog", "findUnique", { where: { id: "main" } }, "new").where, { id: "catalog:new", organizationId: "new" });
  assert.equal((scopeTenantQuery("ServiceCatalog", "findUnique", { where: { id: "main" } }, "legacy-sivan-films").where as { id: string }).id, "main");
  const results = await Promise.all(["a", "b"].map(id => withOrganization(id, async () => { await Promise.resolve(); return currentTenantContext()?.organizationId; })));
  assert.deepEqual(results, ["a", "b"]); assert.equal(currentTenantContext(), undefined);
});
test("signup validation, storage warning boundaries and per-module permissions", () => {
  assert.equal(workspaceSignupSchema.parse({ name: "Owner", email: "OWNER@example.com", password: "password123", companyName: "Company B" }).email, "owner@example.com");
  assert.equal(workspaceSignupSchema.safeParse({ name: "O", password: "123", companyName: "B" }).success, false);
  assert.equal(storageSummary(BigInt(79_999_999),BigInt(100_000_000)).warning, null);
  assert.equal(storageSummary(BigInt(80_000_000),BigInt(100_000_000)).warning, "WARNING");
  assert.equal(storageSummary(BigInt(95_000_000),BigInt(100_000_000)).warning, "CRITICAL");
  assert.equal(storageSummary(BigInt(100_000_000),BigInt(100_000_000)).warning, "FULL");
  assert.equal(requestPermission("/api/tasks/id", "PATCH"), "tasks:write");
  assert.equal(requestPermission("/api/chat/messages", "GET"), "chat:read");
});

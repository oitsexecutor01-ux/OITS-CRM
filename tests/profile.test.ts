import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { OrgRole, UserRole } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { GET, PATCH } from "../src/app/api/profile/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("every organization and legacy role can read and update only its own profile", async (t) => {
  const originalFind = prisma.user.findUnique;
  const originalUpdate = prisma.user.update;
  const originalFindMany = prisma.user.findMany;
  t.after(() => {
    prisma.user.findUnique = originalFind;
    prisma.user.update = originalUpdate;
    prisma.user.findMany = originalFindMany;
  });
  Reflect.set(prisma.user, "findMany", async () => []);

  const cases = [
    ...Object.values(OrgRole).map(orgRole => ({ orgRole, role: UserRole.SALES_STAFF })),
    ...Object.values(UserRole).map(role => ({ orgRole: null, role })),
  ];

  for (const [index, roles] of cases.entries()) {
    const account = {
      id: `profile-${index}`, name: "Original Name", email: `user-${index}@example.invalid`,
      ...roles, department: null, division: null, reportsToId: null,
      reportsTo: null, isActive: true, createdAt: new Date("2026-01-01T00:00:00Z"),
    };
    const token = await signSessionToken({ sub: account.id, name: account.name, email: account.email, role: account.role });
    const call = (handler: () => Promise<Response>, authenticated = true) =>
      workAsyncStorage.run({ route: "/api/profile" }, () => workUnitAsyncStorage.run({
        type: "request", phase: "render", cookies: {
          get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined,
        },
      }, handler));

    let updateCount = 0;
    Reflect.set(prisma.user, "findUnique", async (args: { where: { id: string }; select: Record<string, unknown> }) => {
      assert.equal(args.where.id, account.id);
      assert.equal("passwordHash" in args.select, false, "Never select a password for the profile");
      return account;
    });
    Reflect.set(prisma.user, "update", async (args: { where: Record<string, unknown>; data: Record<string, unknown>; select: Record<string, unknown> }) => {
      assert.deepEqual(args.where, { id: account.id, isActive: true, archivedAt: null });
      assert.deepEqual(args.data, { name: "Updated Name" });
      assert.equal("passwordHash" in args.select, false);
      updateCount++;
      return { ...account, name: args.data.name };
    });

    assert.equal((await call(GET, false)).status, 401);
    const read = await call(GET);
    assert.equal(read.status, 200);
    assert.match(read.headers.get("cache-control") ?? "", /no-store/);
    const readBody = await read.json();
    assert.equal(readBody.profile.id, account.id);
    assert.equal(readBody.profile.orgRole, account.orgRole);
    assert.equal("passwordHash" in readBody.profile, false);

    const patch = (body: unknown, authenticated = true) => call(() => PATCH(new Request("http://localhost/api/profile", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    })), authenticated);
    assert.equal((await patch({ name: "Updated Name" }, false)).status, 401);
    for (const body of [
      { name: " " }, { name: "a".repeat(101) },
      { name: "Updated Name", id: "another-user" },
      { name: "Updated Name", role: "FOUNDER_ADMIN" },
      { name: "Updated Name", orgRole: "FOUNDER" },
      { name: "Updated Name", reportsToId: "another-manager" },
      { name: "Updated Name", email: "new@example.invalid" },
      { name: "Updated Name", isActive: false },
    ]) {
      assert.equal((await patch(body)).status, 400);
    }
    assert.equal(updateCount, 0, "Invalid profile changes must never reach the database");
    const saved = await patch({ name: "  Updated Name  " });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).profile.name, "Updated Name");
    assert.equal(updateCount, 1);
  }
});

test("profile team includes direct and nested reports while excluding peers, managers and other branches", async (t) => {
  const originalFind = prisma.user.findUnique;
  const originalFindMany = prisma.user.findMany;
  t.after(() => {
    prisma.user.findUnique = originalFind;
    prisma.user.findMany = originalFindMany;
  });
  const node = (id: string, orgRole: OrgRole | null, reportsToId: string | null, isActive = true, archivedAt: Date | null = null) => ({
    id, name: id, email: `${id}@example.invalid`, role: UserRole.SALES_STAFF, orgRole, reportsToId, isActive, archivedAt,
  });
  const nodes = [
    node("founder", "FOUNDER", null), node("director", "DIRECTOR", null),
    node("manager", "MANAGER", "founder"), node("other-manager", "MANAGER", "director"),
    node("exec-1", "EXECUTIVE", "manager"), node("exec-2", "EXECUTIVE", "manager"),
    node("ae-1", "ASSISTANT_EXECUTIVE", "exec-1"), node("ae-2", "ASSISTANT_EXECUTIVE", "exec-2"),
    node("junior", "TEAM_MEMBER", "ae-1"), node("inactive", "TEAM_MEMBER", "exec-1", false),
    node("archived", "ASSISTANT_EXECUTIVE", "exec-1", false, new Date()),
    node("under-archived", "TEAM_MEMBER", "archived"),
    node("other-member", "EXECUTIVE", "other-manager"),
    node("legacy-manager", null, null), node("legacy-staff", null, "legacy-manager"),
  ];
  const cases: [string, string[]][] = [
    ["founder", ["manager", "exec-1", "exec-2", "ae-1", "ae-2", "junior", "inactive", "under-archived"]],
    ["director", ["other-manager", "other-member"]],
    ["manager", ["exec-1", "exec-2", "ae-1", "ae-2", "junior", "inactive", "under-archived"]],
    ["exec-1", ["ae-1", "junior", "inactive", "under-archived"]],
    ["exec-2", ["ae-2"]], ["ae-1", ["junior"]], ["junior", []],
    ["legacy-manager", ["legacy-staff"]], ["legacy-staff", []],
  ];
  for (const [viewerId, expected] of cases) {
    const viewer = nodes.find(account => account.id === viewerId)!;
    Reflect.set(prisma.user, "findUnique", async (args: { where: { id: string } }) => {
      assert.equal(args.where.id, viewerId);
      return viewer;
    });
    Reflect.set(prisma.user, "findMany", async (args: { where?: { id: { in: string[] }; archivedAt: null }; select: Record<string, unknown> }) => {
      assert.equal("passwordHash" in args.select, false);
      if (!args.where) {
        assert.equal("email" in args.select, false, "The hierarchy lookup must not fetch other teams' personal details");
        return nodes;
      }
      assert.equal(args.where.archivedAt, null);
      const visible = nodes.filter(account => args.where!.id.in.includes(account.id) && !account.archivedAt);
      assert.deepEqual(visible.map(account => account.id).sort(), [...expected].sort());
      return visible;
    });
    const token = await signSessionToken({ sub: viewerId, name: viewer.name, email: viewer.email, role: viewer.role });
    const response = await workAsyncStorage.run({ route: "/api/profile" }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, GET));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.teamMembers.map((member: { id: string }) => member.id).sort(), [...expected].sort());
  }
});

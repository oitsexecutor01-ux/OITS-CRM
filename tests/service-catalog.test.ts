import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { canManageServiceCatalog, catalogCategoriesSchema, DEFAULT_SERVICE_CATEGORIES, selectedServices, serviceChoice, toggleService } from "../src/lib/service-catalog";
import { createClientSchema, enquirySchema, convertLeadSchema, updateClientSchema } from "../src/lib/validators";

test("screenshot categories seed all 46 options; distinct categories keep duplicate service names separate", () => {
  assert(catalogCategoriesSchema.safeParse(DEFAULT_SERVICE_CATEGORIES).success);
  assert.deepEqual(DEFAULT_SERVICE_CATEGORIES.map(category => category.name), ["Film", "Metaverse", "Event", "Celebrity Management", "Animation", "Media Planning"]);
  assert.equal(DEFAULT_SERVICE_CATEGORIES.flatMap(category => category.services).length, 46);
  const metaverse = DEFAULT_SERVICE_CATEGORIES[1], media = DEFAULT_SERVICE_CATEGORIES[5];
  const one = serviceChoice(metaverse, metaverse.services.find(item => item.name === "3D Billboard")!);
  const two = serviceChoice(media, media.services.find(item => item.name === "3D Billboard")!);
  let selection = toggleService("Legacy Service", one, true); selection = toggleService(selection, two, true);
  assert.deepEqual(selectedServices(selection), ["Legacy Service", one, two]);
  assert.equal(selectedServices(toggleService(selection, one, true)).length, 3);
  assert.deepEqual(selectedServices(toggleService(selection, one, false)), ["Legacy Service", two]);
});

test("multi-service snapshots survive Data/Client and Enquiry validation without the old 120/160 character cap", () => {
  const service = DEFAULT_SERVICE_CATEGORIES.flatMap(category => category.services.map(item => serviceChoice(category, item))).join("\n");
  assert(service.length > 160);
  const profile = createClientSchema.parse({ service, mode: "NEW_COMPANY", companyName: "ABC" });
  assert.equal(profile.service, service);
  const enquiry = enquirySchema.parse({ title: "Campaign", service: profile.service, requirement: "Project requirements", companyId: "company" });
  assert.equal(convertLeadSchema.parse({ title: "Campaign", service: enquiry.service, requirement: "Project requirements" }).service, service);
  assert.equal(updateClientSchema.parse({ service }).service, service);
  assert.equal(createClientSchema.safeParse({ service: "" }).success, false);
  assert.equal(catalogCategoriesSchema.safeParse([...DEFAULT_SERVICE_CATEGORIES, { ...DEFAULT_SERVICE_CATEGORIES[0], id: "new" }]).success, false);
  const duplicate = structuredClone(DEFAULT_SERVICE_CATEGORIES); duplicate[0].services.push({ id: "other", name: "corporate film", active: true });
  assert.equal(catalogCategoriesSchema.safeParse(duplicate).success, false);
});

test("catalogue reads are authenticated, writes are limited to the five management roles, and stale writes cannot overwrite changes", async t => {
  const { prisma } = await import("../src/lib/prisma");
  const { GET, PUT } = await import("../src/app/api/service-catalog/route");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const actor: { id: string; name: string; email: string; role: "SALES_STAFF" | "FOUNDER_ADMIN"; orgRole: OrgRole | null; isActive: boolean } = { id: "actor", name: "Actor", email: "test@example.invalid", role: "SALES_STAFF", orgRole: "EXECUTIVE", isActive: true };
  let catalog = { id: "main", version: 1, categories: structuredClone(DEFAULT_SERVICE_CATEGORIES) };
  let writes = 0;
  const stub = (target: object, key: string, replacement: unknown) => { const old = Reflect.get(target, key); Reflect.set(target, key, replacement); t.after(() => { Reflect.set(target, key, old); }); };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.serviceCatalog, "findUnique", async () => catalog);
  stub(prisma.serviceCatalog, "findUniqueOrThrow", async () => catalog);
  stub(prisma.serviceCatalog, "updateMany", async ({ where, data }: { where: { version: number }; data: { categories: typeof catalog.categories } }) => {
    if (where.version !== catalog.version) return { count: 0 };
    catalog = { ...catalog, categories: data.categories, version: catalog.version + 1 }; writes++; return { count: 1 };
  });
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
  const token = await signSessionToken({ sub: actor.id, name: actor.name, email: actor.email, role: actor.role });
  const call = (body?: object, authenticated = true): Promise<Response> => workAsyncStorage.run({ route: "/api/service-catalog" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => body ? PUT(new Request("http://localhost/api/service-catalog", { method: "PUT", body: JSON.stringify(body) })) : GET()));
  assert.equal((await call(undefined, false)).status, 401);
  assert.equal((await call({ version: 1, categories: [] }, false)).status, 401);
  const roles: OrgRole[] = ["FOUNDER", "CEO", "DIRECTOR", "GENERAL_MANAGER", "HR", "MANAGER", "EXECUTIVE", "ASSISTANT_EXECUTIVE", "TEAM_MEMBER"];
  for (const orgRole of roles) {
    actor.orgRole = orgRole;
    const allowed = roles.indexOf(orgRole) < 5;
    assert.equal(canManageServiceCatalog(actor), allowed);
    const read = await call(); assert.equal(read.status, 200); assert.equal((await read.json()).canManage, allowed);
    assert.equal((await call({ version: catalog.version, categories: catalog.categories })).status, allowed ? 200 : 403, orgRole);
  }
  assert.equal(writes, 5);
  actor.orgRole = "HR";
  const changed = structuredClone(catalog.categories); changed[0].active = false; changed[1].services.push({ id: "new-service", name: "New service", active: true });
  const oldVersion = catalog.version;
  assert.equal((await call({ version: oldVersion, categories: changed })).status, 200);
  assert.equal((await call({ version: oldVersion, categories: DEFAULT_SERVICE_CATEGORIES })).status, 409);
  assert.equal(catalog.categories[0].active, false); assert.equal(catalog.categories[1].services.at(-1)?.name, "New service");
  assert.equal((await call({ version: catalog.version, categories: [{ id: "new", name: "", active: true, services: [] }] })).status, 400);
  actor.orgRole = null; actor.role = "FOUNDER_ADMIN"; assert(canManageServiceCatalog(actor));
  actor.orgRole = "EXECUTIVE"; assert(!canManageServiceCatalog(actor));
});

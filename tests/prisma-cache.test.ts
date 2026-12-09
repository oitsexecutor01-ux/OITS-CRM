import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("Prisma replaces a pre-generation singleton and exposes new DataRecord delegates", () => {
  execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    const old = { $disconnect: () => { throw new Error('A worker still uses this client'); } };
    globalThis.prisma = old;
    const { prisma, systemPrisma } = await import('./src/lib/prisma.ts');
    assert.notEqual(prisma, old);
    assert.equal(typeof prisma.dataRecord.findMany, 'function');
    assert.equal(typeof prisma.companyBranch.findMany, 'function');
    assert.equal(globalThis.prisma, systemPrisma);
    assert.equal(typeof globalThis.prismaSchemaKey, 'string');
    await prisma.$disconnect();
  `], { cwd: process.cwd(), stdio: "pipe" });
});

test("Prisma retains the singleton when the generated schema matches", () => {
  const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import { Prisma, PrismaClient } from '@prisma/client';
    const cached = new PrismaClient();
    globalThis.prisma = cached;
    globalThis.prismaSchemaKey = JSON.stringify(Prisma.dmmf.datamodel);
    const { prisma, systemPrisma } = await import('./src/lib/prisma.ts');
    assert(systemPrisma === cached, 'Matching schema should reuse the underlying connection pool');
    assert.equal(typeof prisma.user.findMany, 'function');
    await prisma.$disconnect();
    console.log('reused');
  `], { cwd: process.cwd(), encoding: "utf8", stdio: "pipe" });
  assert.equal(output.trim(), "reused");
});

test("a cached constructor from before company accounts is reloaded after prisma generate", () => {
  execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import { createRequire } from 'node:module';
    const require = createRequire(import.meta.url);
    const stale = { Prisma: { dmmf: { datamodel: { models: [{ name: 'User', fields: [{ name: 'id' }] }] } } }, PrismaClient: function OldClient() {} };
    const entry = require.resolve('@prisma/client');
    require(entry);
    require.cache[entry].exports = stale;
    const { loadPrismaRuntime } = await import('./src/lib/prisma-runtime.ts');
    const refreshed = loadPrismaRuntime(stale);
    assert.notEqual(refreshed.PrismaClient, stale.PrismaClient);
    assert(refreshed.Prisma.dmmf.datamodel.models.some(model => model.name === 'Organization'));
    const { prisma } = await import('./src/lib/prisma.ts');
    assert.equal(typeof prisma.organization.create, 'function');
    assert.equal(typeof prisma.accountToken.create, 'function');
    await prisma.$disconnect();
  `], { cwd: process.cwd(), stdio: "pipe" });
});

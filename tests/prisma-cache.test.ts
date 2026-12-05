import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("Prisma replaces a pre-generation singleton and exposes new DataRecord delegates", () => {
  execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    const old = { $disconnect: () => { throw new Error('A worker still uses this client'); } };
    globalThis.prisma = old;
    const { prisma } = await import('./src/lib/prisma.ts');
    assert.notEqual(prisma, old);
    assert.equal(typeof prisma.dataRecord.findMany, 'function');
    assert.equal(typeof prisma.companyBranch.findMany, 'function');
    assert.equal(globalThis.prisma, prisma);
    assert.equal(typeof globalThis.prismaSchemaKey, 'string');
    await prisma.$disconnect();
  `], { cwd: process.cwd(), stdio: "pipe" });
});

test("Prisma retains the singleton when the generated schema matches", () => {
  const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import { Prisma } from '@prisma/client';
    const cached = { cached: true, dataFolder: {} };
    globalThis.prisma = cached;
    globalThis.prismaSchemaKey = JSON.stringify(Prisma.dmmf.datamodel);
    const { prisma } = await import('./src/lib/prisma.ts');
    assert(prisma === cached, 'Matching schema with folder delegate should reuse the client');
    console.log('reused');
  `], { cwd: process.cwd(), encoding: "utf8", stdio: "pipe" });
  assert.equal(output.trim(), "reused");
});

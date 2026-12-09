import { Prisma } from "@prisma/client";

const models = new Map(Prisma.dmmf.datamodel.models.map(model => [model.name, model]));
type Input = Record<string, unknown>;
function object(value: unknown): value is Input { return !!value && typeof value === "object" && !Array.isArray(value); }

export function tenantWhere(model: string, value: unknown, organizationId: string): Input {
  const where: Input = object(value) ? { ...value } : {};
  if (model === "Organization") return { ...where, id: organizationId };
  // Keep each catalogue's externally visible singleton ID local to its tenant.
  if (model === "ServiceCatalog" && where.id === "main" && organizationId !== "legacy-sivan-films") where.id = `catalog:${organizationId}`;
  return { ...where, organizationId };
}

function tenantData(model: string, value: unknown, organizationId: string, create: boolean): unknown {
  if (Array.isArray(value)) return value.map(item => tenantData(model, item, organizationId, create));
  if (!object(value)) return value;
  const data: Input = { ...value };
  if (data.organizationId !== undefined && data.organizationId !== organizationId) throw new Error("CRM_CROSS_COMPANY_REFERENCE");
  if (create) data.organizationId = organizationId;
  else delete data.organizationId;
  if (model === "ServiceCatalog" && create && data.id === "main" && organizationId !== "legacy-sivan-films") data.id = `catalog:${organizationId}`;
  for (const field of models.get(model)?.fields ?? []) {
    if (field.kind !== "object" || !object(data[field.name])) continue;
    const relation = { ...data[field.name] as Input };
    const map = (v: unknown, fn: (item: unknown) => unknown) => Array.isArray(v) ? v.map(fn) : fn(v);
    for (const key of ["create", "update"]) if (relation[key]) relation[key] = map(relation[key], item => {
      if (key === "update" && object(item) && item.data) return { ...item, where: tenantWhere(field.type, item.where, organizationId), data: tenantData(field.type, item.data, organizationId, false) };
      return tenantData(field.type, item, organizationId, key === "create");
    });
    if (object(relation.createMany)) relation.createMany = { ...relation.createMany, data: tenantData(field.type, relation.createMany.data, organizationId, true) };
    for (const key of ["connect", "set", "disconnect", "delete"]) if (object(relation[key]) || Array.isArray(relation[key])) relation[key] = map(relation[key], item => tenantWhere(field.type, item, organizationId));
    for (const key of ["upsert", "connectOrCreate", "updateMany", "deleteMany"]) if (relation[key]) relation[key] = map(relation[key], item => {
      if (!object(item)) return item;
      if (key === "deleteMany") return tenantWhere(field.type, item, organizationId);
      return { ...item, where: tenantWhere(field.type, item.where, organizationId),
        ...(item.create ? { create: tenantData(field.type, item.create, organizationId, true) } : {}),
        ...(item.update ? { update: tenantData(field.type, item.update, organizationId, false) } : {}),
        ...(item.data ? { data: tenantData(field.type, item.data, organizationId, false) } : {}) };
    });
    data[field.name] = relation;
  }
  return data;
}

export function scopeTenantQuery(model: string, operation: string, args: unknown, organizationId: string): Input {
  const result: Input = object(args) ? { ...args } : {};
  if (model === "Organization") {
    if (!["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"].includes(operation)) throw new Error("Organization changes require the workspace settings API.");
    result.where = tenantWhere(model, result.where, organizationId);
    return result;
  }
  if (!["create", "createMany", "createManyAndReturn"].includes(operation)) result.where = tenantWhere(model, result.where, organizationId);
  if (result.data) result.data = tenantData(model, result.data, organizationId, operation.startsWith("create"));
  if (result.create) result.create = tenantData(model, result.create, organizationId, true);
  if (result.update) result.update = tenantData(model, result.update, organizationId, false);
  return result;
}

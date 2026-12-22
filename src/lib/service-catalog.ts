import { z } from "zod";
import type { OrgAccount } from "./organization";

export const MAX_SERVICE_TEXT = 8000;
const nameSchema = z.string().trim().min(1, "Enter a name").max(120).regex(/^[^\r\n]+$/, "Use a single line for the name");
const itemSchema = z.object({ id: z.string().min(1).max(100), name: nameSchema, active: z.boolean() });
export const catalogCategoriesSchema = z.array(z.object({
  id: z.string().min(1).max(100), name: nameSchema, active: z.boolean(), services: z.array(itemSchema).max(100),
})).max(50).superRefine((categories, ctx) => {
  const ids = new Set<string>(), names = new Set<string>();
  categories.forEach((category, index) => {
    const key = category.name.toLowerCase();
    if (ids.has(category.id) || names.has(key)) ctx.addIssue({ code: "custom", path: [index, "name"], message: "Category names and IDs must be unique" });
    ids.add(category.id); names.add(key);
    const services = new Set<string>();
    category.services.forEach((service, item) => {
      const name = service.name.toLowerCase();
      if (ids.has(service.id) || services.has(name)) ctx.addIssue({ code: "custom", path: [index, "services", item, "name"], message: "Service names must be unique within their category; IDs must be unique" });
      ids.add(service.id); services.add(name);
    });
  });
});
export const updateCatalogSchema = z.object({ version: z.number().int().min(1), categories: catalogCategoriesSchema }).strict();
export type ServiceCategory = z.infer<typeof catalogCategoriesSchema>[number];
export function canManageServiceCatalog(user: OrgAccount | null | undefined) {
  if (user?.roleTitle) return !!user.isOwner || !!user.permissions?.includes("services:write");
  return !!user && (user.orgRole ? ["FOUNDER", "CEO", "DIRECTOR", "GENERAL_MANAGER", "HR"].includes(user.orgRole) : user.role === "FOUNDER_ADMIN");
}
const initial = [
  ["Film", ["Interested in Film", "Ad Film with Celebrity", "Corporate Film", "About Us Film", "Digital Media Reels", "AI Ad Film", "Documentary Film", "Medical Film"]],
  ["Metaverse", ["Interested in Metaverse", "Virtual Store", "Virtual Website", "VR Tour — Photo", "VR Tour — Cinematic", "VR Tour — Video", "VR Tour — Animation", "VR Expo", "AR Try-On", "3D Billboard", "VR/AR House"]],
  ["Event", ["Interested in Event", "Customer Carnival", "Fashion Show", "Stall Event", "Event Sponsorship Facilitator", "Camp", "Annual Cultural / Sports Day", "Store Launch", "Event Coverage"]],
  ["Celebrity Management", ["Interested in Celebrity Management", "Celebrity Show", "Media Influencer", "Film", "Sports", "Political", "Speakers"]],
  ["Animation", ["Interested in Animation", "VR", "AR", "XR", "2D", "3D"]],
  ["Media Planning", ["Interested in Media Planning", "TV", "Theatre", "FM", "3D Billboard"]],
] as const;
export const DEFAULT_SERVICE_CATEGORIES: ServiceCategory[] = initial.map(([name, services], index) => ({
  id: `category-${index + 1}`, name, active: true,
  services: services.map((name, item) => ({ id: `service-${index + 1}-${item + 1}`, name, active: true })),
}));
export function serviceChoice(category: ServiceCategory, service: ServiceCategory["services"][number]) { return `${category.name}: ${service.name}`; }
export function selectedServices(value: string): string[] { return [...new Set(value.split("\n").map(item => item.trim()).filter(Boolean))]; }
export function toggleService(value: string, choice: string, checked: boolean) {
  const selected = selectedServices(value);
  return (checked ? [...new Set([...selected, choice])] : selected.filter(item => item !== choice)).join("\n");
}
export function matchCategoryIds(serviceText: string | null | undefined, categories: ServiceCategory[]): string[] {
  if (!serviceText) return [];
  const entries = selectedServices(serviceText);
  if (!entries.length) return [];
  const byName = new Map(categories.map((cat) => [cat.name.trim().toLowerCase(), cat.id]));
  const matched = new Set<string>();
  for (const entry of entries) {
    const colonIndex = entry.indexOf(":");
    if (colonIndex > 0) {
      const prefix = entry.slice(0, colonIndex).trim().toLowerCase();
      const catId = byName.get(prefix);
      if (catId) {
        matched.add(catId);
        continue;
      }
    }
    const lower = entry.toLowerCase();
    for (const cat of categories) {
      if (cat.name.trim().toLowerCase() === lower || cat.services.some((s) => s.name.trim().toLowerCase() === lower)) {
        matched.add(cat.id);
      }
    }
  }
  return [...matched];
}

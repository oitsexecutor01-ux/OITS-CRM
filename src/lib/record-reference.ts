import { randomUUID } from "node:crypto";

// Counting rows reuses references after deletion and collides on parallel saves.
export function createRecordReference(prefix: string): string {
  return `${prefix}-${randomUUID().toUpperCase()}`;
}

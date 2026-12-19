import type { Permission } from "./rbac";
// Proxy overwrites these headers; clients cannot choose the protected route/method.
export function requestPermission(path: string, method: string): Permission | undefined {
  const resource = path.split("/")[2];
  const resourceModule = ({ tasks: "tasks", "daily-logs": "logs", attendance: "attendance", chat: "chat", notes: "notes", dashboard: "dashboard", "service-catalog": "services", "ai-assistant": "assistant" } as Record<string, string>)[resource];
  if (!resourceModule) return undefined;
  // Marking a chat message as read should only require chat:read.
  if (resource === "chat" && path.startsWith("/api/chat/read") && method === "POST") {
    return "chat:read";
  }
  const action = method === "GET" || method === "HEAD" ? "read" : method === "DELETE" ? "delete" : "write";
  return `${resourceModule}:${action}` as Permission;
}

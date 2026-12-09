import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Server } from "socket.io";
import { REALTIME_TOPICS } from "../src/lib/realtime/topics";
import { verifyRealtimeToken, realtimeKey } from "../src/lib/realtime/token";
loadEnvConfig(process.cwd());
realtimeKey();
const port = Number(process.env.REALTIME_PORT || process.env.PORT || 4001);
const origins = (process.env.REALTIME_ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000").split(",").map(value => value.trim());
if (process.env.NODE_ENV === "production" && !process.env.REALTIME_ALLOWED_ORIGINS)
    throw new Error("Set REALTIME_ALLOWED_ORIGINS to the CRM HTTPS origin.");
const server = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") {
        response.writeHead(200).end("ok");
        return;
    }
    if (request.method !== "POST" || request.url !== "/publish") {
        response.writeHead(404).end();
        return;
    }
    const expected = Buffer.from(`Bearer ${process.env.REALTIME_SECRET}`);
    const actual = Buffer.from(request.headers.authorization || "");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        response.writeHead(401).end();
        return;
    }
    try {
        const chunks = [];
        let size = 0;
        for await (const chunk of request) {
            size += chunk.length;
            if (size > 131072) {
                response.writeHead(413).end();
                return;
            }
            chunks.push(Buffer.from(chunk));
        }
        const input = JSON.parse(Buffer.concat(chunks).toString());
        if (!Array.isArray(input.topics) || !input.topics.length || !input.topics.every((topic) => typeof topic === "string" && REALTIME_TOPICS.includes(topic)) ||
            !Array.isArray(input.userIds) || !input.userIds.length || input.userIds.length > 10000 || !input.userIds.every((id) => typeof id === "string" && id.length > 0 && id.length < 200)) {
            response.writeHead(400).end();
            return;
        }
        io.to(input.userIds.map((id) => `user:${id}`)).emit("crm:changed", { topics: [...new Set(input.topics)] });
        response.writeHead(202).end();
    }
    catch {
        response.writeHead(400).end();
    }
});
const io = new Server(server, {
    cors: { origin: origins, methods: ["GET", "POST"] }, serveClient: true, maxHttpBufferSize: 16384,
    allowRequest: (request, done) => done(null, Boolean(request.headers.origin && origins.includes(request.headers.origin))),
});
io.use(async (socket, next) => {
    try {
        const token = socket.handshake.auth?.token;
        if (typeof token !== "string" || token.length > 4096)
            throw new Error("Unauthorized");
        const claims = await verifyRealtimeToken(token);
        socket.data.userId = claims.userId;
        socket.data.expiresAt = claims.expiresAt;
        next();
    }
    catch {
        next(new Error("Unauthorized"));
    }
});
io.on("connection", socket => {
    // Clients cannot choose rooms or publish mutation events.
    void socket.join(`user:${socket.data.userId}`);
    const timeout = setTimeout(() => { socket.emit("crm:reauthenticate"); socket.disconnect(true); }, Math.max(0, socket.data.expiresAt - Date.now()));
    socket.on("disconnect", () => clearTimeout(timeout));
});
server.listen(port, process.env.REALTIME_HOST || "127.0.0.1", () => console.log(`[OITS CRM] Realtime server listening on port ${port}.`));
for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => { void io.close(); server.close(); });

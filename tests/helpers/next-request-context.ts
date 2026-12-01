import { AsyncLocalStorage } from "node:async_hooks";

// Next's route handlers expect this global to exist before their modules load.
Object.assign(globalThis, { AsyncLocalStorage });

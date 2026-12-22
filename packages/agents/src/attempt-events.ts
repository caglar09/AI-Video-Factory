import { AsyncLocalStorage } from "node:async_hooks";
import type { AgentEvent } from "./structured.ts";

export const agentAttemptObserver = new AsyncLocalStorage<(event: AgentEvent) => void>();

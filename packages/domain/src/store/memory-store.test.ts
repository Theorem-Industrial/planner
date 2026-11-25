import { runStoreContract } from "./contract";
import { createMemoryStore } from "./memory-store";

runStoreContract("memory", (clock) => createMemoryStore({ now: clock.now }));

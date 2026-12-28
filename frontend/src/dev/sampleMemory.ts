// Development only, part of sampleBackend.ts: an empty memory, for no AI runs here.
import type { MemoryStore } from "../contracts";

export function sampleMemory(): MemoryStore {
  let userOn = true;
  return {
    getMemory: async () => ({ book: [], user: [], pending: [], userOn, noticeDue: false }),
    approveUserMemory: () => Promise.reject({ code: "not_found" }),
    deleteMemory: () => Promise.reject({ code: "not_found" }),
    setUserMemoryEnabled: async (enabled) => {
      userOn = enabled;
    },
    dismissMemoryNotice: async () => {},
    subscribeMemory: async () => () => {},
  };
}

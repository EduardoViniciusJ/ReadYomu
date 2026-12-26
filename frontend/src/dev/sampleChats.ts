import type { AiAgent, AiChats, SavedAiChat } from "../contracts";

/** Chat tabs in memory: as in Rust, a start saves one and a login does not. */
export function sampleChats(onStart: (agent: AiAgent) => void): AiChats {
  const saved = new Map<string, SavedAiChat[]>();
  const of = (bookId: string) => saved.get(bookId) ?? [];
  return {
    listAiChats: async (bookId) => of(bookId),
    forgetAiChat: async (bookId, chatId) => void saved.set(bookId, of(bookId).filter(({ id }) => id !== chatId)),
    aiAgentCommand: async (bookId, agent, action, chatId) => {
      if (action === "login") return { line: `${agent} login`, chat: null, fresh: false };
      onStart(agent);
      if (action === "continue") {
        const chat = of(bookId).find(({ id }) => id === chatId);
        if (!chat) throw { code: "ai_chat_not_found" };
        return { line: agent, chat, fresh: false };
      }
      const taken = of(bookId).filter((chat) => chat.agent === agent).map(({ number }) => number);
      let number = 1;
      while (taken.includes(number)) number++;
      const chat = { id: crypto.randomUUID(), agent, number };
      saved.set(bookId, [...of(bookId), chat]);
      return { line: agent, chat, fresh: false };
    },
  };
}

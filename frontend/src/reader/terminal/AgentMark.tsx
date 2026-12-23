import type { AiAgent } from "../../contracts";

const LETTERS: Record<AiAgent, string> = { claude: "CC", codex: "Cx", opencode: "OC" };

/**
 * The mark of a program, always next to its name. Neutral on purpose: the logos of
 * the companies need their permission. When it comes, the drawing changes only here.
 */
export function AgentMark({ agent, small = false }: { agent: AiAgent; small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center font-mono font-semibold ${
        small ? "size-5 rounded-selector bg-neutral text-[0.625rem] text-neutral-content" : "size-9 rounded-field bg-selected text-xs text-selected-text"
      }`}
    >
      {LETTERS[agent]}
    </span>
  );
}

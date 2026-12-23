import type { AiAgent } from "../../contracts";

const LETTERS: Record<AiAgent, string> = { claude: "CC", codex: "Cx", opencode: "OC" };

/**
 * The mark of a program, always next to its name. Neutral on purpose: the logos of
 * the companies need their permission. When it comes, the drawing changes only here.
 */
export function AgentMark({ agent }: { agent: AiAgent }) {
  return (
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-field bg-selected font-mono text-sm text-selected-text">
      {LETTERS[agent]}
    </span>
  );
}

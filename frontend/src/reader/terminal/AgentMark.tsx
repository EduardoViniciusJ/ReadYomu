import type { AiAgent } from "../../contracts";
import claudeOnDark from "./logos/claude-code-on-dark.svg";
import claudeOnLight from "./logos/claude-code-on-light.svg";
import codexOnDark from "./logos/codex-on-dark.svg";
import codexOnLight from "./logos/codex-on-light.svg";
import opencodeOnDark from "./logos/opencode-on-dark.svg";
import opencodeOnLight from "./logos/opencode-on-light.svg";

/**
 * The official files, whole and unchanged (their origin is in NOTICE). The brand rules
 * forbid new colors, cuts and words beside a logo: it stands in place of the name.
 * Codex brings its clear space inside the file; 117 x 21 is the least for OpenCode.
 * The width sets the size: the two files of Claude Code differ in empty height.
 */
const LOGOS: Record<AiAgent, { onLight: string; onDark: string; size: string; small: string }> = {
  claude: { onLight: claudeOnLight, onDark: claudeOnDark, size: "w-27.5", small: "w-22" },
  codex: { onLight: codexOnLight, onDark: codexOnDark, size: "w-27", small: "w-21.5" },
  opencode: { onLight: opencodeOnLight, onDark: opencodeOnDark, size: "w-[117px]", small: "w-[117px]" },
};

/** The logo of a program, which says its name; screen readers get the name in text. */
export function AgentMark({ agent, name, small = false }: { agent: AiAgent; name: string; small?: boolean }) {
  const logo = LOGOS[agent];
  const size = `h-auto max-w-none ${small ? logo.small : logo.size}`;
  return (
    <>
      <img src={logo.onLight} alt="" draggable={false} className={`${size} not-in-data-[theme=readyomu-light]:hidden`} />
      <img src={logo.onDark} alt="" draggable={false} className={`${size} in-data-[theme=readyomu-light]:hidden`} />
      <span className="sr-only">{name}</span>
    </>
  );
}

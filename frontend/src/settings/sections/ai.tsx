import { SparklesIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { MemorySection } from "../../memory/MemorySection";
import { inOrder } from "../../reader/position";
import { Steps } from "../../reader/settings/parts";
import { AiPrograms } from "../AiPrograms";
import { SettingsCard } from "../SettingsCard";
import type { Section, SectionProps, SettingsGroup } from "../types";

function useGroups({ backend, snapshot, save, t }: SectionProps): SettingsGroup[] {
  return [
    {
      id: "programs",
      words: ["aiPrograms", "aiPath", "connectAi"],
      content: <AiPrograms backend={backend} paths={snapshot.ai.paths} save={save} t={t} />,
    },
    { id: "memory", words: ["memory", "memoryHint"], content: <MemorySection t={t} /> },
    {
      id: "terminal",
      words: ["terminal", "terminalFontSize", "fontSize"],
      content: <TerminalLetter backend={backend} saved={snapshot.terminalFontSize} save={save} t={t} />,
    },
  ];
}

/** As the reader's controls: the number changes at once and Rust follows, in order. */
function TerminalLetter({ backend, saved, save, t }: Pick<SectionProps, "backend" | "save" | "t"> & { saved: number }) {
  const [size, setSize] = useState(saved);
  const send = useMemo(() => inOrder((next: number) => save(() => backend.setTerminalFontSize(next))), [backend, save]);
  return (
    <SettingsCard>
      <Steps
        title={t.terminalFontSize}
        value={size}
        least={10}
        most={20}
        step={1}
        unit=" px"
        onChange={(next) => {
          setSize(next);
          void send(next);
        }}
        t={t}
      />
    </SettingsCard>
  );
}

export const AI: Section = { id: "ai", title: "sectionAi", Icon: SparklesIcon, restore: "ai", useGroups };

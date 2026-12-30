import type { WordSenses } from "../../translation/contracts";

/** One line of the balloon: a translation, once for each part of speech. */
export interface ShownSense {
  text: string;
  hint: string | null;
  region: string | null;
  chosen: boolean;
}

export interface ShownPart {
  pos: string | null;
  senses: ShownSense[];
}

/** How many senses of each part of speech, so that each one takes a line, before the reader asks for all. */
export const FEW = 3;

/** The same translation once more: of a region only when it always is. */
function join(known: ShownSense, { hint, region }: Pick<ShownSense, "hint" | "region">, used: boolean) {
  known.chosen ||= used;
  if (known.region !== region) known.region = null;
  const hints = known.hint?.split("; ") ?? [];
  if (hint && !hints.includes(hint)) known.hint = [...hints, hint].join("; ");
}

/** The senses by part of speech, without the same translation twice. */
export function partsOf({ entries, chosen }: WordSenses): ShownPart[] {
  const parts: ShownPart[] = [];
  entries.forEach(({ pos, senses }, entry) => {
    let part = parts.find((one) => one.pos === pos);
    if (!part) parts.push((part = { pos, senses: [] }));
    for (const [at, sense] of senses.entries()) {
      const used = chosen?.entry === entry && chosen.sense === at;
      const known = part.senses.find(({ text }) => text === sense.text);
      if (known) join(known, sense, used);
      else part.senses.push({ ...sense, chosen: used });
    }
  });
  return parts.filter(({ senses }) => senses.length > 0);
}

/** The first of each part of speech; the one of the sentence comes before them. */
export function fewOf(parts: ShownPart[]): ShownPart[] {
  const usedFirst = (senses: ShownSense[]) => [...senses].sort((a, b) => Number(b.chosen) - Number(a.chosen));
  return parts.map(({ pos, senses }) => ({ pos, senses: usedFirst(senses).slice(0, FEW) }));
}

/** Most pronunciations in the first line. */
const FEW_IPA = 3;

/** How to say it: as the sense of the sentence is said, or in each way there is. */
export function ipaOf({ entries, chosen }: WordSenses): string {
  if (chosen) return entries[chosen.entry]?.ipa ?? "";
  return [...new Set(entries.flatMap(({ ipa }) => ipa ?? []))].slice(0, FEW_IPA).join(", ");
}

/** The start of a long text of an imported dictionary; the same text when it is short. */
export function startOf(note: string): string {
  const start = note.split("\n").slice(0, 6).join("\n").slice(0, 240).trimEnd();
  return start === note ? note : `${start}…`;
}

const count = (parts: ShownPart[]) => parts.reduce((sum, { senses }) => sum + senses.length, 0);

/** How many senses `few` leaves out of `parts`. */
export const hiddenIn = (parts: ShownPart[], few: ShownPart[]) => count(parts) - count(few);

/** Whether there is anything to show of it. */
export const saysSomething = ({ entries }: WordSenses) => entries.some(({ senses, note, ipa }) => senses.length > 0 || note || ipa);

/** Whether it tells what the word means: a pronunciation alone does not. */
export const hasMeaning = ({ entries }: WordSenses) => entries.some(({ senses, note }) => senses.length > 0 || note);

/** The word the sentence used first: `saw` is `see` in most of them. Within one dictionary, so the order of the dictionaries stays. */
export function inOrder(found: WordSenses[]): WordSenses[] {
  const names = [...new Set(found.map(({ credit }) => credit.name))];
  return names.flatMap((name) => {
    const same = found.filter(({ credit }) => credit.name === name);
    return same.sort((a, b) => Number(b.chosen !== null) - Number(a.chosen !== null));
  });
}

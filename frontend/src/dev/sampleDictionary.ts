// Development only, part of sampleBackend.ts: a few words and dictionaries that are not real.
import type { AppSnapshot } from "../contracts";
import type { DictionaryInfo, DictionaryStore, WordSenses } from "../translation/contracts";

const OURS: DictionaryInfo = {
  id: "en-pt",
  name: "Wiktionary",
  license: "CC BY-SA 4.0",
  url: "https://en.wiktionary.org/",
  from: "en",
  to: "pt",
  words: 58_306,
  enabled: true,
  ours: true,
};

const sense = (text: string, hint: string | null = null, region: string | null = null) => ({ text, hint, region });

export const SAMPLE_BANK: WordSenses = {
  word: "bank",
  base: null,
  credit: { name: OURS.name, license: OURS.license, url: "https://en.wiktionary.org/wiki/bank#English" },
  entries: [
    {
      pos: "noun",
      ipa: "/ˈbæŋk/",
      note: null,
      senses: [
        sense("banco", "institution"),
        sense("banco", "branch office"),
        sense("banqueiro", "controller of a card game"),
        sense("caixa", "fund used in transacting business"),
        sense("banca", "gambling: banker's funds"),
      ],
    },
    { pos: "verb", ipa: "/ˈbæŋk/", note: null, senses: [sense("depositar", "to put into bank")] },
    { pos: "noun", ipa: "/ˈbæŋk/", note: null, senses: [sense("margem", "edge of river or lake"), sense("ribeira", "edge of river or lake", "PT")] },
  ],
  chosen: { entry: 2, sense: 0 },
};

interface State {
  off: () => string[];
  save: (off: string[]) => AppSnapshot;
}

export function sampleDictionary({ off, save }: State): DictionaryStore {
  let known = [OURS];
  return {
    lookUpWord: async ({ word }) => (word.toLowerCase() === "bank" && !off().includes(OURS.id) ? [SAMPLE_BANK] : []),
    listDictionaries: async () => known.map((one) => ({ ...one, enabled: !off().includes(one.id) })),
    importDictionary: async (from, to) => {
      const mine = { ...OURS, id: `sample-${known.length}`, name: "Exemplo importado", license: null, url: null, words: 1200, ours: false };
      known = [...known.slice(0, -1), { ...mine, from, to }, OURS];
      return true;
    },
    removeDictionary: async (id) => {
      known = known.filter((one) => one.id !== id || one.ours);
    },
    setDictionaryEnabled: async (id, enabled) => save(enabled ? off().filter((one) => one !== id) : [...off(), id]),
  };
}

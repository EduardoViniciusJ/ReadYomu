import type { AppSnapshot } from "../contracts";

// Mirrors backend/src/ipc/translation.rs and offline_packages.rs, dictionary.rs, crates/translation and crates/dictionary.

export type TranslatorId = "offline" | "google" | "bing";

export interface TranslationSettings {
  translator: TranslatorId;
  /** The user read that an online translator gets the text, and accepted. */
  onlineNoticeSeen: boolean;
  /** The balloon opens where the mouse rests; on until the user turns it off. */
  hover: boolean;
  /** The language to translate to; without one, the one of the menus. */
  target?: string | null;
}

/** What was cut out of the book: always a single word or a single sentence. */
export type TextKind = "word" | "sentence";

export interface TranslationRequest {
  /** Up to 1000 characters. */
  text: string;
  /** BCP 47, as `to`; null when unknown: only an online translator detects it. */
  from: string | null;
  to: string;
  kind: TextKind;
}

/** The senses of a word, in the same format whoever they come from. */
export interface WordSenses {
  word: string;
  /** The base form, only when it is another one. */
  base: string | null;
  /** To be shown with them. */
  credit: { name: string; license: string | null; url: string | null };
  entries: WordEntry[];
  /** Positions in `entries` and in its `senses`. */
  chosen: { entry: number; sense: number } | null;
}

/** The senses in one part of speech. */
export interface WordEntry {
  pos: string | null;
  ipa: string | null;
  senses: { text: string; hint: string | null; region: string | null }[];
  /** Free text of a dictionary that does not separate its senses. */
  note: string | null;
}

export interface Translated {
  text: string;
  senses: WordSenses | null;
  /** The language asked for or, without one, the detected. */
  from: string | null;
  to: string;
  translator: TranslatorId;
  /** Who was tried before and failed, in order. */
  skipped: { translator: TranslatorId; code: string }[];
  /** How a word of another writing is read, in latin letters. */
  pronunciation?: string;
}

export interface TranslatorInfo {
  id: TranslatorId;
  state: "ready" | "needs_model" | "unavailable" | "resting";
  /** The languages to offer. */
  from: string[];
  to: string[];
  /** Whether it finds out the language of the text by itself. */
  detects: boolean;
}

export interface OfflinePackageInfo {
  id: string;
  /** In bytes, as `done` and `total`. */
  size: number;
  /** Whether the app has the engine that uses it. */
  available: boolean;
  installed: boolean;
  /** What is not in the computer yet, in bytes. */
  missing: number;
  /** Whether a dictionary comes with it. */
  dictionary: boolean;
  /** Only while it is being downloaded. */
  progress: { done: number; total: number } | null;
}

/** The last one of a download is the only one that is not `downloading`. */
export interface OfflineDownload {
  id: string;
  done: number;
  total: number;
  stage: "downloading" | "installed" | "cancelled" | "failed";
  /** Why it failed. */
  code: string | null;
}

export interface WordRequest {
  /** Up to 255 bytes. */
  word: string;
  /** BCP 47, as `to`. */
  from: string;
  to: string;
  /** The translated sentence, to point out the sense it used. */
  translation: string | null;
}

export interface DictionaryInfo {
  id: string;
  name: string;
  license: string | null;
  /** The site it comes from. */
  url: string | null;
  from: string;
  to: string;
  words: number;
  enabled: boolean;
  /** It came with the package of the offline translator, not from the user. */
  ours: boolean;
}

export interface DictionaryStore {
  /** The imported dictionaries first. More than one item for a dictionary when the word is also a form of another. */
  lookUpWord(request: WordRequest): Promise<WordSenses[]>;
  /** In the order they answer. */
  listDictionaries(): Promise<DictionaryInfo[]>;
  /** The user chooses the file in the system's window. `false` when nothing was chosen. */
  importDictionary(from: string, to: string): Promise<boolean>;
  /** Only an imported one. */
  removeDictionary(id: string): Promise<void>;
  setDictionaryEnabled(id: string, enabled: boolean): Promise<AppSnapshot>;
}

export interface TranslationStore {
  /** Refused with `translation_outdated` when another translator was chosen meanwhile. */
  translate(request: TranslationRequest): Promise<Translated>;
  listTranslators(): Promise<TranslatorInfo[]>;
  /** `acceptOnline`: the user has just accepted the notice. Without it, the first online choice is refused with `online_notice_needed`. */
  setTranslator(translator: TranslatorId, acceptOnline: boolean): Promise<AppSnapshot>;
  setTranslationHover(on: boolean): Promise<AppSnapshot>;
  /** `null` follows the language of the menus. */
  setTranslationTarget(target: string | null): Promise<AppSnapshot>;
  listOfflinePackages(): Promise<OfflinePackageInfo[]>;
  /** Resolves when it starts. The rest comes through `subscribeOfflineDownload`. */
  downloadOfflinePackage(id: string): Promise<void>;
  cancelOfflineDownload(): Promise<void>;
  /** Waits for the translation that is running. Refused with `package_busy`, and then nothing is deleted. */
  removeOfflinePackage(id: string): Promise<void>;
  subscribeOfflineDownload(listener: (download: OfflineDownload) => void): Promise<() => void>;
}

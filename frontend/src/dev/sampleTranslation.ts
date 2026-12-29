// Development only, part of sampleBackend.ts: answers and a download that are not real.
import type { AppSnapshot } from "../contracts";
import type { OfflineDownload, OfflinePackageInfo, TranslationSettings, TranslationStore } from "../translation/contracts";

const TOTAL = 238_316_409;
const STEPS = 20;
const ONLINE = ["de", "en", "es", "fr", "it", "ja", "ko", "pt", "zh"];

interface State {
  saved: () => TranslationSettings;
  save: (translation: TranslationSettings) => AppSnapshot;
}

export function sampleTranslation({ saved, save }: State): TranslationStore {
  const listeners = new Set<(download: OfflineDownload) => void>();
  let installed = false;
  let progress: OfflinePackageInfo["progress"] = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  const tell = (stage: OfflineDownload["stage"], done: number) => {
    progress = stage === "downloading" ? { done, total: TOTAL } : null;
    if (!progress) clearInterval(timer);
    installed ||= stage === "installed";
    for (const listener of listeners) listener({ id: "en-pt", done, total: TOTAL, stage, code: null });
  };
  return {
    translate: async ({ text, from, to }) => {
      const { translator } = saved();
      if (translator === "offline" && !installed) throw { code: "translation_model_missing" };
      return { text: `[${to}] ${text}`, senses: null, from: from ?? "en", to, translator, skipped: [] };
    },
    listTranslators: async () => [
      { id: "offline", state: installed ? "ready" : "needs_model", from: ["en"], to: ["pt-BR", "pt-PT"], detects: false },
      { id: "google", state: "ready", from: ONLINE, to: ONLINE, detects: true },
      { id: "bing", state: "ready", from: ONLINE, to: ONLINE, detects: true },
    ],
    setTranslator: async (translator, acceptOnline) => {
      const seen = saved().onlineNoticeSeen;
      if (translator !== "offline" && !seen && !acceptOnline) throw { code: "online_notice_needed" };
      return save({ ...saved(), translator, onlineNoticeSeen: seen || translator !== "offline" });
    },
    setTranslationHover: async (hover) => save({ ...saved(), hover }),
    setTranslationTarget: async (target) => save({ ...saved(), target }),
    listOfflinePackages: async () => [{ id: "en-pt", size: TOTAL, available: true, installed, missing: installed ? 0 : TOTAL, dictionary: true, progress }],
    downloadOfflinePackage: async () => {
      if (progress) throw { code: "package_busy" };
      let step = 0;
      tell("downloading", 0);
      timer = setInterval(() => {
        step += 1;
        tell(step < STEPS ? "downloading" : "installed", Math.round((TOTAL * step) / STEPS));
      }, 200);
    },
    cancelOfflineDownload: async () => {
      if (progress) tell("cancelled", progress.done);
    },
    removeOfflinePackage: async () => {
      if (progress) throw { code: "package_busy" };
      installed = false;
    },
    subscribeOfflineDownload: async (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

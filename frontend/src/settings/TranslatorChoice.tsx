import { useId, useState } from "react";
import type { AppSnapshot } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { ConfirmDialog } from "../library/ConfirmDialog";
import type { TranslationSettings, TranslationStore, TranslatorId, TranslatorInfo } from "../translation/contracts";
import { SettingsCard } from "./SettingsCard";

const CHOICES: { id: TranslatorId; name: MessageKey; hint: MessageKey }[] = [
  { id: "offline", name: "translatorOffline", hint: "translatorOfflineHint" },
  { id: "google", name: "translatorGoogle", hint: "translatorGoogleHint" },
  { id: "bing", name: "translatorBing", hint: "translatorBingHint" },
];

const STATES: Record<TranslatorInfo["state"], MessageKey | null> = {
  ready: null,
  needs_model: "translatorNeedsModel",
  unavailable: "translatorUnavailable",
  resting: "translatorResting",
};

interface TranslatorChoiceProps {
  backend: Pick<TranslationStore, "setTranslator">;
  saved: TranslationSettings;
  translators: TranslatorInfo[];
  save: (action: () => Promise<AppSnapshot>) => Promise<void>;
  t: Messages;
}

/** Who translates. The first online choice only counts after the notice is accepted. */
export function TranslatorChoice({ backend, saved, translators, save, t }: TranslatorChoiceProps) {
  const id = useId();
  const [asking, setAsking] = useState<TranslatorId | null>(null);

  const choose = (translator: TranslatorId) => {
    if (translator !== "offline" && !saved.onlineNoticeSeen) setAsking(translator);
    else void save(() => backend.setTranslator(translator, false));
  };
  const accept = async (translator: TranslatorId) => {
    await save(() => backend.setTranslator(translator, true));
    setAsking(null);
  };
  const stateOf = (translator: TranslatorId) => {
    const info = translators.find((one) => one.id === translator);
    return info ? STATES[info.state] : null;
  };

  return (
    <SettingsCard title={t.translator}>
      <div role="radiogroup" aria-label={t.translator} className="divide-y divide-border">
        {CHOICES.map(({ id: translator, name, hint }) => {
          const state = stateOf(translator);
          return (
            <label key={translator} className="flex min-h-13 cursor-pointer items-center gap-3 py-2.5">
              <input
                type="radio"
                name={id}
                className="size-4 shrink-0 accent-primary"
                aria-label={t[name]}
                aria-describedby={`${id}${translator}`}
                checked={saved.translator === translator}
                onChange={() => choose(translator)}
              />
              <span className="min-w-0 flex-1">
                {t[name]}
                <span id={`${id}${translator}`} className="mt-0.5 block text-xs text-muted-foreground">
                  {t[hint]}
                  {state && <strong className="block font-medium text-foreground">{t[state]}</strong>}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {asking && (
        <ConfirmDialog
          title={t.onlineNoticeTitle}
          text={t.onlineNoticeText}
          action={t.onlineNoticeAccept}
          variant="default"
          t={t}
          onConfirm={() => accept(asking)}
          onClose={() => setAsking(null)}
        />
      )}
    </SettingsCard>
  );
}

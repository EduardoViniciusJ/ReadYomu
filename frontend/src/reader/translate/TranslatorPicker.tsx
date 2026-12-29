import { useEffect, useState } from "react";
import { NativeSelect } from "../../components/ui/native-select";
import { errorKey } from "../../errors";
import type { MessageKey, Messages } from "../../i18n";
import { ConfirmDialog } from "../../library/ConfirmDialog";
import type { TranslationSettings, TranslationStore, TranslatorId, TranslatorInfo } from "../../translation/contracts";

export const TRANSLATOR_NAMES: Record<TranslatorId, MessageKey> = {
  offline: "translatorOffline",
  google: "translatorGoogle",
  bing: "translatorBing",
};

export type PickerStore = Pick<TranslationStore, "listTranslators" | "setTranslator">;

interface TranslatorPickerProps {
  backend: PickerStore;
  saved: TranslationSettings;
  /** The notice of the first online choice is over the page. */
  onAsking: (asking: boolean) => void;
  t: Messages;
}

/** Changes who translates, for everything from now on. */
export function TranslatorPicker({ backend, saved, onAsking, t }: TranslatorPickerProps) {
  const translators = useTranslatorList(backend);
  const [asking, setAsking] = useState<TranslatorId | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const ask = (translator: TranslatorId | null) => {
    setAsking(translator);
    onAsking(translator !== null);
  };
  const choose = (translator: TranslatorId) => {
    setError(null);
    if (translator !== "offline" && !saved.onlineNoticeSeen) return ask(translator);
    backend.setTranslator(translator, false).catch((reason: unknown) => setError(errorKey(reason)));
  };
  // Always the chosen one, even if the list never comes.
  const shown: Pick<TranslatorInfo, "id" | "state">[] = translators.some(({ id }) => id === saved.translator) ? translators : [{ id: saved.translator, state: "ready" }, ...translators];
  return (
    <>
      <NativeSelect
        className="w-44"
        aria-label={t.translator}
        value={saved.translator}
        onChange={(event) => {
          // The arrows turn pages again, instead of changing who translates.
          event.target.blur();
          choose(event.target.value as TranslatorId);
        }}
      >
        {shown.map(({ id, state }) => (
          <option key={id} value={id} disabled={state === "unavailable" && id !== saved.translator}>
            {t[TRANSLATOR_NAMES[id]]}
          </option>
        ))}
      </NativeSelect>
      {error && (
        <p role="alert" className="basis-full text-xs text-destructive">
          {t[error]}
        </p>
      )}
      {asking && (
        <ConfirmDialog
          title={t.onlineNoticeTitle}
          text={t.onlineNoticeText}
          action={t.onlineNoticeAccept}
          variant="default"
          t={t}
          onConfirm={async () => {
            await backend.setTranslator(asking, true);
            ask(null);
          }}
          onClose={() => ask(null)}
        />
      )}
    </>
  );
}

export function useTranslatorList(backend: PickerStore) {
  const [translators, setTranslators] = useState<TranslatorInfo[]>([]);
  useEffect(() => {
    let gone = false;
    backend.listTranslators().then(
      (list) => !gone && setTranslators(list),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend]);
  return translators;
}

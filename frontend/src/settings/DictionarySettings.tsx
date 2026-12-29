import { useState } from "react";
import { Button } from "../components/ui/button";
import { NativeSelect } from "../components/ui/native-select";
import { Switch } from "../components/ui/switch";
import type { AppSnapshot, UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { ConfirmDialog } from "../library/ConfirmDialog";
import type { DictionaryInfo, DictionaryStore } from "../translation/contracts";
import { SettingsCard, SettingsRow } from "./SettingsCard";

/** The ones the translators have. */
const LANGUAGES = "ar cs da de el en es fi fr hi hu id it ja ko nl pl pt ro ru sv th tr uk vi zh".split(" ");

interface DictionarySettingsProps {
  backend: Pick<DictionaryStore, "setDictionaryEnabled">;
  dictionaries: DictionaryInfo[];
  /** The ids of the ones turned off. */
  off: string[];
  /** Whether ours comes with the package. */
  packed: boolean;
  importing: boolean;
  error: MessageKey | null;
  save: (action: () => Promise<AppSnapshot>) => Promise<void>;
  onImport: (from: string, to: string) => Promise<void>;
  /** Rejects when the dictionary stays. */
  onRemove: (id: string) => Promise<void>;
  onOpenLink: (url: string) => void;
  language: UiLanguage;
  t: Messages;
}

/** The dictionaries that say what a word means, in the order they answer. */
export function DictionarySettings({ backend, dictionaries, off, packed, importing, error, save, onImport, onRemove, onOpenLink, language, t }: DictionarySettingsProps) {
  const [removing, setRemoving] = useState<DictionaryInfo | null>(null);
  const [from, setFrom] = useState("en");
  const [to, setTo] = useState(language === "pt-BR" ? "pt" : "en");
  const names = new Intl.DisplayNames([language], { type: "language" });
  const nameOf = (tag: string) => names.of(tag) ?? tag;
  const languages = LANGUAGES.map((tag) => ({ tag, name: nameOf(tag) })).sort((a, b) => a.name.localeCompare(b.name, language));
  const words = new Intl.NumberFormat(language);
  const ours = dictionaries.find((one) => one.ours);
  const remove = async (id: string) => {
    await onRemove(id);
    setRemoving(null);
  };
  const choice = (label: string, value: string, change: (tag: string) => void) => (
    <NativeSelect className="w-36" aria-label={label} value={value} disabled={importing} onChange={(event) => change(event.target.value)}>
      {languages.map(({ tag, name }) => (
        <option key={tag} value={tag}>
          {name}
        </option>
      ))}
    </NativeSelect>
  );

  return (
    <SettingsCard title={t.dictionaries}>
      {dictionaries.map((one) => (
        <SettingsRow key={one.id} name={one.name} hint={`${nameOf(one.from)} → ${nameOf(one.to)} · ${t.dictionaryWords.replace("{n}", words.format(one.words))}`}>
          <div className="flex items-center gap-3">
            {!one.ours && (
              <Button aria-label={`${t.packageRemove}: ${one.name}`} onClick={() => setRemoving(one)}>
                {t.packageRemove}
              </Button>
            )}
            <Switch aria-label={one.name} checked={!off.includes(one.id)} onChange={({ target }) => void save(() => backend.setDictionaryEnabled(one.id, target.checked))} />
          </div>
        </SettingsRow>
      ))}
      {!ours && packed && <p className="py-2.5 text-xs text-muted-foreground">{t.dictionaryOursMissing}</p>}
      <SettingsRow name={t.dictionaryImport} hint={t.dictionaryImportHint}>
        <div className="flex flex-wrap items-center gap-2">
          {choice(t.dictionaryFrom, from, setFrom)}
          <span aria-hidden="true">→</span>
          {choice(t.dictionaryTo, to, setTo)}
          <Button disabled={importing} onClick={() => void onImport(from, to)}>
            {importing ? t.dictionaryImporting : t.dictionaryChoose}
          </Button>
        </div>
      </SettingsRow>
      {ours && (
        <p className="py-2.5 text-xs text-muted-foreground">
          {t.dictionaryCredit}{" "}
          {ours.url && (
            <button type="button" className="cursor-pointer underline underline-offset-2 hover:text-foreground" onClick={() => onOpenLink(ours.url!)}>
              {ours.name}
            </button>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="py-2.5 text-destructive">
          {t[error]}
        </p>
      )}
      {removing && (
        <ConfirmDialog
          title={t.dictionaryRemoveTitle}
          name={removing.name}
          text={t.dictionaryRemoveText}
          action={t.packageRemove}
          t={t}
          onConfirm={() => remove(removing.id)}
          onClose={() => setRemoving(null)}
        />
      )}
    </SettingsCard>
  );
}

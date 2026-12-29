import { ArrowRightIcon } from "lucide-react";
import { NativeSelect } from "../../components/ui/native-select";
import type { UiLanguage } from "../../contracts";
import type { Messages } from "../../i18n";
import type { TranslatorId } from "../../translation/contracts";
import { type PickerStore, useTranslatorList } from "./TranslatorPicker";

/** What the balloon needs to show the languages and to change them. */
export interface Languages {
  /** Of the menus: the names of the languages are written in it. */
  menu: UiLanguage;
  /** `null`: back to the language of the text of the book. */
  onSource: (language: string | null) => void;
  onTarget: (language: string) => void;
}

interface LanguagePairProps extends Languages {
  backend: PickerStore;
  translator: TranslatorId;
  from: string | null;
  to: string;
  t: Messages;
}

/**
 * From which language to which. A target the chosen translator does not do is greyed out;
 * the language of the book is also of the voice and the dictionaries, so it is never.
 */
export function LanguagePair({ backend, translator, from, to, menu, onSource, onTarget, t }: LanguagePairProps) {
  const translators = useTranslatorList(backend);
  const chosen = translators.find(({ id }) => id === translator);
  const names = new Intl.DisplayNames([menu], { type: "language" });
  const nameOf = (tag: string) => names.of(tag) ?? tag;
  /** Every language some translator has, and the one in use. */
  const offered = (tags: string[], used: string | null) => [...new Set(used ? [...tags, used] : tags)].sort((a, b) => nameOf(a).localeCompare(nameOf(b), menu));
  const options = (tags: string[], used: string | null, has: string[] | undefined) =>
    offered(tags, used).map((tag) => (
      <option key={tag} value={tag} disabled={has !== undefined && tag !== used && !has.includes(tag)}>
        {nameOf(tag)}
      </option>
    ));

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <List label={t.bookLanguage} value={from ?? ""} onChoose={(tag) => onSource(tag === "auto" ? null : tag)}>
        {!from && <option value="">{t.anyLanguage}</option>}
        <option value="auto">{t.automaticLanguage}</option>
        {options(translators.flatMap((one) => one.from), from, undefined)}
      </List>
      <ArrowRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <List label={t.translationTarget} value={to} onChoose={onTarget}>
        {options(translators.flatMap((one) => one.to), to, chosen?.to)}
      </List>
    </div>
  );
}

function List({ label, value, onChoose, children }: { label: string; value: string; onChoose: (value: string) => void; children: React.ReactNode }) {
  return (
    <NativeSelect
      className="flex-1"
      aria-label={label}
      title={label}
      value={value}
      onChange={(event) => {
        // The arrows turn pages again, instead of changing the language.
        event.target.blur();
        onChoose(event.target.value);
      }}
    >
      {children}
    </NativeSelect>
  );
}

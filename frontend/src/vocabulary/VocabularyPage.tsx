import { SearchIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Input, InputGroup } from "../components/ui/input";
import { NativeSelect } from "../components/ui/native-select";
import type { UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { ConfirmDialog } from "../library/ConfirmDialog";
import { languageName } from "../library/query";
import type { VocabularyStore, VocabWord } from "./contracts";
import { ExportWords } from "./ExportWords";
import { ALL_WORDS, filterWords, type WordFilter } from "./filterWords";
import { useWords } from "./useWords";
import { WordRow } from "./WordRow";

interface Props {
  backend: VocabularyStore;
  /** Opens the book of a word at its passage. */
  onGo(word: VocabWord): void;
  /** Error from outside this screen. */
  error: MessageKey | null;
  language: UiLanguage;
  t: Messages;
  /** Opens the sidebar in a narrow window. */
  menu?: ReactNode;
}

/** The words saved to study. */
export function VocabularyPage({ backend, onGo, error, language, t, menu }: Props) {
  const { words, error: ownError, edit, setLearned, remove } = useWords(backend);
  const [filter, setFilter] = useState<WordFilter>(ALL_WORDS);
  const [deleting, setDeleting] = useState<VocabWord | null>(null);
  const applied = useMemo(() => stillThere(filter, words ?? []), [filter, words]);
  const shown = useMemo(() => filterWords(words ?? [], applied), [words, applied]);
  const problem = error ?? ownError;
  const actions = {
    onEdit: (word: VocabWord, translation: string, sentence: string) => edit(word.id, translation, sentence),
    onLearned: (word: VocabWord, learned: boolean) => void setLearned(word.id, learned),
    onDelete: setDeleting,
    onGo,
  };
  const nameOf = (tag: string) => (tag ? languageName(tag, language) : "");
  return (
    <main className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-8 pt-6 pb-12">
      <div className="flex items-center gap-3">
        {menu}
        <h1 className="text-2xl font-semibold tracking-tight">{t.vocabulary}</h1>
      </div>
      {problem && (
        <p role="alert" className="text-destructive">
          {t[problem]}
        </p>
      )}
      {words?.length === 0 && <p className="text-muted-foreground">{t.vocabularyEmpty}</p>}
      {words && words.length > 0 && (
        <>
          <ExportWords backend={backend} t={t} />
          <Filters words={words} filter={applied} onFilter={setFilter} nameOf={nameOf} t={t} />
          {shown.length === 0 && <p className="text-muted-foreground">{t.vocabularyNoneFound}</p>}
          <ul className="flex max-w-3xl flex-col gap-3">
            {shown.map((word) => (
              <WordRow key={word.id} word={word} language={nameOf(word.language)} actions={actions} t={t} />
            ))}
          </ul>
        </>
      )}
      {deleting && (
        <ConfirmDialog
          title={t.deleteWordTitle}
          name={deleting.word}
          text={t.deleteWordText}
          action={t.delete}
          t={t}
          onConfirm={async () => {
            await remove(deleting.id);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </main>
  );
}

/** A book or language with no word left is not a choice anymore. */
function stillThere(filter: WordFilter, words: VocabWord[]): WordFilter {
  const has = (field: "bookTitle" | "language", value: string) => words.some((word) => word[field] === value);
  return { ...filter, book: has("bookTitle", filter.book) ? filter.book : "", language: has("language", filter.language) ? filter.language : "" };
}

interface FiltersProps {
  words: VocabWord[];
  filter: WordFilter;
  onFilter(filter: WordFilter): void;
  nameOf(tag: string): string;
  t: Messages;
}

function Filters({ words, filter, onFilter, nameOf, t }: FiltersProps) {
  const books = [...new Set(words.map((word) => word.bookTitle))].sort((a, b) => a.localeCompare(b));
  const languages = [...new Set(words.map((word) => word.language).filter(Boolean))];
  const change = (fields: Partial<WordFilter>) => onFilter({ ...filter, ...fields });
  return (
    <div className="flex max-w-3xl flex-wrap items-center gap-2">
      <InputGroup className="min-w-48 flex-1">
        <SearchIcon />
        <Input type="search" aria-label={t.vocabularySearch} placeholder={t.vocabularySearch} value={filter.text} onChange={(event) => change({ text: event.target.value })} className="h-auto border-0 px-0" />
      </InputGroup>
      <NativeSelect aria-label={t.vocabularyBook} value={filter.book} onChange={(event) => change({ book: event.target.value })}>
        <option value="">{t.vocabularyAllBooks}</option>
        {books.map((book) => (
          <option key={book} value={book}>
            {book}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect aria-label={t.filterLanguage} value={filter.language} onChange={(event) => change({ language: event.target.value })}>
        <option value="">{t.vocabularyAllLanguages}</option>
        {languages.map((tag) => (
          <option key={tag} value={tag}>
            {nameOf(tag)}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect aria-label={t.vocabularyStatus} value={filter.status} onChange={(event) => change({ status: event.target.value as WordFilter["status"] })}>
        <option value="all">{t.vocabularyAllStatus}</option>
        <option value="learning">{t.vocabularyLearning}</option>
        <option value="learned">{t.vocabularyLearned}</option>
      </NativeSelect>
    </div>
  );
}

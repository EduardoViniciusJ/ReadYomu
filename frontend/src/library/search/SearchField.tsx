import { SearchIcon } from "lucide-react";
import { type FormEvent, type RefObject, useId } from "react";
import { InputGroup } from "../../components/ui/input";
import { Kbd } from "../../components/ui/kbd";
import type { Messages } from "../../i18n";
import { LIBRARY_KEYS } from "../../keys";

/** Rust refuses longer ones. */
const MAX_QUERY = 200;

interface SearchFieldProps {
  field: RefObject<HTMLInputElement | null>;
  text: string;
  /** Each letter: titles and authors are filtered at once. */
  onText: (text: string) => void;
  /** Enter: looks inside the books. */
  onSearch: () => void;
  t: Messages;
}

/** The only search of the library. */
export function SearchField({ field, text, onText, onSearch, t }: SearchFieldProps) {
  const hint = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch();
  };
  return (
    <form role="search" onSubmit={submit} className="max-w-130 min-w-0 flex-1">
      <InputGroup className="h-10 gap-2.5 rounded-lg px-3">
        <SearchIcon />
        <input
          ref={field}
          type="search"
          maxLength={MAX_QUERY}
          aria-label={t.search}
          aria-describedby={hint}
          aria-keyshortcuts="Control+F"
          placeholder={`${t.search}…`}
          value={text}
          onChange={(event) => onText(event.target.value)}
        />
        <span id={hint} className="sr-only">
          {t.searchHint}
        </span>
        <Kbd aria-hidden="true" className="bg-transparent font-normal">
          {LIBRARY_KEYS.search.shown}
        </Kbd>
      </InputGroup>
    </form>
  );
}

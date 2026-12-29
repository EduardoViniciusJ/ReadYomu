import { PlusIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import type { Messages } from "../../i18n";
import type { CitationForm, PageForm } from "./form";

/** The longest text and the most authors Rust takes. */
const MAX_TEXT = 500;
const MAX_AUTHORS = 20;

interface CitationFieldsProps {
  form: CitationForm;
  onForm: (form: CitationForm) => void;
  page: PageForm;
  onPage: (page: PageForm) => void;
  isPdf: boolean;
  t: Messages;
}

export function CitationFields({ form, onForm, page, onPage, isPdf, t }: CitationFieldsProps) {
  const set = (change: Partial<CitationForm>) => onForm({ ...form, ...change });
  const field = (label: string, key: Exclude<keyof CitationForm, "authors">, max = MAX_TEXT, wide = false) => (
    <Field label={label} wide={wide}>
      <Input value={form[key]} maxLength={max} onChange={(event) => set({ [key]: event.target.value })} />
    </Field>
  );
  const place = (label: string, key: keyof PageForm, max: number) => (
    <Field label={label} wide={key === "chapter"}>
      <Input value={page[key]} maxLength={max} onChange={(event) => onPage({ ...page, [key]: event.target.value })} />
    </Field>
  );
  return (
    <div className="grid grid-cols-2 gap-2">
      <Authors authors={form.authors} onAuthors={(authors) => set({ authors })} t={t} />
      {field(t.citeBookTitle, "title", MAX_TEXT, true)}
      {field(t.citeSubtitle, "subtitle", MAX_TEXT, true)}
      {field(t.citePlace, "place")}
      {field(t.citePublisher, "publisher")}
      {field(t.citeYear, "year", 4)}
      {field(t.citeEdition, "edition", 3)}
      {place(t.citePage, "first", 20)}
      {place(t.citePageLast, "last", 20)}
      {!page.first && !isPdf && place(t.citeChapter, "chapter", MAX_TEXT)}
      {isPdf && field(t.citeFirstSheet, "firstSheet", 6, true)}
    </div>
  );
}

function Authors({ authors, onAuthors, t }: { authors: CitationForm["authors"]; onAuthors: (authors: CitationForm["authors"]) => void; t: Messages }) {
  const change = (at: number, part: "family" | "given", value: string) =>
    onAuthors(authors.map((author, index) => (index === at ? { ...author, [part]: value } : author)));
  return (
    <div className="col-span-2 flex flex-col gap-2">
      {authors.map((author, at) => (
        <div key={at} className="flex items-end gap-2">
          <Field label={t.citeAuthorFamily}>
            <Input value={author.family} maxLength={MAX_TEXT} onChange={(event) => change(at, "family", event.target.value)} />
          </Field>
          <Field label={t.citeAuthorGiven}>
            <Input value={author.given} maxLength={MAX_TEXT} onChange={(event) => change(at, "given", event.target.value)} />
          </Field>
          {authors.length > 1 && (
            <Button type="button" variant="ghost" aria-label={`${t.citeRemoveAuthor} ${at + 1}`} onClick={() => onAuthors(authors.filter((_, index) => index !== at))}>
              <XIcon />
            </Button>
          )}
        </div>
      ))}
      {authors.length < MAX_AUTHORS && (
        <Button type="button" variant="ghost" className="self-start" onClick={() => onAuthors([...authors, { family: "", given: "" }])}>
          <PlusIcon />
          {t.citeAddAuthor}
        </Button>
      )}
    </div>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted-foreground ${wide ? "col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}

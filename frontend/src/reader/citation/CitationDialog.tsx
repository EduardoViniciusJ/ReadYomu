import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Dialog, DIALOG_BOX } from "../../components/ui/dialog";
import { NativeSelect } from "../../components/ui/native-select";
import type { Backend, CitationDraft, CitationStyle, Styled } from "../../contracts";
import type { Messages } from "../../i18n";
import { cn } from "../../lib/utils";
import { CitationFields } from "./CitationFields";
import { copyRich } from "./copyRich";
import { type CitationForm, citationOf, formOf, lastStyle, locatorOf, pageFormOf, pagesAsFound, pagesFrom, rememberStyle } from "./form";
import type { CitedPassage } from "./passage";
import { type Edit, PreviewBox, toCopy } from "./PreviewBox";
import { useKeysInside } from "./useKeysInside";
import { usePreview } from "./usePreview";
import { useSavedFields } from "./useSavedFields";

interface CitationDialogProps {
  backend: Backend;
  bookId: string;
  isPdf: boolean;
  passage: CitedPassage;
  draft: CitationDraft;
  onClose: () => void;
  t: Messages;
}

export function CitationDialog({ backend, bookId, isPdf, passage, draft, onClose, t }: CitationDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    // StrictMode runs this twice, and an open dialog cannot open again.
    if (element && !element.open) element.showModal();
  }, []);
  const [style, setStyle] = useState<CitationStyle>(lastStyle);
  const [form, setForm] = useState(() => formOf(draft.citation));
  const [page, setPage] = useState(() => pageFormOf(draft.locator));
  const [sheet, setSheet] = useState(draft.sheet);
  const [pageTyped, setPageTyped] = useState(false);
  const [quoteEdit, setQuoteEdit] = useState<Edit | null>(null);
  const [referenceEdit, setReferenceEdit] = useState<Edit | null>(null);
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const copying = useRef(false);
  const { save, unsaved, saveError } = useSavedFields(backend, bookId);
  const request = { citation: citationOf(form), style, quote: passage.quote, locator: locatorOf(page) };
  const preview = usePreview(backend, bookId, request);

  const changeForm = (next: CitationForm) => {
    setForm(next);
    save(citationOf(next));
    setCopied(null);
    // The sheet the user names as page 1 numbers this passage too.
    if (next.firstSheet === form.firstSheet || !passage.sheets || pageTyped) return;
    const numbered = pagesFrom(passage.sheets, next.firstSheet);
    // Never back to what was counted from the sheet saved before.
    const found = numbered ? { page: numbered, sheet: false } : pagesAsFound(passage.printed, passage.sheets);
    setPage(found.page);
    setSheet(found.sheet);
  };
  const changeStyle = (next: CitationStyle) => {
    setStyle(next);
    rememberStyle(next);
    setCopied(null);
  };
  const copy = (styled: Styled | null) => {
    // A double click copies once.
    if (!styled || copying.current) return;
    copying.current = true;
    copyRich(styled)
      .then(
        () => setCopied("ok"),
        () => setCopied("failed"),
      )
      .finally(() => (copying.current = false));
  };
  const correct = (set: (edit: Edit | null) => void) => (edit: Edit | null) => {
    set(edit);
    setCopied(null);
  };
  const edited = quoteEdit !== null || referenceEdit !== null;
  const close = () => (edited && !asking ? setAsking(true) : onClose());
  // Esc over the question goes back: only its button discards.
  const escape = () => (asking ? setAsking(false) : close());
  useKeysInside(dialog, escape);
  // A second Esc closes a dialog whatever the page says: the correction must not go with it.
  const closed = () => {
    if (!edited) return onClose();
    dialog.current?.showModal();
    setAsking(true);
  };
  const ready = (edit: Edit | null) => edit !== null || (preview.current && preview.citation !== null);

  return (
    <Dialog
      ref={dialog}
      // With the role written out, the keys of the reader leave what is typed here alone.
      role="dialog"
      aria-label={t.citeTitle}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        escape();
      }}
      onClose={closed}
    >
      <form
        className={cn(DIALOG_BOX, "flex max-h-full max-w-lg flex-col gap-3 overflow-y-auto p-5")}
        data-unsaved={unsaved || pageTyped || edited}
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">{t.citeTitle}</h2>
          <label className="flex items-center gap-2 text-sm">
            {t.citeStyle}
            <NativeSelect value={style} onChange={(event) => changeStyle(event.target.value as CitationStyle)}>
              <option value="abnt">ABNT</option>
              <option value="apa">APA</option>
            </NativeSelect>
          </label>
        </div>
        {!draft.saved && <p className="text-xs text-muted-foreground">{t.citeSuggestion}</p>}
        <CitationFields
          form={form}
          onForm={changeForm}
          page={page}
          onPage={(next) => {
            setPage(next);
            setPageTyped(true);
            setSheet(false);
            setCopied(null);
          }}
          isPdf={isPdf}
          t={t}
        />
        {sheet && page.first && <p role="note" className="rounded-md bg-muted p-2 text-sm">{t.citeSheetNotice}</p>}
        <PreviewBox label={t.citeQuotationPreview} made={preview.citation?.quotation ?? null} edit={quoteEdit} onEdit={correct(setQuoteEdit)} t={t} />
        <PreviewBox label={t.citeReferencePreview} made={preview.citation?.reference ?? null} edit={referenceEdit} onEdit={correct(setReferenceEdit)} t={t} />
        {preview.current && preview.error && <p role="status" className="text-sm text-muted-foreground">{t[preview.error]}</p>}
        {saveError && <p role="alert" className="text-sm text-destructive">{t[saveError]}</p>}
        {/* Always in sight: the fields above may need scrolling. */}
        <div className="sticky -bottom-5 -mx-5 -mb-5 flex flex-col gap-2 border-t border-border bg-background px-5 py-3">
          {copied && (
            <p role="status" className="text-sm">
              {copied === "ok" ? t.citeCopied : t.citeCopyFailed}
            </p>
          )}
          {asking ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <p className="mr-auto text-sm">{t.citeDiscard}</p>
              <Button type="button" variant="ghost" autoFocus onClick={() => setAsking(false)}>
                {t.citeKeep}
              </Button>
              <Button type="button" variant="destructive" onClick={onClose}>
                {t.citeDiscardConfirm}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={close}>
                {t.citeClose}
              </Button>
              <Button type="button" variant="outline" disabled={!ready(referenceEdit)} onClick={() => copy(toCopy(preview.citation?.reference ?? null, referenceEdit))}>
                {t.citeCopyReference}
              </Button>
              <Button type="button" variant="default" disabled={!ready(quoteEdit)} onClick={() => copy(toCopy(preview.citation?.quotation ?? null, quoteEdit))}>
                {t.citeCopy}
              </Button>
            </div>
          )}
        </div>
      </form>
    </Dialog>
  );
}

import { Textarea } from "../../components/ui/input";
import type { Styled } from "../../contracts";
import type { Messages } from "../../i18n";

/** What the user wrote over a preview, and what the preview said when they did. */
export interface Edit {
  text: string;
  over: string;
}

interface PreviewBoxProps {
  label: string;
  made: Styled | null;
  edit: Edit | null;
  onEdit: (edit: Edit | null) => void;
  t: Messages;
}

/** A preview the user may correct. A correction is never thrown away by itself. */
export function PreviewBox({ label, made, edit, onEdit, t }: PreviewBoxProps) {
  const text = edit?.text ?? made?.text ?? "";
  const stale = edit !== null && made !== null && edit.over !== made.text;
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {label}
        <Textarea
          rows={3}
          value={text}
          disabled={!made && !edit}
          onChange={(event) => onEdit({ text: event.target.value, over: edit?.over ?? made?.text ?? "" })}
        />
      </label>
      {edit && <p className="text-xs text-muted-foreground">{t.citeEdited}</p>}
      {edit && (
        <p className="flex flex-wrap items-center gap-2 text-xs">
          {stale && <span role="status">{t.citeStale}</span>}
          <button type="button" className="underline" onClick={() => onEdit(null)}>
            {t.citeRedo}
          </button>
        </p>
      )}
    </div>
  );
}

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** What goes to the clipboard: the correction, as plain text, when there is one. */
export function toCopy(made: Styled | null, edit: Edit | null): Styled | null {
  return edit ? { text: edit.text, html: `<p>${escaped(edit.text)}</p>` } : made;
}

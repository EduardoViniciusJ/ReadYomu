import type { ReactNode } from "react";
import { Button } from "../components/ui/button";
import type { Messages } from "../i18n";
import type { useBookLink } from "./useBookLink";

/** Why a link did not open, or what it would lose. */
export function BookLinkNotice({ link, t }: { link: ReturnType<typeof useBookLink>; t: Messages }) {
  if (link.held)
    return (
      <Box text={t.bookLinkUnsaved}>
        <Button variant="ghost" size="xs" onClick={link.cancel}>
          {t.cancel}
        </Button>
        <Button variant="default" size="xs" onClick={link.openAnyway}>
          {t.bookLinkOpenAnyway}
        </Button>
      </Box>
    );
  if (!link.problem) return null;
  return (
    <Box text={t[link.problem]}>
      <Button variant="ghost" size="xs" onClick={link.dismiss}>
        {t.close}
      </Button>
    </Box>
  );
}

function Box({ text, children }: { text: string; children: ReactNode }) {
  return (
    // Clickable even while a menu of the screen below holds the pointer.
    <div role="alert" className="pointer-events-auto fixed bottom-14 left-4 z-[60] flex w-80 flex-col gap-2 rounded-lg border border-border bg-card p-4 text-sm text-foreground shadow-lg">
      <p>{text}</p>
      <div className="flex justify-end gap-2">{children}</div>
    </div>
  );
}

import { useCallback, useState } from "react";
import type { Backend } from "../contracts";
import type { Messages } from "../i18n";
import { LinkDialog, webLink } from "./LinkDialog";

/** The links that leave the book: asks before opening one in the browser. */
export function useExternalLinks(backend: Backend, onOpening: () => void, onError: (reason: unknown) => void, t: Messages) {
  const [link, setLink] = useState<string | null>(null);
  // Links of other kinds (mail, files) do nothing.
  const onExternalLink = useCallback((href: string) => setLink(webLink(href)), []);
  const open = () => {
    onOpening();
    if (link) backend.openExternalLink(link).catch(onError);
    setLink(null);
  };
  const dialog = link && <LinkDialog url={link} onOpen={open} onClose={() => setLink(null)} t={t} />;
  return { asking: link !== null, onExternalLink, dialog };
}

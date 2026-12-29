// The quote and the reference as the fields stand now.
import { useEffect, useRef, useState } from "react";
import type { Backend, Citation, CitationRequest } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";

interface Preview {
  /** Of which request it is, to know whether it is still the one of the fields. */
  key: string;
  citation: Citation | null;
  error: MessageKey | null;
}

export function usePreview(backend: Backend, bookId: string, request: CitationRequest | null) {
  const [preview, setPreview] = useState<Preview>({ key: "", citation: null, error: null });
  const key = request ? JSON.stringify(request) : "";
  /** Answers may come out of order: only the one of the last request counts. */
  const latest = useRef(key);
  latest.current = key;
  useEffect(() => {
    if (!key) return;
    const answer = (citation: Citation | null, error: MessageKey | null) => {
      if (latest.current === key) setPreview({ key, citation, error });
    };
    backend.formatCitation(bookId, JSON.parse(key) as CitationRequest).then(
      (citation) => answer(citation, null),
      (reason) => answer(null, errorKey(reason)),
    );
  }, [backend, bookId, key]);
  return { ...preview, current: preview.key === key };
}

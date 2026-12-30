import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { keepPictures, type Pictures } from "../canvas/pictures";
import type { Backend, BookSummary } from "../contracts";

const Covers = createContext<Pictures | null>(null);

/** The covers of the books, read once each and kept from one screen to the next. */
export function CoversProvider({ backend, children }: { backend: Pick<Backend, "readBookCover">; children: ReactNode }) {
  const covers = useMemo(() => keepPictures((id) => backend.readBookCover(id)), [backend]);
  useEffect(() => () => covers.forget(), [covers]);
  return <Covers value={covers}>{children}</Covers>;
}

interface ShownCover {
  /** `null` while it is read. */
  address: string | null;
  /** There is none to show: draw one. */
  failed: boolean;
}

export function useCover({ id, hasCover }: BookSummary): ShownCover {
  const covers = useContext(Covers);
  const [read, setRead] = useState<ShownCover & { id: string }>();
  useEffect(() => {
    if (!hasCover || !covers) return;
    let gone = false;
    const show = (address: string | null) => {
      if (!gone) setRead({ id, address, failed: !address });
    };
    covers.take(id).then(show, () => show(null));
    return () => {
      gone = true;
      covers.leave(id);
    };
  }, [covers, hasCover, id]);
  if (!hasCover || !covers) return { address: null, failed: true };
  return read?.id === id ? read : { address: null, failed: false };
}

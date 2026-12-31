import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { keepPictures, type Pictures } from "../canvas/pictures";
import type { Backend, BookSummary, OpeningParagraph } from "../contracts";

type CoverSource = Pick<Backend, "readBookCover" | "readBookOpening">;
type ReadOpening = (id: string) => Promise<OpeningParagraph[]>;

const Covers = createContext<Pictures | null>(null);
const Openings = createContext<ReadOpening | null>(null);

/** The covers of the books, read once each and kept from one screen to the next. */
export function CoversProvider({ backend, children }: { backend: CoverSource; children: ReactNode }) {
  const covers = useMemo(() => keepPictures((id) => backend.readBookCover(id)), [backend]);
  useEffect(() => () => covers.forget(), [covers]);
  const openings = useMemo(() => keepOpenings((id) => backend.readBookOpening(id)), [backend]);
  return (
    <Covers value={covers}>
      <Openings value={openings}>{children}</Openings>
    </Covers>
  );
}

/** How many first pages stay in memory, about 1.5 KB each. */
const KEPT_OPENINGS = 200;

/** Each first page is read once; one that failed is tried again by the next cover. */
function keepOpenings(read: ReadOpening): ReadOpening {
  const known = new Map<string, Promise<OpeningParagraph[]>>();
  return (id) => {
    const old = known.get(id);
    if (old) return old;
    const opening = (async () => read(id))();
    known.set(id, opening);
    opening.catch(() => known.delete(id));
    const [oldest] = known.keys();
    if (known.size > KEPT_OPENINGS && oldest) known.delete(oldest);
    return opening;
  };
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

const NO_TEXT: OpeningParagraph[] = [];

/** How the book starts: `null` while it is read, empty if there is nothing to show. */
export function useOpening({ id, format }: BookSummary): OpeningParagraph[] | null {
  const openings = useContext(Openings);
  const [read, setRead] = useState<{ id: string; opening: OpeningParagraph[] }>();
  const none = !openings || format === "pdf";
  useEffect(() => {
    if (none) return;
    let gone = false;
    const show = (opening: OpeningParagraph[]) => {
      if (!gone) setRead({ id, opening });
    };
    openings(id).then(show, () => show(NO_TEXT));
    return () => {
      gone = true;
    };
  }, [openings, none, id]);
  if (none) return NO_TEXT;
  return read?.id === id ? read.opening : null;
}

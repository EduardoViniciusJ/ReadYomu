import type { ReactNode, SyntheticEvent } from "react";
import type { BookSummary, OpeningParagraph } from "../contracts";
import { useCover, useOpening } from "./covers";

/** Same book, same look: the number depends only on the text. */
function pick(text: string, options: number): number {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
  // The high bits are the well mixed ones.
  return (hash >>> 16) % options;
}

const TONES = 10;

/** In a cover of 200 × 300; the title is above 165, so nothing here is behind it. */
const DRAWINGS: ReactNode[] = [
  // A sun over the horizon.
  <>
    <circle className="b" cx="136" cy="232" r="46" />
    <path className="a" d="M0 246h200v54H0z" />
  </>,
  // Hills.
  <>
    <path className="b" d="M96 300 158 178l62 122z" />
    <path className="a" d="M-20 300 62 200l82 100z" />
  </>,
  // Arches, one inside the other.
  <>
    <path className="a" d="M40 300v-62a60 60 0 0 1 120 0v62z" />
    <path className="b" d="M70 300v-60a30 30 0 0 1 60 0v60z" />
  </>,
  // Books standing on a shelf.
  <>
    <path className="a" d="M18 196h22v88H18zM74 180h18v104H74zM126 204h26v80h-26z" />
    <path className="b" d="M44 212h26v72H44zM96 192h26v92H96zM156 186h20v98h-20z" />
    <path className="a" d="M0 284h200v16H0z" />
  </>,
  // Quarter circles in a grid.
  <>
    <path className="a" d="M0 200a50 50 0 0 0 50 50H0zM100 250a50 50 0 0 1 50-50v50zM50 300a50 50 0 0 1 50-50v50zM150 250a50 50 0 0 0 50 50h-50z" />
    <path className="b" d="M50 200h50a50 50 0 0 1-50 50zM150 200h50v50a50 50 0 0 1-50-50zM0 250h50a50 50 0 0 1-50 50zM100 250a50 50 0 0 0 50 50h-50z" />
  </>,
  // Waves.
  <>
    <path className="b" d="M0 212q25-24 50 0t50 0 50 0 50 0v88H0z" />
    <path className="a" d="M0 250q25-24 50 0t50 0 50 0 50 0v50H0z" />
  </>,
  // A moon and its stripes.
  <>
    <circle className="a" cx="62" cy="242" r="50" />
    <path className="b" d="M100 200h100v10H100zM112 222h88v10h-88zM114 244h86v10h-86zM108 266h92v10h-92z" />
  </>,
];

/**
 * The cover the book brought, its first page, or a drawn one. Decorative: the same text
 * is always next to it. The parent sets the width.
 */
export function BookCover(props: { book: BookSummary; blank?: boolean }) {
  const { address, failed } = useCover(props.book);
  if (failed) return <FirstPage {...props} />;
  return (
    <div aria-hidden="true" className="cover bg-muted p-0">
      {address && <img src={address} alt="" draggable={false} className="cover-picture" onLoad={markWide} />}
    </div>
  );
}

function FirstPage(props: { book: BookSummary; blank?: boolean }) {
  const opening = useOpening(props.book);
  if (opening === null) return <div aria-hidden="true" className="cover bg-muted p-0" />;
  if (opening.length === 0) return <DrawnCover {...props} />;
  return <Sheet paragraphs={opening} />;
}

/** Less text than this is a title page, not the start of a chapter. */
const TITLE_PAGE_CHARS = 300;

/** The start of the text on white paper, as the first page of a PDF. */
function Sheet({ paragraphs }: { paragraphs: OpeningParagraph[] }) {
  const chars = paragraphs.reduce((sum, { text }) => sum + text.length, 0);
  return (
    <div aria-hidden="true" className="cover p-0">
      <div className="cover-sheet" data-title-page={chars < TITLE_PAGE_CHARS || undefined}>
        {paragraphs.map(({ heading, text }, index) => (
          <p key={index} dir="auto" data-heading={heading || undefined}>
            {text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** A picture wider than this for its height would lose too much to the shape of the card. */
const WIDEST_FILLING = 0.85;

/** A slide or a square cover is shown whole, as a sheet lying on the card (components.css). */
function markWide({ currentTarget: image }: SyntheticEvent<HTMLImageElement>) {
  image.toggleAttribute("data-wide", image.naturalWidth > image.naturalHeight * WIDEST_FILLING);
}

function DrawnCover({ book, blank = false }: { book: BookSummary; blank?: boolean }) {
  return (
    <div aria-hidden="true" className="cover" data-tone={pick(book.id, TONES)} data-type={pick(`${book.title} type`, 2)}>
      <svg viewBox={blank ? "0 165 200 135" : "0 0 200 300"} preserveAspectRatio="xMidYMax slice" className="cover-art">
        {DRAWINGS[pick(book.title, DRAWINGS.length)]}
      </svg>
      {!blank && (
        <>
          <p className="cover-author">{book.author}</p>
          <p className="cover-title">{book.title}</p>
        </>
      )}
    </div>
  );
}

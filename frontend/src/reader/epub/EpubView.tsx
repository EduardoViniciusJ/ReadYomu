import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import "../../vendor/foliate-js/view.js";
import type { ArrivedBy } from "../../contracts";
import type { FoliateRelocate, FoliateTocItem, FoliateView } from "../../vendor/foliate-js/view.js";
import { openErrorKey } from "../../errors";
import { NoteMarks } from "../annotations/NoteMarks";
import { positionSaver } from "../position";
import type { BookPages } from "../pages";
import { clearMark, markRange, offsetOf, rangeAt, rangeNear } from "../textMatch";
import type { BookLocation, BookPlace, BookViewControls, BookViewProps, TocItem } from "../types";
import { EpubAnnotations, type NoteMark } from "./annotations";
import { bookStyle } from "./bookStyle";
import { BlobUrls, openEpub, openText, pagesOf } from "./books";
import { type ColumnLayout, columnLayout } from "./columns";
import { pageColors } from "./pageColors";
import type { Places } from "./places";
import { protectPage } from "./protect";

const SAVE_DELAY_MS = 1000;
/** A chapter foliate cannot lay out (pure SVG, T10) would otherwise hang forever. */
const TIMEOUT_MS = 20_000;

/** EPUB and TXT through foliate-js, in a sandboxed iframe without scripts. */
export function EpubView(props: BookViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const opened = useRef<FoliateView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const { backend, book, settings, highlights, notes, onAnnotation, t } = props;
  const annotations = useRef<EpubAnnotations | null>(null);
  const [noteMarks, setNoteMarks] = useState<NoteMark[]>([]);
  // How wide the text is: for the highlights on screen and the marks of the notes beside it.
  const [textWidth, setTextWidth] = useState(settings.columnWidth);
  const textWidthNow = useRef(textWidth);
  const laidOut = useRef("");
  const layOut = useCallback((view: FoliateView) => {
    const { settings: current } = latest.current;
    const layout = columnLayout(current.columns, current.columnWidth, view.getBoundingClientRect().width);
    const key = `${layout.count} ${layout.inlineSize} ${layout.gap}`;
    textWidthNow.current = layout.textWidth;
    setTextWidth(layout.textWidth);
    if (key === laidOut.current) return;
    laidOut.current = key;
    applyLayout(view, layout);
  }, []);
  const updateMarks = useCallback(() => {
    const top = host.current?.getBoundingClientRect().top ?? 0;
    setNoteMarks((annotations.current?.noteMarks() ?? []).map((mark) => ({ ...mark, top: mark.top - top })));
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const urls = new BlobUrls();
    const view = document.createElement("foliate-view") as FoliateView;
    const saver = positionSaver(
      (position) =>
        backend.saveReadingPosition(book.id, position).catch((reason: unknown) => {
          latest.current.onError("errorPositionNotSaved");
          // Whoever waits for the save ("read up to here") must know it failed.
          throw reason;
        }),
      SAVE_DELAY_MS,
    );
    let closed = false;
    let places: Places | null = null;
    let here: BookPlace | null = null;
    let arrivedBy: ArrivedBy = "reading";
    let pages: BookPages | null = null;
    let shown: (Omit<BookLocation, "page"> & { marker: FoliateTocItem | null }) | null = null;
    // What the user asked for with "Go to". The screen rarely starts right there, so the
    // numbers would be off by one: they stay as asked while the book stays in that place.
    let asked: Asked | null = null;
    const report = () => {
      if (closed || !shown) return;
      const { marker, ...location } = shown;
      const atEnd = pages?.approximate && location.progress > 0.9999;
      const current = asked?.page ?? (atEnd ? pages?.last : pages?.at(location.visible.start, marker)) ?? null;
      latest.current.onLocation({
        ...location,
        progress: asked?.progress ?? location.progress,
        page: pages && { current, last: pages.last, approximate: pages.approximate },
      });
    };
    const fail = () => {
      if (!closed) latest.current.onError("errorBookNotOpened");
    };
    const guard = (step: Promise<unknown>) => void withTimeout(step).catch(fail);
    const jump = (go: () => Promise<unknown> | undefined, wanted: Asked | null = null) => {
      arrivedBy = "jump";
      asked = wanted;
      const arrived = () => {
        arrivedBy = "reading";
      };
      guard(Promise.resolve(go()).finally(arrived));
    };
    const controls: BookViewControls = {
      goLeft: () => guard(view.goLeft()),
      goRight: () => guard(view.goRight()),
      goTo: (href) => jump(() => view.goTo(href)),
      goToProgress: (progress) => jump(() => view.goToFraction(progress), { progress }),
      goToPage: (typed) => {
        const found = pages?.find(typed);
        if (!found) return false;
        const { page, target } = found;
        if (typeof target === "string") jump(() => view.goTo(target), { page });
        else {
          const place = places?.find(target);
          if (!place) return false;
          const anchor = (doc: Document) => rangeAt(doc.body, place.offset, place.offset + 1);
          jump(() => view.renderer?.goTo({ index: place.index, anchor }), { page });
        }
        return true;
      },
      goToPlace: ({ cfi }) => jump(() => view.goTo(cfi)),
      place: () => here,
      savePosition: () => saver.flush(),
      show: ({ locator, snippet }) => {
        const place = places?.find(locator);
        if (!place) return;
        const anchor = (doc: Document) => {
          const found = rangeNear(doc.body, snippet.match, place.offset);
          if (found) markRange(found);
          return found ?? rangeAt(doc.body, place.offset, place.offset);
        };
        jump(() => view.renderer?.goTo({ index: place.index, anchor }));
      },
      clearMark: () => {
        for (const { doc } of view.renderer?.getContents() ?? []) clearMark(doc);
      },
      clearSelection: () => annotations.current?.clearSelection(),
      focus: () => view.renderer?.focusView?.(),
      nextHighlight: (id) => annotations.current?.nextHighlight(id) ?? null,
    };

    view.addEventListener("load", (event) => {
      const { doc } = (event as CustomEvent<{ doc: Document }>).detail;
      protectPage(doc);
      annotations.current?.watch(doc);
    });
    // A link inside the book: the same jump as the table of contents.
    view.addEventListener("link", (event) => {
      event.preventDefault();
      controls.goTo((event as CustomEvent<{ href: string }>).detail.href);
    });
    view.addEventListener("external-link", (event) => {
      event.preventDefault();
      latest.current.onExternalLink((event as CustomEvent<{ href_: string }>).detail.href_);
    });
    view.addEventListener("relocate", (event) => {
      const { fraction, cfi, tocItem, pageItem, range } = (event as CustomEvent<FoliateRelocate>).detail;
      if (!places) return;
      const { visibleEnd, ...start } = onScreen(view, places, range ?? null);
      here = { cfi, ...start, quote: range?.toString() ?? "" };
      const spot = `${start.segment}:${start.offset}`;
      if (asked && arrivedBy === "jump") asked.spot = spot;
      else if (asked?.spot !== spot) asked = null;
      shown = {
        progress: fraction,
        chapter: tocItem?.label?.trim() || null,
        tocHref: tocItem?.href ?? null,
        visible: { start, end: visibleEnd },
        marker: pageItem ?? null,
      };
      report();
      saver.push({ cfi, progress: fraction, arrivedBy, ...start, visibleEnd });
      annotations.current?.moved();
      updateMarks();
    });
    element.append(view);
    // "Auto" makes two columns once the window is wide enough.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => opened.current && layOut(opened.current));
    resized?.observe(view);

    const open = async () => {
      const opening = book.format === "txt" ? openText(backend, book, urls) : openEpub(backend, book.id, urls);
      const [content, saved] = await Promise.all([opening, backend.getReadingPosition(book.id)]);
      if (closed) return;
      places = content.places;
      annotations.current = new EpubAnnotations(view, places, book.format, () => textWidthNow.current, () => latest.current);
      annotations.current.update(latest.current.highlights, latest.current.notes);
      await withTimeout(view.open(content.book));
      if (closed) return;
      opened.current = view;
      laidOut.current = "";
      layOut(view);
      view.renderer?.setStyles?.(bookStyle(latest.current.settings));
      await withTimeout(view.init({ lastLocation: saved?.cfi || null, showTextStart: true }));
      if (closed) return;
      const toc = tocOf(content.book.toc ?? []);
      latest.current.onReady(toc, controls);
      // After the book is on screen: without pages, there is still the percentage.
      pages = await content.pages(() => closed).catch(() => null);
      report();
      if (!pages || toc.length === 0) return;
      const found = await pagesOf(content.book, places, pages, hrefsOf(toc), () => closed).catch(() => null);
      if (!closed && found && found.size > 0) latest.current.onToc(withPages(toc, found));
    };
    open().catch((reason: unknown) => {
      if (!closed) latest.current.onError(openErrorKey(reason));
    });

    return () => {
      closed = true;
      resized?.disconnect();
      opened.current = null;
      annotations.current?.close();
      annotations.current = null;
      saver.flush();
      view.close();
      view.remove();
      urls.revokeAll();
    };
  }, [backend, book, updateMarks, layOut]);

  useEffect(() => {
    if (!opened.current) return;
    layOut(opened.current);
    opened.current.renderer?.setStyles?.(bookStyle(settings));
  }, [settings, layOut]);

  useEffect(() => {
    annotations.current?.update(highlights, notes);
    updateMarks();
  }, [highlights, notes, updateMarks]);

  // React sets the colors through the CSSOM, which the CSP (no inline style) allows.
  const colors = pageColors(settings);
  const custom = settings.pageTheme === "custom";
  const style = {
    background: colors.background,
    // The themes have theirs in styles.css.
    ...(custom && { "--highlight-opacity": String(colors.highlightOpacity), "--highlight-blend": colors.highlightBlend }),
  } as CSSProperties;
  // In the margin, right before the text.
  const marksLeft = `calc(50% - min(${textWidth}px, 100% - 6rem) / 2 - 2.5rem)`;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-page-theme={settings.pageTheme} style={style}>
      <div ref={host} className="reader-view min-h-0 flex-1 px-12" />
      <NoteMarks marks={noteMarks} left={marksLeft} onOpen={onAnnotation} t={t} />
    </div>
  );
}

interface Asked {
  page?: string;
  progress?: number;
  /** Where the book stopped. */
  spot?: string;
}

/** foliate takes the columns as attributes and applies them through the CSSOM. */
function applyLayout({ renderer }: FoliateView, { count, inlineSize, gap }: ColumnLayout) {
  renderer?.setAttribute("max-column-count", String(count));
  renderer?.setAttribute("gap", gap);
  renderer?.setAttribute("max-inline-size", `${inlineSize}px`);
}

/** First and last point of the page on screen, as Rust counts them. */
function onScreen(view: FoliateView, places: Places, range: Range | null) {
  const { index = 0, doc } = view.renderer?.getContents()[0] ?? {};
  const body = doc?.body;
  const start = body && range ? offsetOf(body, range.startContainer, range.startOffset) : 0;
  const end = body && range ? offsetOf(body, range.endContainer, range.endOffset) : start;
  return { ...places.locate({ index, offset: start }), visibleEnd: places.locate({ index, offset: end }) };
}

function tocOf(items: FoliateTocItem[]): TocItem[] {
  return items.map(({ label, href, subitems }) => ({ label, href, subitems: subitems ? tocOf(subitems) : undefined }));
}

function hrefsOf(items: TocItem[]): string[] {
  return items.flatMap(({ href, subitems }) => [href, ...hrefsOf(subitems ?? [])]);
}

function withPages(items: TocItem[], pages: Map<string, string>): TocItem[] {
  return items.map((item) => ({ ...item, page: pages.get(item.href) ?? null, subitems: item.subitems && withPages(item.subitems, pages) }));
}

function withTimeout<T>(step: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
    step.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

import { type CSSProperties, useCallback, useEffect, useRef, useState, useMemo } from "react";
import "../../vendor/foliate-js/view.js";
import type { ArrivedBy, NotePlace } from "../../contracts";
import type { FoliateRelocate, FoliateTocItem, FoliateView } from "../../vendor/foliate-js/view.js";
import { openErrorKey } from "../../errors";
import { NoteMarks } from "../annotations/NoteMarks";
import { epubProgress } from "../highlightNav/epubProgress";
import { positionSaver } from "../position";
import { PreviewPopover, TextPreview } from "../PreviewPopover";
import { useHoverPreview } from "../useHoverPreview";
import type { BookPages } from "../pages";
import { epubSpeech } from "../speech/epubSpeech";
import { epubSpeed } from "../speed/epubSpeed";
import { clearMark, markRange, offsetOf, rangeAt, rangeNear } from "../textMatch";
import { sideAt } from "../sideClick";
import { withStarts } from "../tocProgress";
import type { BookLocation, BookPlace, BookViewControls, BookViewProps, TocItem } from "../types";
import { EpubAnnotations, type NoteMark } from "./annotations";
import { bookScale } from "../bookScale";
import { useUiScale } from "../uiScale";
import { bookStyle } from "./bookStyle";
import { BlobUrls, type OpenBook, openEpub, openText, pagesOf } from "./books";
import { clearOfBars, type ColumnLayout, columnLayout } from "./columns";
import { edgeTurns } from "./edgeTurns";
import { footnoteOf } from "./footnotes";
import { hoveredLink } from "./hoveredLink";
import { type LinkPreview, previewOf } from "./preview";
import { paintLines } from "./lines";
import { onNewLines } from "./lines/lineCount";
import { pageColors } from "./pageColors";
import type { Places } from "./places";
import { protectPage } from "./protect";
import { textOfRange } from "./rangeText";
import { topOfScreen } from "./topOfScreen";
import { followPointer } from "../comfort/followPointer";
import { textAt } from "../translate/textAt";
import { watchText } from "../translate/watchText";

const SAVE_DELAY_MS = 1000;
/** A chapter foliate cannot lay out (pure SVG, T10) would otherwise hang forever. */
const TIMEOUT_MS = 20_000;

/** EPUB and TXT through foliate-js, in a sandboxed iframe without scripts. */
export function EpubView(props: BookViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const opened = useRef<FoliateView | null>(null);
  // What is drawn: the letter, margin and width stay the same whatever the size of the interface.
  const uiScale = useUiScale();
  const settings = useMemo(() => bookScale(props.settings, uiScale), [props.settings, uiScale]);
  const latest = useRef(props);
  latest.current = { ...props, settings };
  const { backend, book, highlights, notes, onAnnotation, underBars = false, t } = props;
  const annotations = useRef<EpubAnnotations | null>(null);
  const { shown: preview, hover } = useHoverPreview<LinkPreview>();
  const [noteMarks, setNoteMarks] = useState<NoteMark[]>([]);
  // How wide the text is: for the highlights on screen and the marks of the notes beside it.
  const [textWidth, setTextWidth] = useState(settings.columnWidth);
  const textWidthNow = useRef(textWidth);
  const laidOut = useRef("");
  /** Redoes the colors of the lines for what is on screen. */
  const recolorLines = useRef(() => {});
  /** The text took another shape: the lines on screen are others. */
  const newLines = useCallback((view: FoliateView) => {
    for (const { doc } of view.renderer?.getContents() ?? []) onNewLines(doc, () => recolorLines.current());
  }, []);
  const layOut = useCallback((view: FoliateView) => {
    const { settings: current, underBars = false } = latest.current;
    const scrolled = current.textFlow === "scroll";
    const margin = current.pageMargin;
    const { width } = view.getBoundingClientRect();
    // Scrolling, the margin is inside the page (bookStyle.ts), so the scroll bar stays at the edge.
    const layout = scrolled ? columnLayout("one", current.columnWidth, width - 2 * margin) : columnLayout(current.columns, current.columnWidth, width);
    const above = underBars ? clearOfBars(margin) : margin;
    const key = `${layout.count} ${layout.inlineSize} ${layout.gap} ${scrolled} ${margin} ${above}`;
    textWidthNow.current = layout.textWidth;
    setTextWidth(layout.textWidth);
    if (key === laidOut.current) return;
    laidOut.current = key;
    applyLayout(view, layout, scrolled ? 0 : above);
    view.renderer?.setAttribute("flow", scrolled ? "scrolled" : "paginated");
    newLines(view);
  }, [newLines]);
  const updateMarks = useCallback(() => {
    const top = host.current?.getBoundingClientRect().top ?? 0;
    setNoteMarks((annotations.current?.noteMarks() ?? []).map((mark) => ({ ...mark, top: mark.top - top })));
  }, []);

  /** A click near the left or right edge turns the page; the others are for the reader. */
  const turnAt = useCallback((x: number) => {
    const { clickToTurn, textFlow } = latest.current.settings;
    const { left, width } = host.current?.getBoundingClientRect() ?? new DOMRect();
    const side = clickToTurn && textFlow === "pages" ? sideAt(x - left, width) : null;
    if (!side) return latest.current.onPageClick?.("single");
    latest.current.onMoved?.();
    void (side === "left" ? opened.current?.goLeft() : opened.current?.goRight());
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
    const watch = watchText({
      watcher: () => latest.current.textWatcher,
      find: (doc, point, paragraph) => {
        const text = textAt(doc, point, { language: latest.current.textLanguage ?? null, paragraph });
        if (!text) return null;
        const { spot } = text;
        const place = (): NotePlace | null => {
          const index = view.renderer?.getContents().find((page) => page.doc === doc)?.index;
          if (index === undefined || !places) return null;
          const offset = offsetOf(doc.body, spot.startContainer, spot.startOffset);
          return { ...places.locate({ index, offset }), anchor: { cfi: view.getCFI(index, spot) } };
        };
        return { ...text, rect: frameRect(doc, text.rect), place };
      },
      paragraphs: true,
    });
    let closed = false;
    let places: Places | null = null;
    let imageOf: OpenBook["image"];
    let previewed: { image: string | null } = { image: null };
    let here: BookPlace | null = null;
    /** Where the scroll was when foliate told the place. */
    let toldAt: number | undefined;
    let arrivedBy: ArrivedBy = "reading";
    let visible: Range | null = null;
    let pages: BookPages | null = null;
    /** Sections where an entry of the table of contents starts. */
    let chapterStarts: number[] = [];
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
    /** While scrolling, foliate is late to tell the place. */
    const placeNow = (): BookPlace | null => {
      if (!here || view.renderer?.start === toldAt) return null;
      const found = topOfScreen({ renderer: view.renderer, top: view.getBoundingClientRect().top });
      const body = found?.range.startContainer.ownerDocument?.body;
      if (!found || !places || !body) return null;
      const { index, range } = found;
      const offset = offsetOf(body, range.startContainer, range.startOffset);
      return { cfi: view.getCFI(index, range), ...places.locate({ index, offset }), quote: here.quote };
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
    const turnAtEdge = edgeTurns(() => view.renderer, (direction) => guard(direction === 1 ? view.next() : view.prev()));
    recolorLines.current = () => {
      if (visible) paintLines(visible, latest.current.settings.lineMode, annotations.current?.highlightRanges());
    };
    const speech = epubSpeech({ view, language: book.language, visible: () => visible });
    const controls: BookViewControls = {
      speech,
      speed: epubSpeed(speech, () => annotations.current),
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
      place: () => placeNow() ?? here,
      pageText: () => (visible ? textOfRange(visible) : ""),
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
      showHighlight: ({ id, anchor }) => {
        if (!("cfi" in anchor)) return;
        jump(() => Promise.resolve(view.goTo(anchor.cfi)).then(() => annotations.current?.flash(id)));
      },
      progressOf: epubProgress(view, () => places),
      locate: async (passage) => annotations.current?.locate(passage) ?? null,
    };

    view.addEventListener("load", (event) => {
      const { doc, index } = (event as CustomEvent<{ doc: Document; index: number }>).detail;
      protectPage(doc);
      onNewLines(doc, () => recolorLines.current());
      // The pages of a fixed layout are pictures: there is no text to show.
      if (view.book.rendition?.layout !== "pre-paginated") {
        watch.add(doc);
        hoveredLink(doc, hover, (link) => {
          const written = link.getAttribute("href") ?? "";
          const href = view.book.sections[index]?.resolveHref?.(written) ?? written;
          if (view.book.isExternal?.(href)) return null;
          return { rect: () => onApp(link), load: () => previewWithImage(link, href) };
        });
      }
      annotations.current?.watch(doc);
      followPointer(doc, (clientY, clientX) => latest.current.onPointer?.(clientY, clientX));
      doc.addEventListener("dblclick", () => latest.current.onPageClick?.("double"));
      doc.addEventListener("wheel", turnAtEdge, { passive: true });
      doc.addEventListener("wheel", ({ ctrlKey }) => !ctrlKey && latest.current.onMoved?.(), { passive: true });
      view.renderer?.addEventListener("scroll", updateMarks);
    });
    const previewWithImage = async (link: Element, href: string): Promise<LinkPreview | null> => {
      // One image at a time: the last one goes when another preview opens, or with the book.
      if (previewed.image) urls.revoke(previewed.image);
      previewed = { image: null };
      const mine = previewed;
      const found = await previewOf(link, href, view.book);
      if (!found?.image) return found;
      const image = (await imageOf?.(found.image).catch(() => null)) ?? null;
      if (image && (closed || mine !== previewed)) urls.revoke(image);
      else mine.image = image;
      return image || found.paragraphs.length > 0 ? { ...found, image } : null;
    };
    // A link inside the book: a note opens over the page; the others jump, as the table of contents.
    view.addEventListener("link", (event) => {
      event.preventDefault();
      const { a: link, href } = (event as CustomEvent<{ a: Element; href: string }>).detail;
      const go = () => {
        latest.current.onLeaving?.();
        controls.goTo(href);
      };
      const rect = onApp(link);
      footnoteOf(link, href, view.book).then(
        (note) => {
          if (closed) return;
          if (note) latest.current.onFootnote?.({ ...note, rect, go });
          else go();
        },
        () => !closed && go(),
      );
    });
    view.addEventListener("external-link", (event) => {
      event.preventDefault();
      latest.current.onExternalLink((event as CustomEvent<{ href_: string }>).detail.href_);
    });
    view.addEventListener("relocate", (event) => {
      const { fraction, cfi, tocItem, pageItem, range } = (event as CustomEvent<FoliateRelocate>).detail;
      hover.close();
      watch.moved();
      if (!places) return;
      const { visibleEnd, ...start } = onScreen(view, places, range ?? null);
      visible = range ?? null;
      toldAt = view.renderer?.start;
      here = { cfi, ...start, quote: range?.toString() ?? "" };
      const spot = `${start.segment}:${start.offset}`;
      if (asked && arrivedBy === "jump") asked.spot = spot;
      else if (asked?.spot !== spot) asked = null;
      shown = {
        progress: fraction,
        chapterEnd: chapterEnd(view, chapterStarts),
        chapter: tocItem?.label?.trim() || null,
        tocHref: tocItem?.href ?? null,
        visible: { start, end: visibleEnd },
        marker: pageItem ?? null,
      };
      report();
      saver.push({ cfi, progress: fraction, arrivedBy, ...start, visibleEnd });
      annotations.current?.moved();
      updateMarks();
      recolorLines.current();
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
      imageOf = content.image;
      chapterStarts = hrefsOf(tocOf(content.book.toc ?? [])).flatMap((href) => content.book.resolveHref?.(href)?.index ?? []);
      annotations.current = new EpubAnnotations(view, places, book.format, () => textWidthNow.current, () => latest.current, turnAt);
      annotations.current.update(latest.current.highlights, latest.current.notes);
      await withTimeout(view.open(content.book));
      if (closed) return;
      opened.current = view;
      laidOut.current = "";
      layOut(view);
      view.renderer?.setStyles?.(bookStyle(latest.current.settings, latest.current.underBars));
      await withTimeout(view.init({ lastLocation: saved?.cfi || null, showTextStart: true }));
      if (closed) return;
      // foliate only logs a chapter it could not load: without this, a blank page and no word.
      if (!view.renderer?.getContents().length) throw new Error("no chapter shown");
      // The same scale as the footer: where the file of the entry starts.
      const fractions = view.getSectionFractions();
      const toc = withStarts(tocOf(content.book.toc ?? []), (href) => fractions[content.book.resolveHref?.(href)?.index ?? -1]);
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
      watch.stop();
      resized?.disconnect();
      opened.current = null;
      annotations.current?.close();
      annotations.current = null;
      saver.flush();
      view.close();
      view.remove();
      urls.revokeAll();
    };
  }, [backend, book, updateMarks, layOut, turnAt, hover]);

  useEffect(() => {
    if (!opened.current) return;
    layOut(opened.current);
    opened.current.renderer?.setStyles?.(bookStyle(settings, underBars));
    newLines(opened.current);
  }, [settings, underBars, layOut, newLines]);

  useEffect(() => {
    annotations.current?.update(highlights, notes);
    updateMarks();
    recolorLines.current();
  }, [highlights, notes, updateMarks]);

  const words = props.vocabulary?.words;
  useEffect(() => annotations.current?.paintWords(), [words]);

  // React sets the colors through the CSSOM, which the CSP (no inline style) allows.
  const colors = pageColors(settings);
  const custom = settings.pageTheme === "custom";
  const style = {
    background: colors.background,
    // The themes have theirs in styles.css.
    ...(custom && { "--highlight-opacity": String(colors.highlightOpacity), "--highlight-blend": colors.highlightBlend }),
  } as CSSProperties;
  // In the margin, right before the text.
  const margin = settings.pageMargin;
  const marksLeft = `max(0.25rem, calc(50% - min(${textWidth}px, 100% - ${2 * margin}px) / 2 - 2.5rem))`;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden" data-page-theme={settings.pageTheme} style={style}>
      {/* The clicks on the page itself come from its frame. */}
      <div ref={host} className="reader-view min-h-0 flex-1" style={{ paddingInline: settings.textFlow === "scroll" ? 0 : margin }} onClick={(event) => turnAt(event.clientX)} />
      <NoteMarks marks={noteMarks} left={marksLeft} onOpen={onAnnotation} t={t} />
      {preview && (
        <PreviewPopover rect={preview.rect} hover={hover} t={t}>
          <TextPreview {...preview.content} />
        </PreviewPopover>
      )}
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
function applyLayout({ renderer }: FoliateView, { count, inlineSize, gap }: ColumnLayout, margin: number) {
  renderer?.setAttribute("margin", `${margin}px`);
  renderer?.setAttribute("max-column-count", String(count));
  renderer?.setAttribute("gap", gap);
  renderer?.setAttribute("max-inline-size", `${inlineSize}px`);
}

/** Progress where the next chapter starts. A chapter here is at least a whole file of the book. */
function chapterEnd(view: FoliateView, starts: number[]): number | null {
  const here = view.renderer?.getContents()[0]?.index;
  if (starts.length === 0 || here === undefined) return null;
  const next = Math.min(...starts.filter((index) => index > here));
  return view.getSectionFractions()[next] ?? 1;
}

/** Where something in the book's frame is on the app's screen. */
function onApp(element: Element): DOMRect {
  return frameRect(element.ownerDocument, element.getBoundingClientRect());
}

function frameRect(doc: Document, rect: DOMRect): DOMRect {
  const frame = doc.defaultView?.frameElement as HTMLElement | null | undefined;
  const { left, top, width } = frame?.getBoundingClientRect() ?? new DOMRect();
  const scale = (frame && width / frame.offsetWidth) || 1;
  return new DOMRect(left + rect.left * scale, top + rect.top * scale, rect.width * scale, rect.height * scale);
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

// Rust counts in the text it extracted (T08); foliate, in the sections on screen.
// These translate between the two.
import type { BookLocator } from "../../contracts";
import type { Paragraph } from "./text";

/** A point on screen: a foliate section and a UTF-16 unit of the text of its <body>. */
export interface SectionPlace {
  index: number;
  offset: number;
}

export interface Places {
  locate(place: SectionPlace): BookLocator;
  find(locator: BookLocator): SectionPlace;
}

interface Spine {
  spine: { idref?: string | null }[];
  getItemByID(id: string): unknown;
}

/** Rust has one segment per spine entry; foliate leaves out the ones missing from the manifest. */
export function epubPlaces(resources: Spine): Places {
  const entries = resources.spine.filter((entry) => entry.idref != null);
  const segments = entries.flatMap((entry, segment) => (resources.getItemByID(entry.idref as string) ? [segment] : []));
  return {
    locate: ({ index, offset }) => ({ segment: segments[index] ?? index, offset }),
    find: ({ segment, offset }) => {
      const index = segments.indexOf(segment);
      // A segment that is not shown has no text, so nothing points into it.
      return index < 0 ? { index: 0, offset: 0 } : { index, offset };
    },
  };
}

/** A TXT is one segment: the whole file. `sectionHtml` writes a line break before each paragraph. */
export function textPlaces(sections: Paragraph[][]): Places {
  return {
    locate: ({ index, offset }) => {
      let start = 1;
      let at = { start, paragraph: sections[index]?.[0] };
      for (const paragraph of sections[index] ?? []) {
        if (start > offset) break;
        at = { start, paragraph };
        start += paragraph.text.length + 1;
      }
      return { segment: 0, offset: at.paragraph ? sourceOffset(at.paragraph, offset - at.start) : 0 };
    },
    find: ({ offset }) => {
      const after = sections.findIndex((section) => (section[0]?.start ?? 0) > offset);
      const index = Math.max((after < 0 ? sections.length : after) - 1, 0);
      let place = 1;
      let found = 0;
      for (const paragraph of sections[index] ?? []) {
        if (paragraph.start > offset) break;
        found = place + shownOffset(paragraph, offset - paragraph.start);
        place += paragraph.text.length + 1;
      }
      return { index, offset: found };
    },
  };
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);

/** Where the unit `shown` of the paragraph's text is in the file. */
function sourceOffset({ source, start, text }: Paragraph, shown: number): number {
  let at = 0;
  for (let count = Math.min(Math.max(shown, 0), text.length); count > 0; count--) {
    if (isSpace(source[at])) while (isSpace(source[at + 1])) at++;
    at++;
  }
  return start + at;
}

/** The unit of the paragraph's text that shows the unit `wanted` of its source. */
function shownOffset({ source }: Paragraph, wanted: number): number {
  return source.slice(0, wanted).replace(/\s+/g, " ").length;
}

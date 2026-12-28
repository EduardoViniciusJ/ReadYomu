// Where the places of an EPUB or a TXT are in the progress bar.
import type { BookLocator } from "../../contracts";
import type { FoliateView } from "../../vendor/foliate-js/view.js";
import type { Places } from "../epub/places";
import { sectionProgress } from "./progress";

/** Reads each section that has a mark once, to know how long its text is. */
export function epubProgress(view: FoliateView, places: () => Places | null) {
  const lengths = new Map<number, number>();
  const lengthOf = async (index: number) => {
    const known = lengths.get(index);
    if (known !== undefined) return known;
    const body = (await view.book.sections[index]?.createDocument())?.body;
    // Rust does not count these, and the page on screen has them empty.
    for (const unseen of body?.querySelectorAll("script, style") ?? []) unseen.textContent = "";
    const length = body?.textContent?.length ?? 0;
    lengths.set(index, length);
    return length;
  };
  return async (locators: BookLocator[]): Promise<(number | null)[]> => {
    const found: (number | null)[] = [];
    // One at a time: a long book has many sections.
    for (const locator of locators) {
      const place = places()?.find(locator);
      const length = place ? await lengthOf(place.index).catch(() => 0) : 0;
      found.push(place ? sectionProgress(view.getSectionFractions(), place.index, place.offset, length) : null);
    }
    return found;
  };
}

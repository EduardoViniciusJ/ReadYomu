import type { EpubAnnotations } from "../epub/annotations";
import type { BookSentence, EpubSpeech } from "../speech/epubSpeech";
import type { Sentence } from "../speech/sentences";
import { rangeAt } from "../textMatch";
import type { SpeedSentence, SpeedSource } from "./types";

/** EPUB and TXT: the same way through the book as reading aloud, plus the highlights. */
export function epubSpeed(speech: EpubSpeech, annotations: () => EpubAnnotations | null): SpeedSource {
  const withHighlights = (found: BookSentence): SpeedSentence => {
    const { doc, sentence } = found;
    const range = () => rangeAt(doc.body, sentence.start, sentence.end);
    return {
      ...found,
      endsBlock: sentence.endsBlock,
      chapter: doc,
      place: () => annotations()?.placeAt(range()) ?? null,
      marks: () =>
        (annotations()?.highlightsIn(range()) ?? []).map(({ id, start, end }) => ({ id, start: unitAt(sentence, start), end: unitAt(sentence, end) })),
    };
  };
  return {
    hasSelection: speech.hasSelection,
    open: () => {
      const cursor = speech.open();
      return {
        async next() {
          const found = await cursor.next();
          return found && withHighlights(found);
        },
        clear: cursor.clear,
      };
    },
  };
}

/** The first unit of the sentence at or after a place in the page. */
function unitAt({ text, offsetAt, end }: Sentence, offset: number): number {
  if (offset >= end) return text.length;
  let unit = 0;
  while (unit < text.length && offsetAt(unit) < offset) unit++;
  return unit;
}

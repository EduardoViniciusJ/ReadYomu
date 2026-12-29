type Cut = readonly [from: number, to: number];

/** Come before a name. */
const TITLES = new Set("mr mrs ms dr prof st rev hon gen col capt lt sgt gov sen rep mt messrs sr sra srta srs dra profa mme mlle hr".split(" "));
/** Come before a number. */
const NUMBERED = new Set("no nos nº fig figs vol vols p pp pg pág cap chap ch sec art eq ed".split(" "));
/** The word a piece ends with, before its period. */
const LAST_WORD = /(?:^|[^\p{L}\p{N}])(\p{L}[\p{L}º]*)\.\s*$/u;
/** All that is looked at of the piece before: joined, it may be as long as the book. */
const TAIL = 16;
/** Initials of a place or a time, which end a sentence more often than they start a name. */
const NOT_NAMES = new Set("u.s u.s.a u.k u.n e.u e.u.a d.c a.d b.c".split(" "));
const INITIALS = /(?:^|[^\p{L}.])((?:\p{L}\.)+\p{L})\.\s*$/u;
/** Come before a letter that names a thing: "plan B". */
const LETTERED = /(?:^|\P{L})(?:plan|vitamin|type|class|group|part|point|option|section|appendix|plano|vitamina|tipo|classe|grupo|turma|parte|ponto|opção|seção|apêndice|anexo)\s+\p{Lu}\.\s*$/iu;
const INITIAL = /^\p{Lu}$/u;

/** Puts back together what the segmenter cut at an abbreviation: "Mr. Smith", "J. R. Smith", "Fig. 5". */
export function joinAbbreviations(text: string, cuts: readonly Cut[]): Cut[] {
  const joined: Cut[] = [];
  for (const [from, to] of cuts) {
    const before = joined.at(-1);
    if (before && goesOn(text.slice(Math.max(before[0], from - TAIL), from), text[from] ?? "")) joined[joined.length - 1] = [before[0], to];
    else joined.push([from, to]);
  }
  return joined;
}

function goesOn(before: string, next: string): boolean {
  const word = LAST_WORD.exec(before)?.[1];
  if (!word) return false;
  if (/^\p{N}/u.test(next)) return NUMBERED.has(word.toLowerCase());
  if (TITLES.has(word.toLowerCase())) return true;
  // "So did I." is far more common than a name that starts with it.
  if (!INITIAL.test(word) || word === "I") return false;
  return !NOT_NAMES.has(INITIALS.exec(before)?.[1]?.toLowerCase() ?? "") && !LETTERED.test(before);
}

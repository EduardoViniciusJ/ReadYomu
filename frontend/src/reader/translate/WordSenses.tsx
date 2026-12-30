import { type ReactNode, useState } from "react";
import type { MessageKey, Messages } from "../../i18n";
import type { WordSenses as Senses } from "../../translation/contracts";
import { fewOf, hiddenIn, inOrder, ipaOf, partsOf, saysSomething, startOf, type ShownSense } from "./shownSenses";

const PARTS: Record<string, MessageKey> = {
  noun: "posNoun",
  verb: "posVerb",
  adj: "posAdjective",
  adv: "posAdverb",
  name: "posName",
  prep: "posPreposition",
  conj: "posConjunction",
  pron: "posPronoun",
  intj: "posInterjection",
  num: "posNumber",
  det: "posDeterminer",
  article: "posArticle",
  phrase: "posPhrase",
  prep_phrase: "posPhrase",
  proverb: "posProverb",
};

const LINK = "cursor-pointer underline underline-offset-2 hover:text-foreground";

interface WordSensesProps {
  /** What each dictionary says, in the order they answer. */
  found: Senses[];
  /** The mouse is over the balloon: there is room for what is not the word. */
  isInside: boolean;
  /** Opens the page of the credit in the browser. */
  onOpenLink: (url: string) => void;
  t: Messages;
}

/** The senses of a word. They are only text: React writes them, never as markup. */
export function WordSenses({ found, isInside, onOpenLink, t }: WordSensesProps) {
  const [all, setAll] = useState(false);
  const listed = inOrder(found).filter(saysSomething);
  if (listed.length === 0) return null;
  // A word may have more than one item in the same source.
  const first = listed.filter(({ credit }) => credit.name === listed[0]?.credit.name);
  return (
    <div className="space-y-2 text-sm wrap-anywhere">
      {(all ? listed : first).map((senses, at) => (
        <OneWord key={`${senses.credit.name} ${senses.base ?? ""} ${at}`} senses={senses} onOpenLink={onOpenLink} t={t}>
          {/* In the line of the last credit, not to change the height under the mouse. */}
          {isInside && !all && first.length < listed.length && at === first.length - 1 && (
            <button type="button" className={LINK} onClick={() => setAll(true)}>
              {t.sensesOthers}
            </button>
          )}
        </OneWord>
      ))}
    </div>
  );
}

function OneWord({ senses, onOpenLink, children, t }: { senses: Senses; children?: ReactNode } & Omit<WordSensesProps, "found" | "isInside">) {
  const { word, base, credit, entries } = senses;
  const [whole, setWhole] = useState(false);
  const parts = partsOf(senses);
  const few = fewOf(parts);
  const hidden = hiddenIn(parts, few);
  const notes = entries.flatMap(({ note }) => note ?? []);
  const ipa = ipaOf(senses);
  const long = notes.some((note) => startOf(note) !== note);
  return (
    <section className="space-y-1">
      <p className="font-medium">
        {word}
        {base && <span className="font-normal text-muted-foreground"> ({base})</span>}
        {ipa && <span className="font-normal text-muted-foreground"> {ipa}</span>}
      </p>
      {parts.length > 0 && (
        <dl className="space-y-0.5">
          {(whole ? parts : few).map(({ pos, senses }) => (
            <div key={pos}>
              {pos && <dt className="inline text-muted-foreground italic">{nameOf(pos, t)}: </dt>}
              <dd className={whole ? undefined : "inline"}>
                {whole ? <Explained senses={senses} t={t} /> : senses.map((sense, at) => <Sense key={at} sense={sense} last={at === senses.length - 1} t={t} />)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {notes.map((note, at) => (
        <p key={at} className="whitespace-pre-line">
          {whole ? note : startOf(note)}
        </p>
      ))}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
        <Credit credit={credit} onOpenLink={onOpenLink} t={t} />
        {(hidden > 0 || long || whole) && (
          <button type="button" className={LINK} aria-expanded={whole} onClick={() => setWhole(!whole)}>
            {whole ? t.sensesFewer : hidden > 0 ? t.sensesMore.replace("{n}", String(hidden)) : t.sensesAll}
          </button>
        )}
        {children}
      </p>
    </section>
  );
}

const nameOf = (pos: string, t: Messages) => {
  const key = Object.hasOwn(PARTS, pos) ? PARTS[pos] : undefined;
  return key ? t[key] : pos;
};

function Sense({ sense: { text, region, chosen }, last, t }: { sense: ShownSense; last: boolean; t: Messages }) {
  return (
    <>
      {chosen ? (
        <mark className="rounded-sm bg-primary/20 px-1 font-medium text-foreground" title={t.senseOfSentence}>
          {text}
        </mark>
      ) : (
        text
      )}
      {region && <span className="text-xs text-muted-foreground"> ({region})</span>}
      {!last && ", "}
    </>
  );
}

/** One sense on each line, with what tells it from the others. */
function Explained({ senses, t }: { senses: ShownSense[]; t: Messages }) {
  return (
    <ul className="space-y-0.5">
      {senses.map((sense, at) => (
        <li key={at}>
          <Sense sense={sense} last t={t} />
          {sense.hint && <span className="text-xs text-muted-foreground"> · {sense.hint}</span>}
        </li>
      ))}
    </ul>
  );
}

function Credit({ credit: { name, license, url }, onOpenLink, t }: { credit: Senses["credit"] } & Omit<WordSensesProps, "found" | "isInside">) {
  const text = [name, license].filter(Boolean).join(", ");
  return (
    <span>
      {t.sensesFrom}{" "}
      {url ? (
        <button type="button" className={LINK} onClick={() => onOpenLink(url)}>
          {text}
        </button>
      ) : (
        text
      )}
    </span>
  );
}

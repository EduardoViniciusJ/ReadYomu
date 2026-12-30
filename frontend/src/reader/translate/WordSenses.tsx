import type { WordSenses as Senses } from "../../translation/contracts";

/** The senses of a word, by part of speech. They are only text: React writes them, never as markup. */
export function WordSenses({ senses: { word, base, entries } }: { senses: Senses }) {
  const listed = entries.filter(({ senses }) => senses.length > 0);
  if (listed.length === 0) return null;
  return (
    <div className="space-y-1 border-t border-border pt-2 text-sm wrap-anywhere">
      <p className="font-medium">
        {word}
        {base && <span className="font-normal text-muted-foreground"> ({base})</span>}
      </p>
      <dl className="space-y-0.5">
        {listed.map(({ pos, senses }, at) => (
          <div key={at} className="flex gap-2">
            {pos && <dt className="shrink-0 text-muted-foreground italic">{pos}</dt>}
            <dd className="line-clamp-2 min-w-0">{senses.map(({ text }) => text).join(", ")}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

import type { Highlight } from "../../contracts";
import type { Messages } from "../../i18n";
import type { Cluster, Mark } from "./marks";

interface ProgressMarksProps {
  clusters: Cluster[];
  highlights: Highlight[];
  onGo: (mark: Mark) => void;
  t: Messages;
}

/** The marks over the progress bar. Out of the Tab order: `]`, `[` and the notes tab do the same. */
export function ProgressMarks({ clusters, highlights, onGo, t }: ProgressMarksProps) {
  const kinds = { highlight: t.highlightLabel, note: t.note, bookmark: t.bookmark };
  const nameOf = ({ marks }: Cluster) => {
    const [first] = marks as [Mark];
    const quote = highlights.find(({ id }) => id === first.id)?.quote.slice(0, 60);
    const name = quote ? `${kinds[first.kind]}: ${quote}` : kinds[first.kind];
    return marks.length > 1 ? `${name} (+${marks.length - 1})` : name;
  };
  return clusters.map((cluster) => {
    const [first] = cluster.marks as [Mark];
    const name = nameOf(cluster);
    return (
      <button
        key={`${first.kind}-${first.id}`}
        type="button"
        tabIndex={-1}
        aria-label={name}
        title={name}
        data-mark={first.kind}
        className="absolute top-1/2 flex h-6 w-2 -translate-1/2 cursor-pointer items-center justify-center hover:scale-125"
        // React sets this through the CSSOM, which the CSP (no inline style) allows.
        style={{ left: `${cluster.progress * 100}%` }}
        onClick={() => onGo(first)}
      >
        <Shape mark={first} />
      </button>
    );
  });
}

/** Each kind has its own shape, so the color is not the only sign. */
function Shape({ mark }: { mark: Mark }) {
  if (mark.kind === "highlight") return <span className="h-3.5 w-1 rounded-sm border border-foreground/40" style={{ background: `var(--highlight-${mark.color})` }} />;
  if (mark.kind === "note") return <span className="size-2 rounded-full border border-background bg-foreground" />;
  return <span className="size-0 -translate-y-1 border-x-4 border-t-6 border-x-transparent border-t-foreground" />;
}

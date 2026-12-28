import { CheckIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button, ButtonGroup, buttonVariants } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Progress } from "../components/ui/progress";
import type { UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { cn } from "../lib/utils";
import { duration } from "../stats/days";
import type { BookLocation, BookPage } from "./types";
import { useCloseOnBlur } from "./useCloseOnBlur";

interface ReaderFooterProps {
  /** Null while the book opens. */
  location: BookLocation | null;
  /** Time left in the chapter; null when there is no telling. */
  chapterSeconds: number | null;
  language: UiLanguage;
  goToOpen: boolean;
  onGoToOpen: (open: boolean) => void;
  /** Whether the book has the page typed. */
  onGoToPage: (typed: string) => boolean;
  /** Null when the book only goes to pages. */
  onGoToProgress: ((progress: number) => void) | null;
  /** Resolves to whether it was saved. */
  onReadUntilHere: () => Promise<boolean>;
  /** Drawn over the progress bar. */
  marks?: ReactNode;
  /** After the progress bar. */
  extra?: ReactNode;
  t: Messages;
}

/** The page and the progress, which also go to another place, and "I have read up to here". */
export function ReaderFooter(props: ReaderFooterProps) {
  const { location, chapterSeconds, language, goToOpen, onGoToOpen, onGoToPage, onGoToProgress, onReadUntilHere, t } = props;
  // Where the mark was made: moving on offers it again.
  const [markedAt, setMarkedAt] = useState<number | null>(null);
  useCloseOnBlur(goToOpen, onGoToOpen);
  if (!location) return <footer className="h-11 shrink-0" />;
  const { progress, page } = location;
  const marked = markedAt === progress;
  const mark = async () => {
    if (await onReadUntilHere()) setMarkedAt(progress);
  };
  const percent = new Intl.NumberFormat(language, { style: "percent" }).format(progress);
  const pageName = page?.approximate ? t.approximatePage : t.page;
  return (
    <footer className="@container flex h-11 items-center gap-3 border-t border-border bg-card px-3 text-xs text-muted-foreground">
      <Popover open={goToOpen} onOpenChange={onGoToOpen} modal={false}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="font-normal tabular-nums"
            title={`${t.goTo} (Ctrl+G)`}
            aria-keyshortcuts="Control+G"
          >
            <span role="status" aria-label={t.progress}>
              {page?.current ? `${pageName} ${page.current} ${t.pageOf} ${page.last} · ${percent}` : percent}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={t.goTo}
          side="top"
          sideOffset={4}
          collisionPadding={8}
        >
          <GoToForm
            page={page}
            progress={progress}
            onGoToPage={onGoToPage}
            onGoToProgress={onGoToProgress}
            onDone={() => onGoToOpen(false)}
            t={t}
          />
        </PopoverContent>
      </Popover>
      <div className="relative flex min-w-0 flex-1 items-center">
        {/* The button before it says the same in words. */}
        <Progress aria-hidden="true" className="w-full" value={progress} max={1} />
        {props.marks}
      </div>
      {props.extra}
      {chapterSeconds !== null && (
        <p className={cn("shrink-0 whitespace-nowrap max-lg:hidden", props.extra && "@max-3xl:hidden")}>
          {t.timeLeft} {duration(Math.max(chapterSeconds, 60))} {t.inChapter}
        </p>
      )}
      <Button
        variant="ghost"
        size="xs"
        className="font-normal"
        title={t.readUntilHereHint}
        disabled={marked}
        onClick={() => void mark()}
      >
        <CheckIcon />
        {marked ? t.readUntilHereDone : t.readUntilHere}
      </Button>
    </footer>
  );
}

type Unit = "page" | "percentage";
/** The last one the user chose, while the app is open. */
let chosen: Unit = "page";

interface GoToFormProps extends Pick<ReaderFooterProps, "onGoToPage" | "onGoToProgress" | "t"> {
  page: BookPage | null;
  progress: number;
  onDone: () => void;
}

function GoToForm({ page, progress, onGoToPage, onGoToProgress, onDone, t }: GoToFormProps) {
  const start = (unit: Unit) => (unit === "page" ? (page?.current ?? "") : String(Math.round(progress * 100)));
  const [unit, setUnit] = useState<Unit>(() => (!onGoToProgress ? "page" : page ? chosen : "percentage"));
  const [draft, setDraft] = useState(() => start(unit));
  const [wrong, setWrong] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const clicked = useRef(false);
  // Ready to type after choosing with the mouse; the arrow keys stay in the choice.
  useEffect(() => {
    if (clicked.current) field.current?.focus();
    field.current?.select();
    clicked.current = false;
  }, [unit]);
  const errorId = useId();

  const choose = (next: Unit) => {
    chosen = next;
    setUnit(next);
    setDraft(start(next));
    setWrong(false);
  };
  const go = () => {
    if (unit === "page") return onGoToPage(draft);
    const percent = draft.trim() === "" ? Number.NaN : Number(draft.replace(",", "."));
    if (!(percent >= 0 && percent <= 100)) return false;
    onGoToProgress?.(percent / 100);
    return true;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (go()) return onDone();
    setWrong(true);
    field.current?.select();
  };

  const names: Record<Unit, string> = { page: t.page, percentage: t.percentage };
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      {page && onGoToProgress && (
        <ButtonGroup role="radiogroup" aria-label={t.goTo} onPointerDown={() => (clicked.current = true)}>
          {(["page", "percentage"] as const).map((value) => (
            <label key={value} className={cn(buttonVariants(), "flex-1 hover:bg-accent has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring")}>
              <input type="radio" name="go-to" className="sr-only" checked={value === unit} onChange={() => choose(value)} />
              {names[value]}
            </label>
          ))}
        </ButtonGroup>
      )}
      <div className="flex items-center gap-2">
        <Input
          ref={field}
          autoFocus
          type="text"
          autoComplete="off"
          aria-label={names[unit]}
          aria-invalid={wrong}
          aria-describedby={wrong ? errorId : undefined}
          className="w-20 tabular-nums"
          value={draft}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setDraft(event.target.value);
            setWrong(false);
          }}
        />
        <span className="text-muted-foreground tabular-nums">{unit === "page" ? `${t.pageOf} ${page?.last ?? ""}` : "%"}</span>
        <Button variant="default" type="submit">
          {t.go}
        </Button>
      </div>
      {unit === "page" && page?.approximate && (
        <p className="text-xs text-muted-foreground">
          {t.approximatePage}. {t.approximatePageHint}.
        </p>
      )}
      {wrong && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {unit === "page" ? t.noSuchPage : t.noSuchPercentage}
        </p>
      )}
    </form>
  );
}

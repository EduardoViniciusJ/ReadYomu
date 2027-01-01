import { ScanTextIcon } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "../components/ui/button";
import { NativeSelect } from "../components/ui/native-select";
import { Progress } from "../components/ui/progress";
import type { Backend, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { cn } from "../lib/utils";
import { languageName } from "../library/query";
import type { OcrStatus } from "./contracts";
import { useOcr } from "./useOcr";

export type OcrStore = Pick<Backend, "startOcr" | "cancelOcr" | "getOcrStatus" | "listOcr" | "subscribeOcr" | "openOcrSettings" | "setBookLanguage">;

/** The ones the app tells apart in a book. */
const LANGUAGES = ["de", "en", "es", "fr", "it", "ja", "ko", "nl", "pt", "ru", "zh"];

/** Enough to tell the language; each time reads the whole text of the book. */
const FIRST_PAGES = 3;

interface BookOcrProps {
  backend: OcrStore;
  bookId: string;
  language: UiLanguage;
  t: Messages;
  className?: string;
  /** There are pages read since the last time, or the user said the language of the book: it may be another now. */
  onRead?: () => void;
  /** It waits for the user: nothing is read before an answer. */
  onAsking?: (isAsking: boolean) => void;
}

/** What there is to say of the scanned pages of a book; nothing for most of them. */
export function BookOcr({ backend, bookId, onRead, ...props }: BookOcrProps) {
  const { status, answered } = useOcr(backend, bookId);
  const read = useRef(onRead);
  read.current = onRead;
  useTextChanges(status, read);
  if (!status) return null;
  return <OcrNotice key={bookId} backend={backend} status={status} onStatus={answered} onLanguage={() => read.current?.()} {...props} />;
}

/** Tells when there is text to look at again: the first pages of a reading and its end. */
function useTextChanges(status: OcrStatus | null, read: RefObject<(() => void) | undefined>) {
  const state = status?.state;
  const done = status?.done ?? 0;
  const was = useRef({ state, done, told: 0 });
  useEffect(() => {
    const before = was.current;
    const wasRunning = before.state === "queued" || before.state === "reading";
    const isRunning = state === "queued" || state === "reading";
    const told = wasRunning ? before.told : 0;
    const isFirst = state === "reading" && before.state !== undefined && done > before.done && told < FIRST_PAGES;
    was.current = { state, done, told: isFirst ? told + 1 : told };
    if (isFirst || (wasRunning && !isRunning)) read.current?.();
  }, [state, done, read]);
}

interface OcrNoticeProps {
  backend: OcrStore;
  status: OcrStatus;
  /** The answer to a button pressed in `before`; what comes next arrives as events. */
  onStatus: (status: OcrStatus, before: OcrStatus) => void;
  onLanguage?: () => void;
  onAsking?: (isAsking: boolean) => void;
  /** Said when the book is not the one on the screen. */
  title?: string;
  language: UiLanguage;
  t: Messages;
  className?: string;
}

/** One line with where the reading is and what the user can do about it. */
export function OcrNotice({ backend, status, onStatus, onLanguage, onAsking, title, language, t, className }: OcrNoticeProps) {
  const { bookId, state, done, total } = status;
  const [error, setError] = useState<MessageKey | null>(null);
  /** The state it was closed in: another one is news again. */
  const [closed, setClosed] = useState<string | null>(null);
  const attempt = (action: () => Promise<OcrStatus | void>) => {
    setError(null);
    action().then((next) => next && onStatus(next, status), (reason: unknown) => setError(errorKey(reason)));
  };
  const start = (tag: string | null = null) => attempt(() => backend.startOcr(bookId, tag));
  const chooseLanguage = (tag: string) =>
    attempt(async () => {
      await backend.setBookLanguage(bookId, tag);
      onLanguage?.();
      return backend.startOcr(bookId, null);
    });

  const text = textOf(status, language, t);
  const isAsking = ASKING.includes(state) && closed !== state;
  useEffect(() => {
    if (!isAsking) return;
    onAsking?.(true);
    return () => onAsking?.(false);
  }, [isAsking, onAsking]);
  if (!text || closed === state) return null;
  const isRunning = state === "queued" || state === "reading";
  const isMissing = state === "language_missing";
  return (
    <div role="group" aria-label={t.scannedPages} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 text-sm", className)}>
      <ScanTextIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <p role="status" className="min-w-0 flex-1 basis-56 wrap-anywhere">
        {title && <span className="font-medium">{title}: </span>}
        {text}
      </p>
      {state === "reading" && <Progress className="w-32" aria-label={t.scannedPages} value={done} max={total} />}
      {isMissing && (
        <NativeSelect className="w-40" aria-label={t.bookLanguage} value={known(status.language)} onChange={(event) => chooseLanguage(event.target.value)}>
          <option value="" disabled>
            {t.bookLanguage}
          </option>
          {LANGUAGES.map((tag) => (
            <option key={tag} value={tag}>
              {languageName(tag, language)}
            </option>
          ))}
        </NativeSelect>
      )}
      {isMissing && <Button size="xs" onClick={() => attempt(backend.openOcrSettings)}>{t.ocrOpenSettings}</Button>}
      {isMissing && status.standIn && (
        <Button size="xs" title={t.ocrStandInHint} onClick={() => start(status.standIn)}>
          {t.ocrStandIn.replace("{language}", languageName(status.standIn, language))}
        </Button>
      )}
      {isRunning && <Button size="xs" onClick={() => attempt(() => backend.cancelOcr(bookId))}>{t.cancel}</Button>}
      {!isRunning && <Button size="xs" variant={state === "unread" ? "default" : "outline"} onClick={() => start()}>{t[ACTIONS[state] ?? "ocrAgain"]}</Button>}
      {!isRunning && <Button size="xs" variant="ghost" onClick={() => setClosed(state)}>{t.close}</Button>}
      {error && (
        <p role="alert" className="basis-full text-destructive">
          {t[error]}
        </p>
      )}
    </div>
  );
}

const ASKING: OcrStatus["state"][] = ["unread", "language_missing", "failed"];
const ACTIONS: Partial<Record<OcrStatus["state"], MessageKey>> = { unread: "ocrStart", stopped: "ocrGoOn" };
const known = (tag: string | null) => LANGUAGES.find((one) => one === tag?.split("-")[0]) ?? "";

/** Null when there is nothing to say. */
function textOf(status: OcrStatus, language: UiLanguage, t: Messages): string | null {
  const { state, done, total, failed } = status;
  const count = (value: number) => value.toLocaleString(language);
  const soFar = `${count(done)} ${t.pageOf} ${count(total)}`;
  switch (state) {
    case "none":
      return null;
    case "unread":
      return t.ocrUnread.replace("{n}", count(total));
    case "queued":
      return t.ocrQueued;
    case "reading":
      return `${t.ocrReading} ${soFar}`;
    case "stopped":
      return `${t.ocrStopped} ${soFar}`;
    case "finished":
      return failed > 0 ? t.ocrSomeFailed.replace("{n}", count(failed)) : null;
    case "language_missing":
      return status.language ? t.ocrLanguageMissing.replace("{language}", languageName(status.language, language)) : t.ocrLanguageUnknown;
    case "failed":
      return t[errorKey({ code: status.code })];
  }
}

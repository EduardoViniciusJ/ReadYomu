import { type ReactNode, useEffect, useState } from "react";
import { ClosedBoardNotice } from "./canvas/ClosedBoardNotice";
import { Commands } from "./commands/Commands";
import type { Backend, BookSummary, UiTheme } from "./contracts";
import { DEFAULT_LANGUAGE, messages } from "./i18n";
import { CoversProvider } from "./library/covers";
import { Library } from "./library/Library";
import { BookLinkNotice } from "./links/BookLinkNotice";
import { useBookLink } from "./links/useBookLink";
import { useLibrarySearch } from "./library/search/useLibrarySearch";
import { useImports } from "./library/useImports";
import { MemoryCenter } from "./memory/MemoryCenter";
import { bindColor } from "./reader/annotations/colors";
import { NO_COMFORT } from "./reader/comfort/defaults";
import { RestNotice } from "./reader/comfort/RestNotice";
import { useRestReminder } from "./reader/comfort/useRestReminder";
import { ColorNamesProvider } from "./reader/annotations/ColorNames";
import { Reader } from "./reader/Reader";
import type { BookPlace, StartAt } from "./reader/types";
import { Settings } from "./settings/Settings";
import { useReadingTime } from "./stats/useReadingTime";
import { UpdateNotice } from "./update/UpdateNotice";
import { useUpdate } from "./update/useUpdate";
import { useAppState } from "./useAppState";
import { UiScaleContext } from "./reader/uiScale";
import { useDocumentAppearance, useShownTheme } from "./useDocumentAppearance";

interface AppProps {
  backend: Backend;
  /** Opens straight in the reader (development). */
  startBook?: BookSummary;
}

export function App({ backend, startBook }: AppProps) {
  const { snapshot, error, run } = useAppState(backend);
  const [reading, setReading] = useState<BookSummary | null>(startBook ?? null);
  // Someone left the reader to show this section of the Settings screen; empty is the first one.
  const [toSettings, setToSettings] = useState<string | null>(null);
  const [startAt, setStartAt] = useState<StartAt | null>(null);
  const search = useLibrarySearch(backend);
  const [startPlace, setStartPlace] = useState<Omit<BookPlace, "quote">>();
  // Here, not in the library, so the progress goes on while a book is open.
  const imports = useImports(backend);
  const [isLookingUp, setLookingUp] = useState(false);
  useReadingTime(backend, isLookingUp ? null : (reading?.id ?? null));
  const restReminder = useRestReminder(snapshot?.comfort.rest ?? NO_COMFORT.rest, reading !== null);
  const update = useUpdate(backend, snapshot?.checkUpdates);
  const language = snapshot?.uiLanguage ?? DEFAULT_LANGUAGE;
  const t = messages(language);
  // If the state never arrives, the error still needs colors to be readable.
  const theme = useShownTheme(snapshot?.uiTheme ?? (error ? "readyomu" : undefined));
  useDocumentAppearance(language, theme, snapshot?.terminalFontSize);
  const markerColor = snapshot?.markerColor;
  useEffect(() => {
    if (markerColor) bindColor(markerColor, (color) => run(() => backend.setMarkerColor(color)));
  }, [markerColor, backend, run]);
  const read = (book: BookSummary, at: StartAt | null = null, place?: Omit<BookPlace, "quote">) => {
    setToSettings(null);
    setStartAt(at);
    setStartPlace(place);
    setReading(book);
  };
  const link = useBookLink(backend, reading?.id ?? null, read);
  const linkNotice = <BookLinkNotice link={link} t={t} />;

  if (!snapshot || !theme) return error && <StartError text={t[error]} />;

  const changeTheme = (next: UiTheme) => void run(() => backend.setUiTheme(next));
  const closeReader = () => {
    if (!reading) return;
    // Best effort: the AI tools would only see the closed book a bit longer.
    backend.closeBook(reading.id).catch(() => {});
    setReading(null);
  };
  const commands = (screen: ReactNode) => (
    <Commands
      backend={backend}
      t={t}
      language={language}
      theme={theme}
      onTheme={changeTheme}
      reading={reading?.id ?? null}
      onRead={read}
      onSettings={() => {
        setToSettings("");
        closeReader();
      }}
    >
      <MemoryCenter
        backend={backend}
        bookId={reading?.id ?? null}
        // A board may close with its screen, and any screen may come next.
        notices={<ClosedBoardNotice t={t} />}
        t={t}
      >
        {/* For what draws the book, which keeps its size at any size of the interface. */}
        <UiScaleContext value={snapshot.uiScale}>
          <ColorNamesProvider backend={backend}>
            <CoversProvider backend={backend}>{screen}</CoversProvider>
          </ColorNamesProvider>
        </UiScaleContext>
      </MemoryCenter>
    </Commands>
  );
  if (reading)
    return commands(
      <>
        <Reader
          // Another book starts a new reader, with nothing left of the one before.
          key={reading.id}
          backend={backend}
          book={reading}
          language={language}
          t={t}
          settings={snapshot.readingSettings}
          startAt={startAt}
          onLookUp={setLookingUp}
          onClose={closeReader}
          terminalNoticeSeen={snapshot.terminalNoticeSeen}
          ai={snapshot.ai}
          speech={snapshot.speech}
          comfort={snapshot.comfort}
          translation={snapshot.translation}
          onPackage={() => {
            setToSettings("translation");
            closeReader();
          }}
          startPlace={startPlace}
          linked={link.target}
          onLinked={link.done}
          onDismissTerminalNotice={() =>
            void run(() => backend.dismissTerminalNotice())
          }
        />
        {restReminder.due && <RestNotice onRested={restReminder.rested} onLater={restReminder.later} t={t} />}
        {linkNotice}
      </>,
    );

  return commands(
    <>
      <Library
        backend={backend}
        imports={imports}
        language={language}
        t={t}
        error={error}
        goal={snapshot.dailyGoalMinutes}
        onGoal={(minutes) => void run(() => backend.setDailyGoal(minutes))}
        settingsPage={(menu, exportNotes) => (
          <Settings
            backend={backend}
            snapshot={snapshot}
            save={run}
            checkNow={update.checkNow}
            onExportNotes={exportNotes}
            error={error}
            t={t}
            menu={menu}
            startIn={toSettings || undefined}
          />
        )}
        search={search}
        onRead={read}
        startInSettings={toSettings !== null}
      />
      <UpdateNotice update={update} t={t} />
      {linkNotice}
    </>,
  );
}

function StartError({ text }: { text: string }) {
  return (
    <main className="grid min-h-screen place-content-center bg-background p-6 text-foreground">
      <p role="alert" className="max-w-md text-center text-destructive">
        {text}
      </p>
    </main>
  );
}

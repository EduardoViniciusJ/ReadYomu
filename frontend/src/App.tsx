import { useState } from "react";
import type { Backend, BookSummary, UiLanguage, UiTheme } from "./contracts";
import { DEFAULT_LANGUAGE, messages } from "./i18n";
import { Library } from "./library/Library";
import { useImports } from "./library/useImports";
import { Reader } from "./reader/Reader";
import { Appearance } from "./settings/Appearance";
import { Settings } from "./settings/Settings";
import { useReadingTime } from "./stats/useReadingTime";
import { UpdateNotice } from "./update/UpdateNotice";
import { useUpdate } from "./update/useUpdate";
import { useAppState } from "./useAppState";
import { useDocumentAppearance } from "./useDocumentAppearance";

interface AppProps {
  backend: Backend;
  /** Opens straight in the reader (development). */
  startBook?: BookSummary;
}

export function App({ backend, startBook }: AppProps) {
  const { snapshot, error, run } = useAppState(backend);
  const [reading, setReading] = useState<BookSummary | null>(startBook ?? null);
  // Here, not in the library, so the progress goes on while a book is open.
  const imports = useImports(backend);
  useReadingTime(backend, reading?.id ?? null);
  const update = useUpdate(backend, snapshot?.checkUpdates);
  const language = snapshot?.uiLanguage ?? DEFAULT_LANGUAGE;
  const t = messages(language);
  // If the state never arrives, the error still needs colors to be readable.
  useDocumentAppearance(
    language,
    snapshot?.uiTheme ?? (error ? "dark" : undefined),
  );

  if (!snapshot) return error && <StartError text={t[error]} />;
  if (reading)
    return (
      <Reader
        backend={backend}
        book={reading}
        language={language}
        t={t}
        settings={snapshot.readingSettings}
        onClose={() => {
          // Best effort: the AI tools would only see the closed book a bit longer.
          backend.closeBook(reading.id).catch(() => {});
          setReading(null);
        }}
        terminalNoticeSeen={snapshot.terminalNoticeSeen}
        ai={snapshot.ai}
        onDismissTerminalNotice={() =>
          void run(() => backend.dismissTerminalNotice())
        }
      />
    );

  const changeLanguage = (next: UiLanguage) => void run(() => backend.setUiLanguage(next));
  const changeTheme = (next: UiTheme) => void run(() => backend.setUiTheme(next));
  const settings = (
    <Appearance language={snapshot.uiLanguage} theme={snapshot.uiTheme} onLanguage={changeLanguage} onTheme={changeTheme} t={t} />
  );
  return (
    <>
      <Library
        backend={backend}
        imports={imports}
        language={language}
        t={t}
        error={error}
        goal={snapshot.dailyGoalMinutes}
        onGoal={(minutes) => void run(() => backend.setDailyGoal(minutes))}
        settings={settings}
        settingsPage={(menu, exportNotes) => (
          <Settings
            backend={backend}
            language={snapshot.uiLanguage}
            theme={snapshot.uiTheme}
            onLanguage={changeLanguage}
            onTheme={changeTheme}
            checkOnOpen={snapshot.checkUpdates}
            onCheckOnOpen={(enabled) => void run(() => backend.setCheckUpdates(enabled))}
            checkNow={update.checkNow}
            onExportNotes={exportNotes}
            error={error}
            t={t}
            menu={menu}
          />
        )}
        onRead={setReading}
      />
      <UpdateNotice update={update} t={t} />
    </>
  );
}

function StartError({ text }: { text: string }) {
  return (
    <main className="grid min-h-screen place-content-center bg-base-100 p-6 text-base-content">
      <p role="alert" className="max-w-md text-center text-error">
        {text}
      </p>
    </main>
  );
}

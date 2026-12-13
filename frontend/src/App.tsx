import { Choice } from "./Choice";
import { useState } from "react";
import type { Backend, BookSummary } from "./contracts";
import { DEFAULT_LANGUAGE, LANGUAGE_NAMES, messages } from "./i18n";
import { Library } from "./library/Library";
import { Reader } from "./reader/Reader";
import { useAppState } from "./useAppState";
import { useDocumentAppearance } from "./useDocumentAppearance";

interface AppProps {
  backend: Backend;
  /** Opens straight in the reader. TODO(T15): the library opens books once import exists. */
  startBook?: BookSummary;
}

export function App({ backend, startBook }: AppProps) {
  const { snapshot, error, run } = useAppState(backend);
  const [reading, setReading] = useState<BookSummary | null>(startBook ?? null);
  const language = snapshot?.uiLanguage ?? DEFAULT_LANGUAGE;
  const t = messages(language);
  // If the state never arrives, the error still needs colors to be readable.
  useDocumentAppearance(language, snapshot?.uiTheme ?? (error ? "dark" : undefined));

  if (!snapshot) return error && <StartError text={t[error]} />;
  if (reading) return <Reader backend={backend} book={reading} language={language} t={t} onClose={() => setReading(null)} />;

  const settings = (
    <div className="flex flex-col gap-2 text-sm">
      <Choice
        label={t.language}
        value={snapshot.uiLanguage}
        options={LANGUAGE_NAMES}
        onChoose={(next) => void run(() => backend.setUiLanguage(next))}
      />
      <Choice
        label={t.theme}
        value={snapshot.uiTheme}
        options={{ dark: t.themeDark, light: t.themeLight }}
        onChoose={(next) => void run(() => backend.setUiTheme(next))}
      />
    </div>
  );
  return <Library backend={backend} language={language} t={t} error={error} settings={settings} />;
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

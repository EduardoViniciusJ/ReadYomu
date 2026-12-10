import { Choice } from "./Choice";
import type { Backend } from "./contracts";
import { DEFAULT_LANGUAGE, LANGUAGE_NAMES, messages } from "./i18n";
import { useAppState } from "./useAppState";
import { useDocumentAppearance } from "./useDocumentAppearance";

export function App({ backend }: { backend: Backend }) {
  const { snapshot, error, run } = useAppState(backend);
  const language = snapshot?.uiLanguage ?? DEFAULT_LANGUAGE;
  const t = messages(language);
  // If the state never arrives, the error still needs colors to be readable.
  useDocumentAppearance(language, snapshot?.uiTheme ?? (error ? "dark" : undefined));

  if (!snapshot && !error) return null;

  return (
    <main className="grid min-h-screen place-content-center justify-items-center gap-4 bg-base-100 text-base-content">
      <h1 className="text-3xl font-semibold tracking-tight">ReadYomu</h1>
      {snapshot && (
        <>
          <p className="text-muted">
            {t.revision} {snapshot.revision}
          </p>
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
        </>
      )}
      {error && (
        <p role="alert" className="max-w-md text-center text-error">
          {t[error]}
        </p>
      )}
    </main>
  );
}

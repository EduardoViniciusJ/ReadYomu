import { Choice } from "./Choice";
import type { Backend } from "./contracts";
import { DEFAULT_LANGUAGE, LANGUAGE_NAMES, messages } from "./i18n";
import { Library } from "./library/Library";
import { useAppState } from "./useAppState";
import { useDocumentAppearance } from "./useDocumentAppearance";

export function App({ backend }: { backend: Backend }) {
  const { snapshot, error, run } = useAppState(backend);
  const language = snapshot?.uiLanguage ?? DEFAULT_LANGUAGE;
  const t = messages(language);
  // If the state never arrives, the error still needs colors to be readable.
  useDocumentAppearance(language, snapshot?.uiTheme ?? (error ? "dark" : undefined));

  if (!snapshot) return error && <StartError text={t[error]} />;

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

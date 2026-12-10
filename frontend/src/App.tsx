import type { Backend, UiLanguage } from "./contracts";
import { useAppState } from "./useAppState";

// Interface texts move to i18n in T04.
const LANGUAGES: { tag: UiLanguage; name: string }[] = [
  { tag: "pt-BR", name: "Português (Brasil)" },
  { tag: "en", name: "English" },
];

export function App({ backend }: { backend: Backend }) {
  const { snapshot, error, run } = useAppState(backend);

  return (
    <main className="grid min-h-screen place-content-center justify-items-center gap-4 bg-base-100 text-base-content">
      <h1 className="text-3xl font-semibold tracking-tight">ReadYomu</h1>
      {snapshot && (
        <>
          <p>Revisão {snapshot.revision}</p>
          <label className="flex items-center gap-2">
            Idioma
            <select
              className="select"
              value={snapshot.uiLanguage}
              onChange={(event) => {
                const language = event.target.value as UiLanguage;
                void run(() => backend.setUiLanguage(language));
              }}
            >
              {LANGUAGES.map(({ tag, name }) => (
                <option key={tag} value={tag}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
    </main>
  );
}

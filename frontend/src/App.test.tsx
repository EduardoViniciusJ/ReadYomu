import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { lastColor, rememberColor } from "./reader/annotations/colors";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "./dev/sampleBackend";
import { NO_COMFORT } from "./reader/comfort/defaults";
import type { AppSnapshot, Backend, BookSummary, UiLanguage, UiTheme } from "./contracts";

const snapshot = (revision: number, uiLanguage: UiLanguage = "pt-BR", uiTheme: UiTheme = "dark"): AppSnapshot => ({
  revision,
  uiLanguage,
  uiTheme,
  readingSettings: DEFAULT_READING_SETTINGS,
  dailyGoalMinutes: null,
  terminalNoticeSeen: false,
  speech: { rate: 100, voices: {} },
  comfort: NO_COMFORT,
  markerColor: "yellow",
  translation: { translator: "offline", onlineNoticeSeen: false, hover: true },
  dictionariesOff: [],
  checkUpdates: true, uiScale: 100, terminalFontSize: 13,
  ai: { last: null, paths: { claude: null, codex: null, opencode: null } },
});

function fakeBackend(overrides: Partial<Backend> = {}) {
  let listener: (next: AppSnapshot) => void = () => {};
  const unsubscribe = vi.fn();
  const backend: Backend = {
    ...sampleBackend(0),
    getState: vi.fn(async () => snapshot(3)),
    setUiLanguage: vi.fn(async (language: UiLanguage) => snapshot(4, language)),
    setUiTheme: vi.fn(async (theme: UiTheme) => snapshot(4, "pt-BR", theme)),
    setReadingSettings: vi.fn(async () => snapshot(4)),
    searchBook: vi.fn(async () => ({ hits: [], nextCursor: null })),
    listBooks: vi.fn(async () => []),
    openBook: vi.fn(() => Promise.reject({ code: "not_found" })),
    removeBook: vi.fn(async () => {}),
    chooseFiles: vi.fn(async () => []),
    importFiles: vi.fn(async () => []),
    subscribeImports: vi.fn(async () => () => {}),
    subscribeDrops: vi.fn(async () => () => {}),
    listBookFiles: vi.fn(async () => []),
    readBookFile: vi.fn(async () => new ArrayBuffer(0)),
    readBookRange: vi.fn(async () => ({ size: 0, bytes: new Uint8Array() })),
    getReadingPosition: vi.fn(async () => null),
    saveReadingPosition: vi.fn(async () => {}),
    recordReading: vi.fn(async () => {}),
    getReadingStats: vi.fn(() => Promise.reject({ code: "database_error" })),
    setDailyGoal: vi.fn(async () => snapshot(4)),
    subscribe: vi.fn(async (next: (value: AppSnapshot) => void) => {
      listener = next;
      return unsubscribe;
    }),
    ...overrides,
  };
  const emit = (next: AppSnapshot) => act(() => listener(next));
  return { backend, emit, unsubscribe };
}

/** The language and the theme are in the settings. */
const languageSelect = async () => {
  // Not with Ctrl+,: the title may show a moment before the screen listens to the keyboard.
  fireEvent.click(await screen.findByRole("button", { name: /^(Configurações|Settings)$/ }));
  return screen.findByRole<HTMLSelectElement>("combobox", { name: /Idioma|Language/ });
};
const themeSelect = async () => {
  await languageSelect();
  fireEvent.click(screen.getByRole("button", { name: "Aparência" }));
  return screen.getByRole<HTMLSelectElement>("combobox", { name: "Tema" });
};
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const choose = (select: HTMLElement, value: UiLanguage | UiTheme) =>
  fireEvent.change(select, { target: { value } });

const root = document.documentElement;

afterEach(() => {
  cleanup();
  root.removeAttribute("lang");
  delete root.dataset.theme;
});

describe("App", () => {
  it("starts with the saved highlight color and saves the next one", async () => {
    const setMarkerColor = vi.fn(async () => ({ ...snapshot(4), markerColor: "green" as const }));
    const { backend } = fakeBackend({ getState: vi.fn(async () => ({ ...snapshot(3), markerColor: "pink" as const })), setMarkerColor });
    render(<App backend={backend} />);
    await vi.waitFor(() => expect(lastColor()).toBe("pink"));

    await act(async () => rememberColor("green"));

    expect(setMarkerColor).toHaveBeenCalledExactlyOnceWith("green");
    expect(lastColor()).toBe("green");
  });

  it("opens in the library", async () => {
    render(<App backend={fakeBackend().backend} />);
    expect(await heading("Todos os livros")).toBeTruthy();
    expect(screen.getByText("ReadYomu")).toBeTruthy();
  });

  it("opens a book in the reader and goes back to the library", async () => {
    const book: BookSummary = {
      id: "b1",
      title: "O Farol",
      author: null,
      language: "pt-BR",
      format: "pdf",
      status: "unread",
      progress: 0,
      lastOpenedAt: null,
      importedAt: 0,
      pageCount: null,
    };
    const { backend } = fakeBackend({ closeBook: vi.fn(async () => {}) });
    render(<App backend={backend} startBook={book} />);
    expect(await heading("O Farol")).toBeTruthy();
    expect(backend.closeBook).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Biblioteca" }));
    expect(await heading("Todos os livros")).toBeTruthy();
    expect(backend.closeBook).toHaveBeenCalledExactlyOnceWith("b1");
  });

  it("goes back to the library even if closing the book fails", async () => {
    const book: BookSummary = {
      id: "b1",
      title: "O Farol",
      author: null,
      language: "pt-BR",
      format: "pdf",
      status: "unread",
      progress: 0,
      lastOpenedAt: null,
      importedAt: 0,
      pageCount: null,
    };
    const { backend } = fakeBackend({ closeBook: vi.fn(() => Promise.reject({ code: "state_unavailable" })) });
    render(<App backend={backend} startBook={book} />);
    fireEvent.click(await screen.findByRole("button", { name: "Biblioteca" }));
    expect(await heading("Todos os livros")).toBeTruthy();
  });

  it("shows the state that comes from the backend", async () => {
    const { backend } = fakeBackend({ getState: async () => snapshot(3, "en") });
    render(<App backend={backend} />);
    expect(await heading("All books")).toBeTruthy();
    expect((await languageSelect()).value).toBe("en");
  });

  it("changes the language through the backend", async () => {
    const { backend } = fakeBackend();
    render(<App backend={backend} />);
    choose(await languageSelect(), "en");
    expect(await heading("Settings")).toBeTruthy();
    expect((await languageSelect()).value).toBe("en");
    expect(backend.setUiLanguage).toHaveBeenCalledExactlyOnceWith("en");
  });

  it("follows change events and ignores older revisions", async () => {
    const { backend, emit } = fakeBackend();
    render(<App backend={backend} />);
    await heading("Todos os livros");
    emit(snapshot(7, "en"));
    expect(await heading("All books")).toBeTruthy();
    emit(snapshot(5, "pt-BR"));
    expect(await heading("All books")).toBeTruthy();
    expect((await languageSelect()).value).toBe("en");
  });

  it("translates every text when the language changes", async () => {
    const { backend } = fakeBackend();
    const { container } = render(<App backend={backend} />);
    const select = await languageSelect();
    expect(root.lang).toBe("pt-BR");
    expect(container.textContent).toContain("Meta diária");
    choose(select, "en");
    expect(await heading("Settings")).toBeTruthy();
    expect(root.lang).toBe("en");
    expect(container.textContent).not.toMatch(/Idioma|Tema|Escuro|Claro|Biblioteca|Todos|Lendo|Estudo|Coleções|Continuar|Adicionar|livros/);
    // The library too, not only the settings.
    fireEvent.click(screen.getByRole("button", { name: /All books/ }));
    expect(await heading("All books")).toBeTruthy();
    expect(container.textContent).not.toMatch(/Idioma|Tema|Biblioteca|Todos|Lendo|Estudo|Coleções|Continuar|Adicionar|livros/);
  });

  it("changes the colors when the theme changes", async () => {
    const { backend } = fakeBackend();
    render(<App backend={backend} />);
    const select = await themeSelect();
    expect(root.dataset.theme).toBe("readyomu-dark");
    choose(select, "light");
    await vi.waitFor(() => expect(root.dataset.theme).toBe("readyomu-light"));
    expect(backend.setUiTheme).toHaveBeenCalledExactlyOnceWith("light");
  });

  it("takes the theme of the system, and follows it", async () => {
    let dark = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return query === "(prefers-color-scheme: dark)" && dark;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    const { backend, emit } = fakeBackend({ getState: async () => snapshot(3, "pt-BR", "system") });
    render(<App backend={backend} />);
    await heading("Todos os livros");
    expect(root.dataset.theme).toBe("readyomu-light");
    // The title may show a moment before the app listens to the system.
    await vi.waitFor(() => expect(listeners.size).toBe(1));
    dark = true;
    act(() => listeners.forEach((notify) => notify()));
    expect(root.dataset.theme).toBe("readyomu-dark");
    // A theme of the user's own no longer listens to the system.
    emit(snapshot(4, "pt-BR", "blue"));
    expect(root.dataset.theme).toBe("readyomu-blue");
    expect(listeners.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it("shows nothing until it knows the theme, so the wrong one never flashes", async () => {
    let resolve: (value: AppSnapshot) => void = () => {};
    const state = new Promise<AppSnapshot>((done) => {
      resolve = done;
    });
    const { backend } = fakeBackend({ getState: () => state });
    const { container } = render(<App backend={backend} />);
    expect(container.childElementCount).toBe(0);
    expect(root.dataset.theme).toBeUndefined();
    await act(async () => resolve(snapshot(0, "en", "light")));
    expect(root.dataset.theme).toBe("readyomu-light");
    expect(await heading("All books")).toBeTruthy();
  });

  it("keeps the new theme and warns when it could not be saved", async () => {
    const { backend, emit } = fakeBackend();
    vi.mocked(backend.setUiTheme).mockImplementationOnce(async () => {
      emit(snapshot(4, "en", "light"));
      throw { code: "preferences_not_saved" };
    });
    render(<App backend={backend} />);
    choose(await themeSelect(), "light");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("could not be saved");
    expect(root.dataset.theme).toBe("readyomu-light");
  });

  it("stops listening when it unmounts", async () => {
    const { backend, unsubscribe } = fakeBackend();
    const { unmount } = render(<App backend={backend} />);
    await heading("Todos os livros");
    expect(unsubscribe).not.toHaveBeenCalled();
    unmount();
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce());
  });

  it("stops listening even if it unmounts before the subscription is ready", async () => {
    const unsubscribe = vi.fn();
    let resolve: (value: () => void) => void = () => {};
    const ready = new Promise<() => void>((done) => {
      resolve = done;
    });
    const { backend } = fakeBackend({ subscribe: () => ready });
    render(<App backend={backend} />).unmount();
    resolve(unsubscribe);
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce());
    expect(backend.getState).not.toHaveBeenCalled();
  });

  it("shows a friendly error when the state cannot be read", async () => {
    const { backend } = fakeBackend({
      getState: () => Promise.reject("internal: lock poisoned at ipc.rs"),
    });
    render(<App backend={backend} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Algo deu errado. Tente de novo.");
    expect(root.dataset.theme).toBe("readyomu-navy");
  });

  it("shows a friendly error when it cannot subscribe", async () => {
    const { backend } = fakeBackend({ subscribe: () => Promise.reject(new Error("denied")) });
    render(<App backend={backend} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("keeps the state when an action is refused and clears the error on success", async () => {
    const { backend } = fakeBackend();
    vi.mocked(backend.setUiLanguage).mockRejectedValueOnce({ code: "unsupported_language" });
    render(<App backend={backend} />);
    choose(await languageSelect(), "en");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Este idioma não é suportado.");
    expect((await languageSelect()).value).toBe("pt-BR");

    choose(await languageSelect(), "en");
    expect(await heading("Settings")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { AppSnapshot, Backend, UiLanguage } from "./contracts";

const snapshot = (revision: number, uiLanguage: UiLanguage = "pt-BR"): AppSnapshot => ({
  revision,
  uiLanguage,
});

function fakeBackend(overrides: Partial<Backend> = {}) {
  let listener: (next: AppSnapshot) => void = () => {};
  const unsubscribe = vi.fn();
  const backend: Backend = {
    getState: vi.fn(async () => snapshot(3)),
    setUiLanguage: vi.fn(async (language: UiLanguage) => snapshot(4, language)),
    subscribe: vi.fn(async (next: (value: AppSnapshot) => void) => {
      listener = next;
      return unsubscribe;
    }),
    ...overrides,
  };
  const emit = (next: AppSnapshot) => act(() => listener(next));
  return { backend, emit, unsubscribe };
}

const languageSelect = () => screen.findByLabelText<HTMLSelectElement>("Idioma");
const choose = (select: HTMLElement, value: UiLanguage) =>
  fireEvent.change(select, { target: { value } });

afterEach(cleanup);

describe("App", () => {
  it("shows the product name as the main heading", async () => {
    render(<App backend={fakeBackend().backend} />);
    expect(screen.getByRole("heading", { level: 1, name: "ReadYomu" })).toBeTruthy();
    await languageSelect();
  });

  it("shows the state that comes from the backend", async () => {
    const { backend } = fakeBackend({ getState: async () => snapshot(3, "en") });
    render(<App backend={backend} />);
    expect(await screen.findByText("Revisão 3")).toBeTruthy();
    expect((await languageSelect()).value).toBe("en");
  });

  it("changes the language through the backend", async () => {
    const { backend } = fakeBackend();
    render(<App backend={backend} />);
    choose(await languageSelect(), "en");
    expect(await screen.findByText("Revisão 4")).toBeTruthy();
    expect((await languageSelect()).value).toBe("en");
    expect(backend.setUiLanguage).toHaveBeenCalledExactlyOnceWith("en");
  });

  it("follows change events and ignores older revisions", async () => {
    const { backend, emit } = fakeBackend();
    render(<App backend={backend} />);
    await screen.findByText("Revisão 3");
    emit(snapshot(7, "en"));
    expect(screen.getByText("Revisão 7")).toBeTruthy();
    emit(snapshot(5, "pt-BR"));
    expect(screen.getByText("Revisão 7")).toBeTruthy();
    expect((await languageSelect()).value).toBe("en");
  });

  it("stops listening when it unmounts", async () => {
    const { backend, unsubscribe } = fakeBackend();
    const { unmount } = render(<App backend={backend} />);
    await screen.findByText("Revisão 3");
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
    expect(await screen.findByText("Revisão 4")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

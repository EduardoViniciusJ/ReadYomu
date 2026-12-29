import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import type { Backend, BookFormat, BookSummary, ComfortSettings } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { Reader } from "../Reader";
import { UiScaleContext } from "../uiScale";
import type { BookViewProps } from "../types";
import { NO_COMFORT } from "./defaults";
import { followPointer } from "./followPointer";
import { RestNotice } from "./RestNotice";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const book: BookSummary = {
  id: "b1",
  title: "The Salt Road",
  author: null,
  language: "en",
  format: "epub",
  status: "reading",
  progress: 0.1,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};

let view: BookViewProps | null = null;
let mounts = 0;
function View(props: BookViewProps) {
  view = props;
  useEffect(() => void mounts++, []);
  return <div data-testid="view" />;
}
const views = { epub: View, txt: View, pdf: View };

function show(comfort: ComfortSettings = NO_COMFORT, format: BookFormat = "epub", backend: Backend = sampleBackend(0)) {
  const save = vi.spyOn(backend, "setComfortSettings");
  render(<Reader backend={backend} book={{ ...book, format }} language="pt-BR" t={messages("pt-BR")} settings={DEFAULT_READING_SETTINGS} comfort={comfort} onClose={() => {}} views={views} />);
  return { save };
}

const openTab = () => {
  fireEvent.click(screen.getByRole("button", { name: "Ajustes de leitura" }));
  fireEvent.click(screen.getByRole("tab", { name: "Conforto" }));
};
const ruler = () => screen.queryByTestId("reading-ruler");
const light = () => screen.queryByTestId("warm-light");
const toggle = (name: string) => fireEvent.click(screen.getByRole("switch", { name }));

describe("comfort", () => {
  it.each(["epub", "pdf"] as const)("is all off at first, with its tab also in %s", (format) => {
    show(NO_COMFORT, format);
    expect(ruler()).toBeNull();
    expect(light()).toBeNull();
    openTab();
    for (const name of ["Régua de leitura", "Lembrete de descanso"]) {
      expect(screen.getByRole<HTMLInputElement>("switch", { name }).checked).toBe(false);
    }
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Desligada" }).checked).toBe(true);
  });

  it("turns the ruler on and off, saving each time, without reopening the book", () => {
    const { save } = show();
    openTab();
    const before = mounts;
    toggle("Régua de leitura");
    expect(ruler()?.style.height).toBe("40px");
    expect(save).toHaveBeenLastCalledWith({ ...NO_COMFORT, ruler: { enabled: true, height: 40 } });
    toggle("Régua de leitura");
    expect(ruler()).toBeNull();
    expect(screen.getByTestId("view")).toBeTruthy();
    expect(mounts).toBe(before);
  });

  it("moves the band with the pointer, also the one inside the book", () => {
    show({ ...NO_COMFORT, ruler: { enabled: true, height: 40 } });
    expect(ruler()?.style.top).toBe("40%");
    act(() => view?.onPointer?.(120));
    expect(ruler()?.style.top).toBe("120px");
    fireEvent(screen.getByTestId("view"), new MouseEvent("pointermove", { bubbles: true, clientY: 80 }));
    expect(ruler()?.style.top).toBe("80px");
  });

  it("counts the pointer of a frame from the window", () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const doc = frame.contentDocument as Document;
    vi.spyOn(frame, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 50, 100, 100));
    const move = vi.fn();
    followPointer(doc, move);
    doc.dispatchEvent(new MouseEvent("pointermove", { clientX: 15, clientY: 30 }));
    expect(move).toHaveBeenCalledWith(80, 25);
    frame.remove();
  });

  it("turns the warm light on by hand, with the strength chosen", async () => {
    const { save } = show();
    openTab();
    fireEvent.click(screen.getByRole("radio", { name: "Ligada" }));
    expect(light()?.style.opacity).toBe("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Mais: Intensidade" }));
    expect(light()?.style.opacity).toBe("0.35");
    // One save at a time, in the order of the choices.
    await waitFor(() => expect(save).toHaveBeenLastCalledWith({ ...NO_COMFORT, warm: { ...NO_COMFORT.warm, mode: "on", intensity: 35 } }));
    fireEvent.click(screen.getByRole("radio", { name: "Desligada" }));
    expect(light()).toBeNull();
  });

  it("follows the schedule past midnight as the clock goes", () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 21, 59) });
    show({ ...NO_COMFORT, warm: { mode: "schedule", from: 22 * 60, to: 6 * 60, intensity: 30 } });
    expect(light()).toBeNull();
    act(() => void vi.advanceTimersByTime(70_000));
    expect(light()).toBeTruthy();
    act(() => void vi.setSystemTime(new Date(2026, 0, 2, 6, 0)));
    act(() => void vi.advanceTimersByTime(10_000));
    expect(light()).toBeNull();
  });

  it("changes a time of the schedule, and waits for a whole one", () => {
    const { save } = show({ ...NO_COMFORT, warm: { ...NO_COMFORT.warm, mode: "schedule" } });
    openTab();
    const from = screen.getByLabelText<HTMLInputElement>("Das");
    expect(from.value).toBe("20:00");
    fireEvent.change(from, { target: { value: "" } });
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(from, { target: { value: "18:30" } });
    expect(save).toHaveBeenLastCalledWith({ ...NO_COMFORT, warm: { ...NO_COMFORT.warm, mode: "schedule", from: 1110 } });
  });

  it("says when the choice could not be saved", async () => {
    const backend = sampleBackend(0);
    backend.setComfortSettings = () => Promise.reject({ code: "preferences_not_saved" });
    show(NO_COMFORT, "epub", backend);
    openTab();
    toggle("Régua de leitura");
    expect((await screen.findByRole("alert")).textContent).toBe(messages("pt-BR").errorPreferencesNotSaved);
  });
});

describe("reminder to rest", () => {
  const reading = async (minutes: number) => {
    for (let second = 0; second < minutes * 60; second++) await act(() => vi.advanceTimersByTimeAsync(1_000));
  };
  const notice = () => screen.queryByText("Hora de descansar");

  async function open() {
    vi.useFakeTimers();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const backend = sampleBackend(0);
    await backend.setComfortSettings({ ...NO_COMFORT, rest: { enabled: true, minutes: 5 } });
    render(<App backend={backend} startBook={{ ...book, format: "pdf" }} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
  }

  it("comes after the minutes of reading, can be put off and answered", async () => {
    await open();
    await reading(4);
    expect(notice()).toBeNull();
    await reading(1.1);
    expect(notice()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mais 5 minutos" }));
    expect(notice()).toBeNull();
    await reading(5.1);
    expect(notice()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ok, vou descansar" }));
    await reading(4);
    expect(notice()).toBeNull();
  });

  it("is as flat as the rest of the app", () => {
    render(<RestNotice onRested={() => {}} onLater={() => {}} t={messages("pt-BR")} />);
    expect(screen.getByRole("status").className).not.toMatch(/\bshadow/);
  });

  it("does not count with the library open", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Biblioteca" }));
    await reading(6);
    expect(notice()).toBeNull();
  });
});

describe("the ruler at another size of the interface", () => {
  it("keeps the height it has on the screen", () => {
    const comfort = { ...NO_COMFORT, ruler: { enabled: true, height: 48 } };
    render(
      <UiScaleContext value={150}>
        <Reader backend={sampleBackend(0)} book={book} language="pt-BR" t={messages("pt-BR")} settings={DEFAULT_READING_SETTINGS} comfort={comfort} onClose={() => {}} views={views} />
      </UiScaleContext>,
    );
    expect(ruler()?.style.height).toBe("32px");
  });
});

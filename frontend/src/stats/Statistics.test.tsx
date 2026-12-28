import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookSummary, ReadingStats, UiLanguage } from "../contracts";
import { messages } from "../i18n";
import { firstDay } from "./board";
import { Statistics } from "./Statistics";

/** jsdom has no layout: the tests say when a size changed. */
const observers = new Set<() => void>();

beforeEach(() => {
  observers.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly notify: () => void) {}
      observe() {
        observers.add(this.notify);
      }
      disconnect() {
        observers.delete(this.notify);
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** 2026-12-15, a Tuesday. */
const TODAY = Date.UTC(2026, 11, 15) / 86_400_000;

const book = (id: string, fields: Partial<BookSummary> = {}): BookSummary => ({
  id,
  title: id,
  author: null,
  language: null,
  format: "epub",
  status: "reading",
  progress: 0.5,
  lastOpenedAt: 1,
  importedAt: 0,
  pageCount: null,
  ...fields,
});

const stats: ReadingStats = {
  today: TODAY,
  currentStreak: 1,
  longestStreak: 1_200,
  weekPages: 12.4,
  days: [
    { day: TODAY - 2, seconds: 40, pages: 0 },
    { day: TODAY - 1, seconds: 4_830, pages: 1.2 },
    { day: TODAY, seconds: 750, pages: 11.2 },
  ],
  books: [{ bookId: "Farol", secondsLeft: 4_830 }],
};

async function show(
  options: { stats?: Partial<ReadingStats>; books?: BookSummary[]; goal?: number | null; language?: UiLanguage } = {},
) {
  const { goal = null, language = "pt-BR", books = [] } = options;
  const onGoal = vi.fn();
  const backend = { getReadingStats: async () => ({ ...stats, ...options.stats }), listBooks: async () => books };
  await act(async () => {
    render(<Statistics backend={backend} goal={goal} onGoal={onGoal} error={null} language={language} t={messages(language)} />);
  });
  return onGoal;
}

const board = () => screen.getByRole("grid", { name: /Dias de leitura|Reading days/ });
const day = (name: RegExp) => within(board()).getByRole("gridcell", { name });
const tip = () => screen.getByTestId("day-tip").textContent;

describe("figures", () => {
  const figures = () => screen.getAllByRole("definition").map((value) => value.textContent);

  it("shows the streak and its record, today, the pages of the year and of the week, and the finished books", async () => {
    await show({ books: [book("Lido", { status: "finished" }), book("Farol")] });
    expect(figures()).toEqual(["1 dia", "Recorde: 1.200 dias", "12 min", "12", "12 nos últimos 7 dias", "1"]);
  });

  it("sums the pages of this calendar year only, and says the goal", async () => {
    const newYear = Date.UTC(2026, 0, 1) / 86_400_000;
    const days = [
      { day: newYear - 1, seconds: 600, pages: 500 },
      { day: newYear, seconds: 600, pages: 1_000.4 },
      { day: TODAY, seconds: 600, pages: 284 },
    ];
    await show({ stats: { days }, goal: 20 });
    expect(figures()).toContain("1.284");
    expect(figures()).toContain("Meta diária: 20 min");
  });

  it("invites a new user to read", async () => {
    await show({ stats: { currentStreak: 0, longestStreak: 0, weekPages: 0, days: [] } });
    expect(screen.getByText(/leia por 1 minuto/)).toBeTruthy();
    expect(day(/^15 de dezembro de 2026: sem leitura$/)).toBeTruthy();
  });

  it("shows why the statistics did not load", async () => {
    const backend = { getReadingStats: () => Promise.reject({ code: "database_error" }), listBooks: async () => [] };
    render(<Statistics backend={backend} goal={null} onGoal={vi.fn()} error={null} language="pt-BR" t={messages("pt-BR")} />);
    expect((await screen.findByRole("alert")).textContent).toBe("Não foi possível acessar a sua biblioteca.");
  });
});

describe("reading board", () => {
  it("has the year up to today, one row per weekday", async () => {
    await show();
    expect(within(board()).getAllByRole("row")).toHaveLength(7);
    const cells = within(board()).getAllByRole("gridcell");
    expect(cells).toHaveLength(TODAY - firstDay(TODAY) + 1);
    expect(within(board()).queryByRole("gridcell", { name: /16 de dezembro de 2026/ })).toBeNull();
  });

  it("says the date, the time and the pages of a day", async () => {
    await show();
    expect(day(/^14 de dezembro de 2026: 1 h 20 min, 1 página$/).dataset.level).toBe("4");
    expect(day(/^15 de dezembro de 2026: 12 min, 11 páginas$/).dataset.level).toBe("1");
  });

  it("marks the days of the current streak", async () => {
    await show({ stats: { currentStreak: 2 } });
    const marked = within(board()).getAllByRole("gridcell").filter((cell) => cell.dataset.streak);
    expect(marked).toEqual([day(/^14 de dezembro de 2026/), day(/^15 de dezembro de 2026/)]);
  });

  it("leaves a day under a minute empty, as in the streak", async () => {
    await show();
    expect(day(/^13 de dezembro de 2026: menos de 1 min$/).dataset.level).toBe("0");
  });

  it("is one Tab stop, and the arrows walk through the days", async () => {
    await show();
    const stops = () => within(board()).getAllByRole("gridcell").filter((cell) => cell.tabIndex === 0);
    const today = day(/^15 de dezembro de 2026/);
    expect(stops()).toEqual([today]);
    act(() => today.focus());
    fireEvent.keyDown(today, { key: "ArrowUp" });
    const yesterday = day(/^14 de dezembro de 2026/);
    expect(document.activeElement).toBe(yesterday);
    expect(stops()).toEqual([yesterday]);
    expect(tip()).toBe("14 de dezembro de 2026: 1 h 20 min, 1 página");
    fireEvent.keyDown(yesterday, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(day(/^7 de dezembro de 2026/));
  });

  it("shows the day under the mouse", async () => {
    await show({ language: "en" });
    fireEvent.mouseEnter(day(/^December 14, 2026/));
    expect(tip()).toBe("December 14, 2026: 1 h 20 min, 1 page");
    fireEvent.mouseLeave(board());
    expect(tip()).toContain("December 15, 2026");
  });

  it("explains the levels in minutes", async () => {
    await show();
    expect(screen.getByText("Minutos por dia:").parentElement?.textContent).toBe("Minutos por dia:01–1415–2930–5960+");
  });
});

describe("reading board in a narrow window", () => {
  const BOARD = 848;
  let width = 0;
  let left = 0;

  const open = async (from: number) => {
    width = from;
    left = 0;
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => Math.max(BOARD, width));
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    vi.spyOn(Element.prototype, "scrollLeft", "get").mockImplementation(() => left);
    // As in a browser, it stops at the end.
    vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation((to) => {
      left = Math.min(to, Math.max(BOARD - width, 0));
    });
    await show();
    return board().parentElement!;
  };
  const resize = (to: number) => {
    width = to;
    act(() => observers.forEach((notify) => notify()));
  };
  const showsToday = (scroller: HTMLElement) => scroller.scrollLeft + width >= BOARD;

  it("opens at today without taking the focus", async () => {
    const scroller = await open(500);
    expect(showsToday(scroller)).toBe(true);
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps today in view when the window gets narrow", async () => {
    const scroller = await open(1_100);
    resize(500);
    expect(showsToday(scroller)).toBe(true);
    expect(document.activeElement).toBe(document.body);
  });

  it("stays where the user scrolled to", async () => {
    const scroller = await open(500);
    scroller.scrollLeft = 50;
    fireEvent.scroll(scroller);
    resize(450);
    expect(scroller.scrollLeft).toBe(50);
  });
});

it("lists the last 14 days, with and without reading", async () => {
  await show();
  const days = within(screen.getByRole("list", { name: "Últimos 14 dias" })).getAllByRole("listitem");
  expect(days).toHaveLength(14);
  expect(days[0]?.textContent).toContain("2 de dezembro de 2026: 0 min");
  expect(days[12]?.textContent).toContain("14 de dezembro de 2026: 1 h 20 min");
});

describe("daily goal", () => {
  it("is off until the user turns it on", async () => {
    const onGoal = await show();
    expect(screen.queryByRole("spinbutton")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Meta diária" }));
    expect(onGoal).toHaveBeenCalledExactlyOnceWith(15);
  });

  it("shows how far today is and turns off", async () => {
    const onGoal = await show({ goal: 20 });
    expect(screen.getByText("12 de 20 min")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onGoal).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("saves new minutes and brings the old ones back when they are not valid", async () => {
    const onGoal = await show({ goal: 20 });
    const minutes = screen.getByRole<HTMLInputElement>("spinbutton", { name: "Minutos por dia" });
    for (const invalid of ["", "0", "1441", "2.5"]) {
      fireEvent.change(minutes, { target: { value: invalid } });
      fireEvent.blur(minutes);
      expect(minutes.value).toBe("20");
    }
    expect(onGoal).not.toHaveBeenCalled();
    fireEvent.change(minutes, { target: { value: "45" } });
    fireEvent.blur(minutes);
    expect(onGoal).toHaveBeenCalledExactlyOnceWith(45);
  });
});

it("shows the time left of the books in progress", async () => {
  const books = [book("Farol"), book("Novo", { lastOpenedAt: 2 }), book("Lido", { status: "finished", progress: 1 })];
  await show({ books });
  const items = within(screen.getByRole("region", { name: "Lendo agora" })).getAllByRole("listitem");
  expect(items).toHaveLength(2);
  expect(items[0]?.textContent).toContain("Novo");
  expect(items[0]?.textContent).toContain("aparece depois de 10 min");
  expect(items[1]?.textContent).toContain("Faltam cerca de 1 h 20 min");
});

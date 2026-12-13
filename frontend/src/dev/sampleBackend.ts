// Development only: main.tsx loads this file behind `import.meta.env.DEV`, so no
// production build has it. Open http://127.0.0.1:1420/?books=1000 in a browser.
import type { AppSnapshot, Backend, BookFormat, BookStatus, BookSummary, ReadingPosition } from "../contracts";

const THINGS = [
  "O Farol", "A Última Chuva", "Cartas", "O Relógio", "The Glass Orchard", "A Quiet Engine", "O Jardim", "Notes",
  "The Salt Road", "Memórias", "A Sombra", "Winter Maps", "O Inventário", "Small Lanterns", "A Ponte", "The Borrowed Sea",
];
const PLACES = [
  "de Areia Branca", "do Sétimo Andar", "from Nowhere", "da Ilha Invisível", "at Low Tide", "dos Dias Iguais",
  "of Harrow Lane", "que Ninguém Leu", "for Beginners", "do Norte",
  "e Outras Histórias Curtas Para Ler Antes de Dormir em Noites Muito Compridas",
];
const AUTHORS = [
  "Áurea Monteverde", "Caio Brandt", "Nell Ashgrove", "Ítalo Sampaio", "Rhea Lindqvist", "Oto Vasconcelos", "Mina Farrow", null,
];
const LANGUAGES = ["pt-BR", "en", "es", "ja", null];
const FORMATS: BookFormat[] = ["epub", "pdf", "epub", "txt"];
const STATUSES: BookStatus[] = ["unread", "reading", "unread", "finished"];
const DAY = 86_400_000;
const TODAY = Date.UTC(2026, 11, 10);

const at = <T>(list: T[], index: number): T => list[index % list.length] as T;

function sampleBook(index: number): BookSummary {
  const status = at(STATUSES, index + Math.floor(index / 5));
  const volume = Math.floor(index / (THINGS.length * PLACES.length));
  return {
    id: `sample-${index}`,
    title: `${at(THINGS, index)} ${at(PLACES, index * 3 + 1)}${volume ? ` ${volume + 1}` : ""}`,
    author: at(AUTHORS, index * 5 + Math.floor(index / 8)),
    language: at(LANGUAGES, index * 3 + Math.floor(index / 5)),
    format: at(FORMATS, index + Math.floor(index / 4)),
    status,
    progress: status === "finished" ? 1 : status === "reading" ? (((index * 37) % 98) + 1) / 100 : 0,
    lastOpenedAt: status === "unread" ? null : TODAY - ((index * 13) % 400) * DAY,
    importedAt: TODAY - index * DAY,
  };
}

/** Everything in memory, so it works in a plain browser, without Rust. */
export function sampleBackend(count: number): Backend {
  let state: AppSnapshot = { revision: 0, uiLanguage: "pt-BR", uiTheme: "dark" };
  const change = (next: Partial<AppSnapshot>) => {
    state = { ...state, ...next, revision: state.revision + 1 };
    return state;
  };
  const positions = new Map<string, ReadingPosition>();
  return {
    getState: async () => state,
    setUiLanguage: async (uiLanguage) => change({ uiLanguage }),
    setUiTheme: async (uiTheme) => change({ uiTheme }),
    listBooks: async () => Array.from({ length: count }, (_, index) => sampleBook(index)),
    listBookFiles: () => Promise.reject({ code: "reader_unavailable" }),
    readBookFile: () => Promise.reject({ code: "reader_unavailable" }),
    readBookRange: () => Promise.reject({ code: "reader_unavailable" }),
    getReadingPosition: async (bookId) => positions.get(bookId) ?? null,
    saveReadingPosition: async (bookId, position) => {
      positions.set(bookId, position);
    },
    subscribe: async () => () => {},
  };
}

import type { FitAddon } from "@xterm/addon-fit";
import type { ITheme, Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import type { Terminals } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";
import { hasEcho, isAtShell, isFree, MIN_COLS, readComposer } from "./composer";

export type TerminalStatus = { kind: "idle" | "running" | "ended" } | { kind: "failed"; error: MessageKey };

/** `busy`, `narrow`: nothing was typed. `unsent`: it was typed, but Enter was not pressed. */
export type Asked = "sent" | "busy" | "narrow" | "unsent";

/**
 * One terminal of an open book. It belongs to the reader, not to the panel: the
 * panel lends it a place on screen, and hiding the panel keeps the shell running.
 * The shell starts the first time the terminal shows and ends with `dispose`.
 */
/** The size of the letter chosen in the settings, kept on `<html>`. */
function letterSize(): number {
  return Number(document.documentElement.dataset.terminalFont) || 13;
}

export class TerminalSession {
  private readonly host: HTMLDivElement;
  private term: Terminal | null = null;
  private fit: FitAddon | null = null;
  /** Where the terminal shows now; null while the panel is hidden. */
  private place: HTMLElement | null = null;
  private id: number | null = null;
  /** What the user typed before Rust gave the id, such as the reply to the first cursor query. */
  private pending: string[] = [];
  private observer: ResizeObserver | null = null;
  private themes: MutationObserver | null = null;
  private size = { cols: 0, rows: 0 };
  private status: TerminalStatus = { kind: "idle" };
  /** When the program last wrote on its screen. */
  private lastOutput = 0;
  private readonly listeners = new Set<() => void>();
  private disposed = false;
  /** Waits for the prompt to type the line; null when there is nothing to type. */
  private waiting: { decoder: TextDecoder; seen: string; timer: ReturnType<typeof setTimeout> } | null = null;

  constructor(
    private readonly backend: Terminals,
    private readonly bookId: string,
    /** Made by Rust, for the program the user chose: typed with Enter once the shell is ready. */
    private line?: string,
    /** The line to start again: without the request the first one may carry. */
    private readonly again = line,
  ) {
    this.host = document.createElement("div");
    this.host.className = "terminal-host";
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getStatus = () => this.status;

  /** Shows the terminal in `place`; the first time, the library loads and the shell starts. */
  attach(place: HTMLElement): void {
    this.place = place;
    place.append(this.host);
    if (this.term) return this.show(place, this.term);
    // Loaded on demand: most readings never open the terminal.
    // The font comes first: the library measures it once, to size the columns.
    Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit"), loadFont()]).then(
      ([xterm, addon]) => {
        // The panel may have hidden, or the book closed, while it loaded.
        if (this.disposed || !this.place) return;
        this.show(this.place, this.term ?? this.create(xterm.Terminal, addon.FitAddon));
      },
      () => this.setStatus({ kind: "failed", error: errorKey({ code: "terminal_unavailable" }) }),
    );
  }

  /** Takes the terminal off the screen; the shell goes on. */
  detach(): void {
    this.place = null;
    this.observer?.disconnect();
    this.observer = null;
    this.host.remove();
  }

  /** Starts a new shell after the old one ended, and types `line` there; without one, the same program as before. */
  restart(line = this.again): void {
    this.line = line;
    this.term?.reset();
    this.start();
  }

  /** The program was closed, and its shell waits for a command. */
  hasOnlyShell(): boolean {
    return this.term !== null && isAtShell(this.term, performance.now() - this.lastOutput);
  }

  /**
   * Types a request in the open conversation of Claude Code and sends it, only when its input is
   * empty and the program is at rest. In any other state a key could answer a question of the program.
   */
  async ask(request: string): Promise<Asked> {
    const term = this.term;
    if (!term || this.id === null || this.status.kind !== "running") return "busy";
    // Narrower, what was typed could not be checked.
    if (term.cols < MIN_COLS) return "narrow";
    if (!isFree(readComposer(term), performance.now() - this.lastOutput)) return "busy";
    this.send(`\x1b[200~${request}\x1b[201~`);
    for (let waited = 0; waited < ECHO_PATIENCE; waited += ECHO_STEP) {
      await new Promise((done) => setTimeout(done, ECHO_STEP));
      if (!hasEcho(term, request)) continue;
      this.send("\r");
      return "sent";
    }
    return "unsent";
  }

  /** The reader closed: the shell and its programs end. */
  dispose(): void {
    this.disposed = true;
    this.detach();
    this.closeShell();
    this.themes?.disconnect();
    this.term?.dispose();
    this.listeners.clear();
  }

  private show(place: HTMLElement, term: Terminal): void {
    this.observer?.disconnect();
    this.observer = new ResizeObserver(() => this.fitToPlace());
    this.observer.observe(place);
    this.fitToPlace();
    if (this.status.kind === "idle") this.start();
    else term.focus();
  }

  private create(XTerm: typeof Terminal, Fit: typeof FitAddon): Terminal {
    const term = new XTerm({ cursorBlink: true, fontFamily: FONT, fontSize: letterSize(), theme: themeFrom(document.documentElement) });
    this.fit = new Fit();
    term.loadAddon(this.fit);
    term.open(this.host);
    term.onData((data) => this.send(data));
    term.attachCustomKeyEventHandler((event) => clipboardKeys(term, event));
    // The command palette changes the theme with the book open.
    this.themes = new MutationObserver(() => {
      term.options.theme = themeFrom(document.documentElement);
      if (term.options.fontSize === letterSize()) return;
      term.options.fontSize = letterSize();
      this.fitToPlace();
    });
    this.themes.observe(document.documentElement, { attributeFilter: ["data-theme", "data-terminal-font"] });
    this.term = term;
    return term;
  }

  private start(): void {
    const term = this.term;
    if (!term) return;
    this.id = null;
    this.pending = [];
    this.setStatus({ kind: "running" });
    const listener = {
      output: (bytes: Uint8Array) => {
        this.lastOutput = performance.now();
        term.write(bytes);
        this.lookForPrompt(bytes);
      },
      exit: () => {
        // Rust keeps the ended terminal until it is closed.
        this.closeShell();
        this.setStatus({ kind: "ended" });
      },
    };
    this.waitForPrompt();
    const { cols, rows } = this.size;
    this.backend.openTerminal(this.bookId, cols || 80, rows || 24, listener).then(
      (id) => {
        if (this.disposed) return void this.backend.closeTerminal(id).catch(() => {});
        this.id = id;
        const typed = this.pending.join("");
        this.pending = [];
        if (typed) this.send(typed);
        term.focus();
      },
      (reason: unknown) => this.fail(reason),
    );
  }

  private waitForPrompt(): void {
    this.stopWaiting();
    if (!this.line) return;
    // Some shells have a prompt of their own: there the line goes after a while.
    this.waiting = { decoder: new TextDecoder(), seen: "", timer: setTimeout(() => this.typeLine(), PROMPT_PATIENCE) };
  }

  private lookForPrompt(bytes: Uint8Array): void {
    if (!this.waiting) return;
    this.waiting.seen += this.waiting.decoder.decode(bytes, { stream: true });
    if (this.waiting.seen.includes(PROMPT)) this.typeLine();
  }

  private typeLine(): void {
    this.stopWaiting();
    this.send(`${this.line}\r`);
  }

  private stopWaiting(): void {
    if (this.waiting) clearTimeout(this.waiting.timer);
    this.waiting = null;
  }

  private send(data: string): void {
    if (this.status.kind !== "running") return;
    if (this.id === null) return void this.pending.push(data);
    this.backend.writeTerminal(this.id, data).catch((reason: unknown) => this.fail(reason));
  }

  private fitToPlace(): void {
    if (!this.term || !this.fit || !this.host.isConnected) return;
    const next = this.fit.proposeDimensions();
    if (!next || !Number.isFinite(next.cols) || next.cols < 2 || next.rows < 1) return;
    if (next.cols === this.size.cols && next.rows === this.size.rows) return;
    this.size = { cols: next.cols, rows: next.rows };
    this.term.resize(next.cols, next.rows);
    if (this.id !== null) this.backend.resizeTerminal(this.id, next.cols, next.rows).catch((reason: unknown) => this.fail(reason));
  }

  private closeShell(): void {
    this.stopWaiting();
    if (this.id !== null) void this.backend.closeTerminal(this.id).catch(() => {});
    this.id = null;
  }

  private fail(reason: unknown): void {
    this.closeShell();
    this.setStatus({ kind: "failed", error: errorKey(reason) });
  }

  private setStatus(next: TerminalStatus): void {
    this.status = next;
    this.listeners.forEach((listener) => listener());
  }
}

/** Ctrl+C copies when there is a selection (else it interrupts, as in any shell); Ctrl+V pastes. */
function clipboardKeys(term: Terminal, event: KeyboardEvent): boolean {
  if (event.type !== "keydown" || !event.ctrlKey || event.altKey || event.metaKey) return true;
  if (event.code === "KeyC" && (event.shiftKey || term.hasSelection())) {
    event.preventDefault();
    void navigator.clipboard?.writeText(term.getSelection()).catch(() => {});
    return false;
  }
  // Left to the browser, which pastes into the terminal (bracketed paste included).
  return event.code !== "KeyV";
}

/** What the shell shows when it waits for a line (backend/src/pty/shell.rs). */
const PROMPT = "ReadYomu \u203a";
const PROMPT_PATIENCE = 4000;

/** How long the program has to show a request in its input, in milliseconds, and how often to look. */
const ECHO_PATIENCE = 1000;
const ECHO_STEP = 50;

const FONT = '"Fira Code", Consolas, monospace';

/** Without it, the terminal still opens, with the next font. */
async function loadFont(): Promise<void> {
  await document.fonts?.load('13px "Fira Code"').catch(() => {});
}

/** The app's colors, from the theme on the page. */
function themeFrom(root: HTMLElement): ITheme {
  const style = getComputedStyle(root);
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const background = color("--card", "#181818");
  const foreground = color("--foreground", "#ffffff");
  return { background, foreground, cursor: foreground, cursorAccent: background, selectionBackground: color("--input", "#3a3a3a") };
}

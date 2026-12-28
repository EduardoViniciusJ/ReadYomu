// The way through the book, one word at a time. Without React, so the timing is easy to follow.
import type { MessageKey } from "../../i18n";
import { type Ending, timeOf } from "./timing";
import type { SpeedCursor, SpeedSentence, SpeedSource } from "./types";
import { type Word, wordsOf } from "./words";

export interface SpeedState {
  /** `ended`: there is nothing after this word. */
  status: "loading" | "playing" | "paused" | "ended";
  sentence: SpeedSentence | null;
  words: Word[];
  /** The word on screen. */
  at: number;
  problem: MessageKey | null;
}

const START: SpeedState = { status: "loading", sentence: null, words: [], at: 0, problem: null };
/** Later than this, the time lost is not made up: the words would run. */
const LATE_MS = 50;

export class SpeedSession {
  state = START;
  readonly #cursor: SpeedCursor;
  /** The sentences of this chapter shown so far, to go back to. */
  #shown: SpeedSentence[] = [];
  #index = -1;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** When the word on screen gives way to the next. */
  #due = 0;
  #fetching = false;
  #closed = false;

  constructor(
    source: SpeedSource,
    private readonly wpm: () => number,
    private readonly changed: (state: SpeedState) => void,
  ) {
    this.#cursor = source.open();
    void this.#nextSentence();
  }

  play() {
    if (this.state.status !== "paused") return;
    this.#set({ status: "playing" });
    this.#due = performance.now();
    if (!this.#fetching) this.#wait();
  }

  pause() {
    clearTimeout(this.#timer);
    if (this.state.status === "playing") this.#set({ status: "paused" });
  }

  /** To the start of the sentence or, when already there, to the one before. */
  back() {
    const { sentence, at, status } = this.state;
    if (!sentence || this.#fetching) return;
    clearTimeout(this.#timer);
    // The word left behind does not lend its time to this one.
    this.#due = performance.now();
    if (at <= 1 && this.#index > 0) this.#index--;
    this.#show(status === "ended" ? "paused" : status);
  }

  /** The book still shows the word where the reading stopped. */
  isHere(): boolean {
    const { sentence, words, at } = this.state;
    return !this.#closed && sentence !== null && sentence.isOnScreen(words[at]?.start ?? 0);
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#cursor.clear();
  }

  #set(change: Partial<SpeedState>) {
    this.state = { ...this.state, ...change };
    this.changed(this.state);
  }

  /** Shows the first word of the current sentence. */
  #show(status: SpeedState["status"]) {
    const sentence = this.#shown[this.#index] as SpeedSentence;
    sentence.show();
    this.#set({ status, sentence, words: wordsOf(sentence.text), at: 0, problem: null });
    if (status !== "playing") return;
    this.#due = Math.max(this.#due, performance.now() - LATE_MS);
    this.#wait();
  }

  #wait() {
    const { words, at, sentence } = this.state;
    const word = words[at];
    if (!word || !sentence) return;
    const isLast = at === words.length - 1;
    const ending: Ending = !isLast ? null : sentence.endsBlock ? "paragraph" : "sentence";
    this.#due = Math.max(this.#due, performance.now() - LATE_MS) + timeOf(word.text, ending, this.wpm());
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#advance(), this.#due - performance.now());
  }

  #advance() {
    const { words, at, sentence } = this.state;
    const next = words[at + 1];
    if (!next) return void this.#nextSentence();
    sentence?.follow(next.start);
    this.#set({ at: at + 1 });
    this.#wait();
  }

  async #nextSentence() {
    if (this.#index + 1 < this.#shown.length) {
      this.#index++;
      return this.#show(this.state.status);
    }
    this.#fetching = true;
    let next: SpeedSentence | null = null;
    let problem: MessageKey | null = null;
    try {
      next = await this.#cursor.next();
      if (!next && !this.state.sentence) problem = "nothingToRead";
    } catch {
      problem = "errorSpeedReading";
    }
    this.#fetching = false;
    if (this.#closed) return;
    if (!next) return this.#set({ status: "ended", problem });
    if (this.#shown[0]?.chapter !== next.chapter) this.#shown = [];
    this.#index = this.#shown.push(next) - 1;
    this.#show(this.state.status === "playing" ? "playing" : "paused");
  }
}

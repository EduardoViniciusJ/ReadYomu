import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { AgentStatus, AppSnapshot, Backend } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";
import { withVoice } from "../reader/speech/useSpeechSettings";

afterEach(cleanup);

type Sample = ReturnType<typeof sampleBackend>;

async function open(section: string, overrides: (sample: Sample) => Partial<Backend> = () => ({}), sample = sampleBackend(0)) {
  render(<App backend={{ ...sample, ...overrides(sample) }} />);
  await screen.findByRole("heading", { level: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
  const main = screen.getByRole("heading", { level: 1, name: "Configurações" }).closest("main") as HTMLElement;
  fireEvent.click(within(within(main).getByRole("navigation")).getByRole("button", { name: section }));
  return within(main);
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const restore = (settings: ReturnType<typeof within>) => settings.getByRole("button", { name: "Restaurar padrão" });

describe("restore and undo", () => {
  it("offers to undo even when the file could not be written", async () => {
    const sample = sampleBackend(0);
    await sample.setUiTheme("light");
    let listener: (snapshot: AppSnapshot) => void = () => {};
    const settings = await open(
      "Aparência",
      () => ({
        subscribe: async (next) => {
          listener = next;
          return () => {};
        },
        // As Rust does: the state changes and is announced, then the write fails.
        restorePreferences: async (name) => {
          listener(await sample.restorePreferences(name));
          throw { code: "preferences_not_saved" };
        },
      }),
      sample,
    );
    fireEvent.click(restore(settings));
    expect(await settings.findByRole("button", { name: "Desfazer" })).toBeTruthy();
    expect(settings.getByRole("alert")).toBeTruthy();
  });

  it("stops undoing at the first failure and keeps it on screen", async () => {
    const sample = sampleBackend(0);
    await sample.setCheckUpdates(false);
    const setDailyGoal = vi.fn(sample.setDailyGoal);
    const settings = await open("Geral", () => ({ setDailyGoal, setCheckUpdates: () => Promise.reject({ code: "preferences_not_saved" }) }), sample);
    fireEvent.click(restore(settings));
    fireEvent.click(await settings.findByRole("button", { name: "Desfazer" }));
    await settle();
    expect(setDailyGoal).not.toHaveBeenCalled();
    expect(settings.getByRole("alert")).toBeTruthy();
  });

  it("is not undone by writes still waiting their turn", async () => {
    const held: (() => void)[] = [];
    const sample = sampleBackend(0);
    const settings = await open(
      "Leitura",
      () => ({
        setReadingSettings: (next) => new Promise((resolve) => held.push(() => resolve(sample.setReadingSettings(next)))),
      }),
      sample,
    );
    const size = settings.getByRole("slider", { name: "Tamanho da letra" });
    fireEvent.change(size, { target: { value: "24" } });
    fireEvent.change(size, { target: { value: "25" } });
    fireEvent.click(restore(settings));
    await settle();
    while (held.length > 0) {
      held.shift()?.();
      await settle();
    }
    await waitFor(async () => expect((await sample.getState()).readingSettings.fontSize).toBe(18));
  });

  it("keeps the focus and the status line where they were", async () => {
    const sample = sampleBackend(0);
    await sample.setUiTheme("light");
    const settings = await open("Aparência", () => ({}), sample);
    const button = restore(settings);
    const status = settings.getByRole("status");
    button.focus();
    fireEvent.click(button);
    await settings.findByRole("button", { name: "Desfazer" });
    await settle();
    expect(document.activeElement).toBe(button);
    expect(settings.getByRole("status")).toBe(status);
  });
});

const STATUSES: AgentStatus[] = [
  { agent: "claude", state: "ready", path: "c" },
  { agent: "codex", state: "ready", path: "x" },
  { agent: "opencode", state: "notInstalled", path: null },
];

describe("paths of the AI programs", () => {
  const program = (settings: ReturnType<typeof within>, name: string) => within(settings.getByRole("group", { name }));
  const typePath = async (settings: ReturnType<typeof within>) => {
    const box = await program(settings, "OpenCode").findByRole("textbox");
    fireEvent.change(box, { target: { value: "C:\\x\\opencode.exe" } });
  };
  const typed = (settings: ReturnType<typeof within>) => (program(settings, "OpenCode").queryByRole("textbox") as HTMLInputElement | null)?.value;

  it("keeps a refused path and says why", async () => {
    const settings = await open("IA", () => ({ setAiAgentPath: () => Promise.reject({ code: "invalid_program_path" }) }));
    await typePath(settings);
    fireEvent.click(program(settings, "OpenCode").getByRole("button", { name: "Salvar" }));
    await settle();
    expect(typed(settings)).toBe("C:\\x\\opencode.exe");
    const card = settings.getByRole("button", { name: "Verificar de novo" }).parentElement as HTMLElement;
    expect(within(card).getByRole("alert").textContent).not.toBe("");
  });

  it("keeps the typed path while checking again", async () => {
    let calls = 0;
    const settings = await open("IA", () => ({ aiAgentsStatus: () => (calls++ ? new Promise(() => {}) : Promise.resolve(STATUSES)) }));
    await typePath(settings);
    fireEvent.click(settings.getByRole("button", { name: "Verificar de novo" }));
    expect(typed(settings)).toBe("C:\\x\\opencode.exe");
  });

  it("ignores the answer of an older check", async () => {
    const answers: ((statuses: AgentStatus[]) => void)[] = [];
    const settings = await open("IA", () => ({ aiAgentsStatus: () => new Promise((resolve) => answers.push(resolve)) }));
    const claude = program(settings, "Claude Code");
    fireEvent.click(claude.getByRole("button", { name: "Definir caminho: Claude Code" }));
    fireEvent.change(claude.getByRole("textbox"), { target: { value: "C:\\claude.exe" } });
    fireEvent.click(claude.getByRole("button", { name: "Salvar" }));
    await settle();
    await act(async () => answers.at(-1)?.(STATUSES));
    await act(async () => answers[0]?.(STATUSES.map((status) => ({ ...status, state: "needsLogin" }))));
    expect(program(settings, "Codex").queryByText("Precisa entrar")).toBeNull();
  });
});

describe("letter of the terminal", () => {
  it("follows quick clicks before Rust answers", async () => {
    const held: (() => void)[] = [];
    const sent: number[] = [];
    const sample = sampleBackend(0);
    const settings = await open(
      "IA",
      () => ({
        setTerminalFontSize: (size) => {
          sent.push(size);
          return new Promise((resolve) => held.push(() => resolve(sample.setTerminalFontSize(size))));
        },
      }),
      sample,
    );
    const more = settings.getByRole("button", { name: "Mais: Tamanho da letra do terminal" });
    fireEvent.click(more);
    fireEvent.click(more);
    expect((settings.getByRole("slider", { name: "Tamanho da letra do terminal" }) as HTMLInputElement).value).toBe("15");
    while (held.length > 0) {
      held.shift()?.();
      await settle();
    }
    expect(sent).toEqual([14, 15]);
  });
});

describe("voices", () => {
  it("keeps the voice of a ninth language", () => {
    const voices = Object.fromEntries(["ar", "de", "en", "es", "fr", "it", "ja", "ko"].map((tag) => [tag, "v"]));
    expect(Object.keys(withVoice({ rate: 100, voices }, "pt", "Maria").voices)).toHaveLength(9);
  });
});

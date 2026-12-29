import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentCommand, AgentStatus, AiAgents, AiSettings } from "../../contracts";
import { messages } from "../../i18n";
import { ConnectAi } from "./ConnectAi";

const t = messages("pt-BR");
const NO_AI: AiSettings = { last: null, paths: { claude: null, codex: null, opencode: null } };

const STATUSES: AgentStatus[] = [
  { agent: "claude", state: "ready", path: "C:\\bin\\claude.exe" },
  { agent: "codex", state: "needsLogin", path: "C:\\bin\\codex.exe" },
  { agent: "opencode", state: "notInstalled", path: null },
];

const answer = (line: string): AgentCommand => ({ line, chat: null, fresh: false });

afterEach(cleanup);

function setup(options: { statuses?: AgentStatus[]; ai?: AiSettings; ready?: boolean; backend?: Partial<AiAgents> } = {}) {
  const backend = {
    aiAgentsStatus: vi.fn(async () => options.statuses ?? STATUSES),
    aiAgentCommand: vi.fn(async (_book: string, agent: string, action: string) => answer(`${agent} ${action} line`)),
    listAiChats: vi.fn(async () => []),
    forgetAiChat: vi.fn(async () => {}),
    setAiAgentPath: vi.fn(async () => ({}) as never),
    openExternalLink: vi.fn(async () => {}),
    ...options.backend,
  };
  const onStart = vi.fn();
  render(
    <ConnectAi backend={backend} bookId="b1" ai={options.ai ?? NO_AI} ready={options.ready ?? true} onStart={onStart} t={t} />,
  );
  return { backend, onStart };
}

const row = (name: string) => screen.getByRole("listitem", { name });
const settle = () => act(async () => {});
const openMenu = (name: string) =>
  act(async () => void fireEvent.keyDown(screen.getByRole("button", { name: `Mais opções ${name}` }), { key: "Enter" }));
/** The item acts only after the menu closed, on a timer: what it does has to be waited for. */
const choose = (item: string) => act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: item })));
/** The path is one step away, in the menu of the card. */
const pathField = async (name: string) => {
  await openMenu(name);
  await choose("Caminho do programa…");
  return screen.findByRole("textbox", { name: `Caminho do programa ${name}` });
};

describe("connect your AI", () => {
  it("lets the buttons of a program break, as with both steps and the menu", async () => {
    setup({ statuses: [{ agent: "opencode", state: "installed", path: "C:\\npm\\opencode.cmd" }] });
    await settle();
    const buttons = screen.getByRole("button", { name: "Mais opções OpenCode" }).parentElement!;
    expect(buttons.classList.contains("flex-wrap")).toBe(true);
  });

  it("lets the check button go under the title in a narrow panel", async () => {
    setup();
    await settle();
    const header = screen.getByRole("button", { name: "Verificar de novo" }).parentElement!;
    expect(header.classList.contains("flex-wrap")).toBe(true);
  });

  it("lists the main programs first and OpenCode as an option, each with its state", async () => {
    setup();
    expect(screen.getAllByText("Verificando…").length).toBeGreaterThan(0);
    await settle();
    const names = screen.getAllByRole("listitem").map((item) => item.getAttribute("aria-label"));
    expect(names).toEqual(["Claude Code", "Codex", "OpenCode"]);
    expect(within(row("Claude Code")).getByText("Pronta")).toBeTruthy();
    expect(within(row("Codex")).getByText("Precisa entrar")).toBeTruthy();
    expect(within(row("OpenCode")).getByText("Não instalada")).toBeTruthy();
    expect(within(row("OpenCode")).getByText("opcional")).toBeTruthy();
    expect(screen.queryByText(/gemini/i)).toBeNull();
  });

  it("starts nothing by itself; Start and Sign in open a chat with the line Rust made", async () => {
    const { backend, onStart } = setup();
    await settle();
    expect(onStart).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Iniciar Claude Code" })));
    expect(backend.aiAgentCommand).toHaveBeenLastCalledWith("b1", "claude", "start");
    expect(onStart).toHaveBeenLastCalledWith("claude", "start", answer("claude start line"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Entrar Codex" })));
    expect(backend.aiAgentCommand).toHaveBeenLastCalledWith("b1", "codex", "login");
    expect(onStart).toHaveBeenLastCalledWith("codex", "login", answer("codex login line"));
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it("while a program starts, says so and takes no other click", async () => {
    let done: (command: AgentCommand) => void = () => {};
    const { backend, onStart } = setup({
      statuses: STATUSES.map((status) => ({ ...status, state: "ready" })),
      backend: { aiAgentCommand: vi.fn(() => new Promise<AgentCommand>((resolve) => (done = resolve))) },
    });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Iniciar Codex" }));
    expect(screen.getByRole("button", { name: "Iniciar Codex" }).textContent).toBe("Iniciando…");
    for (const name of ["Iniciar Codex", "Iniciar Claude Code"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    }
    await act(async () => done(answer("codex")));
    expect(backend.aiAgentCommand).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Iniciar Claude Code" }).hasAttribute("disabled")).toBe(false);
  });

  it("a program not installed offers only its official install page", async () => {
    const { backend } = setup();
    await settle();
    const opencode = within(row("OpenCode"));
    expect(opencode.queryByRole("button", { name: /Iniciar|Entrar/ })).toBeNull();
    fireEvent.click(opencode.getByRole("button", { name: "Instalar OpenCode" }));
    expect(backend.openExternalLink).toHaveBeenCalledWith("https://opencode.ai/docs/");
  });

  it("an installed program without a known login can sign in and start", async () => {
    setup({ statuses: [{ agent: "opencode", state: "installed", path: "C:\\npm\\opencode.cmd" }] });
    await settle();
    const opencode = within(row("OpenCode"));
    expect(opencode.getByText("Instalada")).toBeTruthy();
    expect(opencode.getByRole("button", { name: "Entrar OpenCode" })).toBeTruthy();
    expect(opencode.getByRole("button", { name: "Iniciar OpenCode" })).toBeTruthy();
  });

  it("shows only the next step of each program; the other one is in the menu", async () => {
    const { backend } = setup();
    await settle();
    expect(screen.queryByRole("button", { name: "Entrar Claude Code" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Iniciar Codex" })).toBeNull();
    await openMenu("Claude Code");
    await choose("Entrar");
    await waitFor(() => expect(backend.aiAgentCommand).toHaveBeenLastCalledWith("b1", "claude", "login"));
    await openMenu("Codex");
    await choose("Iniciar");
    await waitFor(() => expect(backend.aiAgentCommand).toHaveBeenLastCalledWith("b1", "codex", "start"));
  });

  it("offers in the menu of a program not installed only its path", async () => {
    setup();
    await settle();
    await openMenu("OpenCode");
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Caminho do programa…"]);
  });

  it("waits for the terminal before typing", async () => {
    setup({ ready: false });
    await settle();
    expect(screen.getByRole("button", { name: "Iniciar Claude Code" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Entrar Codex" }).hasAttribute("disabled")).toBe(true);
  });

  it("marks the last program used", async () => {
    setup({ ai: { ...NO_AI, last: "codex" } });
    await settle();
    expect(within(row("Codex")).getByText("última usada")).toBeTruthy();
    expect(within(row("Claude Code")).queryByText("última usada")).toBeNull();
  });

  it("saves a path for a program outside the PATH, checks again, and can go back to the PATH", async () => {
    const { backend } = setup();
    await settle();
    expect(screen.queryByRole("textbox")).toBeNull();
    const field = await pathField("OpenCode");
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "  C:\\Tools\\opencode.cmd " } });
    await act(async () => fireEvent.click(within(row("OpenCode")).getByRole("button", { name: "Salvar" })));
    expect(backend.setAiAgentPath).toHaveBeenCalledWith("opencode", "C:\\Tools\\opencode.cmd");
    expect(backend.aiAgentsStatus).toHaveBeenCalledTimes(2);
    cleanup();

    const again = setup({ ai: { ...NO_AI, paths: { ...NO_AI.paths, codex: "D:\\codex.exe" } } });
    await settle();
    expect(screen.getByRole("textbox", { name: "Caminho do programa Codex" })).toHaveProperty("value", "D:\\codex.exe");
    await act(async () => fireEvent.click(within(row("Codex")).getByRole("button", { name: "Usar o PATH" })));
    expect(again.backend.setAiAgentPath).toHaveBeenCalledWith("codex", null);
  });

  it("translates what Rust refused, and types nothing then", async () => {
    const { onStart } = setup({
      backend: {
        aiAgentCommand: () => Promise.reject({ code: "ai_sidecar_missing" }),
        setAiAgentPath: () => Promise.reject({ code: "invalid_program_path" }),
      },
    });
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Iniciar Claude Code" })));
    expect(screen.getByRole("alert").textContent).toBe(t.errorAiSidecarMissing);
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.change(await pathField("Codex"), { target: { value: "codex" } });
    await act(async () => fireEvent.click(within(row("Codex")).getByRole("button", { name: "Salvar" })));
    expect(screen.getByRole("alert").textContent).toBe(t.errorInvalidProgramPath);
  });

  it("checks again on request", async () => {
    const { backend } = setup();
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Verificar de novo" })));
    expect(backend.aiAgentsStatus).toHaveBeenCalledTimes(2);
  });

  it("a check that failed stops checking and still offers install and the path", async () => {
    setup({ backend: { aiAgentsStatus: () => Promise.reject({ code: "state_unavailable" }) } });
    await settle();
    expect(screen.queryByText("Verificando…")).toBeNull();
    expect(screen.getAllByText("Não foi possível verificar")).toHaveLength(3);
    for (const name of ["Claude Code", "Codex", "OpenCode"]) {
      expect(screen.getByRole("button", { name: `Instalar ${name}` })).toBeTruthy();
      expect(await pathField(name)).toBeTruthy();
    }
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verificar de novo" }).hasAttribute("disabled")).toBe(false);
  });

  it("an older answer never replaces a newer one", async () => {
    const answers: ((statuses: AgentStatus[]) => void)[] = [];
    setup({
      backend: { aiAgentsStatus: () => new Promise<AgentStatus[]>((resolve) => answers.push(resolve)) },
    });
    fireEvent.change(await pathField("Claude Code"), {
      target: { value: "C:\\x\\claude.exe" },
    });
    await act(async () => fireEvent.click(within(row("Claude Code")).getByRole("button", { name: "Salvar" })));
    expect(answers).toHaveLength(2);
    const answer = (index: number, statuses: AgentStatus[]) => {
      const resolve = answers[index];
      if (!resolve) throw new Error(`no check ${index}`);
      resolve(statuses);
    };
    await act(async () => answer(1, [{ agent: "claude", state: "ready", path: "C:\\x\\claude.exe" }]));
    await act(async () => answer(0, [{ agent: "claude", state: "notInstalled", path: null }]));
    expect(within(row("Claude Code")).getByText("Pronta")).toBeTruthy();
  });
});

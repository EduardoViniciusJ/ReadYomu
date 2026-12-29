import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiEdit } from "../../contracts";
import { messages } from "../../i18n";
import { UndoAiEdit } from "./AiEdit";
import type { UndoAnswer } from "./useAnnotations";

afterEach(cleanup);

const t = messages("pt-BR");
const EXACT = "  Olhos de ressaca? 👁️\n\n fim ";

function show(edit: Partial<AiEdit>, onUndo = vi.fn(async (): Promise<UndoAnswer> => "undone")) {
  render(<UndoAiEdit edit={{ id: 7, changedSince: false, ...edit }} text="Texto de agora" onUndo={onUndo} t={t} />);
  return onUndo;
}

const button = () => screen.getByRole("button", { name: "Desfazer a edição da IA: Texto de agora" });
const click = (target: HTMLElement) => act(async () => void fireEvent.click(target));
const dialog = () => screen.queryByRole("alertdialog");
const inDialog = (name: string) => within(dialog() as HTMLElement).getByRole("button", { name });

describe("undoing an edit of the AI", () => {
  it("undoes with one click the edit on the screen", async () => {
    const onUndo = show({ oldText: "antes" });
    await click(button());
    expect(onUndo).toHaveBeenCalledExactlyOnceWith(7, false);
    expect(dialog()).toBeNull();
  });

  it("does not undo twice with a double click", async () => {
    let finish = (_answer: UndoAnswer) => {};
    const onUndo = show({}, vi.fn(() => new Promise<UndoAnswer>((resolve) => (finish = resolve))));
    await click(button());
    await click(button());
    expect(onUndo).toHaveBeenCalledOnce();
    await act(async () => finish("undone"));
    expect((button() as HTMLButtonElement).disabled).toBe(false);
  });

  // The answer may come between the two clicks: the button is then of the edit before.
  it("undoes only one edit with a double click, however fast the first one is", async () => {
    const onUndo = vi.fn(async (editId: number) => {
      view.rerender(<UndoAiEdit edit={{ id: editId - 1, changedSince: false }} text="Texto de agora" onUndo={onUndo} t={t} />);
      return "undone" as const;
    });
    const view = render(<UndoAiEdit edit={{ id: 7, changedSince: false }} text="Texto de agora" onUndo={onUndo} t={t} />);
    const nth = (detail: number) => act(async () => void fireEvent.click(button(), { detail }));
    await nth(1);
    expect((button() as HTMLButtonElement).disabled).toBe(false);
    await nth(2);
    await nth(3);
    expect(onUndo).toHaveBeenCalledExactlyOnceWith(7, false);
    // Another click, later, is for the edit now on the screen.
    await nth(1);
    expect(onUndo).toHaveBeenLastCalledWith(6, false);
  });

  it("does not go on undoing while Enter is held", () => {
    show({});
    expect(fireEvent.keyDown(button(), { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(button(), { key: "Enter", repeat: true })).toBe(false);
  });

  it("asks first, showing what comes back, if the user changed it after the AI", async () => {
    const onUndo = show({ changedSince: true, oldText: EXACT, oldColor: "pink" });
    await click(button());
    expect(onUndo).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain(EXACT);
    expect(within(dialog() as HTMLElement).getByText("Rosa")).toBeTruthy();
    await click(inDialog("Desfazer"));
    expect(onUndo).toHaveBeenCalledExactlyOnceWith(7, true);
    expect(dialog()).toBeNull();
  });

  it("says that the highlight had no note, and nothing of a note that stays", async () => {
    show({ changedSince: true, oldText: null });
    await click(button());
    expect(within(dialog() as HTMLElement).getByText("Sem nota")).toBeTruthy();
    cleanup();
    show({ changedSince: true, oldColor: "blue" });
    await click(button());
    expect(within(dialog() as HTMLElement).queryByText("Sem nota")).toBeNull();
  });

  // The answer of the user is about what the question shows.
  it("undoes the edit it asked about, even if the AI edits again meanwhile", async () => {
    const onUndo = vi.fn(async () => "undone" as const);
    const at = (edit: AiEdit) => <UndoAiEdit edit={edit} text="Texto de agora" onUndo={onUndo} t={t} />;
    const view = render(at({ id: 7, changedSince: true, oldText: "minha" }));
    await click(button());
    view.rerender(at({ id: 8, changedSince: false, oldText: "outra", oldColor: "pink" }));
    expect(within(dialog() as HTMLElement).getByText("minha")).toBeTruthy();
    expect(within(dialog() as HTMLElement).queryByText("outra")).toBeNull();
    expect(within(dialog() as HTMLElement).queryByText("Rosa")).toBeNull();
    await click(inDialog("Desfazer"));
    expect(onUndo).toHaveBeenCalledExactlyOnceWith(7, true);
  });

  // The list may be old: only Rust knows for sure.
  it("asks when it hears only then that the user changed it", async () => {
    const answers: UndoAnswer[] = ["changed", "undone"];
    const onUndo = show({ oldText: EXACT }, vi.fn(async () => answers.shift() as UndoAnswer));
    await click(button());
    expect(onUndo).toHaveBeenCalledExactlyOnceWith(7, false);
    expect(dialog()?.textContent).toContain(EXACT);
    await click(inDialog("Desfazer"));
    expect(onUndo).toHaveBeenCalledTimes(2);
    expect(onUndo).toHaveBeenLastCalledWith(7, true);
    expect(dialog()).toBeNull();
  });

  it("changes nothing when the user cancels", async () => {
    const onUndo = show({ changedSince: true, oldText: "antes" });
    await click(button());
    await click(inDialog("Cancelar"));
    expect(dialog()).toBeNull();
    expect(onUndo).not.toHaveBeenCalled();
  });
});

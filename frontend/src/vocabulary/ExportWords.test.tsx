import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleVocabulary } from "../dev/sampleVocabulary";
import { messages } from "../i18n";
import { ExportWords } from "./ExportWords";

afterEach(cleanup);

const t = messages("pt-BR");

async function press(name: string, exportVocabulary: (onlyNew: boolean) => Promise<number | null>) {
  render(<ExportWords backend={{ ...sampleVocabulary(() => undefined), exportVocabulary }} t={t} />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name })));
}

describe("ExportWords", () => {
  it("exports the new words or all of them, and says how many", async () => {
    const run = vi.fn(async () => 3);
    await press(t.ankiNew, run);
    expect(run).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("status").textContent).toBe(t.ankiDone.replace("{count}", "3"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.ankiAll })));
    expect(run).toHaveBeenLastCalledWith(false);
  });

  it("says when there is nothing new", async () => {
    await press(t.ankiNew, async () => 0);
    expect(screen.getByRole("status").textContent).toBe(t.ankiNothing);
  });

  it("says nothing when the user gives up", async () => {
    await press(t.ankiAll, async () => null);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why the file was not saved", async () => {
    await press(t.ankiAll, async () => Promise.reject({ code: "vocabulary_not_saved" }));
    expect(screen.getByRole("alert").textContent).toBe(t.errorVocabularyNotSaved);
  });
});

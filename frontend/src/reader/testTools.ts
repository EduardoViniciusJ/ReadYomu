import { act, fireEvent, screen } from "@testing-library/react";
import { expect, vi } from "vitest";

/** For tests: opens the "⋯" menu of the reader, in either language. */
export async function openTools() {
  // One that answers in the line itself stays open.
  if (screen.queryByRole("menu")) return;
  await focusBack();
  const button = screen.getByRole("button", { name: /^(Mais|More)$/ });
  await act(async () => void fireEvent.keyDown(button, { key: "Enter" }));
}

/** A line of the open menu. */
export function toolItem(name: string) {
  const line = [...screen.queryAllByRole("menuitem"), ...screen.queryAllByRole("menuitemcheckbox")].find((each) => each.textContent?.startsWith(name));
  return line ?? expect.fail(`no tool ${name}`);
}

/** For tests: chooses a tool under "⋯", which acts once the menu gave the focus back. */
export async function chooseTool(name: string) {
  await openTools();
  await act(async () => void fireEvent.click(toolItem(name)));
  await focusBack();
}

/** For tests: closes the menu without choosing. */
export async function closeTools() {
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  await focusBack();
}

/** What closed, as a menu, gives the focus back a moment later. */
async function focusBack() {
  await act(async () => {
    if (vi.isFakeTimers()) vi.advanceTimersByTime(0);
    else await new Promise((done) => setTimeout(done, 0));
  });
}

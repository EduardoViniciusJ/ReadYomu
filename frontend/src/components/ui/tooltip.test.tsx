import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IconButton } from "./icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const button = () => screen.getByRole("button", { name: "Notes" });
const hover = () => {
  fireEvent.pointerMove(button(), { pointerType: "mouse" });
  act(() => void vi.advanceTimersByTime(600));
};

it("says what the button does, without a <style> that the CSP would block", () => {
  const styles = () => document.querySelectorAll("style").length;
  const before = styles();
  render(<IconButton aria-label="Notes" hint="Notes (Ctrl+M)" />);
  hover();
  expect(screen.getByRole("tooltip").textContent).toBe("Notes (Ctrl+M)");
  expect(styles()).toBe(before);
});

it("closes with Escape and lets the same key do its work in the screen", () => {
  const screenKeys = vi.fn((event: KeyboardEvent) => event.defaultPrevented);
  window.addEventListener("keydown", screenKeys);
  render(<IconButton aria-label="Notes" />);
  hover();
  fireEvent.keyDown(document.body, { key: "Escape" });
  window.removeEventListener("keydown", screenKeys);
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(screenKeys).toHaveReturnedWith(false);
});

it("keeps the state of the popover its button opens", () => {
  render(
    <Popover>
      <PopoverTrigger asChild>
        <IconButton aria-label="Notes" />
      </PopoverTrigger>
      <PopoverContent>content</PopoverContent>
    </Popover>,
  );
  hover();
  expect(button().getAttribute("data-state")).toBe("closed");
  fireEvent.click(button());
  expect(button().getAttribute("data-state")).toBe("open");
  expect(screen.getByText("content")).toBeTruthy();
});

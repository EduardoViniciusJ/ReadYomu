// Every reader key of the table does its action: the shortcuts screen lists only keys that work.
import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { READER_KEYS } from "../keys";
import { type Shortcuts, useShortcuts } from "./useShortcuts";

afterEach(cleanup);

it.each(Object.entries(READER_KEYS))("runs %s with its key", (name, shortcut) => {
  const actions = Object.fromEntries(Object.keys(READER_KEYS).map((key) => [key, vi.fn()])) as unknown as Shortcuts;
  renderHook(() => useShortcuts(actions));
  fireEvent.keyDown(window, { key: shortcut.keys[0], ctrlKey: "ctrl" in shortcut, altKey: "alt" in shortcut });
  expect(actions[name as keyof Shortcuts]).toHaveBeenCalledOnce();
});

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AppSnapshot } from "../../contracts";
import { messages } from "../../i18n";
import type { TranslatorInfo } from "../../translation/contracts";
import { type PickerStore, TranslatorPicker } from "./TranslatorPicker";

afterEach(cleanup);
const t = messages("en");

const info = (id: TranslatorInfo["id"], state: TranslatorInfo["state"] = "ready"): TranslatorInfo => ({ id, state, from: [], to: [], detects: false });

async function show(onlineNoticeSeen: boolean, setTranslator = vi.fn<PickerStore["setTranslator"]>(async () => ({}) as AppSnapshot), list = [info("offline", "unavailable"), info("google"), info("bing")]) {
  const onAsking = vi.fn();
  const saved = { translator: "google" as const, onlineNoticeSeen, hover: true };
  render(<TranslatorPicker backend={{ listTranslators: async () => list, setTranslator }} saved={saved} onAsking={onAsking} t={t} />);
  await act(async () => {});
  const select = screen.getByRole<HTMLSelectElement>("combobox", { name: t.translator });
  return { setTranslator, onAsking, select, choose: (value: string) => act(async () => void fireEvent.change(select, { target: { value } })) };
}

it("lists the translators and saves the one chosen", async () => {
  const { select, choose, setTranslator } = await show(true);
  expect([...select.options].map(({ text, disabled }) => [text, disabled])).toEqual([
    [t.translatorOffline, true],
    [t.translatorGoogle, false],
    [t.translatorBing, false],
  ]);
  expect(select.value).toBe("google");
  await choose("bing");
  expect(setTranslator).toHaveBeenCalledExactlyOnceWith("bing", false);
});

it("shows the notice before the first online one, and saves only if it is accepted", async () => {
  const { choose, setTranslator, onAsking } = await show(false);
  await choose("bing");
  expect(setTranslator).not.toHaveBeenCalled();
  expect(onAsking).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole("button", { name: t.cancel }));
  expect(onAsking).toHaveBeenLastCalledWith(false);
  expect(setTranslator).not.toHaveBeenCalled();
  await choose("bing");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.onlineNoticeAccept })));
  expect(setTranslator).toHaveBeenCalledExactlyOnceWith("bing", true);
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("says why the choice was not saved, and still shows the one in use with no list", async () => {
  const { choose, select } = await show(true, vi.fn(async () => Promise.reject({ code: "settings_not_saved" })), [info("bing")]);
  expect(select.value).toBe("google");
  await choose("bing");
  expect(screen.getByRole("alert").textContent).not.toBe("");
});

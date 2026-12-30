import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SAMPLE_BANK } from "../../dev/sampleDictionary";
import { messages } from "../../i18n";
import type { WordEntry, WordRequest, WordSenses as Senses } from "../../translation/contracts";
import { useWordSenses } from "./useWordSenses";
import { WordSenses } from "./WordSenses";

afterEach(cleanup);

const entry = (pos: string | null, ...texts: string[]): WordEntry => ({ pos, ipa: null, note: null, senses: texts.map((text) => ({ text, hint: null, region: null })) });
const senses = (entries: WordEntry[], more: Partial<Senses> = {}): Senses => ({ word: "went", base: "go", credit: { name: "Mine", license: null, url: null }, entries, chosen: null, ...more });
const show = (...found: Senses[]) => {
  const onOpenLink = vi.fn();
  const { container } = render(<WordSenses found={found} isInside onOpenLink={onOpenLink} t={messages("pt-BR")} />);
  const lines = () => [...container.querySelectorAll("dl > div")].map((line) => line.textContent);
  const heads = () => [...container.querySelectorAll("section > p:first-child")].map((line) => line.textContent);
  return { container, onOpenLink, lines, heads };
};

it("lists the senses by part of speech, with the base form", () => {
  const { lines, heads } = show(senses([entry("verb", "ir", "partir"), entry(null, "ida"), entry("root", "x")]));
  expect(heads()).toEqual(["went (go)"]);
  expect(lines()).toEqual(["verbo: ir, partir", "ida", "root: x"]);
});

it("points out the sense of the sentence and leaves most of the others for later", () => {
  const { container, lines, heads } = show(SAMPLE_BANK);
  expect(heads()).toEqual(["bank /ˈbæŋk/"]);
  expect(container.querySelector("mark")?.textContent).toBe("margem");
  // The two nouns are one line, the same translation comes once and the verb is not left out.
  expect(lines()).toEqual(["substantivo: margem, banco, banqueiro", "verbo: depositar"]);
  fireEvent.click(screen.getByRole("button", { name: "Mais 3" }));
  expect(container.textContent).toContain("ribeira (PT) · edge of river or lake");
  fireEvent.click(screen.getByRole("button", { name: "Mostrar menos" }));
  expect(container.textContent).not.toContain("ribeira");
});

it("points at nothing when no sense was chosen", () => {
  expect(show(senses([entry("verb", "ir")])).container.querySelector("mark")).toBeNull();
});

it("puts the word the sentence used first, without changing the order of the dictionaries", () => {
  const ours = { credit: { name: "Ours", license: null, url: null } };
  const { heads } = show(
    senses([entry("verb", "a")], { word: "saw", base: "mine" }),
    senses([entry("noun", "serra")], { ...ours, word: "saw", base: null }),
    senses([entry("verb", "ver")], { ...ours, word: "saw", base: "see", chosen: { entry: 0, sense: 0 } }),
  );
  // One source is enough; the others are one click away.
  expect(heads()).toEqual(["saw (mine)"]);
  fireEvent.click(screen.getByRole("button", { name: "Outras fontes" }));
  expect(heads()).toEqual(["saw (mine)", "saw (see)", "saw"]);
});

it("keeps the words of one source together, and offers another only to who came to the balloon", () => {
  const saw = [senses([entry("noun", "serra")], { word: "saw", base: null }), senses([entry("verb", "ver")], { word: "saw", base: "see" })];
  expect(show(...saw).heads()).toEqual(["saw", "saw (see)"]);
  expect(screen.queryByRole("button", { name: "Outras fontes" })).toBeNull();
  cleanup();
  render(<WordSenses found={[...saw, SAMPLE_BANK]} isInside={false} onOpenLink={() => {}} t={messages("pt-BR")} />);
  expect(screen.queryByRole("button", { name: "Outras fontes" })).toBeNull();
  // Where it comes from is always there.
  expect(screen.getAllByText(/Fonte:/)).toHaveLength(2);
});

it("credits who made the dictionary and opens its page", () => {
  const { onOpenLink } = show(SAMPLE_BANK);
  fireEvent.click(screen.getByRole("button", { name: "Wiktionary, CC BY-SA 4.0" }));
  expect(onOpenLink).toHaveBeenCalledWith("https://en.wiktionary.org/wiki/bank#English");
});

it("shows the free text of an imported dictionary, whole when asked", () => {
  const note = Array.from({ length: 9 }, (_, line) => `line ${line}`).join("\n");
  const { container } = show(senses([{ pos: null, ipa: null, senses: [], note }]));
  const text = () => container.querySelector(".whitespace-pre-line")!.textContent;
  expect(text()).toBe("line 0\nline 1\nline 2\nline 3\nline 4\nline 5…");
  fireEvent.click(screen.getByRole("button", { name: "Mostrar tudo" }));
  expect(text()).toBe(note);
});

it("never hides a part of a note without a way to see it", () => {
  // Few lines, but in a narrow balloon each one takes two.
  const note = Array.from({ length: 5 }, (_, line) => `${line} ${"word ".repeat(11)}end`).join("\n");
  const { container } = show(senses([{ pos: null, ipa: null, senses: [], note }]));
  const text = () => container.querySelector(".whitespace-pre-line")!;
  expect(text().className).not.toContain("line-clamp");
  expect(text().textContent).toMatch(/^0 word .*…$/s);
  fireEvent.click(screen.getByRole("button", { name: "Mostrar tudo" }));
  expect(text().textContent).toBe(note);
});

it("shows the pronunciation of the sense of the sentence", () => {
  const lead = [
    { ...entry("verb", "conduzir"), ipa: "/liːd/" },
    { ...entry("noun", "chumbo"), ipa: "/lɛd/" },
  ];
  const word = { word: "lead", base: null };
  expect(show(senses(lead, { ...word, chosen: { entry: 1, sense: 0 } })).heads()).toEqual(["lead /lɛd/"]);
  cleanup();
  expect(show(senses(lead, word)).heads()).toEqual(["lead /liːd/, /lɛd/"]);
});

it("says a region only when the translation is always of that region", () => {
  const mouse = entry("noun");
  mouse.senses = [
    { text: "rato", hint: "device", region: "PT" },
    { text: "rato", hint: "animal", region: null },
    { text: "ratinho", hint: "animal", region: "PT" },
    { text: "ratinho", hint: "device", region: "PT" },
    ...["a", "b"].map((text) => ({ text, hint: null, region: null })),
  ];
  const { container } = show(senses([mouse]));
  fireEvent.click(screen.getByRole("button", { name: "Mais 1" }));
  const lines = [...container.querySelectorAll("li")].map((line) => line.textContent);
  expect(lines.slice(0, 2)).toEqual(["rato · device; animal", "ratinho (PT) · animal; device"]);
});

it("writes markup as text", () => {
  const image = '<img src=x onerror="alert(1)">';
  const { container } = show(senses([{ ...entry("<b>verb</b>", image), note: image }]));
  expect(container.querySelector("img, b")).toBeNull();
  expect(container.textContent).toContain("<img src=x");
});

it("shows nothing without senses", () => {
  expect(show(senses([entry("verb")])).container.innerHTML).toBe("");
  expect(show().container.innerHTML).toBe("");
});

it("asks once for each word and drops a late answer", async () => {
  const answers = new Map<string, (found: Senses[]) => void>();
  const lookUpWord = vi.fn(({ word }: WordRequest) => new Promise<Senses[]>((resolve) => answers.set(word, resolve)));
  const backend = { lookUpWord };
  const ask = (word: string): WordRequest => ({ word, from: "en", to: "pt-BR", translation: null });
  const { result, rerender } = renderHook(({ asked }) => useWordSenses(backend, asked), { initialProps: { asked: ask("went") as WordRequest | null } });
  rerender({ asked: ask("went") });
  expect(lookUpWord).toHaveBeenCalledOnce();
  rerender({ asked: ask("bank") });
  answers.get("went")!([senses([])]);
  answers.get("bank")!([SAMPLE_BANK]);
  await waitFor(() => expect(result.current).toEqual([SAMPLE_BANK]));
  rerender({ asked: null });
  expect(result.current).toBeNull();
});

it("finds nothing when the dictionaries fail", async () => {
  const backend = { lookUpWord: () => Promise.reject({ code: "x" }) };
  const asked = { word: "went", from: "en", to: "pt", translation: null };
  const { result } = renderHook(() => useWordSenses(backend, asked));
  await waitFor(() => expect(result.current).toEqual([]));
});

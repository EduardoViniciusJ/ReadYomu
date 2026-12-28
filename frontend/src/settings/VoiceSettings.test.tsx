import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Backend, SpeechSettings } from "../contracts";
import { messages } from "../i18n";
import type { SpeechEngine } from "../reader/speech/types";
import { VoiceSettings } from "./VoiceSettings";

afterEach(cleanup);

const voice = (name: string, lang: string) => ({ name, lang, localService: true, default: false }) as SpeechSynthesisVoice;

function show(saved: SpeechSettings, list: SpeechSynthesisVoice[]) {
  const engine = { synth: { getVoices: () => list, addEventListener: () => {}, removeEventListener: () => {} } } as unknown as SpeechEngine;
  const setSpeechSettings = vi.fn((_next: SpeechSettings) => Promise.resolve({} as Awaited<ReturnType<Backend["setSpeechSettings"]>>));
  const backend = { setSpeechSettings, getVoiceGenders: async () => ({ Maria: "female" as const }) };
  render(<VoiceSettings backend={backend} saved={saved} save={async () => {}} language="pt-BR" t={messages("pt-BR")} engine={engine} />);
  return setSpeechSettings;
}

const list = [voice("Maria", "pt-BR"), voice("Zira", "en-US"), voice("David", "en-US")];

describe("voices in the settings", () => {
  it("offers one choice for each language with a voice, with the gender when known", async () => {
    show({ rate: 100, voices: {} }, list);
    expect(screen.getByRole("combobox", { name: "Voz: português" })).toBeTruthy();
    expect([...(screen.getByRole("combobox", { name: "Voz: inglês" }) as HTMLSelectElement).options]).toHaveLength(3);
    expect(await screen.findByRole("option", { name: /Maria.*Feminina/i })).toBeTruthy();
  });

  it("saves a voice, and forgets it when back to automatic", async () => {
    const save = show({ rate: 100, voices: { pt: "Maria" } }, list);
    fireEvent.change(screen.getByRole("combobox", { name: "Voz: inglês" }), { target: { value: "David" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Voz: português" }), { target: { value: "" } });
    await waitFor(() => expect(save.mock.calls.at(-1)?.[0].voices).toEqual({ en: "David" }));
  });

  it("says when no voice works offline", () => {
    show({ rate: 100, voices: {} }, []);
    expect(screen.getByText("Nenhuma voz deste computador funciona sem internet.")).toBeTruthy();
  });
});

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";
import type { OfflineDownload, OfflinePackageInfo } from "../translation/contracts";

afterEach(cleanup);

const MODEL: OfflinePackageInfo = { id: "en-pt", size: 238_316_409, available: true, installed: false, missing: 238_316_409, dictionary: true, progress: null };

/** The section open, with a package whose downloads the test tells. */
async function open(overrides: Partial<Backend> = {}, model: Partial<OfflinePackageInfo> = {}) {
  const sample = sampleBackend(0);
  let known = { ...MODEL, ...model };
  let tell: (download: OfflineDownload) => void = () => {};
  const backend: Backend = {
    ...sample,
    setTranslator: vi.fn(sample.setTranslator),
    listOfflinePackages: async () => [known],
    downloadOfflinePackage: vi.fn(async () => {}),
    cancelOfflineDownload: vi.fn(async () => {}),
    removeOfflinePackage: vi.fn(async () => {
      known = { ...known, installed: false, missing: known.size };
    }),
    subscribeOfflineDownload: async (listener) => {
      tell = listener;
      return () => {
        tell = () => {};
      };
    },
    ...overrides,
  };
  render(<App backend={backend} />);
  await screen.findByRole("heading", { level: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
  fireEvent.click(within(screen.getByRole("navigation", { name: "Seções das configurações" })).getByRole("button", { name: "Tradução" }));
  await act(async () => {});
  const download = (stage: OfflineDownload["stage"], done: number, code: string | null = null) =>
    act(async () => {
      known = { ...known, installed: stage === "installed", missing: stage === "installed" ? 0 : known.missing };
      tell({ id: "en-pt", done, total: MODEL.size, stage, code });
    });
  return { backend, download };
}

const choice = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;

it("starts offline and says what is missing", async () => {
  await open();
  expect(choice("Neste computador").checked).toBe(true);
  expect(screen.getByText("Falta baixar o pacote abaixo.")).toBeTruthy();
});

it("tells that the text leaves the computer before the first online choice counts", async () => {
  const { backend } = await open();
  // The notice hides the screen behind it.
  const offline = choice("Neste computador");
  fireEvent.click(choice("Google"));
  const notice = within(await screen.findByRole("alertdialog"));
  expect(notice.getByText(/Google ou para a Microsoft/)).toBeTruthy();
  expect(backend.setTranslator).not.toHaveBeenCalled();
  expect(offline.checked).toBe(true);

  fireEvent.click(notice.getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(backend.setTranslator).not.toHaveBeenCalled();

  fireEvent.click(choice("Google"));
  fireEvent.click(await screen.findByRole("button", { name: "Aceitar e usar" }));
  await waitFor(() => expect(choice("Google").checked).toBe(true));
  expect(backend.setTranslator).toHaveBeenLastCalledWith("google", true);

  // Once is enough.
  fireEvent.click(choice("Bing (Microsoft)"));
  await waitFor(() => expect(choice("Bing (Microsoft)").checked).toBe(true));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(backend.setTranslator).toHaveBeenLastCalledWith("bing", false);
});

it("goes back to offline with the default, and undoes it", async () => {
  await open();
  fireEvent.click(choice("Google"));
  fireEvent.click(await screen.findByRole("button", { name: "Aceitar e usar" }));
  await waitFor(() => expect(choice("Google").checked).toBe(true));
  fireEvent.click(screen.getByRole("button", { name: "Restaurar padrão" }));
  await waitFor(() => expect(choice("Neste computador").checked).toBe(true));
  fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
  await waitFor(() => expect(choice("Google").checked).toBe(true));
});

it("says that an online translator is resting", async () => {
  const [offline, google, bing] = await sampleBackend(0).listTranslators();
  await open({ listTranslators: async () => [offline!, { ...google!, state: "resting" }, bing!] });
  expect(screen.getByText(/Em pausa: o serviço falhou/)).toBeTruthy();
});

it("downloads the package, shows how it goes and can stop", async () => {
  const { backend, download } = await open();
  expect(screen.getByText(/238\sMB/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Baixar" }));
  expect(backend.downloadOfflinePackage).toHaveBeenCalledWith("en-pt");
  await download("downloading", MODEL.size / 2);
  expect(screen.getByRole("progressbar", { name: "Baixando o pacote" }).getAttribute("value")).toBe(String(MODEL.size / 2));
  expect(screen.getByText("50%")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(backend.cancelOfflineDownload).toHaveBeenCalledTimes(1);
  await download("cancelled", MODEL.size / 2);
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  await download("installed", MODEL.size);
  expect(screen.getByText(/^Instalado/)).toBeTruthy();
});

it("finds a download that was already running", async () => {
  await open({}, { progress: { done: MODEL.size / 4, total: MODEL.size } });
  expect(screen.getByText("25%")).toBeTruthy();
});

it("says why the download failed and lets try again", async () => {
  const { download } = await open();
  await download("failed", 0, "package_network");
  expect(screen.getByRole("alert").textContent).toBe("O download parou. Confira a internet e tente de novo.");
  expect(screen.getByRole("button", { name: "Baixar" })).toBeTruthy();
});

it("removes the package after asking, and says when it is in use", async () => {
  const { backend } = await open({}, { installed: true });
  const remove = vi.mocked(backend.removeOfflinePackage);
  remove.mockRejectedValueOnce({ code: "package_busy" });
  fireEvent.click(screen.getByRole("button", { name: "Remover" }));
  const dialog = within(await screen.findByRole("alertdialog"));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Remover" }));
  expect((await dialog.findByRole("alert")).textContent).toMatch(/em uso/);
  fireEvent.click(dialog.getByRole("button", { name: "Remover" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.getByRole("button", { name: "Baixar" })).toBeTruthy();
});

it("offers no download where the translator of this computer is not available", async () => {
  const [offline, ...online] = await sampleBackend(0).listTranslators();
  await open({ listTranslators: async () => [{ ...offline!, state: "unavailable" }, ...online] }, { available: false });
  expect((screen.getByRole("button", { name: "Baixar" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getAllByText("Não disponível neste computador.")).toHaveLength(2);
  expect(screen.queryByText("Falta baixar o pacote abaixo.")).toBeNull();
});

it("offers only what is missing to who already had the translator", async () => {
  const { backend } = await open({}, { size: 250_870_649, missing: 12_554_240 });
  expect(screen.getByText(/^Falta baixar 13\sMB\.$/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Remover" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Baixar" }));
  expect(backend.downloadOfflinePackage).toHaveBeenCalledWith("en-pt");
});

const dictionaries = () => within(screen.getByRole("region", { name: "Dicionários" }));

it("turns a dictionary off, and the default turns it on", async () => {
  await open();
  const ours = () => dictionaries().getByRole("checkbox", { name: "Wiktionary" }) as HTMLInputElement;
  expect(ours().checked).toBe(true);
  expect(dictionaries().getByText("inglês → português · 58.306 verbetes")).toBeTruthy();
  fireEvent.click(ours());
  await waitFor(() => expect(ours().checked).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Restaurar padrão" }));
  await waitFor(() => expect(ours().checked).toBe(true));
  fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
  await waitFor(() => expect(ours().checked).toBe(false));
});

it("imports a dictionary with its languages and removes it", async () => {
  const sample = sampleBackend(0);
  const importDictionary = vi.fn(sample.importDictionary);
  await open({ ...sample, importDictionary });
  fireEvent.change(dictionaries().getByRole("combobox", { name: "Idioma das palavras" }), { target: { value: "es" } });
  fireEvent.click(dictionaries().getByRole("button", { name: "Escolher arquivo…" }));
  await waitFor(() => expect(dictionaries().getByText(/^espanhol → português/)).toBeTruthy());
  expect(importDictionary).toHaveBeenCalledWith("es", "pt");
  // Ours has no button: it goes with its package.
  fireEvent.click(dictionaries().getByRole("button", { name: "Remover: Exemplo importado" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remover" }));
  await waitFor(() => expect(dictionaries().queryByText("Exemplo importado")).toBeNull());
});

it("says why a dictionary was refused, and nothing when none was chosen", async () => {
  const importDictionary = vi.fn(async () => false);
  await open({ importDictionary });
  const choose = () => dictionaries().getByRole("button", { name: "Escolher arquivo…" });
  await act(async () => void fireEvent.click(choose()));
  expect(dictionaries().queryByRole("alert")).toBeNull();
  importDictionary.mockRejectedValueOnce({ code: "dictionary_corrupted" });
  await act(async () => void fireEvent.click(choose()));
  expect(dictionaries().getByRole("alert").textContent).toMatch(/com defeito/);
  expect((choose() as HTMLButtonElement).disabled).toBe(false);
});

it("credits our dictionary, or says where it comes from", async () => {
  const openExternalLink = vi.fn(async () => {});
  await open({ openExternalLink });
  expect(dictionaries().getByText(/CC BY-SA 4\.0/)).toBeTruthy();
  fireEvent.click(dictionaries().getByRole("button", { name: "Wiktionary" }));
  expect(openExternalLink).toHaveBeenCalledWith("https://en.wiktionary.org/");
  cleanup();
  await open({ listDictionaries: async () => [] });
  expect(dictionaries().getByText(/vem com o pacote/)).toBeTruthy();
  cleanup();
  await open({ listDictionaries: async () => [] }, { dictionary: false });
  expect(dictionaries().queryByText(/vem com o pacote/)).toBeNull();
});

const goTo = async (section: string) => {
  fireEvent.click(within(screen.getByRole("navigation", { name: "Seções das configurações" })).getByRole("button", { name: section }));
  await act(async () => {});
};

it("keeps following an import when the reader looks at another section", async () => {
  const sample = sampleBackend(0);
  let finish: (code?: string) => void = () => {};
  const importDictionary = vi.fn(async (from: string, to: string) => {
    const code = await new Promise<string | undefined>((resolve) => (finish = resolve));
    if (code) throw { code };
    return sample.importDictionary(from, to);
  });
  await open({ ...sample, importDictionary });
  fireEvent.click(dictionaries().getByRole("button", { name: "Escolher arquivo…" }));
  await goTo("Geral");
  await goTo("Tradução");
  expect((dictionaries().getByRole("button", { name: "Importando…" }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => finish());
  expect(dictionaries().getByText("Exemplo importado")).toBeTruthy();

  fireEvent.click(dictionaries().getByRole("button", { name: "Escolher arquivo…" }));
  await goTo("Geral");
  await act(async () => finish("dictionary_corrupted"));
  await goTo("Tradução");
  expect(dictionaries().getByRole("alert").textContent).toMatch(/com defeito/);
});

it("undoes the default even when a dictionary left in between", async () => {
  const sample = sampleBackend(0);
  await sample.importDictionary("es", "pt");
  const mine = (await sample.listDictionaries()).find(({ ours }) => !ours)!;
  const setDictionaryEnabled = async (id: string, enabled: boolean) => {
    if (!(await sample.listDictionaries()).some((one) => one.id === id)) throw { code: "dictionary_not_found" };
    return sample.setDictionaryEnabled(id, enabled);
  };
  await sample.setDictionaryEnabled(mine.id, false);
  await sample.setDictionaryEnabled("en-pt", false);
  await open({ ...sample, setDictionaryEnabled });
  fireEvent.click(screen.getByRole("button", { name: "Restaurar padrão" }));
  await screen.findByRole("button", { name: "Desfazer" });
  await sample.removeDictionary(mine.id);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Desfazer" })));
  const ours = () => dictionaries().getByRole("checkbox", { name: "Wiktionary" }) as HTMLInputElement;
  await waitFor(() => expect(ours().checked).toBe(false));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("chooses the language to translate to, or follows the menus", async () => {
  const sample = sampleBackend(0);
  const setTranslationTarget = vi.fn(sample.setTranslationTarget);
  await open({ setTranslationTarget });
  const target = () => screen.getByRole("combobox", { name: "Traduzir para" }) as HTMLSelectElement;
  expect(target().value).toBe("");
  expect(target().options[0]?.textContent).toBe("O mesmo dos menus (português (Brasil))");
  await act(async () => void fireEvent.change(target(), { target: { value: "ja" } }));
  expect(setTranslationTarget).toHaveBeenLastCalledWith("ja");
  expect(target().value).toBe("ja");
  // The offline translator, which is chosen, only writes Portuguese.
  expect(screen.getByText("O tradutor deste computador só traduz do inglês para o português.")).toBeTruthy();
  await act(async () => void fireEvent.change(target(), { target: { value: "" } }));
  expect(setTranslationTarget).toHaveBeenLastCalledWith(null);
});

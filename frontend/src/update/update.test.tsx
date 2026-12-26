import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend, UpdateInfo } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";

afterEach(cleanup);

function open(found: UpdateInfo | null | Error = { version: "0.2.0", notes: "<b>Novidades</b>" }) {
  let progress: (percent: number | null) => void = () => {};
  const stop = vi.fn();
  const backend: Backend = {
    ...sampleBackend(0),
    checkUpdate: vi.fn(() => (found instanceof Error ? Promise.reject(found) : Promise.resolve(found))),
    // Stays pending: on success the app restarts.
    installUpdate: vi.fn(() => new Promise<void>(() => {})),
    subscribeUpdateProgress: vi.fn(async (listener) => {
      progress = listener;
      return stop;
    }),
  };
  render(<App backend={backend} />);
  return { backend, stop, progress: (percent: number | null) => act(async () => progress(percent)) };
}

const notice = () => screen.queryByRole("complementary", { name: "Nova versão disponível:" });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("update notice", () => {
  it("says nothing when there is no new version", async () => {
    const { backend } = open(null);
    await screen.findByRole("heading", { level: 1 });
    // The check starts in an effect, which may run after the heading shows.
    await waitFor(() => expect(backend.checkUpdate).toHaveBeenCalledOnce());
    // And its answer has to arrive before "no notice" means anything.
    await act(async () => {});
    expect(notice()).toBeNull();
  });

  it("says nothing without internet", async () => {
    open(new Error("offline"));
    await screen.findByRole("heading", { level: 1 });
    await act(async () => {});
    expect(notice()).toBeNull();
  });

  it("tells the new version, without taking the focus, and can wait", async () => {
    open();
    await waitFor(() => expect(notice()?.textContent).toContain("0.2.0"));
    expect(notice()?.contains(document.activeElement)).toBe(false);
    // The release text never becomes markup.
    expect(notice()?.querySelector("b")).toBeNull();
    await press("Agora não");
    expect(notice()).toBeNull();
  });

  it("downloads with progress, then restarts", async () => {
    const { backend, progress } = open();
    await waitFor(() => expect(notice()).toBeTruthy());
    await press("Atualizar");
    expect(backend.installUpdate).toHaveBeenCalledOnce();
    expect(screen.getByText("Baixando a atualização…")).toBeTruthy();
    expect(screen.getByRole("progressbar").hasAttribute("value")).toBe(false);
    await progress(40);
    expect(screen.getByRole("progressbar").getAttribute("value")).toBe("40");
    await progress(100);
    expect(screen.getByText("Reiniciando…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Agora não" })).toBeNull();
  });

  it.each([
    ["update_signature_invalid", "A atualização foi recusada porque a assinatura não confere. Nada foi instalado."],
    ["update_insecure", "A atualização foi recusada porque o endereço não é seguro. Nada foi instalado."],
    ["update_unavailable", "Não foi possível baixar a atualização. Confira a internet e tente de novo."],
    ["update_failed", "Não foi possível instalar a atualização."],
  ])("explains %s and lets the user try again", async (code, text) => {
    const { backend, stop } = open();
    vi.mocked(backend.installUpdate).mockRejectedValueOnce({ code });
    await waitFor(() => expect(notice()).toBeTruthy());
    await press("Atualizar");
    expect(screen.getByRole("alert").textContent).toBe(text);
    expect(stop).toHaveBeenCalled();
    await press("Tentar de novo");
    expect(backend.installUpdate).toHaveBeenCalledTimes(2);
  });
});

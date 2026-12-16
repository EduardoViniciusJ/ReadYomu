import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

const root = document.documentElement;

// React reports the caught error on the console.
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  root.removeAttribute("lang");
  delete root.dataset.theme;
});

function Broken(): never {
  throw new Error("secret detail at C:\\Users");
}

function BrokenEffect() {
  useLayoutEffect(() => {
    throw new Error("secret detail");
  }, []);
  return <p>library</p>;
}

it("stays out of the way while nothing breaks", () => {
  render(<ErrorBoundary>library</ErrorBoundary>);
  expect(screen.getByText("library")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([
  ["a render", <Broken />],
  ["an effect", <BrokenEffect />],
])("shows a message without details when %s breaks", (_, broken) => {
  render(<ErrorBoundary>{broken}</ErrorBoundary>);
  expect(screen.getByRole("alert").textContent).toContain("Algo deu errado");
  expect(document.body.textContent).not.toMatch(/secret|library/);
  expect(root.dataset.theme).toBe("readyomu-dark");
});

it("keeps the language and the theme the app was using", () => {
  root.lang = "en";
  root.dataset.theme = "readyomu-light";
  render(<ErrorBoundary children={<Broken />} />);
  expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
  expect(root.dataset.theme).toBe("readyomu-light");
});

it("reloads with the button, which starts with the focus", () => {
  const reload = vi.fn();
  render(<ErrorBoundary reload={reload} children={<Broken />} />);
  const button = screen.getByRole("button", { name: "Recarregar" });
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(reload).toHaveBeenCalledOnce();
});

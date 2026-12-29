import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { messages } from "../../i18n";
import { PdfControls } from "./PdfControls";

afterEach(cleanup);

describe("the zoom buttons of a PDF", () => {
  it("go to a second line when the book is narrow", () => {
    render(<PdfControls fit="page" scale={1} onFit={() => {}} onZoom={() => {}} onReset={() => {}} t={messages("pt-BR")} />);
    expect(screen.getByRole("toolbar").classList.contains("flex-wrap")).toBe(true);
  });
});

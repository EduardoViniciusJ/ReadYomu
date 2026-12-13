import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { bridge } from "./bridge";
import type { Backend } from "./contracts";
import "./styles.css";

async function chooseBackend(): Promise<Backend> {
  // Always false in production, so the sample books are left out of the build.
  if (import.meta.env.DEV) {
    const count = new URLSearchParams(location.search).get("books");
    if (count !== null) return (await import("./dev/sampleBackend")).sampleBackend(Number(count));
  }
  return bridge;
}

const root = document.getElementById("app");
if (root) {
  const backend = await chooseBackend();
  createRoot(root).render(
    <StrictMode>
      <App backend={backend} />
    </StrictMode>,
  );
}

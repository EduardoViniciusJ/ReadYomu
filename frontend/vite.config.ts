import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { ADOPTED_STYLE_MODULE, rewriteXtermStyles } from "./src/reader/terminal/xtermStyles";

// foliate-js can open formats ReadYomu does not read with it (PDF, MOBI, FB2,
// comics) and has text-to-speech; those files are not vendored, so their
// imports resolve to a module that refuses.
const FOLIATE_LEFT_OUT = ["./pdf.js", "./mobi.js", "./fb2.js", "./comic-book.js", "./tts.js", "./vendor/zip.js", "./vendor/fflate.js"];
const LEFT_OUT_ID = "\0foliate-left-out";

function foliateLeftOut(): Plugin {
  return {
    name: "foliate-left-out",
    enforce: "pre",
    resolveId(source, importer) {
      const fromFoliate = importer?.replaceAll("\\", "/").includes("/vendor/foliate-js/");
      return fromFoliate && FOLIATE_LEFT_OUT.includes(source) ? LEFT_OUT_ID : null;
    },
    load(id) {
      return id === LEFT_OUT_ID ? 'throw new Error("Not part of ReadYomu\'s foliate-js copy")' : null;
    },
  };
}

/**
 * pdf.js imports its JavaScript image decoders (JPEG 2000, JBIG2) by file name, so they
 * need fixed names in the build: `/pdfjs/`, as src/reader/pdf/bundledData.ts expects.
 * The licenses go along. The WebAssembly versions are left out (T10: useWasm false).
 */
function pdfjsDecoders(): Plugin {
  const folder = new URL("node_modules/pdfjs-dist/", import.meta.url);
  const files = [
    "wasm/openjpeg_nowasm_fallback.js",
    "wasm/jbig2_nowasm_fallback.js",
    "wasm/LICENSE_OPENJPEG",
    "wasm/LICENSE_PDFJS_OPENJPEG",
    "wasm/LICENSE_JBIG2",
    "wasm/LICENSE_PDFJS_JBIG2",
    "LICENSE",
  ];
  return {
    name: "pdfjs-decoders",
    apply: "build",
    generateBundle() {
      for (const file of files) {
        const name = file.slice(file.lastIndexOf("/") + 1);
        this.emitFile({ type: "asset", fileName: `pdfjs/${name}`, source: readFileSync(new URL(file, folder)) });
      }
    },
  };
}

/**
 * The terminal library writes inline styles, which the CSP blocks; this takes
 * them out at build time (see src/reader/terminal/xtermStyles.ts). The build
 * fails if the library is used but its code was not the one expected.
 */
function xtermWithoutInlineStyles(): Plugin {
  const adopted = fileURLToPath(new URL("src/reader/terminal/adoptedStyle.ts", import.meta.url));
  let rewritten = false;
  return {
    name: "xterm-without-inline-styles",
    enforce: "pre",
    resolveId: (source) => (source === ADOPTED_STYLE_MODULE ? adopted : null),
    transform(code, id) {
      if (!id.replaceAll("\\", "/").includes("/node_modules/@xterm/xterm/lib/")) return null;
      rewritten = true;
      return { code: rewriteXtermStyles(code), map: null };
    },
    generateBundle(_, bundle) {
      const usesXterm = Object.values(bundle).some(
        (chunk) => chunk.type === "chunk" && Object.keys(chunk.modules).some((id) => id.includes("@xterm/xterm/lib/")),
      );
      if (usesXterm && !rewritten) this.error("@xterm/xterm went into the build without its styles taken out");
    },
  };
}

/** The NOTICE file of the root, which the settings show, as a module of its own. */
function notices(): Plugin {
  return {
    name: "notices",
    resolveId: (source) => (source === "virtual:notice" ? "\0notice" : null),
    load: (id) => (id === "\0notice" ? `export default ${JSON.stringify(readFileSync(new URL("../NOTICE", import.meta.url), "utf8"))};` : null),
  };
}

export default defineConfig({
  clearScreen: false,
  plugins: [notices(), foliateLeftOut(), xtermWithoutInlineStyles(), react(), tailwindcss(), pdfjsDecoders()],
  // Served as it is, so the plugin above also runs in development.
  optimizeDeps: { exclude: ["@xterm/xterm"] },
  // pdf.js data files, built in as base64 (see src/reader/pdf/bundledData.ts).
  assetsInclude: ["**/*.bcmap", "**/*.pfb"],
  server: { host: "127.0.0.1", port: 1420, strictPort: true },
  // A small asset would become an inline `data:` URI, which the CSP
  // (img-src 'self') blocks; every asset is emitted as a file.
  build: { target: "es2022", assetsInlineLimit: 0 },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
  },
});

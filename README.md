# ReadYomu

A desktop study reader: import your books (PDF, EPUB, TXT), translate by hovering **without internet**, and talk with **your own AI agent** about what you are reading, without leaving the book.

**Status:** in development. The library, the reader, highlights and notes, a notebook for each book, search across all books, read aloud, reading statistics, the canvas, the AI console and the MCP tools (the AI reads the book and writes notes and highlights) already work. Offline translation and the release are still to come.

## Features
- A digital-reader library for the desktop: grid or list, filters, collections, "continue reading", import by dragging.
- A smooth PDF and EPUB reader for large files, with light, dark and sepia themes, search, table of contents and bookmarks.
- Offline hover translation (OPUS-MT and M2M100), with a dictionary, the system voice and vocabulary flashcards (planned).
- Highlights and notes, exported to Markdown.
- A marker mode (`M`): whatever you select is highlighted at once, in the last color used.
- A console with a real terminal and a local MCP server: the user's AI agent sees the book, the page and the notes.
- Split screen: the same book in two sides, each with its own place. Only the first one counts as reading.
- A canvas for each book: cards linked to the passage they came from, pages of the book, pictures, shapes and freehand drawing. It exports to PNG and SVG.
- Reading statistics with a grid of reading days.
- Local-first: books and notes never leave your computer.
- Windows first, then macOS and Linux. Interface in Portuguese and English.

## Stack
- **App:** Tauri 2 with a Rust backend.
- **Interface:** React 19 + TypeScript + Vite, Tailwind 4 + shadcn/ui + Radix.
- **Data:** SQLite (rusqlite, FTS5).
- **Reading:** pdf.js, foliate-js, PDFium.
- **Translation:** CTranslate2 with OPUS-MT and M2M100.
- **AI:** xterm.js + portable-pty, MCP with rmcp.
- **Canvas:** React Flow, perfect-freehand.
- **Site:** .NET API + Angular + PostgreSQL (planned).
- **CI:** a local check before each PR; GitHub Actions (Windows and Linux) only when started by hand.

## Prerequisites
- Rust 1.98.1 (installed by `rustup` from `rust-toolchain.toml`).
- Node.js 24 (version in `.nvmrc`).
- The Tauri 2 dependencies for your system: see https://v2.tauri.app/start/prerequisites/.
- Optional: CMake and a C++ compiler, only to rebuild the native translation engine (`native/opus-ct2`).
- `cargo-deny` (`cargo install cargo-deny --locked`), for the license and vulnerability check.
- Optional: `uv`, for the `rust-review` security review.

## How to run
```bash
npm --prefix frontend install
bash backend/pdfium/fetch.sh                           # downloads PDFium; run before the first build (on Windows, from Git Bash)
bash backend/opus-ct2/fetch.sh                         # downloads the offline translation engine (Windows only for now), also before the first build
npm --prefix frontend run tauri dev                    # development
npm --prefix frontend run tauri -- build --no-bundle   # production executable, without installer
```

Installer with the MCP server (`readyomu-mcp`) inside: build the sidecar and pass its configuration, which lives outside `tauri.conf.json` so the tests do not depend on it.
```bash
bash backend/binaries/build-sidecar.sh
npm --prefix frontend run tauri -- build --config tauri.sidecar.conf.json
```

The sidecar finds the app through the data folder (or `--data-dir <folder>`) and talks to it over a named pipe (Windows) or a Unix socket, with a new token each time the app opens. It opens no network port.

## Check before a PR
One command runs everything on Windows and stops at the first error:
```bash
npm --prefix frontend run check
```
It downloads PDFium and the translation engine if missing, runs the Rust and front-end steps in parallel (formatting, lint, tests, licenses, `npm ci`, types, tests, `npm audit` including dev dependencies) and ends with the app build without installer. `npm ci` deletes and reinstalls `frontend/node_modules`, so close the development app first.

The GitHub CI (`.github/workflows/ci.yml`) only runs when started by hand.

## Tests and checks
Each step can also run on its own.

| Action | Command |
|---|---|
| Rust tests | `cargo test --workspace` |
| Front-end tests | `npm --prefix frontend test` |
| Types | `npm --prefix frontend run typecheck` |
| Formatting | `cargo fmt --all --check` |
| Lint | `cargo clippy --workspace --all-targets -- -D warnings` |
| Licenses and vulnerabilities | `cargo deny check` and `npm audit --prefix frontend` |

## Structure
```
crates/domain     rules and state (pure Rust)
crates/protocol   messages between the app and the MCP sidecar
crates/mcp        readyomu-mcp sidecar (stdio MCP server)
backend/          Tauri app: IPC, database, engines, workers
native/opus-ct2   C++ wrapper for CTranslate2
frontend/         React + TypeScript
site/             site (.NET + Angular, planned)
```

## Environment variables
None is required for development. The build and release ones (signing keys) live only in the CI secrets and never in the repository.

## License
Proprietary software. All rights reserved. Third-party licenses are listed in the app, under Settings → About.

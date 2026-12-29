// The full local check to run before a pull request: `npm --prefix frontend run check`.
// The Rust and frontend chains run side by side; the first failure stops everything.
import { spawn, spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const windows = process.platform === "win32";
const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error("Rode pelo npm: npm --prefix frontend run check");
  process.exit(1);
}

// Half the cores for each build, so the PC stays usable; CARGO_BUILD_JOBS overrides it.
const env = { CARGO_BUILD_JOBS: String(Math.max(1, Math.floor(availableParallelism() / 2))), ...process.env };
// An inherited Windows-style PWD makes Git Bash build "D:/..." paths, which tar reads as a remote host.
delete env.PWD;

const npm = (name, ...args) => ({ name, command: process.execPath, args: [npmCli, "--prefix", "frontend", ...args] });
const cargo = (name, ...args) => ({ name, command: "cargo", args });

/** On Windows, `bash` on the PATH may be another system's; this is the one that comes with Git. */
function gitBash() {
  if (!windows) return "bash";
  const found = spawnSync("git", ["--exec-path"], { encoding: "utf8" });
  // <Git>/mingw64/libexec/git-core
  return found.status === 0 ? join(found.stdout.trim(), "../../../bin/bash.exe") : "bash";
}

// Download only when the pinned library is not there yet; the Rust build needs them.
const pdfium = { name: "PDFium", command: gitBash(), args: ["backend/pdfium/fetch.sh"] };
const engine = { name: "translation engine", command: gitBash(), args: ["backend/opus-ct2/fetch.sh"] };

const rust = [
  pdfium,
  engine,
  cargo("cargo fmt", "fmt", "--all", "--check"),
  cargo("cargo clippy", "clippy", "--workspace", "--all-targets", "--locked", "--", "-D", "warnings"),
  cargo("cargo test", "test", "--workspace", "--locked"),
  cargo("cargo deny", "deny", "check"),
];
const frontend = [
  npm("npm ci", "ci"),
  npm("typecheck", "run", "typecheck"),
  npm("npm test", "test"),
  npm("npm audit", "audit", "--audit-level=high"),
];
// Needs both chains: the Rust code and the installed packages.
const build = npm("tauri build", "run", "tauri", "--", "build", "--no-bundle");

const running = new Set();
let failed = null;

/** Runs one step and prints its output in one block, so the two chains do not mix. */
function run({ name, command, args }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const output = [];
    console.log(`> ${name}`);
    const child = spawn(command, args, { cwd: root, env });
    running.add(child);
    child.stdout.on("data", (data) => output.push(data));
    child.stderr.on("data", (data) => output.push(data));
    child.on("error", (error) => output.push(Buffer.from(`${error.message}\n`)));
    child.on("close", (code) => {
      running.delete(child);
      // Stopped because the other chain failed: nothing to report.
      if (failed) return resolve();
      const seconds = Math.round((Date.now() - started) / 1000);
      process.stdout.write(`\n=== ${name} (${seconds}s) ===\n${Buffer.concat(output)}`);
      if (code !== 0) {
        failed = name;
        running.forEach(stop);
      }
      resolve();
    });
  });
}

/** Ends a step this script started, with the processes it started. */
function stop(child) {
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
  else child.kill();
}

async function chain(steps) {
  for (const step of steps) {
    if (failed) return;
    await run(step);
  }
}

await Promise.all([chain(rust), chain(frontend)]);
await chain([build]);

if (failed) {
  console.error(`\nFALHOU em "${failed}". A saída do erro está acima; o resto foi interrompido.`);
  process.exit(1);
}
console.log("\nTudo passou.");

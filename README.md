# ReadYomu

Leitor de estudo para desktop: importe seus livros (PDF, EPUB, TXT), traduza passando o mouse **sem internet** e converse com a **sua própria IA** (Claude Code, Codex) sobre o que está lendo, sem sair do livro.

> "Yomu" (読む) é "ler" em japonês.

**Status:** em desenvolvimento. O esqueleto do app abre a janela; as funcionalidades ainda não existem.

## Funcionalidades (planejadas)
- Biblioteca de leitor digital para PC: grade ou lista, filtros, coleções, "continuar lendo", importar arrastando.
- Leitor de PDF e EPUB fluido em arquivos grandes, com temas claro, escuro e sépia, busca, sumário e marcadores.
- Tradução por hover offline (OPUS-MT e M2M100), com dicionário, voz do sistema e vocabulário com flashcards.
- Destaques e notas com exportação em Markdown.
- Console com terminal real e servidor MCP local: a IA do usuário enxerga o livro, a página e as notas.
- Canvas por livro, com cartões ligados ao trecho de origem.
- Estatísticas de leitura com quadro de dias.
- Local-first: livros e notas não saem do seu computador.
- Windows, macOS e Linux. Interface em português e inglês.

## Stack
- **App:** Tauri 2 com backend em Rust.
- **Interface:** React 19 + TypeScript + Vite, Tailwind 4 + daisyUI 5 + Radix.
- **Dados:** SQLite (rusqlite, FTS5).
- **Leitura:** pdf.js, foliate-js, PDFium.
- **Tradução:** CTranslate2 com OPUS-MT e M2M100.
- **IA:** xterm.js + portable-pty, MCP com rmcp.
- **Canvas:** React Flow.
- **Site:** Astro.
- **CI:** checagem local antes de cada PR; GitHub Actions (Windows e Linux) só por disparo manual.

## Pré-requisitos
- Rust 1.98.1 (instalado sozinho pelo `rustup` a partir do `rust-toolchain.toml`).
- Node.js 24 (versão no `.nvmrc`).
- Dependências do Tauri 2 para o seu sistema: veja https://v2.tauri.app/start/prerequisites/.
- CMake e um compilador C++, para compilar o motor de tradução nativo (a partir da T06).
- `cargo-deny` (`cargo install cargo-deny --locked`), para a checagem de licenças e vulnerabilidades.
- Opcional: `uv`, para a revisão de segurança `rust-review`.

## Como rodar
```bash
npm --prefix frontend install
bash backend/pdfium/fetch.sh                           # baixa o PDFium; rode antes do primeiro build (no Windows, pelo Git Bash)
npm --prefix frontend run tauri dev                    # desenvolvimento
npm --prefix frontend run tauri -- build --no-bundle   # executável de produção, sem instalador
```

Instalador com o servidor MCP (`readyomu-mcp`) dentro: compile o sidecar e passe a configuração dele, que fica fora do `tauri.conf.json` para os testes não dependerem dele.
```bash
bash backend/binaries/build-sidecar.sh
npm --prefix frontend run tauri -- build --config tauri.sidecar.conf.json
```

O sidecar acha o app pela pasta de dados (ou por `--data-dir <pasta>`) e fala com ele por um named pipe (Windows) ou socket Unix, com um token novo a cada abertura do app. Não abre porta de rede.

## Checagem antes do PR
Um comando roda tudo no Windows e para no primeiro erro:
```bash
npm --prefix frontend run check
```
Ele baixa o PDFium se faltar, roda os passos de Rust e do frontend em paralelo (formatação, lint, testes, licenças, `npm ci`, tipos, testes, `npm audit` com as dependências de desenvolvimento) e termina com o build do app sem instalador. O `npm ci` apaga e reinstala o `frontend/node_modules`: feche o app em desenvolvimento antes.

O CI do GitHub (`.github/workflows/ci.yml`) só roda quando disparado à mão.

## Testes e checagens
Cada passo também pode ser rodado sozinho.

| Ação | Comando |
|---|---|
| Testes Rust | `cargo test --workspace` |
| Testes front | `npm --prefix frontend test` |
| Tipos | `npm --prefix frontend run typecheck` |
| Formatação | `cargo fmt --all --check` |
| Lint | `cargo clippy --workspace --all-targets -- -D warnings` |
| Licenças e vulnerabilidades | `cargo deny check` e `npm audit --prefix frontend` |

## Estrutura
```
crates/domain     regras e estado (Rust puro)
crates/protocol   mensagens entre o app e o sidecar MCP
crates/mcp        sidecar readyomu-mcp (servidor MCP stdio)
backend/          app Tauri: IPC, banco, motores, workers
native/opus-ct2   wrapper C++ do CTranslate2
frontend/         React + TypeScript
site/             site (Astro)
```

## Variáveis de ambiente
Nenhuma é obrigatória para o desenvolvimento. As de build e release (chaves de assinatura) ficam só nos secrets do CI e nunca no repositório.

## Licença
Software proprietário. Todos os direitos reservados. As licenças de terceiros ficam listadas no app, em Configurações → Sobre.

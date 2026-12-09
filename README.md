# OXE CLI

[![npm version](https://img.shields.io/npm/v/@onehardnex/oxe-cli.svg)](https://www.npmjs.com/package/@onehardnex/oxe-cli)
[![Node.js >= 20](https://img.shields.io/node/v/@onehardnex/oxe-cli.svg)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

> **One Interface. Multiple Runtimes. Native Execution.**

- **Package:** [`@onehardnex/oxe-cli`](https://www.npmjs.com/package/@onehardnex/oxe-cli)
- **Organization:** OneHardNex
- **Repository:** `OneHardNex/oxe-cli`
- **Version:** `1.5.0`
- **Status:** Integrated Terminal (multi-tab interactive shell), Command Priority & Conflict Inspector, structured Log Inspector

OXE CLI is a modular terminal command translation engine, universal built-in Git companion, and interactive React + Ink TUI that unifies development commands across Node.js, PHP/Composer (+ Laravel Artisan), Rust (Cargo), Go, and Python (`pip`, `uv`, `poetry`) without sacrificing native runtime flexibility.

---

## Installation

Requires **Node.js `>= 20.0.0`** (works on Linux, macOS, Windows, and Android **Termux**).

```bash
# Install globally from npm
npm install -g @onehardnex/oxe-cli

# Or run immediately without global install
npx @onehardnex/oxe-cli

# Verify installation
oxe --version
oxe --help
```

### Usage at a Glance

```bash
# Open interactive TUI (type `/` or `/help` for floating popup menu, `/git` for Git commands)
oxe

# Detect runtime & generate oxe.config.json
oxe init

# Run unified runtime commands (all flags forwarded natively)
oxe build --release
oxe server --port=3000
oxe test
oxe migrate

# Built-in Git (works in ANY repo — no oxe.config.json needed!)
oxe status
oxe add
oxe commit "feat: tambah fitur baru"        # auto runs `git add -A` first!
oxe push origin main
oxe ship "fix: perbaiki typo" origin main   # add -A + commit + push in 1 step
oxe git log --oneline -n 5                  # direct passthrough (regular `git` also works!)
```

---

## Architecture Pipeline

```text
User Input ─▶ CommandParser ─▶ TranslationEngine ─▶ AdapterRegistry ─▶ CommandExecutor ─▶ Native Runtime
                                                                               ▲
Interactive TUI (React + Ink, lazy-loaded) ─── communicates only with Core ────┘
```

Key architectural invariants:
- **`TranslationEngine`** has zero dependency on CLI, TUI, or process execution.
- **`CommandExecutor`** performs zero command translation and strictly spawns processes with **`shell: false`**.
- **Built-in & custom adapters** were added with zero modifications to `TranslationEngine` or `CommandExecutor`, and every adapter is validated with Zod at registration time.
- **Lazy TUI loading:** `react` and `ink` are imported dynamically only when launching `oxe` in TUI mode, keeping CLI startup fast.

---

## Supported Runtime Adapters (Phase 2)

| Adapter ID | Aliases | Supported Tools | Indicator Files | Example Translations |
| --- | --- | --- | --- | --- |
| `node` | `nodejs`, `js`, `ts` | `npm`, `pnpm`, `yarn`, `bun` | `package.json`, lockfiles | `oxe migrate` → `npm run migrate` · `oxe server --port=3000` → `npm run server -- --port=3000` |
| `composer` | `php`, `laravel` | `composer`, `php`, `artisan` | `composer.json`, `composer.lock`, `artisan` | `oxe install` → `composer install` · `oxe migrate` → `php artisan migrate` |
| `rust` | `cargo`, `rs` | `cargo` | `Cargo.toml`, `Cargo.lock` | `oxe build --release` → `cargo build --release` · `oxe check` → `cargo check` |
| `go` | `golang` | `go` | `go.mod`, `go.sum`, `go.work` | `oxe test` → `go test ./...` · `oxe test ./src/...` → `go test ./src/...` · `oxe run` → `go run .` |
| `python` | `py` | `pip`, `uv`, `poetry`, `pytest` | `pyproject.toml`, `requirements.txt`, `uv.lock`, `poetry.lock` | `oxe install` → `pip install -r requirements.txt` · `oxe test` → `pytest` (or `uv`/`poetry` equivalents) |

### Command Resolution Priority (highest → lowest)

1. **Explicit native:** `oxe native <exe> [args...]` bypasses OXE translation.
2. **Internal OXE:** `init`, `runtime`, `adapters`, `config`, `commands`, `help`, `version`.
3. **Project custom:** `oxe.config.json -> commands` (overrides Git and adapter built-ins).
4. **Built-in Git:** universal commands (`add`, `commit`, `status`, etc.; works without config).
5. **Adapter built-ins:** runtime mappings such as Node `build` / `test`.
6. **Adapter default:** unknown command forwarded to the configured native runtime.

**Escape a name collision:** `oxe -- <cmd> [args...]` bypasses internal/Git layers and resolves through the adapter unless a project custom command with that name exists (project custom commands remain highest priority). Example: `oxe -- add express` runs the Node adapter's `npm add express` when `add` is not customized; `oxe git add express` invokes native Git. Use `oxe commands --conflicts` and `oxe config --validate` to inspect shadowed names.

---

## Integrated Terminal & TUI (`v1.5.0`)

The TUI includes a separate interactive shell terminal, independent of OXE's structured `{}` Log Inspector. Open it with `Ctrl+Shift+T`; each tab runs its own shell session, so long-running development processes can coexist.

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift++` (or `Ctrl+Shift+=`) | Create a terminal tab (maximum 9) |
| `Ctrl+Shift+1` … `Ctrl+Shift+9` | Switch to tab 1–9 |
| `Ctrl+Shift+←` / `Ctrl+Shift+→` | Previous / next tab |
| `Ctrl+Shift+W` | Close active tab and stop its shell |
| `Ctrl+Shift+T` | Toggle Log Inspector / Terminal output |
| `Esc` (Terminal focused) | Return focus to OXE command input |
| `Ctrl+C` (Terminal focused) | Send interrupt to the shell's foreground process |

Terminal tabs run the system shell (`$SHELL`, `bash`/`sh`, or `cmd.exe`) and accept programs such as `npm`, `git`, `composer`, `php`, Cargo, and other executables. OXE uses optional `node-pty` (when its native build is available) for real PTY allocation and ioctl-based resize. On Unix-like systems, `script` is the PTY fallback; if neither is available, OXE gracefully falls back to interactive piped stdio. Current `COLUMNS`/`LINES` are passed when the shell starts; resize signals are forwarded in fallback mode. Each tab retains up to 1,000 output lines and shows its running/exited/error state and PID. Processes are stopped when their tab closes or the TUI exits.

The `{}` Log Inspector remains the structured, collapsible view for OXE-managed command runs; raw shell output stays in the Terminal pane. OXE commands can continue running from the command input while terminal sessions run in other tabs.

## Custom Commands & Name Conflicts

Define project commands under `commands` in `oxe.config.json`. These intentionally take precedence over Git and adapter mappings of the same name:

```json
{
  "version": 1,
  "runtime": { "adapter": "node" },
  "commands": {
    "deploy": {
      "executable": "npm",
      "args": ["run", "deploy"],
      "forwardArgs": true,
      "description": "Build and deploy this project",
      "confirm": true
    },
    "serve-local": {
      "executable": "php",
      "command": "artisan",
      "args": ["serve"],
      "forwardArgs": true,
      "description": "Start Laravel locally"
    }
  }
}
```

Use `oxe commands` to inspect available layers, `oxe commands --conflicts` for overlaps, and `oxe config --validate` to validate the project config and report collisions. Resolve a shadowed Git name explicitly with `oxe git <subcommand>`; use `oxe -- <cmd>` to reach the adapter mapping. `oxe native <exe> ...` is the explicit untranslated native passthrough.

## Built-in Git Integration (`v1.4.0`)

OXE includes universal built-in Git commands that work in **any repository** (even without `oxe.config.json`), both from the normal CLI (`oxe ...`) and inside the interactive TUI (`/` palette & `/git` popup tab). Regular **`git`** always remains untouched in your shell — and you can also run `git ...` directly inside OXE TUI or via `oxe git ...`.

| Command | Native Git Translation | Notes |
| --- | --- | --- |
| `oxe add [files...]` | `git add -A` *(no args)* · `git add <files...>` | Stage all or specific files (`-p`, `-u`, etc. supported) |
| `oxe commit "message"` | `git add -A` → `git commit -m "message"` | **Auto-stages without needing `add` first!** Pass `--staged` / `--no-add` to commit only staged files; `-m`, `--amend`, `--no-edit` supported |
| `oxe push [remote] [branch]` | `git push [args...]` | Standard push (e.g. `oxe push`, `oxe push origin main`); `--force`/`-f` prompts confirmation |
| `oxe pull [remote] [branch]` | `git pull [args...]` | Pull updates from remote |
| `oxe ship "msg" [remote] [branch]` | `git add -A` → `git commit -m "msg"` → `git push ...` | One-shot stage + commit + push |
| `oxe sync [remote] [branch]` | `git pull --rebase ...` → `git push ...` | Pull with rebase then push |
| `oxe status` *(alias `gst`)* | `git status -sb` | Short status (pass `--long` for full) |
| `oxe log` *(alias `glog`)* | `git log --oneline --decorate -n 20` | Compact commit history |
| `oxe undo` | `git reset --soft HEAD~1` | Undo last commit while keeping changes staged |
| `oxe ginit [args...]` | `git init [args...]` | Initialize a Git repo without colliding with `oxe init` |
| `oxe fetch` / `branch` / `checkout` / `switch` / `diff` / `show` / `stash` / `merge` / `rebase` / `cherry-pick` / `reset` / `restore` / `remote` / `tag` / `clone` | Direct native `git <subcommand> ...` | `--hard` reset prompts confirmation; ANSI colors auto-enabled inside TUI `Log { }` |
| `oxe git <args...>` *(or `git ...` in TUI)* | `git <args...>` | Direct passthrough to native `git` |

> **Need your runtime package manager's `add` (`npm install`, `pnpm add`, `composer require`, `cargo add`, `uv add`)?** Use `oxe install <pkg>` or escape built-in Git with `oxe -- add <pkg>` (or override `add` in `oxe.config.json`).

---

## Quick Start (Build from Source)

```bash
# Install dependencies & compile
npm install
npm run build

# Run typecheck & full test suite
npm run typecheck
npm test

# Initialize oxe.config.json with auto-detection
node dist/cli/index.js init
node dist/cli/index.js init --runtime node --pm pnpm --force

# Inspect runtimes, adapters, and config
node dist/cli/index.js adapters
node dist/cli/index.js adapters php
node dist/cli/index.js runtime --check --commands
node dist/cli/index.js config --validate

# Preview or execute translated commands
node dist/cli/index.js --runtime node --dry-run server --port=3000
node dist/cli/index.js --runtime rust --dry-run build --release
node dist/cli/index.js --runtime go --dry-run test ./src/...
node dist/cli/index.js --runtime php --dry-run migrate
node dist/cli/index.js --runtime python --dry-run install

# Direct native command passthrough
node dist/cli/index.js native node -v

# Launch interactive TUI (in a TTY terminal)
node dist/cli/index.js
```

---

## TUI Layout & Keyboard Shortcuts (Phase 4)

The React + Ink TUI adapts automatically to 3 responsive screen profiles:
- **Landscape (wide desktop):** 2-column split — Left (`version & directory` → FIGlet `OXE CLI` → `Information`), Right (`Log { }` → `input cmd`), Footer (`OXE Detector` left, OpenCode bouncing `Loading` bar right).
- **Medium & Portrait (compact / vertical / Termux):** Stacked — Top (`version & directory` + FIGlet `OXE CLI` alongside `Information`), Middle (`Log { }`), `input cmd`, Footer (OpenCode bouncing `Loading` bar left, `OXE Detector` right).

Key TUI features:
- **Borderless Solid Block FIGlet `OXE CLI` Header:** Two-tone **blue `OXE`** + **white `CLI`** rendered strictly with heavy filled block fonts (`ANSI Shadow`, `ANSI Regular`, `ANSI Compact`, `Pagga`, `Micro Block`) across all terminal sizes — no box border, no thin line-art fonts.
- **Live Framework & Runtime Detection:** Detects popular frameworks (Next.js, React + Vite, React + Ink, Laravel, Symfony, Axum, Tauri, Gin, FastAPI, Django, etc.) and probes live native versions (`Node.js vX.Y.Z`, `npm vX.Y.Z`, `PHP vX.Y.Z`, `Rust vX.Y.Z`, `Go vX.Y.Z`, `Python vX.Y.Z`). Shows **`Belum terkoneksi`** when not connected.
- **Collapsible `{}` Log Blocks with Auto-Collapse & Lock (`Ctrl+L`):** Every command runs inside a structured `{ "cmd": "...", "status": "...", "exit": 0, ... }` object. Whenever a new log appears, previous unlocked logs (including errors) automatically collapse — press **`Ctrl+L`** to pin (`[LOCK]`) any log open.
- **1-Line Scroll Mode (`Ctrl+V`):** Toggle between default per-log block navigation and smooth **1-row-at-a-time** viewport scrolling (`↑`/`↓`, `g`/`G`).
- **ANSI-Safe Decorated Logs:** Preserves SGR colors, box-drawing art, and `\r` progress overwrites from tools like Laravel Artisan, Vite, Vitest, Cargo, and custom styled loggers without breaking escape codes or leaking color into TUI borders (strips unsafe clear-screen/cursor/OSC sequences).
- **Zero-Flicker OpenCode Bouncing Loader:** Blank when idle (no box or `"idle"` label). When running, animates smoothly left↔right (`[ ·▒▓■·· ]`) over an alternate-screen DEC Mode 2026 **line-diff stdout renderer** (`createLineDiffStdout`) + memoized panels so only the loading row repaints.

| Key | Mode | Action |
| --- | --- | --- |
| `Enter` | Command | Execute command (`clear` / `cls` clears logs) |
| `Tab` | Command | Autocomplete command / show matching suggestions |
| `↑` / `↓` | Command | Navigate command history (preserves unsent draft) |
| **`Ctrl+K`** | **Global** | **Toggle focus between `input cmd` and collapsible `Log { }` panel** |
| **`Ctrl+L`** | **Global** | **Lock / unlock (`[LOCK]`) selected log so it stays open across new logs** |
| **`Ctrl+V`** | **Global** | **Toggle 1-line scroll mode (`↑`/`↓` moves 1 row; `g`/`G` top/bottom)** |
| `↑` / `↓` (or `j`/`k`) | Log | Select `{}` log block (or scroll 1 line when `Ctrl+V` is active) |
| `Enter` (or `Space`) | Log | Expand / collapse selected `{}` log block details |
| `e` / `c` | Log | Expand all / collapse unlocked `{}` log blocks |
| `Esc` (or `Ctrl+K`) | Log | Return focus to `input cmd` |
| `PageUp` / `PageDown` | Global | Scroll log viewport half-page |
| `Ctrl+C` | Global | Cancel active process / return to input / double-press to exit |
| `Ctrl+A` / `Ctrl+E` | Command | Move cursor to start / end of input |
| `Ctrl+U` / `Ctrl+W` | Command | Clear line / delete previous word |
| `Ctrl+D` | Global | Exit TUI cleanly |

When a command has `"confirm": true` (or `"confirmBeforeExecute": true`), the TUI shows an inline amber confirmation banner displaying the exact translated native command, source, and working directory (`y` to run, `n`/`Esc` to cancel).

**Popup & Slash-Command Palette (`/` & `/help` & `/git`):** Type `/` in `input cmd` to immediately open an OpenCode-style floating command palette listing all slash, project, runtime, and built-in Git commands (live-filtered as you type, scrolled with `↑`/`↓` or `PgUp`/`PgDn`, `Enter` to run, `Tab` to fill, **`Ctrl+X`** to close). Run **`/help`**, **`/commands`**, **`/shortcuts`**, or **`/git`** to open the full centered interactive popup modal with category tabs (`←`/`→`), live search filtering, vertical scrollbar, and **`Ctrl+X`** close.

---

## Programmatic ESM API

OXE CLI publishes typed ESM entrypoints for embedding or custom tooling:

```ts
import { AdapterRegistry, CommandParser, TranslationEngine } from '@onehardnex/oxe-cli/core';
import { registerBuiltInAdapters } from '@onehardnex/oxe-cli/adapters';
import { resolveBuiltInGitPlan } from '@onehardnex/oxe-cli/git';
import { launchTui } from '@onehardnex/oxe-cli/tui';
```

All core modules can also be imported from `@onehardnex/oxe-cli` without eagerly loading React or Ink.

**Minimum Terminal Size (`50×19`):** If the terminal is too small or zoomed in (e.g. enlarged Termux font), the TUI displays a responsive *"Layar terlalu zoom/besar"* screen suggesting to zoom out, use `oxe-lite` *(planned)*, or exit to normal CLI via `Ctrl+C` / `Ctrl+D`. Resizing back to `>= 50×19` automatically restores your active session and logs.

---

## Directory Structure

```text
oxe-cli/
├── .github/workflows/            # CI (Node 20/22) & npm provenance release workflows
├── scripts/
│   └── postbuild.mjs             # Verifies chmod 755, LF shebang, OXE_VERSION sync & exports
├── src/
│   ├── index.ts                  # Main package exports (zero-Ink eager load)
│   ├── cli/                      # Entrypoint, Commander spec, init/runtime/adapters/config commands
│   ├── core/
│   │   ├── adapter/              # RuntimeAdapter contract, BaseRuntimeAdapter & Zod validator
│   │   ├── errors/               # OxeError & 9 PRD Section 10 error categories
│   │   ├── executor/             # Safe child_process executor (shell: false, streaming, cancellation)
│   │   ├── parser/               # CommandParser & shell-free tokenizer
│   │   ├── registry/             # AdapterRegistry with alias & collision guards
│   │   ├── translator/           # Hybrid TranslationEngine
│   │   └── types/                # oxe.config.json v1 Zod schemas
│   ├── adapters/
│   │   ├── shared/               # Directory reader & safe shell-free version prober
│   │   ├── node/                 # npm, pnpm, yarn, bun
│   │   ├── composer/             # Composer + Laravel Artisan (aliases: php, laravel)
│   │   ├── rust/                 # Cargo
│   │   ├── go/                   # Go CLI
│   │   └── python/               # pip, uv, poetry + pytest
│   ├── config/                   # ProjectConfigManager, loader, versioning, env redaction & path safety
│   ├── detection/                # ProjectRuntimeDetector (concurrent, confidence-ranked)
│   ├── git/                      # Universal built-in Git command planner (auto-stage commit, ship, sync, undo, passthrough)
│   ├── logger/                   # Structured logger with recursive secret/env redaction
│   └── tui/
│       ├── components/           # Badge, ConfirmationPrompt, OpenCodeLoader, FrameworkDetectorBar, TerminalTooSmall, PopupModal
│       ├── panels/               # Header, VersionDirBar, InfoPanel, LogPanel, CommandInput, OutputPanel, StatusBar
│       ├── hooks/                # useCommandHistory, useProcessRunner
│       ├── utils/                # figlet-banner, layout, ansi, diff-stdout, log-blocks, slash-commands, completion & formatters
│       ├── theme.ts              # OpenCode-inspired OXE visual palette & shortcut config
│       ├── app.tsx               # Main OxeApp responsive layout + too-small viewport guard
│       ├── launcher.ts           # Zero-Ink lazy TTY guard & alternate-screen diff launcher
│       └── index.ts              # Public TUI exports
├── tests/
│   ├── core/                     # Parser, Translator, Registry, Executor, Config, Detector, Logger, Errors
│   ├── adapters/                 # Node, Composer/PHP, Rust, Go, Python adapter tests
│   ├── git/                      # Built-in Git plan resolution & real temp repository E2E tests
│   ├── tui/                      # Completion, history, formatters & ink-testing-library UI tests
│   └── integration/              # End-to-end pipeline & CLI integration tests
├── CHANGELOG.md                  # Full release history (v1.0.0 – v1.4.1)
├── PUBLISH.md                    # Step-by-step npmjs.com manual & GitHub Actions publish guide
└── package.json
```

---

## Roadmap Progress

- [x] **Phase 1 — Core Foundation** (CLI entrypoint, parser, translation engine, adapter interface, registry, executor, errors, logger)
- [x] **Phase 2 — Initial Runtime Adapters** (Node.js, PHP/Composer + Artisan, Rust/Cargo, Go, Python + argument forwarding)
- [x] **Phase 3 — Configuration System** (`ProjectConfigManager`, `ProjectRuntimeDetector`, interactive & non-interactive `oxe init`, `--validate`, `--check`, versioning, env redaction)
- [x] **Phase 4 — TUI Development** (React + Ink modern layout: Header, Output Panel, Info Panel, Command Input, Status Bar, history, Tab completion, live output streaming, inline confirmation, shortcuts)
- [ ] **Phase 5 — Integration & Stability** (full cross-runtime E2E suite, security audit & hardening, performance benchmarking, contributor/adapter SDK docs)

---

## License

MIT © 2026 OneHardNex

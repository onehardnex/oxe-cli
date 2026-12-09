# Changelog

## [1.5.0] - 2026-12-08

### Added
- Integrated Terminal in the Ink TUI with up to 9 independent shell tabs and interactive stdin/stdout.
- Shell session lifecycle management, tab close/kill, per-tab scrollback/PID/status, ioctl-based resize via optional `node-pty`, plus Unix `script` PTY / piped stdio fallbacks.
- Keyboard shortcuts for new/switch/close/cycle terminal tabs and Log/Terminal view switching.
- Separate raw Terminal output pane from the structured, collapsible OXE Log Inspector.
- `oxe commands [--json] [--conflicts]` command inventory and deterministic resolution priority documentation.
- Command collision detection/reporting in `oxe commands --conflicts` and `oxe config --validate`.
- Custom command example and collision/escape-hatch documentation.

### Changed
- Added `commands` to internal OXE CLI command names.
- Updated command priority: native explicit → internal → project custom → built-in Git → adapter builtin → adapter default.

All notable changes to **`@onehardnex/oxe-cli`** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.1] - 2026-12-08

### Added
- npm publishing readiness for `@onehardnex/oxe-cli`:
  - `publishConfig` (`access: "public"`, `registry: "https://registry.npmjs.org/"`) so scoped publishing succeeds out of the box.
  - `./git` and `./package.json` subpath entries in `package.json` `exports`.
  - Complete npmjs.com metadata (`homepage`, `bugs`, normalized `git+https://` `repository`, expanded discovery `keywords`).
  - `scripts/postbuild.mjs` verifying executable bit (`chmod 0755`), LF shebang (`#!/usr/bin/env node`), `OXE_VERSION === package.json` sync, and existence of every declared `main` / `types` / `bin` / `exports` target.
  - Release scripts: `release:check`, `publish:dry`, `pack:tgz`, and full-verification `prepublishOnly`.
  - `.gitattributes` enforcing LF line endings to prevent CRLF shebang errors from Windows checkouts.
  - `CHANGELOG.md`, `PUBLISH.md` (manual + CI release guide), and GitHub Actions workflows (`.github/workflows/ci.yml` and `.github/workflows/publish.yml` with npm `--provenance`).
- Added npmjs.com installation instructions (`npm install -g @onehardnex/oxe-cli`, `npx`), status badges, and programmatic ESM SDK documentation to `README.md`.

### Changed
- Disabled unpublished `.js.map` / `.d.ts.map` files in `tsconfig.json` build output to cut published npm tarball size roughly in half and eliminate dangling `sourceMappingURL` pointers.
- Added `*.tgz` to `.gitignore`.

## [1.4.0] - 2026-12-08

### Added
- Universal **built-in Git integration** (`src/git/`) working in any repository — even without `oxe.config.json`:
  - `oxe add [files...]` (defaults to `git add -A` when no arguments are passed).
  - `oxe commit "message"` with automatic `git add -A` staging (use `--staged` / `--no-add` to commit only staged files; supports `-m`, `--amend`, `--no-edit`, `-sm`, unquoted multi-word messages, and `-- pathspecs`).
  - `oxe push [remote] [branch]`, `oxe pull`, `oxe fetch`, `oxe status` (`gst`), `oxe log` (`glog`), `oxe diff`, `oxe show`, `oxe branch`, `oxe checkout`, `oxe switch`, `oxe stash`, `oxe merge`, `oxe rebase`, `oxe cherry-pick`, `oxe reset`, `oxe restore`, `oxe remote`, `oxe tag`, `oxe clone`, and `oxe ginit`.
  - Power shortcuts: `oxe ship "msg" [remote] [branch]` (`add -A` + `commit` + `push`), `oxe sync` (`pull --rebase` + `push`), and `oxe undo` (`reset --soft HEAD~1`).
  - Direct native `git` passthrough (`oxe git <args...>` in CLI and bare `git <args...>` inside TUI); regular shell `git` remains untouched.
  - Confirmation guard for destructive Git flags (`push --force`/`-f`/`--force-with-lease`/`--mirror`, `reset --hard`, `git clean -f*`).
  - Multi-step `--dry-run` preview and `oxe -- add <pkg>` escape hatch to runtime package-manager `add`.
- Dedicated **`Git` tab (`/git`)** and `GIT (BUILT-IN)` category inside TUI floating popups, Git Tab autocomplete, and automatic ANSI colors (`-c color.ui=always`) inside TUI `Log { }`.

## [1.3.0] - 2026-12-08

### Added
- Reusable OpenCode-inspired opaque floating `PopupModal` overlay (`position="absolute"`, `▌` left accent bar, `#171f2e` surface, `┃`/`│` scrollbar).
- Live `/` slash-command palette anchored above `input cmd` with fuzzy ranking.
- Centered `/help`, `/commands`, and `/shortcuts` popup modal with `←`/`→` category tabs, live search input, `↑`/`↓`/`PgUp`/`PgDn` scrolling, `Enter` run, `Tab` fill, and `Ctrl+X` (`Esc`) close.
- `SLASH` and `POPUP` badge states in `CommandInput`.

## [1.2.0] - 2026-12-08

### Changed
- Borderless single-row `FrameworkDetectorBar` and `OpenCodeLoader`.
- Left-line-only (`┃`) borderless `LogPanel`.
- Elevated 3-row borderless `CommandInput` (`#1f2937` slab + `▌` left bar) and warm-amber inline `ConfirmationPrompt`.
- Strict `visibleWidth` + DECAWM (`\x1b[?7l`) line-clamping in `diff-stdout` with `SIGWINCH` handling, and `fitHintChips()` to prevent mid-token `Ctrl+` truncation.

## [1.1.0] - 2026-12-08

### Added
- Small / zoomed terminal viewport guard (`< 50×19`, `TerminalTooSmall.tsx`) with Indonesian zoom-out notice, blind-typing block, `Ctrl+C`/`Ctrl+D` exit, and state-preserving resize recovery.

## [1.0.0] - 2026-12-08

### Added
- Core CLI pipeline (Phases 1–3): `CommandParser`, `TranslationEngine`, `AdapterRegistry`, shell-free `CommandExecutor`, Zod `oxe.config.json` v1 schemas, `ProjectRuntimeDetector`, `oxe init`, `runtime`, `adapters`, `config`, `native`, and structured redacting `Logger`.
- 5 built-in runtime adapters: `node`, `composer` (+ Laravel Artisan), `rust`, `go`, and `python`.
- Responsive 3-wireframe React + Ink TUI (Phase 4): borderless solid-block two-tone FIGlet `OXE CLI` header (blue `OXE`, white `CLI`), blank idle zero-flicker DEC 2026 line-diff `OpenCodeLoader`, auto-collapsing collapsible `{}` log blocks with `Ctrl+L` `[LOCK]`, `Ctrl+V` 1-line scrolling, and ANSI-safe decorated log rendering.

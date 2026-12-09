import path from 'node:path';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  runAdaptersCommand,
  runCommandsCommand,
  runConfigCommand,
  runRuntimeCommand,
} from '../../cli/commands/index.js';
import { isOxeError } from '../../core/errors/index.js';
import type { ExecutionHandle } from '../../core/executor/index.js';
import type { ExecutionSpec } from '../../core/translator/index.js';
import type { OxeConfig } from '../../core/types/index.js';
import { OXE_VERSION } from '../../core/version.js';
import {
  detectProjectFramework,
  probeLiveRuntimeVersion,
  type DetectedRuntimeCandidate,
  type FrameworkDetectionResult,
  type LiveRuntimeVersionInfo,
} from '../../detection/index.js';
import { resolveBuiltInGitPlan } from '../../git/index.js';
import type {
  ActiveProcessState,
  LogBlock,
  LogOutputItem,
  PendingConfirmationState,
  TuiLaunchContext,
} from '../types.js';
import {
  StreamLineAccumulator,
  formatClockTime,
  formatDuration,
} from '../utils/format.js';

const MAX_LOG_BLOCKS = 200;
const MAX_LINES_PER_BLOCK = 500;
const OUTPUT_BATCH_MS = 32;

function createSessionBlock(
  id: number,
  projectName: string,
  cwd: string,
  runtimeId: string | undefined,
  adapterRegistered: boolean,
  adapterCount: number,
  framework: FrameworkDetectionResult,
): LogBlock {
  const runtimeDesc = runtimeId
    ? adapterRegistered
      ? `runtime "${runtimeId}" terkoneksi`
      : `runtime "${runtimeId}" tidak terdaftar`
    : 'belum terkoneksi (jalankan "oxe init" di shell atau pakai "native <cmd>")';
  const fwDesc =
    runtimeId && adapterRegistered && framework.detected && framework.name
      ? `${framework.name}${framework.version ? ` ${framework.version}` : ''}`
      : 'Belum terkoneksi';

  return {
    id,
    timestamp: formatClockTime(),
    kind: 'system',
    cmd: 'session:init',
    cwd,
    status: 'ready',
    summary: `OXE v${OXE_VERSION} · ${adapterCount} adapter · /help popup menu`,
    output: [
      {
        stream: 'info',
        text: `OXE CLI v${OXE_VERSION} — One Interface. Multiple Runtimes. Native Execution.`,
      },
      {
        stream: 'system',
        text: `Project: ${projectName} | Framework: ${fwDesc} | Status: ${runtimeDesc}`,
      },
      {
        stream: 'system',
        text: 'Shortcut: / popup command · /help menu · Ctrl+X tutup popup · Ctrl+K Log · Ctrl+L lock · Ctrl+V 1-baris',
      },
    ],
  };
}

export interface UseProcessRunnerResult {
  blocks: readonly LogBlock[];
  activeProcess: ActiveProcessState | undefined;
  lastExitCode: number | undefined;
  lastDurationMs: number | undefined;
  lastCommand: string | undefined;
  pendingConfirmation: PendingConfirmationState | undefined;
  config: OxeConfig | undefined;
  configPath: string | undefined;
  activeRuntimeId: string | undefined;
  detectedCandidates: readonly DetectedRuntimeCandidate[];
  framework: FrameworkDetectionResult;
  runtimeVersion: LiveRuntimeVersionInfo | undefined;
  versionLoading: boolean;
  executeInput: (rawInput: string) => Promise<void>;
  cancelActiveProcess: () => boolean;
  clearLogs: () => void;
  resolveConfirmation: (approved: boolean) => boolean;
  hasPendingConfirmation: () => boolean;
}

export interface ProcessRunnerCallbacks {
  onRequestExit: () => void;
  onBlockCreated?: (blockId: number, autoExpand: boolean) => void;
  onBlockFinished?: (blockId: number, autoExpand: boolean) => void;
  onLogsCleared?: (freshBlockId: number) => void;
}

/**
 * Connects the TUI strictly to OXE Core modules (`CommandParser`, `TranslationEngine`,
 * `AdapterRegistry`, `CommandExecutor`, `Logger`) — zero translation logic lives here (PRD §3.1).
 *
 * Stability guarantees:
 * - No root-level elapsed-time `setInterval` (live timer lives exclusively in `OpenCodeLoader`)
 *   so the rest of the TUI never re-renders or flickers while a task is loading.
 * - High-throughput stdout/stderr chunks are micro-batched (~32ms) and flushed immediately on exit.
 * - Raw ANSI SGR styling from decorated app logs (Laravel Artisan, Vite, Vitest, etc.) is preserved.
 */
export function useProcessRunner(
  context: TuiLaunchContext,
  callbacks: ProcessRunnerCallbacks,
): UseProcessRunnerResult {
  const idCounterRef = useRef(1);
  const nextId = useCallback((): number => {
    const id = idCounterRef.current;
    idCounterRef.current += 1;
    return id;
  }, []);

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const [config, setConfig] = useState<OxeConfig | undefined>(context.config);
  const [configPath, setConfigPath] = useState<string | undefined>(context.configPath);
  const [detectedCandidates, setDetectedCandidates] = useState<DetectedRuntimeCandidate[]>(
    context.initialDetections ? [...context.initialDetections] : [],
  );

  const activeRuntimeId = context.runtimeOverride ?? config?.runtime.adapter;
  const canonicalRuntimeId = activeRuntimeId
    ? context.registry.resolveCanonicalId(activeRuntimeId)
    : undefined;
  const activeAdapter = activeRuntimeId ? context.registry.get(activeRuntimeId) : undefined;
  const projectName = path.basename(context.cwd) || context.cwd;

  const [framework, setFramework] = useState<FrameworkDetectionResult>(() =>
    context.initialFramework ?? detectProjectFramework(context.cwd, canonicalRuntimeId),
  );
  const [runtimeVersion, setRuntimeVersion] = useState<LiveRuntimeVersionInfo | undefined>(
    context.initialRuntimeVersion,
  );
  const [versionLoading, setVersionLoading] = useState<boolean>(
    Boolean(activeAdapter && !context.initialRuntimeVersion && !context.skipVersionProbe),
  );

  const [blocks, setBlocks] = useState<LogBlock[]>(() => [
    createSessionBlock(
      nextId(),
      projectName,
      context.cwd,
      activeRuntimeId,
      activeAdapter !== undefined,
      context.registry.size,
      context.initialFramework ?? detectProjectFramework(context.cwd, canonicalRuntimeId),
    ),
  ]);

  const [activeProcess, setActiveProcess] = useState<ActiveProcessState | undefined>(undefined);
  const [lastExitCode, setLastExitCode] = useState<number | undefined>(undefined);
  const [lastDurationMs, setLastDurationMs] = useState<number | undefined>(undefined);
  const [lastCommand, setLastCommand] = useState<string | undefined>(undefined);
  const [pendingConfirmation, setPendingConfirmation] = useState<
    PendingConfirmationState | undefined
  >(undefined);

  const handleRef = useRef<ExecutionHandle | undefined>(undefined);
  const pendingConfirmRef = useRef<PendingConfirmationState | undefined>(undefined);
  const mountedRef = useRef(true);

  const addBlock = useCallback((block: LogBlock, autoExpand = false) => {
    if (!mountedRef.current) {
      return;
    }
    setBlocks((prev) => {
      const next = prev.concat(block);
      return next.length > MAX_LOG_BLOCKS ? next.slice(next.length - MAX_LOG_BLOCKS) : next;
    });
    callbacksRef.current.onBlockCreated?.(block.id, autoExpand);
  }, []);

  const updateBlock = useCallback(
    (blockId: number, updater: (block: LogBlock) => LogBlock) => {
      if (!mountedRef.current) {
        return;
      }
      setBlocks((prev) =>
        prev.map((item) => (item.id === blockId ? updater(item) : item)),
      );
    },
    [],
  );

  const appendBlockOutput = useCallback(
    (blockId: number, items: readonly LogOutputItem[]) => {
      if (items.length === 0 || !mountedRef.current) {
        return;
      }
      setBlocks((prev) =>
        prev.map((item) => {
          if (item.id !== blockId) {
            return item;
          }
          const combined = item.output.concat(items);
          const trimmed =
            combined.length > MAX_LINES_PER_BLOCK
              ? combined.slice(combined.length - MAX_LINES_PER_BLOCK)
              : combined;
          return { ...item, output: trimmed };
        }),
      );
    },
    [],
  );

  // Lifecycle cleanup
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pendingConfirmRef.current) {
        pendingConfirmRef.current.resolve(false);
        pendingConfirmRef.current = undefined;
      }
      if (handleRef.current) {
        handleRef.current.cancel('SIGTERM');
        handleRef.current = undefined;
      }
    };
  }, []);

  // Re-evaluate framework detection when runtime changes
  useEffect(() => {
    if (context.initialFramework) {
      return;
    }
    setFramework(detectProjectFramework(context.cwd, canonicalRuntimeId));
  }, [canonicalRuntimeId, context.cwd, context.initialFramework]);

  // Run lightweight runtime candidate detection if unconfigured
  useEffect(() => {
    if (!context.initialDetections && !activeRuntimeId) {
      void context.detector.detect(context.cwd).then((found) => {
        if (mountedRef.current && found.length > 0) {
          setDetectedCandidates(found);
        }
      });
    }
  }, [activeRuntimeId, context.cwd, context.detector, context.initialDetections]);

  // Probe live native runtime & package manager version asynchronously (e.g. Node.js v24.22.3)
  useEffect(() => {
    if (context.initialRuntimeVersion || context.skipVersionProbe) {
      return undefined;
    }
    if (!activeAdapter) {
      setRuntimeVersion(undefined);
      setVersionLoading(false);
      return undefined;
    }

    let cancelled = false;
    setVersionLoading(true);
    const matchesConfig =
      config !== undefined &&
      (!context.runtimeOverride ||
        context.registry.resolveCanonicalId(context.runtimeOverride) ===
          context.registry.resolveCanonicalId(config.runtime.adapter));

    const runtimeOptions = {
      packageManager: matchesConfig ? config?.runtime.packageManager : undefined,
      executable: matchesConfig ? config?.runtime.executable : undefined,
      ...(matchesConfig && config?.runtime.options ? { options: config.runtime.options } : {}),
    };

    void probeLiveRuntimeVersion(activeAdapter, context.cwd, runtimeOptions).then((info) => {
      if (!cancelled && mountedRef.current) {
        setRuntimeVersion(info);
        setVersionLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    activeAdapter,
    config,
    context.cwd,
    context.initialRuntimeVersion,
    context.registry,
    context.runtimeOverride,
    context.skipVersionProbe,
  ]);

  const clearLogs = useCallback(() => {
    const id = nextId();
    setBlocks([
      {
        id,
        timestamp: formatClockTime(),
        kind: 'system',
        cmd: 'clear',
        status: 'ready',
        summary: 'Output cleared.',
        output: [],
      },
    ]);
    callbacksRef.current.onLogsCleared?.(id);
  }, [nextId]);

  const resolveConfirmation = useCallback((approved: boolean): boolean => {
    const current = pendingConfirmRef.current;
    if (!current) {
      return false;
    }
    pendingConfirmRef.current = undefined;
    setPendingConfirmation(undefined);
    current.resolve(approved);
    return true;
  }, []);

  const hasPendingConfirmation = useCallback(
    () => pendingConfirmRef.current !== undefined,
    [],
  );

  const cancelActiveProcess = useCallback((): boolean => {
    if (pendingConfirmRef.current) {
      resolveConfirmation(false);
      return true;
    }
    if (handleRef.current) {
      handleRef.current.cancel('SIGINT');
      return true;
    }
    return false;
  }, [resolveConfirmation]);

  const executeInput = useCallback(
    async (rawInput: string) => {
      const trimmed = rawInput.trim();
      if (trimmed.length === 0) {
        return;
      }

      if (handleRef.current || pendingConfirmRef.current) {
        addBlock({
          id: nextId(),
          timestamp: formatClockTime(),
          kind: 'system',
          cmd: trimmed,
          status: 'error',
          summary: 'Proses lain masih berjalan. Tekan Ctrl+C untuk membatalkan.',
          output: [],
        });
        return;
      }

      // TUI-only quick actions
      const lower = trimmed.toLowerCase();
      if (lower === 'clear' || lower === 'cls') {
        clearLogs();
        return;
      }
      if (lower === 'exit' || lower === 'quit') {
        callbacksRef.current.onRequestExit();
        return;
      }

      const blockId = nextId();
      const ts = formatClockTime();

      let parsed;
      try {
        parsed = context.parser.parseLine(trimmed, { stripLeadingOxe: true });
      } catch (error) {
        const message = isOxeError(error)
          ? error.format()
          : error instanceof Error
            ? error.message
            : String(error);
        const exitCode = isOxeError(error) ? error.exitCode : 1;
        addBlock(
          {
            id: blockId,
            timestamp: ts,
            kind: 'error',
            cmd: trimmed,
            status: 'error',
            exitCode,
            output: message.split('\n').map((text) => ({ stream: 'error', text })),
          },
          true,
        );
        setLastExitCode(exitCode);
        setLastCommand(trimmed);
        return;
      }

      if (parsed.mode === 'tui') {
        return;
      }

      // Internal OXE commands
      if (parsed.type === 'internal') {
        if (parsed.command === 'help') {
          addBlock(
            {
              id: blockId,
              timestamp: ts,
              kind: 'internal',
              cmd: trimmed,
              source: 'internal',
              status: 'completed',
              exitCode: 0,
              summary: 'Daftar command & shortcut OXE TUI',
              output: [
                { stream: 'info', text: '<command> [args...]       Terjemahkan & jalankan command sesuai runtime aktif' },
                { stream: 'info', text: 'add / commit "msg" / push Git bawaan (commit auto git add -A! /git untuk semua)' },
                { stream: 'info', text: 'ship "msg" [remote br]    Shortcut 1 langkah: add -A + commit + push' },
                { stream: 'info', text: 'git <args...>             Jalankan git native langsung (tetap bebas pakai git!)' },
                { stream: 'info', text: 'native <bin> [args...]    Jalankan command native langsung tanpa translasi' },
                { stream: 'info', text: 'runtime [--check]         Cek runtime aktif & versi executable' },
                { stream: 'info', text: 'adapters [id] [--detect]  Daftar runtime adapter & built-in mappings' },
                { stream: 'info', text: 'config [--validate]       Lihat & validasi oxe.config.json' },
                { stream: 'info', text: 'clear / cls               Bersihkan panel Log' },
                { stream: 'info', text: 'exit / Ctrl+D             Keluar dari OXE TUI' },
                { stream: 'system', text: '/ atau /help: buka popup semua command & shortcut (scroll ↑/↓, tutup Ctrl+X)' },
                { stream: 'system', text: 'Ctrl+K: pindah fokus Log/Cmd · ↑/↓ pilih log · Enter buka/tutup {} · Esc balik' },
                { stream: 'system', text: 'Ctrl+L: kunci (LOCK) log agar tetap terbuka saat log baru muncul' },
                { stream: 'system', text: 'Ctrl+V: toggle mode scroll per 1 baris (↑/↓ geser 1 baris, g/G atas/bawah)' },
              ],
            },
            true,
          );
          setLastExitCode(0);
          setLastCommand(trimmed);
          return;
        }

        if (parsed.command === 'version') {
          addBlock({
            id: blockId,
            timestamp: ts,
            kind: 'internal',
            cmd: trimmed,
            source: 'internal',
            status: 'completed',
            exitCode: 0,
            summary: `OXE CLI v${OXE_VERSION}`,
            output: [{ stream: 'info', text: `OXE CLI v${OXE_VERSION}` }],
          });
          setLastExitCode(0);
          setLastCommand(trimmed);
          return;
        }

        if (parsed.command === 'init') {
          const outLines: LogOutputItem[] = [
            {
              stream: 'info',
              text: 'Jalankan "oxe init" di terminal shell untuk setup interaktif oxe.config.json.',
            },
          ];
          try {
            const refreshed = context.configManager.load(context.cwd);
            if (refreshed) {
              setConfig(refreshed.config);
              setConfigPath(refreshed.filePath);
              const nextCanonical = context.registry.resolveCanonicalId(
                refreshed.config.runtime.adapter,
              );
              setFramework(detectProjectFramework(context.cwd, nextCanonical));
              outLines.push({
                stream: 'success',
                text: `Konfigurasi dimuat ulang: ${refreshed.filePath}`,
              });
            }
          } catch (err) {
            if (isOxeError(err)) {
              for (const line of err.format().split('\n')) {
                outLines.push({ stream: 'error', text: line });
              }
            }
          }
          addBlock(
            {
              id: blockId,
              timestamp: ts,
              kind: 'internal',
              cmd: trimmed,
              source: 'internal',
              status: 'completed',
              exitCode: 0,
              output: outLines,
            },
            true,
          );
          setLastExitCode(0);
          setLastCommand(trimmed);
          return;
        }

        let capturedOut = '';
        let capturedErr = '';
        const internalCtx = {
          cwd: context.cwd,
          args: parsed.args,
          runtimeOverride: parsed.globalOptions.runtime ?? context.runtimeOverride,
          config,
          configPath,
          registry: context.registry,
          translator: context.translator,
          configManager: context.configManager,
          detector: context.detector,
          stdout: {
            write(chunk: string) {
              capturedOut += chunk;
              return true;
            },
          },
          stderr: {
            write(chunk: string) {
              capturedErr += chunk;
              return true;
            },
          },
          quiet: parsed.globalOptions.quiet,
          verbose: parsed.globalOptions.verbose,
          yes: parsed.globalOptions.yes,
          isTTY: false,
        };

        try {
          let code = 0;
          if (parsed.command === 'adapters') {
            code = await runAdaptersCommand(internalCtx);
          } else if (parsed.command === 'runtime') {
            code = await runRuntimeCommand(internalCtx);
          } else if (parsed.command === 'config') {
            code = runConfigCommand(internalCtx);
          } else if (parsed.command === 'commands') {
            code = await runCommandsCommand(internalCtx);
          }

          const output: LogOutputItem[] = [];
          if (capturedOut.trimEnd().length > 0) {
            for (const line of capturedOut.trimEnd().split(/\r?\n/)) {
              output.push({ stream: 'system', text: line });
            }
          }
          if (capturedErr.trimEnd().length > 0) {
            for (const line of capturedErr.trimEnd().split(/\r?\n/)) {
              output.push({ stream: 'stderr', text: line });
            }
          }

          addBlock(
            {
              id: blockId,
              timestamp: ts,
              kind: 'internal',
              cmd: trimmed,
              source: 'internal',
              status: code === 0 ? 'completed' : 'failed',
              exitCode: code,
              output,
            },
            true,
          );
          setLastExitCode(code);
          setLastCommand(trimmed);
        } catch (error) {
          const message = isOxeError(error)
            ? error.format({ verbose: parsed.globalOptions.verbose })
            : error instanceof Error
              ? error.message
              : String(error);
          const code = isOxeError(error) ? error.exitCode : 1;
          addBlock(
            {
              id: blockId,
              timestamp: ts,
              kind: 'error',
              cmd: trimmed,
              status: 'error',
              exitCode: code,
              output: message.split('\n').map((text) => ({ stream: 'error', text })),
            },
            true,
          );
          setLastExitCode(code);
          setLastCommand(trimmed);
        }
        return;
      }

      // Universal built-in Git plan (1..N steps, works even without oxe.config.json)
      // OR runtime / direct Native command via Core TranslationEngine -> CommandExecutor
      let specs: readonly ExecutionSpec[];
      let planDisplayCommand: string;
      let planRequiresConfirmation: boolean;
      let planSourceBadge: string;
      let planKind: 'runtime' | 'native' = parsed.type === 'native' ? 'native' : 'runtime';

      try {
        const gitPlan =
          parsed.type === 'runtime'
            ? resolveBuiltInGitPlan(parsed, {
                cwd: context.cwd,
                config,
                colorOutput: true,
              })
            : undefined;

        if (gitPlan) {
          specs = gitPlan.steps;
          planDisplayCommand = gitPlan.displayCommand;
          planRequiresConfirmation = gitPlan.requiresConfirmation;
          planSourceBadge = parsed.command.toLowerCase() === 'git' ? 'native:git' : 'builtin:git';
          planKind = parsed.command.toLowerCase() === 'git' ? 'native' : 'runtime';
        } else {
          const translated = context.translator.translate({
            parsedCommand: parsed,
            cwd: context.cwd,
            projectRoot: context.cwd,
            config,
            runtimeOverride: parsed.globalOptions.runtime ?? context.runtimeOverride,
          });
          specs = [translated];
          planDisplayCommand = translated.displayCommand;
          planRequiresConfirmation = translated.requiresConfirmation;
          planSourceBadge = translated.adapterId
            ? `${translated.source}:${translated.adapterId}`
            : translated.source;
        }
      } catch (error) {
        const message = isOxeError(error)
          ? error.format({ verbose: parsed.globalOptions.verbose })
          : error instanceof Error
            ? error.message
            : String(error);
        const code = isOxeError(error) ? error.exitCode : 1;
        addBlock(
          {
            id: blockId,
            timestamp: ts,
            kind: 'error',
            cmd: trimmed,
            status: 'error',
            exitCode: code,
            output: message.split('\n').map((text) => ({ stream: 'error', text })),
          },
          true,
        );
        setLastExitCode(code);
        setLastCommand(trimmed);
        return;
      }

      const firstSpec = specs[0]!;

      if (parsed.globalOptions.dryRun) {
        const dryLines: LogOutputItem[] =
          specs.length === 1
            ? [{ stream: 'info', text: `Translated: ${planDisplayCommand}` }]
            : [
                { stream: 'info', text: `Plan (${specs.length} steps):` },
                ...specs.map((s, idx) => ({
                  stream: 'info' as const,
                  text: `  ${idx + 1}. ${s.displayCommand}`,
                })),
              ];
        dryLines.push({ stream: 'system', text: `Working dir: ${firstSpec.cwd}` });
        if (planRequiresConfirmation) {
          dryLines.push({ stream: 'warn', text: 'Confirmation: required (--yes untuk lewati)' });
        }
        addBlock(
          {
            id: blockId,
            timestamp: ts,
            kind: planKind,
            cmd: trimmed,
            nativeCommand: planDisplayCommand,
            source: planSourceBadge,
            cwd: firstSpec.cwd,
            status: 'completed',
            exitCode: 0,
            summary: 'Dry run (tidak dieksekusi)',
            output: dryLines,
          },
          true,
        );
        setLastExitCode(0);
        setLastCommand(trimmed);
        return;
      }

      const startedAt = Date.now();
      const needsConfirm = planRequiresConfirmation && !parsed.globalOptions.yes;
      setLastCommand(trimmed);

      addBlock({
        id: blockId,
        timestamp: ts,
        kind: planKind,
        cmd: trimmed,
        nativeCommand: planDisplayCommand,
        source: planSourceBadge,
        cwd: firstSpec.cwd,
        status: needsConfirm ? 'confirming' : 'running',
        output: [],
      });

      setActiveProcess({
        oxeCommand: firstSpec.oxeCommand,
        displayCommand: planDisplayCommand,
        executable: firstSpec.executable,
        adapterId: firstSpec.adapterId,
        source: firstSpec.source,
        status: needsConfirm ? 'confirming' : 'running',
        startedAt,
        elapsedMs: 0,
      });

      let pendingItems: LogOutputItem[] = [];
      let flushTimer: NodeJS.Timeout | undefined;

      const flushPendingOutput = (): void => {
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = undefined;
        }
        if (pendingItems.length === 0) {
          return;
        }
        const batch = pendingItems;
        pendingItems = [];
        appendBlockOutput(blockId, batch);
      };

      const enqueueOutput = (items: LogOutputItem[]): void => {
        if (items.length === 0) {
          return;
        }
        pendingItems.push(...items);
        if (!flushTimer) {
          flushTimer = setTimeout(flushPendingOutput, OUTPUT_BATCH_MS);
          flushTimer.unref?.();
        }
      };

      try {
        // Ask confirmation once up-front for single or multi-step plans (e.g. `push --force`, `reset --hard`)
        if (needsConfirm) {
          const summarySpec: ExecutionSpec = Object.freeze({
            ...firstSpec,
            displayCommand: planDisplayCommand,
            requiresConfirmation: true,
          });
          const approved = await new Promise<boolean>((resolve) => {
            if (!mountedRef.current) {
              resolve(false);
              return;
            }
            const nextState: PendingConfirmationState = { spec: summarySpec, resolve };
            pendingConfirmRef.current = nextState;
            setPendingConfirmation(nextState);
          });
          pendingConfirmRef.current = undefined;
          if (mountedRef.current) {
            setPendingConfirmation(undefined);
          }
          if (!approved) {
            if (mountedRef.current) {
              const durationMs = Date.now() - startedAt;
              updateBlock(blockId, (b) => ({
                ...b,
                status: 'cancelled',
                exitCode: 130,
                durationMs,
                summary: `Dibatalkan oleh pengguna · ${formatDuration(durationMs)}`,
              }));
              callbacksRef.current.onBlockFinished?.(blockId, false);
              setLastExitCode(130);
              setLastDurationMs(durationMs);
            }
            return;
          }
        }

        const runStart = Date.now();
        let finalExitCode = 0;
        let wasCancelled = false;
        let cancelSignal: NodeJS.Signals | null = null;

        for (let stepIdx = 0; stepIdx < specs.length; stepIdx += 1) {
          const stepSpec = specs[stepIdx]!;
          if (specs.length > 1) {
            enqueueOutput([
              {
                stream: 'system',
                text: `→ [${stepIdx + 1}/${specs.length}] ${stepSpec.displayCommand}`,
              },
            ]);
          }

          if (mountedRef.current) {
            setActiveProcess((prev) =>
              prev
                ? {
                    ...prev,
                    displayCommand:
                      specs.length > 1
                        ? `[${stepIdx + 1}/${specs.length}] ${stepSpec.displayCommand}`
                        : stepSpec.displayCommand,
                    status: 'running',
                  }
                : undefined,
            );
          }

          const stdoutAcc = new StreamLineAccumulator();
          const stderrAcc = new StreamLineAccumulator();

          const handle = context.executor.start(stepSpec, {
            cwd: stepSpec.cwd,
            stdio: 'pipe',
            captureOutput: false,
            skipConfirmation: true,
            onSpawn: ({ pid }) => {
              if (!mountedRef.current) {
                return;
              }
              setActiveProcess((prev) =>
                prev
                  ? {
                      ...prev,
                      pid,
                      status: 'running',
                      ...(stepIdx === 0 ? { startedAt: Date.now() } : {}),
                    }
                  : undefined,
              );
              updateBlock(blockId, (b) => ({ ...b, status: 'running' }));
            },
            onStdout: (chunk) => {
              const ready = stdoutAcc.push(chunk);
              if (ready.length > 0) {
                enqueueOutput(ready.map((text) => ({ stream: 'stdout' as const, text })));
              }
            },
            onStderr: (chunk) => {
              const ready = stderrAcc.push(chunk);
              if (ready.length > 0) {
                enqueueOutput(ready.map((text) => ({ stream: 'stderr' as const, text })));
              }
            },
          });

          handleRef.current = handle;
          const result = await handle.result;

          const trailingOut = stdoutAcc.flush();
          const trailingErr = stderrAcc.flush();
          if (trailingOut.length > 0 || trailingErr.length > 0) {
            pendingItems.push(
              ...trailingOut.map((text) => ({ stream: 'stdout' as const, text })),
              ...trailingErr.map((text) => ({ stream: 'stderr' as const, text })),
            );
          }
          flushPendingOutput();

          finalExitCode = result.exitCode;
          if (result.cancelled) {
            wasCancelled = true;
            cancelSignal = result.signal;
            break;
          }
          if (result.exitCode !== 0) {
            break;
          }
        }

        if (!mountedRef.current) {
          return;
        }

        const totalDurationMs = Date.now() - runStart;
        const finalStatus = wasCancelled
          ? 'cancelled'
          : finalExitCode === 0
            ? 'completed'
            : 'failed';

        updateBlock(blockId, (b) => ({
          ...b,
          status: finalStatus,
          exitCode: finalExitCode,
          durationMs: totalDurationMs,
          ...(wasCancelled
            ? {
                summary: `Dibatalkan (${cancelSignal ?? 'interrupted'}) · ${formatDuration(totalDurationMs)}`,
              }
            : {}),
        }));

        // Expand failed blocks automatically so the latest error is readable right away —
        // it will auto-collapse automatically once the next log arrives unless locked via Ctrl+L!
        callbacksRef.current.onBlockFinished?.(blockId, finalStatus === 'failed');

        setLastExitCode(finalExitCode);
        setLastDurationMs(totalDurationMs);
      } catch (error) {
        flushPendingOutput();
        if (!mountedRef.current) {
          return;
        }
        const message = isOxeError(error)
          ? error.format({ verbose: parsed.globalOptions.verbose })
          : error instanceof Error
            ? error.message
            : String(error);
        const code = isOxeError(error) ? error.exitCode : 1;

        updateBlock(blockId, (b) => ({
          ...b,
          status: 'error',
          exitCode: code,
          output: b.output.concat(
            message.split('\n').map((text) => ({ stream: 'error', text })),
          ),
        }));
        callbacksRef.current.onBlockFinished?.(blockId, true);
        setLastExitCode(code);
      } finally {
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = undefined;
        }
        handleRef.current = undefined;
        pendingConfirmRef.current = undefined;
        if (mountedRef.current) {
          setPendingConfirmation(undefined);
          setActiveProcess(undefined);
        }
      }
    },
    [
      addBlock,
      appendBlockOutput,
      clearLogs,
      config,
      configPath,
      context,
      nextId,
      updateBlock,
    ],
  );

  return {
    blocks,
    activeProcess,
    lastExitCode,
    lastDurationMs,
    lastCommand,
    pendingConfirmation,
    config,
    configPath,
    activeRuntimeId,
    detectedCandidates,
    framework,
    runtimeVersion,
    versionLoading,
    executeInput,
    cancelActiveProcess,
    clearLogs,
    resolveConfirmation,
    hasPendingConfirmation,
  };
}

import { OXE_VERSION } from '../core/version.js';
import { detectProjectFramework } from '../detection/index.js';
import type { TuiLaunchContext } from './types.js';

/**
 * Lightweight TUI launcher that handles non-TTY fallback WITHOUT eagerly loading
 * React, Ink, Yoga WASM, or FIGlet (PRD Section 13 fast cold-start guarantee).
 *
 * When running inside an interactive TTY, mounts Ink over `createLineDiffStdout`
 * (alternate screen + DEC Mode 2026 synchronized row-by-row diff updates) so only
 * changed lines (e.g. the single `OpenCodeLoader` row) repaint — eliminating flicker.
 */
export async function launchTui(context: TuiLaunchContext): Promise<number> {
  const interactive =
    context.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);

  const runtimeId = context.runtimeOverride ?? context.config?.runtime.adapter;
  const canonicalId = runtimeId ? context.registry.resolveCanonicalId(runtimeId) : undefined;
  const initialFramework =
    context.initialFramework ?? detectProjectFramework(context.cwd, canonicalId);

  if (!interactive) {
    const activeRuntime = runtimeId ?? 'none configured';
    const fwLabel =
      initialFramework.detected && initialFramework.name
        ? `${initialFramework.name}${initialFramework.version ? ` ${initialFramework.version}` : ''}`
        : 'Belum terkoneksi';

    context.stdout.write(
      [
        `OXE CLI v${OXE_VERSION} — Interactive TUI requires a TTY terminal.`,
        '',
        `CWD      : ${context.cwd}`,
        `Runtime  : ${activeRuntime}`,
        `Framework: ${fwLabel}`,
        `Adapters : ${context.registry.listIds().join(', ') || 'none'}`,
        '',
        'Run OXE in an interactive terminal to open the TUI, or use non-interactive CLI commands:',
        '  oxe --help                         Show CLI usage and options',
        '  oxe init                           Detect runtime & create oxe.config.json',
        '  oxe runtime --check --commands     Inspect runtime & available commands',
        '  oxe adapters                       List registered runtime adapters',
        '  oxe config --validate              Validate oxe.config.json',
        '  oxe native <executable> [args...]  Run a native command directly',
        '',
      ].join('\n'),
    );
    return 0;
  }

  // Only load React, Ink, and FIGlet once we know we are attached to an interactive TTY
  const [
    { render },
    { createElement },
    { OxeApp },
    { createLineDiffStdout },
    initialDetections,
  ] = await Promise.all([
    import('ink'),
    import('react'),
    import('./app.js'),
    import('./utils/diff-stdout.js'),
    context.initialDetections !== undefined
      ? Promise.resolve(context.initialDetections)
      : !context.runtimeOverride && !context.config
        ? context.detector.detect(context.cwd)
        : Promise.resolve([]),
  ]);

  const diffStdout = createLineDiffStdout(process.stdout);
  const restoreScreen = (): void => {
    diffStdout.exit();
  };

  diffStdout.enter();
  process.once('exit', restoreScreen);

  try {
    const instance = render(
      createElement(OxeApp, {
        context: {
          ...context,
          initialDetections,
          initialFramework,
        },
      }),
      {
        stdout: diffStdout as unknown as NodeJS.WriteStream,
        // Handle Ctrl+C inside OxeApp so active child processes are interrupted without killing TUI
        exitOnCtrlC: false,
      },
    );

    await instance.waitUntilExit();
    return 0;
  } finally {
    process.off('exit', restoreScreen);
    restoreScreen();
  }
}

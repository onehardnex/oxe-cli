import { EventEmitter } from 'node:events';
import { truncateAnsi, visibleWidth } from './ansi.js';

const SYNC_START = '\x1b[?2026h';
const SYNC_END = '\x1b[?2026l';
// Alternate screen ON + hide cursor + disable DECAWM line auto-wrap (`\x1b[?7l`) + clear/home
const ALT_SCREEN_ON = '\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[2J\x1b[H';
// Re-enable DECAWM line auto-wrap (`\x1b[?7h`) + show cursor + exit alternate screen
const ALT_SCREEN_OFF = '\x1b[?7h\x1b[?25h\x1b[?1049l';

/**
 * Strips Ink's leading screen-clear / eraseLines preamble so we receive the clean
 * full-frame line array ready for minimal line-by-line diffing.
 */
export function extractFrameLines(chunk: string): string[] | undefined {
  // Ignore standalone cursor hide/show escapes emitted by cli-cursor
  const trimmedCtrl = chunk.replace(/\x1b\[\?25[hl]/g, '');
  if (trimmedCtrl.length === 0) {
    return undefined;
  }

  // Strip leading clearTerminal (`\x1b[2J\x1b[3J\x1b[H`, `\x1b[2J\x1b[0f`, `\x1bc`)
  // and leading eraseLines (`(?:\x1b\[2K\x1b\[1A)*\x1b\[2K\x1b\[G`)
  const stripped = trimmedCtrl
    .replace(/^(?:\x1b\[2J|\x1b\[3J|\x1b\[H|\x1b\[0f|\x1bc)+/g, '')
    .replace(/^(?:\x1b\[2K|\x1b\[1A|\x1b\[G)+/g, '');

  if (stripped.length === 0) {
    return undefined;
  }

  const normalized = stripped.endsWith('\n') ? stripped.slice(0, -1) : stripped;
  return normalized.split('\n');
}

/**
 * Computes a minimal DEC Mode 2026 synchronized terminal patch updating **only** the
 * rows that actually changed between `prevLines` and `nextLines`.
 *
 * When only the footer `OpenCodeLoader` animates, literally 1 row is written to the PTY —
 * eliminating the classic Ink 5 full-screen `clearTerminal` flicker on Termux & desktop terminals.
 */
export function computeLineDiffPatch(
  prevLines: readonly string[],
  nextLines: readonly string[],
  forceFull = false,
): { patch: string; changedCount: number } {
  const maxRows = Math.max(prevLines.length, nextLines.length);
  const ops: string[] = [];
  let changedCount = 0;

  if (forceFull) {
    ops.push('\x1b[2J\x1b[H');
  }

  for (let row = 0; row < maxRows; row += 1) {
    const prev = prevLines[row];
    const next = nextLines[row];
    if (!forceFull && prev === next) {
      continue;
    }
    changedCount += 1;
    const lineText = next ?? '';
    // Move to 1-based (row+1, col 1), write line, reset SGR, erase trailing cells
    ops.push(`\x1b[${row + 1};1H${lineText}\x1b[0m\x1b[K`);
  }

  if (changedCount === 0 && !forceFull) {
    return { patch: '', changedCount: 0 };
  }

  return {
    patch: `${SYNC_START}${ops.join('')}\x1b[1;1H${SYNC_END}`,
    changedCount,
  };
}

export interface LineDiffStdout extends EventEmitter {
  columns: number;
  rows: number;
  isTTY: boolean;
  write(chunk: string | Uint8Array): boolean;
  enter(): void;
  exit(): void;
}

/**
 * Wraps a real TTY `NodeJS.WriteStream` with alternate-screen management,
 * strict column/row clamping (so no line ever wraps or clips right borders on Termux),
 * SIGWINCH resize synchronization, and zero-flicker incremental line-diff rendering for Ink 5.
 */
export function createLineDiffStdout(target: NodeJS.WriteStream): LineDiffStdout {
  const emitter = new EventEmitter() as LineDiffStdout;
  let prevLines: string[] = [];
  let active = false;
  let needsFullRepaint = true;

  Object.defineProperty(emitter, 'columns', {
    get: () => target.columns ?? 80,
    enumerable: true,
  });
  Object.defineProperty(emitter, 'rows', {
    get: () => target.rows ?? 24,
    enumerable: true,
  });
  emitter.isTTY = Boolean(target.isTTY);

  const onResize = (): void => {
    prevLines = [];
    needsFullRepaint = true;
    emitter.emit('resize');
  };

  const listenSigwinch = process.platform !== 'win32';

  emitter.enter = () => {
    if (active) {
      return;
    }
    active = true;
    prevLines = [];
    needsFullRepaint = true;
    target.on('resize', onResize);
    if (listenSigwinch) {
      process.on('SIGWINCH', onResize);
    }
    target.write(ALT_SCREEN_ON);
  };

  emitter.exit = () => {
    if (!active) {
      return;
    }
    active = false;
    target.off('resize', onResize);
    if (listenSigwinch) {
      process.off('SIGWINCH', onResize);
    }
    prevLines = [];
    target.write(ALT_SCREEN_OFF);
  };

  emitter.write = (chunk: string | Uint8Array): boolean => {
    const str = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    if (!active) {
      return target.write(str);
    }

    const nextLines = extractFrameLines(str);
    if (!nextLines) {
      return true;
    }

    const rowLimit = Math.max(1, target.rows ?? nextLines.length);
    const colLimit = Math.max(1, target.columns ?? 80);
    const clampedRows = nextLines.length > rowLimit ? nextLines.slice(0, rowLimit) : nextLines;
    const clampedNext = clampedRows.map((line) =>
      visibleWidth(line) > colLimit ? truncateAnsi(line, colLimit, '') : line,
    );

    const { patch } = computeLineDiffPatch(prevLines, clampedNext, needsFullRepaint);
    needsFullRepaint = false;
    prevLines = clampedNext;

    if (patch.length === 0) {
      return true;
    }
    return target.write(patch);
  };

  return emitter;
}

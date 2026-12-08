import os from 'node:os';
import path from 'node:path';
import { codePointWidth, visibleWidth } from './ansi.js';

export function formatClockTime(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${Math.max(0, Math.round(ms))}ms`;
  }
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(seconds < 10 ? 2 : 1)}s`;
  }
  const mins = Math.floor(seconds / 60);
  const remSec = Math.round(seconds % 60);
  return `${mins}m ${remSec}s`;
}

/**
 * Keeps the trailing cells of a plain string fitting strictly inside `maxWidth` visible cells.
 */
export function sliceTailVisible(text: string, maxWidth: number): string {
  if (maxWidth <= 0) {
    return '';
  }
  if (visibleWidth(text) <= maxWidth) {
    return text;
  }
  const chars = Array.from(text);
  let used = 0;
  let start = chars.length;
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    const w = codePointWidth(chars[i]!.codePointAt(0)!);
    if (used + w > maxWidth) {
      break;
    }
    used += w;
    start = i;
  }
  return chars.slice(start).join('');
}

export function shortenPath(fullPath: string, maxLength = 36): string {
  const home = os.homedir();
  let display = fullPath;
  if (home && (fullPath === home || fullPath.startsWith(`${home}${path.sep}`))) {
    display = `~${fullPath.slice(home.length)}`;
  }

  if (visibleWidth(display) <= maxLength) {
    return display;
  }

  if (maxLength <= 4) {
    return sliceTailVisible(display, maxLength);
  }

  const parts = display.split(path.sep).filter(Boolean);
  if (parts.length <= 2) {
    return `…${sliceTailVisible(display, maxLength - 1)}`;
  }

  const tail = parts.slice(-2).join(path.sep);
  if (visibleWidth(tail) + 2 <= maxLength) {
    return `…${path.sep}${tail}`;
  }

  return `…${sliceTailVisible(display, maxLength - 1)}`;
}

/**
 * Truncates plain text strictly by terminal display cell width (handling emoji, CJK,
 * surrogate pairs, and combining marks accurately so fixed-width boxes never overflow).
 */
export function truncateText(text: string, maxLength: number): string {
  if (maxLength <= 0) {
    return '';
  }
  if (visibleWidth(text) <= maxLength) {
    return text;
  }
  if (maxLength === 1) {
    return '…';
  }
  const target = maxLength - 1;
  let used = 0;
  let out = '';
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const w = codePointWidth(cp);
    if (used + w > target) {
      break;
    }
    out += text.slice(i, i + step);
    used += w;
    i += step;
  }
  return `${out}…`;
}

/**
 * Joins **only complete** shortcut hint chips that fit strictly inside `maxWidth` visible cells.
 * Prevents awkward mid-token truncation like `"Ctrl+"` or `"Ctrl+L Loc…"` on narrow terminals.
 */
export function fitHintChips(
  chips: readonly string[],
  maxWidth: number,
  separator = ' · ',
): string {
  if (maxWidth <= 0 || chips.length === 0) {
    return '';
  }
  const sepW = visibleWidth(separator);
  const kept: string[] = [];
  let used = 0;
  for (const chip of chips) {
    const chipW = visibleWidth(chip);
    const needed = kept.length === 0 ? chipW : sepW + chipW;
    if (used + needed > maxWidth) {
      break;
    }
    kept.push(chip);
    used += needed;
  }
  return kept.join(separator);
}

/**
 * Stateful streaming line splitter that turns arbitrary UTF-8 stdout/stderr chunks
 * into complete lines while buffering trailing partial lines until newline or `flush()`.
 */
export class StreamLineAccumulator {
  private remainder = '';

  public push(chunk: string): string[] {
    const normalized = (this.remainder + chunk).replace(/\r\n/g, '\n');
    const parts = normalized.split('\n');
    this.remainder = parts.pop() ?? '';
    return parts;
  }

  public flush(): string[] {
    if (this.remainder.length === 0) {
      return [];
    }
    const line = this.remainder;
    this.remainder = '';
    return [line];
  }
}

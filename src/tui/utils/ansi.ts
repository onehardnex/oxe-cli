/**
 * ANSI-aware text utilities for safely rendering decorated application logs
 * (Laravel Artisan, Vite, Vitest, Cargo, Composer, custom styled logs)
 * inside fixed-width Ink boxes without breaking escape sequences, leaking colors,
 * or allowing dangerous terminal control sequences to corrupt the TUI frame.
 */

const CSI_RE = /\x1b\[([0-?]*[ -/]*[@-~])/g;
const OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const ESC_OTHER_RE = /\x1b(?:[@-Z\\-_]|\([0-9A-Za-z])/g;
const SGR_EXACT_RE = /^\x1b\[[0-9;:]*m$/;
const SGR_ANY_RE = /\x1b\[[0-9;:]*m/;
const RESET_SEQ = '\x1b[0m';

/** Strips all ANSI CSI, OSC, and simple ESC sequences. */
export function stripAnsi(input: string): string {
  return input
    .replace(OSC_RE, '')
    .replace(CSI_RE, '')
    .replace(ESC_OTHER_RE, '');
}

/** Returns true if the text contains at least one ANSI SGR style sequence (`\x1b[...m`). */
export function hasAnsiSgr(input: string): boolean {
  return SGR_ANY_RE.test(input);
}

/**
 * Resolves standalone carriage returns (`\r`) within a single line so CLI progress bars
 * (e.g. `"Loading 20%\rLoading 100%"`) display cleanly as their final visible state.
 */
function resolveCarriageReturns(line: string): string {
  if (!line.includes('\r')) {
    return line;
  }
  const parts = line.split('\r');
  // Keep the last non-empty overwrite segment (or empty if all empty)
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (parts[i]!.length > 0) {
      return parts[i]!;
    }
  }
  return '';
}

/**
 * Expands horizontal tabs (`\t`) to spaces aligned to 4-column tab stops while ignoring
 * invisible ANSI escape lengths.
 */
function expandTabs(input: string, tabSize = 4): string {
  if (!input.includes('\t')) {
    return input;
  }
  let col = 0;
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input[i] === '\x1b' && input[i + 1] === '[') {
      const end = input.indexOf('m', i + 2);
      if (end !== -1) {
        out += input.slice(i, end + 1);
        i = end + 1;
        continue;
      }
    }
    const ch = input[i]!;
    if (ch === '\t') {
      const spaces = tabSize - (col % tabSize);
      out += ' '.repeat(spaces);
      col += spaces;
      i += 1;
      continue;
    }
    const cp = input.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    out += input.slice(i, i + step);
    col += codePointWidth(cp);
    i += step;
  }
  return out;
}

/**
 * Sanitizes a single child-process output line:
 * - Resolves `\r` progress overwrites
 * - Strips OSC sequences (hyperlinks/title writes) & non-SGR CSI cursor/clear sequences
 * - Preserves ALL valid SGR style/color codes (`\x1b[...m`, 16/256/truecolor, bold, etc.)
 * - Removes raw unsafe control bytes (`\x00-\x08`, `\x0b-\x1a`, `\x1c-\x1f`, `\x7f`)
 * - Expands `\t` to spaces
 * - Appends `\x1b[0m` if SGR styling was used without a trailing reset so colors never bleed
 */
export function sanitizeTerminalLine(raw: string): string {
  const afterCr = resolveCarriageReturns(raw);
  // Strip OSC & 2-byte ESC sequences first
  let cleaned = afterCr.replace(OSC_RE, '');
  // Preserve SGR (`\x1b[...m`), drop every other CSI (cursor move, clear screen, alt-screen, etc.)
  cleaned = cleaned.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, (seq) =>
    SGR_EXACT_RE.test(seq) ? seq : '',
  );
  // Strip remaining stray ESC sequences (non-CSI)
  cleaned = cleaned.replace(ESC_OTHER_RE, '');
  // Strip raw control chars except \x1b (part of preserved SGR) and \t (expanded next)
  cleaned = cleaned.replace(/[\x00-\x08\x0a-\x1a\x1c-\x1f\x7f]/g, '');
  // Strip any dangling lone \x1b not followed by '['
  cleaned = cleaned.replace(/\x1b(?!\[)/g, '');
  cleaned = expandTabs(cleaned, 4);

  if (hasAnsiSgr(cleaned) && !cleaned.endsWith(RESET_SEQ) && !cleaned.endsWith('\x1b[m')) {
    cleaned += RESET_SEQ;
  }
  return cleaned;
}

/**
 * Approximates terminal display width (0, 1, or 2 cells) for a Unicode code point.
 */
export function codePointWidth(cp: number): number {
  if (cp === 0 || cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) {
    return 0;
  }
  // Combining marks & variation selectors & zero-width joiners
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  ) {
    return 0;
  }
  // Wide East Asian, Fullwidth, and Emoji planes
  if (
    cp >= 0x1100 &&
    (cp <= 0x115f ||
      cp === 0x2329 ||
      cp === 0x232a ||
      (cp >= 0x2e80 && cp <= 0x3247 && cp !== 0x303f) ||
      (cp >= 0x3250 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0xa4c6) ||
      (cp >= 0xa960 && cp <= 0xa97c) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe19) ||
      (cp >= 0xfe30 && cp <= 0xfe6b) ||
      (cp >= 0xff01 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f300 && cp <= 0x1faff) ||
      (cp >= 0x20000 && cp <= 0x3fffd))
  ) {
    return 2;
  }
  return 1;
}

/** Computes visible terminal cell width ignoring ANSI escape codes. */
export function visibleWidth(input: string): number {
  const plain = stripAnsi(input);
  let width = 0;
  for (let i = 0; i < plain.length; ) {
    const cp = plain.codePointAt(i)!;
    width += codePointWidth(cp);
    i += cp > 0xffff ? 2 : 1;
  }
  return width;
}

/**
 * Truncates a possibly ANSI-styled string to fit strictly inside `maxWidth` visible cells
 * without ever splitting an ANSI escape sequence mid-code, always resetting SGR styles
 * at the end if styling was encountered.
 */
export function truncateAnsi(input: string, maxWidth: number, ellipsis = '…'): string {
  if (maxWidth <= 0) {
    return '';
  }
  if (visibleWidth(input) <= maxWidth) {
    return input;
  }

  const ellipsisWidth = visibleWidth(ellipsis);
  const targetWidth = Math.max(0, maxWidth - ellipsisWidth);

  let out = '';
  let used = 0;
  let sawAnsi = false;
  let i = 0;

  while (i < input.length) {
    if (input[i] === '\x1b') {
      const rest = input.slice(i);
      const csiMatch = /^\x1b\[[0-?]*[ -/]*[@-~]/.exec(rest);
      if (csiMatch) {
        if (SGR_EXACT_RE.test(csiMatch[0])) {
          out += csiMatch[0];
          sawAnsi = true;
        }
        i += csiMatch[0].length;
        continue;
      }
    }

    const cp = input.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const w = codePointWidth(cp);

    if (used + w > targetWidth) {
      break;
    }

    out += input.slice(i, i + step);
    used += w;
    i += step;
  }

  if (maxWidth >= ellipsisWidth) {
    out += sawAnsi ? `${RESET_SEQ}${ellipsis}` : ellipsis;
  } else if (sawAnsi) {
    out += RESET_SEQ;
  }

  return out;
}

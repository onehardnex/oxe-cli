import figlet from 'figlet';

export interface FigletSplitRow {
  /** Left segment (`OXE` — rendered in blue). */
  oxe: string;
  /** Spacing gap between `OXE` and `CLI`. */
  gap: string;
  /** Right segment (`CLI` — rendered in white). */
  cli: string;
}

export interface FigletBannerResult {
  font: string;
  lines: string[];
  /** Two-tone split rows for rendering `OXE` in blue and `CLI` in white. */
  splitRows: FigletSplitRow[];
  width: number;
  height: number;
}

type SolidFigletFontName =
  | 'ANSI Shadow'
  | 'ANSI Regular'
  | 'ANSI Compact'
  | 'Pagga';

interface SolidFontSpec {
  font: SolidFigletFontName;
  gap: number;
  /** Replace background shade character `░` with space (makes `Pagga` crisp solid blocks). */
  stripShade?: boolean;
}

/**
 * Strictly solid/thick block fonts ONLY (using `█▀▄` filled blocks).
 * Never falls back to thin line-art fonts like `Slant`, `Small Slant`, `Small`, or `Calvin S`.
 *
 * Verified combined `OXE` + `CLI` dimensions:
 * - `ANSI Shadow`  : 47×6 (bold 3D shadow blocks)
 * - `ANSI Regular` : 45×5 (pure heavy blocks)
 * - `ANSI Compact` : 38×3 (compact heavy blocks)
 * - `Pagga`        : 24×3 (mini solid half-blocks, shade stripped)
 */
const SOLID_FONT_CANDIDATES: readonly SolidFontSpec[] = [
  { font: 'ANSI Shadow', gap: 3 },
  { font: 'ANSI Regular', gap: 3 },
  { font: 'ANSI Compact', gap: 2 },
  { font: 'Pagga', gap: 2, stripShade: true },
];

/**
 * Ultra-compact hand-crafted solid block `OXE CLI` (17×2) for extremely narrow split panes
 * (< 24 cols wide) so typography stays bold and thick everywhere.
 */
const MICRO_SOLID_OXE_CLI: FigletBannerResult = (() => {
  const splitRows: FigletSplitRow[] = [
    { oxe: '█▀█ ▀▄▀ █▀▀', gap: ' ', cli: '█▀▀ █  █' },
    { oxe: '▀▀▀ ▀ ▀ ▀▀▀', gap: ' ', cli: '▀▀▀ ▀▀ ▀' },
  ];
  const lines = splitRows.map((r) => `${r.oxe}${r.gap}${r.cli}`);
  return {
    font: 'Micro Block',
    lines,
    splitRows,
    width: lines[0]!.length,
    height: lines.length,
  };
})();

const renderCache = new Map<string, FigletBannerResult>();

function renderWordLines(
  word: string,
  font: SolidFigletFontName,
  stripShade = false,
): string[] | undefined {
  try {
    let raw = figlet.textSync(word, { font });
    if (stripShade) {
      raw = raw.replace(/░/g, ' ');
    }
    const rawLines = raw.split(/\r?\n/);
    while (rawLines.length > 0 && rawLines[0]!.trim().length === 0) {
      rawLines.shift();
    }
    while (rawLines.length > 0 && rawLines[rawLines.length - 1]!.trim().length === 0) {
      rawLines.pop();
    }
    if (rawLines.length === 0) {
      return undefined;
    }

    const nonBlank = rawLines.filter((line) => line.trim().length > 0);
    const minLead = nonBlank.reduce((min, line) => {
      const m = /^ */.exec(line);
      return Math.min(min, m ? m[0].length : 0);
    }, Number.POSITIVE_INFINITY);
    const leadTrim = Number.isFinite(minLead) ? minLead : 0;

    const trimmed = rawLines.map((line) => line.slice(leadTrim).replace(/\s+$/, ''));
    const maxW = trimmed.reduce((max, line) => Math.max(max, line.length), 0);
    return trimmed.map((line) => line.padEnd(maxW, ' '));
  } catch {
    return undefined;
  }
}

function renderSplitFontCached(
  leftWord: string,
  rightWord: string,
  spec: SolidFontSpec,
): FigletBannerResult | undefined {
  const key = `${spec.font}::${leftWord}::${rightWord}`;
  const cached = renderCache.get(key);
  if (cached) {
    return cached;
  }

  const left = renderWordLines(leftWord, spec.font, spec.stripShade);
  if (!left) {
    return undefined;
  }

  if (rightWord.length === 0) {
    const splitRows = left.map((line) => ({ oxe: line, gap: '', cli: '' }));
    const width = left.reduce((m, l) => Math.max(m, l.length), 0);
    const result: FigletBannerResult = {
      font: spec.font,
      lines: left,
      splitRows,
      width,
      height: left.length,
    };
    renderCache.set(key, result);
    return result;
  }

  const right = renderWordLines(rightWord, spec.font, spec.stripShade);
  if (!right) {
    return undefined;
  }

  const height = Math.max(left.length, right.length);
  const leftW = left[0]!.length;
  const rightW = right[0]!.length;
  const gapStr = ' '.repeat(spec.gap);
  const splitRows: FigletSplitRow[] = [];
  const lines: string[] = [];

  for (let i = 0; i < height; i += 1) {
    const oxe = (left[i] ?? '').padEnd(leftW, ' ');
    const cli = (right[i] ?? '').padEnd(rightW, ' ');
    splitRows.push({ oxe, gap: gapStr, cli });
    lines.push(`${oxe}${gapStr}${cli}`);
  }

  const result: FigletBannerResult = {
    font: spec.font,
    lines,
    splitRows,
    width: leftW + spec.gap + rightW,
    height,
  };
  renderCache.set(key, result);
  return result;
}

/**
 * Selects and caches the crispest **solid/thick block** FIGlet font for `text`
 * (default `"OXE CLI"`, split into blue `OXE` + white `CLI` segments)
 * that fits strictly inside `maxWidth` × `maxHeight` with zero thin line-art fonts.
 */
export function getResponsiveFigletBanner(
  maxWidth: number,
  maxHeight: number,
  text = 'OXE CLI',
): FigletBannerResult {
  const parts = text.trim().split(/\s+/);
  const leftWord = parts[0] ?? 'OXE';
  const rightWord = parts.length > 1 ? parts.slice(1).join(' ') : '';

  for (const spec of SOLID_FONT_CANDIDATES) {
    const candidate = renderSplitFontCached(leftWord, rightWord, spec);
    if (candidate && candidate.width <= maxWidth && candidate.height <= maxHeight) {
      return candidate;
    }
  }

  if (
    text.trim().toUpperCase() === 'OXE CLI' &&
    MICRO_SOLID_OXE_CLI.width <= maxWidth &&
    MICRO_SOLID_OXE_CLI.height <= maxHeight
  ) {
    return MICRO_SOLID_OXE_CLI;
  }

  const plainLeft = leftWord.slice(0, Math.max(1, maxWidth));
  const remaining = maxWidth - plainLeft.length;
  const plainGap = rightWord && remaining >= 2 ? ' ' : '';
  const plainRight =
    rightWord && remaining >= 2 ? rightWord.slice(0, remaining - 1) : '';
  const combined = `${plainLeft}${plainGap}${plainRight}`;

  return {
    font: 'plain',
    lines: [combined],
    splitRows: [{ oxe: plainLeft, gap: plainGap, cli: plainRight }],
    width: combined.length,
    height: 1,
  };
}

export type TuiLayoutMode = 'portrait' | 'medium' | 'landscape';

/** Minimum terminal columns required to render the responsive OXE TUI cleanly. */
export const TUI_MIN_COLUMNS = 50;
/** Minimum terminal rows required to render the responsive OXE TUI cleanly. */
export const TUI_MIN_ROWS = 19;

export interface TerminalSizeCheck {
  tooSmall: boolean;
  widthTooSmall: boolean;
  heightTooSmall: boolean;
  columns: number;
  rows: number;
  minColumns: number;
  minRows: number;
}

/**
 * Checks whether the current terminal viewport is too small / zoomed in for OXE TUI.
 */
export function checkTerminalSize(columns: number, rows: number): TerminalSizeCheck {
  const safeCols = Math.max(0, Math.floor(columns));
  const safeRows = Math.max(0, Math.floor(rows));
  const widthTooSmall = safeCols < TUI_MIN_COLUMNS;
  const heightTooSmall = safeRows < TUI_MIN_ROWS;
  return {
    tooSmall: widthTooSmall || heightTooSmall,
    widthTooSmall,
    heightTooSmall,
    columns: safeCols,
    rows: safeRows,
    minColumns: TUI_MIN_COLUMNS,
    minRows: TUI_MIN_ROWS,
  };
}

export interface TuiLayoutGeometry {
  mode: TuiLayoutMode;
  columns: number;
  rows: number;
  /** Width of the left column (landscape) or top-left header column (portrait/medium). */
  leftWidth: number;
  /** Width of the right column (landscape) or top-right info column (portrait/medium). */
  rightWidth: number;
  /** Height of the `version & directory` bar (always 3 with rounded border). */
  versionBarHeight: number;
  /** Height of the borderless FIGlet `HEADER` area. */
  headerBoxHeight: number;
  /** Combined top area height in portrait/medium mode (matches `Information` height). */
  topRowHeight: number;
  /** Height of the Integrated Terminal tab bar (always 1 row). */
  tabBarHeight: number;
  /** Clean 1-row breathing gap above the left-lined Log panel (stacked mode when roomy). */
  logTopGap: number;
  /** Height of the main left-lined borderless `Log` area. */
  logBoxHeight: number;
  /** Clean 1-row breathing gap between Log and elevated CommandInput slab when roomy. */
  inputTopGap: number;
  /** Height of the `Information` box (tall sidebar in landscape; paired with header in stacked). */
  infoBoxHeight: number;
  /** Height of the borderless elevated `input cmd` slab (always 3 rows). */
  inputBoxHeight: number;
  /** Height of the sleek borderless bottom footer (`Loading` + `OXE Detector`, always 1 row). */
  footerHeight: number;
}

/**
 * Classifies terminal dimensions into the 3 responsive OXE TUI wireframe layouts:
 * - `landscape`: wide desktop terminal → 2-column split (Left: version+header+info, Right: log+input; Footer: detector left, loading right)
 * - `medium`: standard/square terminal → stacked layout with roomy Figlet header + side-by-side info; Footer: loading left, detector right
 * - `portrait`: narrow/tall vertical terminal (e.g. mobile/Termux/split pane) → compact stacked layout with tall log area; Footer: loading left, detector right
 */
export function detectLayoutMode(columns: number, rows: number): TuiLayoutMode {
  // Terminal cells are ~2x taller than wide, so columns >= rows * 1.9 corresponds to ~landscape aspect.
  if (columns >= 100 && rows >= 18 && columns >= rows * 1.9) {
    return 'landscape';
  }
  if (columns >= 70 && columns >= rows * 1.45) {
    return 'medium';
  }
  return 'portrait';
}

export function computeLayoutGeometry(
  columns: number,
  rows: number,
  options: {
    forceMode?: TuiLayoutMode;
    hasSuggestions?: boolean;
    hasConfirmation?: boolean;
  } = {},
): TuiLayoutGeometry {
  const safeCols = Math.max(40, Math.floor(columns));
  const safeRows = Math.max(18, Math.floor(rows));
  const mode = options.forceMode ?? detectLayoutMode(safeCols, safeRows);

  const versionBarHeight = 3;
  const inputBoxHeight = 3;
  // Integrated Terminal tab bar (always 1 row, above Log/Terminal panel)
  const tabBarHeight = 1;
  // Sleek borderless 1-row footer (OXE Detector + blank-when-idle OpenCodeLoader)
  const footerHeight = 1;
  const suggestionExtra = options.hasSuggestions ? 1 : 0;
  // Borderless elevated ConfirmationPrompt is 3 rows + 1 blank separator = 4 rows
  const confirmExtra = options.hasConfirmation ? 4 : 0;
  const gapCols = 1;

  if (mode === 'landscape') {
    // Borderless Header needs 49 cols for `ANSI Shadow` (47x6) or 40 cols for `ANSI Compact` (38x3).
    const desiredLeft =
      safeCols >= 124 ? 49 : safeCols >= 112 ? 46 : 40;
    const leftWidth = Math.min(desiredLeft, Math.floor(safeCols * 0.42));
    const rightWidth = Math.max(30, safeCols - leftWidth - gapCols);

    const footerGap = safeRows >= 21 ? 1 : 0;
    const mainHeight = Math.max(12, safeRows - footerHeight - footerGap);
    const headerBoxHeight =
      leftWidth >= 47 && mainHeight >= 21
        ? 6
        : leftWidth >= 45 && mainHeight >= 19
          ? 5
          : 4;
    const infoBoxHeight = Math.max(6, mainHeight - versionBarHeight - headerBoxHeight);

    const inputTopGap =
      mainHeight - inputBoxHeight - suggestionExtra - confirmExtra >= 10 ? 1 : 0;
    const logBoxHeight = Math.max(
      4,
      mainHeight - inputBoxHeight - inputTopGap - suggestionExtra - confirmExtra,
    );

    return {
      mode,
      columns: safeCols,
      rows: safeRows,
      leftWidth,
      rightWidth,
      versionBarHeight,
      headerBoxHeight,
      topRowHeight: versionBarHeight + headerBoxHeight,
      tabBarHeight,
      logTopGap: footerGap, // in landscape, reused as subtle 1-row gap above the borderless footer
      logBoxHeight,
      inputTopGap,
      infoBoxHeight,
      inputBoxHeight,
      footerHeight,
    };
  }

  // Stacked modes (`portrait` & `medium`):
  // Top row: Left (versionBar + borderless HEADER) | Right (Information spanning combined height)
  // Give Information 31-32 cols when >= 80 cols so `"Framework: Belum terkoneksi"` (27 chars)
  // fits completely untruncated right alongside `ANSI Shadow` (47x6)!
  let rightWidth: number;
  if (safeCols >= 80) {
    rightWidth = Math.min(36, Math.max(31, Math.floor(safeCols * 0.36)));
    // Keep leftWidth >= 47 whenever total >= 79 so `ANSI Shadow` (47x6) fits cleanly
    if (safeCols - rightWidth - gapCols < 47) {
      rightWidth = safeCols - 47 - gapCols;
    }
  } else {
    const rightRatio = mode === 'portrait' ? 0.38 : 0.36;
    const minRight = mode === 'portrait' ? 19 : 25;
    rightWidth = Math.max(minRight, Math.min(31, Math.floor(safeCols * rightRatio)));
  }
  const leftWidth = Math.max(20, safeCols - rightWidth - gapCols);

  // Borderless Header: 6 rows fits `ANSI Shadow` (47x6) consistently in BOTH
  // portrait (keyboard closed) and medium (keyboard open)!
  const headerBoxHeight =
    leftWidth >= 47 && safeRows >= 21
      ? 6
      : leftWidth >= 45 && safeRows >= 20
        ? 5
        : safeRows >= 22
          ? 6
          : 5;
  const topRowHeight = versionBarHeight + headerBoxHeight;
  const infoBoxHeight = topRowHeight;

  const baseAvail =
    safeRows - topRowHeight - inputBoxHeight - footerHeight - suggestionExtra - confirmExtra;
  const logTopGap = baseAvail >= 9 ? 1 : 0;
  const inputTopGap = baseAvail - logTopGap >= 8 ? 1 : 0;
  const logBoxHeight = Math.max(3, baseAvail - logTopGap - inputTopGap);

  return {
    mode,
    columns: safeCols,
    rows: safeRows,
    leftWidth,
    rightWidth,
    versionBarHeight,
    headerBoxHeight,
    topRowHeight,
    tabBarHeight,
    logTopGap,
    logBoxHeight,
    inputTopGap,
    infoBoxHeight,
    inputBoxHeight,
    footerHeight,
  };
}

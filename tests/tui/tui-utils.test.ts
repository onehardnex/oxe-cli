import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { computeBounceTrack } from '../../src/tui/components/OpenCodeLoader.js';
import {
  createHistoryState,
  navigateHistoryDown,
  navigateHistoryUp,
  pushHistoryEntry,
} from '../../src/tui/hooks/useCommandHistory.js';
import type { LogBlock } from '../../src/tui/types.js';
import {
  hasAnsiSgr,
  sanitizeTerminalLine,
  stripAnsi,
  truncateAnsi,
  visibleWidth,
} from '../../src/tui/utils/ansi.js';
import {
  buildCompletionCatalog,
  computeCommandCompletion,
} from '../../src/tui/utils/completion.js';
import {
  computeLineDiffPatch,
  createLineDiffStdout,
  extractFrameLines,
} from '../../src/tui/utils/diff-stdout.js';
import { getResponsiveFigletBanner } from '../../src/tui/utils/figlet-banner.js';
import {
  StreamLineAccumulator,
  fitHintChips,
  formatDuration,
  shortenPath,
  truncateText,
} from '../../src/tui/utils/format.js';
import {
  TUI_MIN_COLUMNS,
  TUI_MIN_ROWS,
  checkTerminalSize,
  computeLayoutGeometry,
  detectLayoutMode,
} from '../../src/tui/utils/layout.js';
import { flattenLogBlocks } from '../../src/tui/utils/log-blocks.js';
import {
  buildSlashCommandCatalog,
  computePopupScrollbar,
  computePopupViewportStart,
  filterSlashItems,
  flattenPopupRows,
  resolveDirectSlashInput,
} from '../../src/tui/utils/slash-commands.js';

describe('TUI command completion', () => {
  const catalog = buildCompletionCatalog([
    { command: 'build', source: 'builtin', description: 'Build app' },
    { command: 'bench', source: 'builtin', description: 'Run benchmarks' },
    { command: 'migrate', source: 'project', description: 'Custom migrate' },
  ]);

  it('completes a single matching command with a trailing space', () => {
    const res = computeCommandCompletion('mig', catalog);
    expect(res.applied).toBe(true);
    expect(res.nextInput).toBe('migrate ');
    expect(res.ghostSuffix).toBe('rate');
    expect(res.matches).toHaveLength(1);
  });

  it('supports optional leading `oxe ` prefix', () => {
    const res = computeCommandCompletion('oxe mig', catalog);
    expect(res.applied).toBe(true);
    expect(res.nextInput).toBe('oxe migrate ');
  });

  it('expands longest common prefix or returns multiple matches', () => {
    const multi = computeCommandCompletion('b', catalog);
    expect(multi.applied).toBe(false);
    expect(multi.matches.map((m) => m.command)).toEqual(['bench', 'build']);
    expect(multi.ghostSuffix).toBe('ench');

    const withShared = buildCompletionCatalog([
      { command: 'deploy:staging', source: 'project' },
      { command: 'deploy:prod', source: 'project' },
    ]);
    const prefix = computeCommandCompletion('dep', withShared);
    expect(prefix.applied).toBe(true);
    expect(prefix.nextInput).toBe('deploy:');
    expect(prefix.matches).toHaveLength(2);
  });

  it('stops completing once arguments follow the command token', () => {
    const res = computeCommandCompletion('build --rel', catalog);
    expect(res.applied).toBe(false);
    expect(res.matches).toEqual([]);
    expect(res.ghostSuffix).toBe('');
  });
});

describe('TUI command history state', () => {
  it('navigates up/down while preserving unsent draft and deduplicating consecutive repeats', () => {
    let state = createHistoryState();
    state = pushHistoryEntry(state, 'build');
    state = pushHistoryEntry(state, 'build');
    state = pushHistoryEntry(state, 'test --watch');
    expect(state.entries).toEqual(['build', 'test --watch']);

    const up1 = navigateHistoryUp(state, 'mig');
    expect(up1.value).toBe('test --watch');
    state = up1.state;

    const up2 = navigateHistoryUp(state, up1.value);
    expect(up2.value).toBe('build');
    state = up2.state;

    const up3 = navigateHistoryUp(state, up2.value);
    expect(up3.value).toBe('build');
    state = up3.state;

    const down1 = navigateHistoryDown(state, up3.value);
    expect(down1.value).toBe('test --watch');
    state = down1.state;

    const down2 = navigateHistoryDown(state, down1.value);
    expect(down2.value).toBe('mig');
  });
});

describe('TUI solid block FIGlet banner (two-tone OXE + CLI)', () => {
  it('selects ONLY thick solid block fonts fitting requested bounds and splits OXE vs CLI', () => {
    const shadow = getResponsiveFigletBanner(50, 6);
    expect(shadow.font).toBe('ANSI Shadow');
    expect(shadow.width).toBeLessThanOrEqual(50);
    expect(shadow.height).toBe(6);
    expect(shadow.lines.join('')).toContain('█');
    expect(shadow.splitRows).toHaveLength(6);
    expect(shadow.splitRows[0]!.oxe).toContain('█');
    expect(shadow.splitRows[0]!.cli).toContain('█');

    const regular = getResponsiveFigletBanner(46, 5);
    expect(regular.font).toBe('ANSI Regular');
    expect(regular.width).toBeLessThanOrEqual(46);
    expect(regular.lines.join('')).toContain('█');

    const compact = getResponsiveFigletBanner(40, 4);
    expect(compact.font).toBe('ANSI Compact');
    expect(compact.width).toBeLessThanOrEqual(40);
    expect(compact.lines.join('')).toContain('█');

    const pagga = getResponsiveFigletBanner(28, 4);
    expect(pagga.font).toBe('Pagga');
    expect(pagga.width).toBeLessThanOrEqual(28);
    expect(pagga.lines.join('')).toContain('█');
    expect(pagga.lines.join('')).not.toContain('░');

    const micro = getResponsiveFigletBanner(20, 2);
    expect(micro.font).toBe('Micro Block');
    expect(micro.width).toBeLessThanOrEqual(20);
    expect(micro.lines.join('')).toContain('█');

    const tiny = getResponsiveFigletBanner(10, 1);
    expect(tiny.font).toBe('plain');
    expect(tiny.splitRows[0]).toMatchObject({ oxe: 'OXE', cli: 'CLI' });
  });
});

describe('TUI responsive layout geometry (3 wireframes)', () => {
  it('detects portrait, medium, and landscape layouts accurately', () => {
    expect(detectLayoutMode(58, 38)).toBe('portrait');
    expect(detectLayoutMode(84, 30)).toBe('medium');
    expect(detectLayoutMode(128, 32)).toBe('landscape');
    expect(detectLayoutMode(100, 70)).toBe('portrait');
  });

  it('gives Termux 83-col both ANSI Shadow (47x6) AND untruncated "Framework: Belum terkoneksi" in portrait & medium', () => {
    for (const rows of [28, 56]) {
      const geom = computeLayoutGeometry(83, rows);
      expect(geom.leftWidth + 1 + geom.rightWidth).toBe(83);
      expect(geom.leftWidth).toBeGreaterThanOrEqual(47);
      expect(geom.headerBoxHeight).toBe(6);
      // Inner width = rightWidth - 4; "Framework: Belum terkoneksi" is 27 chars
      expect(geom.rightWidth - 4).toBeGreaterThanOrEqual(27);
      expect(geom.infoBoxHeight).toBe(geom.versionBarHeight + geom.headerBoxHeight);
    }
  });

  it('detects terminal too small / zoomed-in thresholds accurately', () => {
    expect(checkTerminalSize(TUI_MIN_COLUMNS, TUI_MIN_ROWS)).toMatchObject({
      tooSmall: false,
      widthTooSmall: false,
      heightTooSmall: false,
    });
    expect(checkTerminalSize(TUI_MIN_COLUMNS - 1, TUI_MIN_ROWS)).toMatchObject({
      tooSmall: true,
      widthTooSmall: true,
      heightTooSmall: false,
    });
    expect(checkTerminalSize(TUI_MIN_COLUMNS, TUI_MIN_ROWS - 1)).toMatchObject({
      tooSmall: true,
      widthTooSmall: false,
      heightTooSmall: true,
    });
    expect(checkTerminalSize(24, 8)).toMatchObject({
      tooSmall: true,
      widthTooSmall: true,
      heightTooSmall: true,
    });
  });

  it('keeps stacked and landscape widths and heights aligned with zero overflow', () => {
    const portrait = computeLayoutGeometry(60, 36);
    expect(portrait.mode).toBe('portrait');
    expect(portrait.leftWidth + 1 + portrait.rightWidth).toBe(60);
    expect(portrait.infoBoxHeight).toBe(portrait.versionBarHeight + portrait.headerBoxHeight);

    const landscape = computeLayoutGeometry(132, 30);
    expect(landscape.mode).toBe('landscape');
    expect(landscape.leftWidth + 1 + landscape.rightWidth).toBe(132);
    expect(landscape.leftWidth).toBeGreaterThanOrEqual(47);
    expect(landscape.versionBarHeight + landscape.headerBoxHeight + landscape.infoBoxHeight).toBe(
      30 - landscape.footerHeight - landscape.logTopGap,
    );
    expect(
      landscape.logBoxHeight +
        landscape.inputTopGap +
        landscape.inputBoxHeight +
        landscape.logTopGap +
        landscape.footerHeight,
    ).toBe(30);

    // Exhaustive width/height exact row & column sum check across Termux & desktop sizes
    for (const [c, r] of [
      [50, 19],
      [54, 22],
      [68, 25],
      [83, 24],
      [83, 38],
      [100, 20],
      [126, 28],
      [148, 34],
    ] as const) {
      const g = computeLayoutGeometry(c, r);
      expect(g.leftWidth + 1 + g.rightWidth).toBe(c);
      if (g.mode === 'landscape') {
        expect(
          g.logBoxHeight + g.inputTopGap + g.inputBoxHeight + g.logTopGap + g.footerHeight,
        ).toBe(r);
      } else {
        expect(
          g.topRowHeight + g.logTopGap + g.logBoxHeight + g.inputTopGap + g.inputBoxHeight + g.footerHeight,
        ).toBe(r);
      }
    }
  });
});

describe('OpenCode bouncing loader track', () => {
  it('oscillates head position smoothly left -> right -> left', () => {
    const headPositions: number[] = [];
    for (let t = 0; t <= 12; t += 1) {
      const cells = computeBounceTrack(t, 5);
      expect(cells).toHaveLength(5);
      headPositions.push(cells.findIndex((c) => c.char === '■'));
    }
    expect(headPositions).toEqual([0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4]);
  });
});

describe('ANSI-safe decorated log utilities', () => {
  it('preserves Laravel/Artisan SGR color codes, appends reset, and strips unsafe cursor/clear/OSC sequences', () => {
    const laravel =
      '\x1b[2J\x1b]0;HijackTitle\x07  \x1b[44;37m INFO \x1b[0m Server running on \x1b[32mhttp://127.0.0.1:8000';
    const cleaned = sanitizeTerminalLine(laravel);
    expect(hasAnsiSgr(cleaned)).toBe(true);
    expect(cleaned).not.toContain('\x1b[2J');
    expect(cleaned).not.toContain('HijackTitle');
    expect(cleaned).toContain('\x1b[44;37m INFO \x1b[0m');
    expect(cleaned).toContain('\x1b[32mhttp://127.0.0.1:8000');
    expect(cleaned.endsWith('\x1b[0m')).toBe(true);
    expect(stripAnsi(cleaned)).toBe('   INFO  Server running on http://127.0.0.1:8000');
  });

  it('resolves standalone carriage-return progress updates and expands tabs', () => {
    expect(sanitizeTerminalLine('Downloading 10%\rDownloading 65%\rDownloading 100%')).toBe(
      'Downloading 100%',
    );
    expect(sanitizeTerminalLine('a\tb')).toBe('a   b');
  });

  it('truncates ANSI-styled text strictly by visible cell width without breaking escape tokens', () => {
    const styled = '\x1b[1;32mPASSED\x1b[0m tests/auth.spec.ts (42ms)';
    expect(visibleWidth(styled)).toBe(32);
    const sliced = truncateAnsi(styled, 12);
    expect(visibleWidth(sliced)).toBe(12);
    expect(sliced).toContain('\x1b[1;32mPASSED\x1b[0m');
    expect(sliced.endsWith('\x1b[0m…')).toBe(true);
    expect(stripAnsi(sliced)).toBe('PASSED test…');
  });
});

describe('Zero-flicker line-diff stdout helper', () => {
  it('extracts clean frame lines by stripping Ink clearTerminal and eraseLines preambles', () => {
    expect(extractFrameLines('\x1b[?25l')).toBeUndefined();
    expect(extractFrameLines('\x1b[2J\x1b[3J\x1b[Hrow1\nrow2\n')).toEqual(['row1', 'row2']);
    expect(extractFrameLines('\x1b[2K\x1b[1A\x1b[2K\x1b[Ga\nb\n')).toEqual(['a', 'b']);
  });

  it('emits ZERO bytes when frames are identical and ONLY 1 row when only the loader changes', () => {
    const prev = ['header', 'info', 'log', 'input', '[■····] npm'];
    const same = computeLineDiffPatch(prev, [...prev]);
    expect(same.changedCount).toBe(0);
    expect(same.patch).toBe('');

    const next = ['header', 'info', 'log', 'input', '[▓■···] npm'];
    const diff = computeLineDiffPatch(prev, next);
    expect(diff.changedCount).toBe(1);
    expect(diff.patch.startsWith('\x1b[?2026h')).toBe(true);
    expect(diff.patch.endsWith('\x1b[?2026l')).toBe(true);
    expect(diff.patch).toContain('\x1b[5;1H[▓■···] npm');
    expect(diff.patch).not.toContain('header');
    expect(diff.patch).not.toContain('info');
    expect(diff.patch).not.toContain('\x1b[2J');
  });

  it('toggles DECAWM auto-wrap off/on and hard-clamps overflowing ANSI rows to target.columns', () => {
    const writes: string[] = [];
    const target = Object.assign(new EventEmitter(), {
      columns: 12,
      rows: 3,
      isTTY: true,
      write: (chunk: string) => {
        writes.push(chunk);
        return true;
      },
    }) as unknown as NodeJS.WriteStream;

    const proxy = createLineDiffStdout(target);
    proxy.enter();
    expect(writes[0]).toContain('\x1b[?7l');
    writes.length = 0;

    proxy.write('\x1b[32mABCDEFGHIJKLMNOPQRST\x1b[0m\nrow2\nrow3\nrow4_dropped\n');
    expect(writes).toHaveLength(1);
    const out = writes[0]!;
    // Row 4 dropped because rows === 3
    expect(out).not.toContain('row4_dropped');
    // Row 1 hard-clamped to 12 visible columns (`ABCDEFGHIJKL`), zero overflow!
    expect(out).toContain('ABCDEFGHIJKL');
    expect(out).not.toContain('ABCDEFGHIJKLM');

    writes.length = 0;
    proxy.exit();
    expect(writes[0]).toContain('\x1b[?7h');
  });
});

describe('Collapsible {} log block flattening', () => {
  const sampleBlocks: LogBlock[] = [
    {
      id: 1,
      timestamp: '10:00:00',
      kind: 'runtime',
      cmd: 'build --release',
      nativeCommand: 'cargo build --release',
      source: 'builtin:rust',
      cwd: '/tmp/app',
      status: 'completed',
      exitCode: 0,
      durationMs: 1420,
      output: [
        { stream: 'stdout', text: '\x1b[32mCompiling\x1b[0m demo v0.1.0' },
        { stream: 'stdout', text: 'Finished "release" target' },
      ],
    },
    {
      id: 2,
      timestamp: '10:00:05',
      kind: 'runtime',
      cmd: 'install',
      nativeCommand: 'npm install',
      status: 'running',
      output: [{ stream: 'stdout', text: 'added 42 packages' }],
    },
  ];

  it('renders single-line `{}` summary when collapsed, preserves ANSI output when expanded, and marks [LOCK]', () => {
    const collapsed = flattenLogBlocks([sampleBlocks[0]!], {
      selectedIndex: 0,
      expandedIds: new Set(),
      lockedIds: new Set([1]),
      isLogFocused: true,
      maxLineWidth: 96,
    });
    expect(collapsed.rows).toHaveLength(1);
    expect(collapsed.rows[0]!.text).toContain('▶ ▸ { "cmd": "build --release"');
    expect(collapsed.rows[0]!.text).toContain('[LOCK]');

    const expanded = flattenLogBlocks([sampleBlocks[0]!], {
      selectedIndex: 0,
      expandedIds: new Set([1]),
      lockedIds: new Set([1]),
      isLogFocused: true,
      maxLineWidth: 96,
    });
    const joined = expanded.rows.map((r) => r.text).join('\n');
    expect(joined).toContain('▶ ▾ { [LOCK]');
    expect(joined).toContain('"native": "cargo build --release"');
    expect(joined).toContain('"output": [');
    // ANSI SGR color code preserved raw (NOT escaped as \u001b!) and quotes NOT escaped as \"!
    expect(joined).toContain('\x1b[32mCompiling\x1b[0m demo v0.1.0');
    expect(joined).not.toContain('\\u001b');
    expect(joined).toContain('Finished "release" target');
    expect(joined).toContain('  }');
  });

  it('renders live streaming preview rows while a block is running', () => {
    const live = flattenLogBlocks([sampleBlocks[1]!], {
      selectedIndex: 0,
      expandedIds: new Set(),
      isLogFocused: false,
      maxLineWidth: 80,
    });
    const joined = live.rows.map((r) => r.text).join('\n');
    expect(joined).toContain('"status": "running"');
    expect(joined).toContain('added 42 packages');
  });
});

describe('TUI format utilities', () => {
  it('splits streaming chunks on \\r\\n and \\n while keeping standalone \\r for progress overwrite', () => {
    const acc = new StreamLineAccumulator();
    expect(acc.push('hel')).toEqual([]);
    expect(acc.push('lo\r\nwor')).toEqual(['hello']);
    expect(acc.push('ld\n10%\r100%\nlast')).toEqual(['world', '10%\r100%']);
    expect(acc.flush()).toEqual(['last']);
    expect(acc.flush()).toEqual([]);
  });

  it('formats durations, truncates by visible cell width, fits whole shortcut chips, and shortens long paths', () => {
    expect(formatDuration(45)).toBe('45ms');
    expect(formatDuration(1500)).toBe('1.50s');
    expect(formatDuration(12400)).toBe('12.4s');
    expect(formatDuration(75000)).toBe('1m 15s');
    expect(truncateText('abcdef', 4)).toBe('abc…');
    // Double-width emoji occupies 2 terminal cells (never overflows borders!)
    expect(visibleWidth(truncateText('🚀🔥⚡hello', 5))).toBeLessThanOrEqual(5);
    expect(shortenPath('/very/deeply/nested/workspace/my-project', 24).length).toBeLessThanOrEqual(
      24,
    );
    // Whole-chip shortcut fitting NEVER leaves dangling `Ctrl+`!
    const chips = ['Ctrl+K log', 'Ctrl+L lock', 'Ctrl+V 1L'];
    for (let w = 0; w <= 45; w += 1) {
      const fitted = fitHintChips(chips, w);
      expect(visibleWidth(fitted)).toBeLessThanOrEqual(w);
      expect(fitted).not.toMatch(/Ctrl\+(?!\w)/);
    }
    expect(fitHintChips(chips, 24)).toBe('Ctrl+K log · Ctrl+L lock');
    expect(fitHintChips(chips, 12)).toBe('Ctrl+K log');
    expect(fitHintChips(chips, 8)).toBe('');
  });
});

describe('Slash command & OpenCode popup catalog utilities', () => {
  const catalog = buildSlashCommandCatalog({
    activeRuntimeId: 'node',
    availableCommands: [
      { command: 'migrate', source: 'project', description: 'Run DB migration' },
      { command: 'build', source: 'builtin', description: 'Build application' },
      { command: 'add', source: 'builtin', description: 'Install package' },
    ],
  });

  it('builds categorized catalog and ranks exact/prefix/substring/fuzzy matches accurately', () => {
    expect(catalog.some((i) => i.label === '/help' && i.action.type === 'open-popup')).toBe(true);
    expect(catalog.some((i) => i.label === 'migrate' && i.category === 'project')).toBe(true);
    expect(catalog.find((i) => i.label === 'add')?.action).toEqual({
      type: 'fill-input',
      value: 'add ',
    });

    const helpHits = filterSlashItems(catalog, '/he');
    expect(helpHits[0]?.label).toBe('/help');

    const projHits = filterSlashItems(catalog, '/mig');
    expect(projHits[0]?.label).toBe('migrate');

    const fuzzyHits = filterSlashItems(catalog, '/bld');
    expect(fuzzyHits.some((i) => i.label === 'build')).toBe(true);

    expect(resolveDirectSlashInput('/help', catalog)).toEqual({
      type: 'open-popup',
      popup: 'help',
    });
    expect(resolveDirectSlashInput('/native node -v', catalog)).toEqual({
      type: 'execute',
      command: 'native node -v',
    });
    expect(resolveDirectSlashInput('/build --prod', catalog)).toEqual({
      type: 'execute',
      command: 'build --prod',
    });
    expect(resolveDirectSlashInput('/git', catalog)).toEqual({
      type: 'open-popup',
      popup: 'git',
    });
    expect(resolveDirectSlashInput('/git status -sb', catalog)).toEqual({
      type: 'execute',
      command: 'git status -sb',
    });
    expect(resolveDirectSlashInput('/commit "feat: x"', catalog)).toEqual({
      type: 'execute',
      command: 'commit "feat: x"',
    });
    expect(resolveDirectSlashInput('/nonexistent', catalog)).toBeUndefined();
  });

  it('flattens category headers, tracks viewport scroll window, and computes scrollbar thumb', () => {
    const { rows, itemRowIndices } = flattenPopupRows(catalog, {
      activeRuntimeId: 'node',
      showGroups: true,
    });
    expect(rows.some((r) => r.kind === 'group' && r.title === 'SLASH COMMANDS')).toBe(true);
    expect(rows.some((r) => r.kind === 'group' && r.title === 'PROJECT (oxe.config.json)')).toBe(
      true,
    );
    expect(itemRowIndices).toHaveLength(catalog.length);

    const topStart = computePopupViewportStart({
      rows,
      itemRowIndices,
      selectedIndex: 0,
      visibleCapacity: 6,
    });
    expect(topStart).toBe(0);

    const endStart = computePopupViewportStart({
      rows,
      itemRowIndices,
      selectedIndex: catalog.length - 1,
      visibleCapacity: 6,
    });
    expect(endStart).toBe(rows.length - 6);

    const sbTop = computePopupScrollbar(rows.length, 6, 0);
    expect(sbTop.active).toBe(true);
    expect(sbTop.thumbStart).toBe(0);
    const sbBottom = computePopupScrollbar(rows.length, 6, rows.length - 6);
    expect(sbBottom.thumbEnd).toBe(5);
  });
});

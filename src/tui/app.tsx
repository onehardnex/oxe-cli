import { Box, Text, useApp, useInput, useStdout } from 'ink';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmationPrompt } from './components/ConfirmationPrompt.js';
import { FrameworkDetectorBar } from './components/FrameworkDetectorBar.js';
import { OpenCodeLoader } from './components/OpenCodeLoader.js';
import { PopupModal, type PopupTabOption } from './components/PopupModal.js';
import { TerminalTooSmall } from './components/TerminalTooSmall.js';
import { TerminalTabBar } from './components/TerminalTabBar.js';
import { TerminalPanel } from './panels/TerminalPanel.js';
import { useTerminalTabs } from './hooks/useTerminalTabs.js';
import { useCommandHistory } from './hooks/useCommandHistory.js';
import { useProcessRunner } from './hooks/useProcessRunner.js';
import { CommandInput } from './panels/CommandInput.js';
import { Header } from './panels/Header.js';
import { InfoPanel } from './panels/InfoPanel.js';
import {
  LogPanel,
  computeLogViewportStart,
  getLogInnerWidth,
  getLogVisibleCapacity,
} from './panels/LogPanel.js';
import { VersionDirBar } from './panels/VersionDirBar.js';
import { oxeTheme } from './theme.js';
import type {
  LogBlock,
  TuiFocusPane,
  TuiLaunchContext,
  TuiPopupKind,
  TuiScrollMode,
} from './types.js';
import {
  buildCompletionCatalog,
  computeCommandCompletion,
} from './utils/completion.js';
import { fitHintChips } from './utils/format.js';
import {
  checkTerminalSize,
  computeLayoutGeometry,
  type TuiLayoutMode,
} from './utils/layout.js';
import { flattenLogBlocks } from './utils/log-blocks.js';
import {
  BUILTIN_GIT_SLASH_ITEMS,
  TUI_SHORTCUT_ITEMS,
  buildSlashCommandCatalog,
  filterSlashItems,
  flattenPopupRows,
  resolveDirectSlashInput,
  type SlashCommandAction,
  type SlashCommandItem,
} from './utils/slash-commands.js';

export interface OxeAppProps {
  context: TuiLaunchContext;
  /** Optional exit hook (primarily for embedding / testing). */
  onExit?: () => void;
  /** Override terminal dimensions for deterministic testing. */
  dimensions?: { columns: number; rows: number };
  /** Force a specific wireframe layout (`portrait` | `medium` | `landscape`). */
  layoutMode?: TuiLayoutMode;
}

/**
 * Main OXE CLI Interactive TUI Application implementing all 3 responsive wireframes:
 * - **Portrait / Medium (stacked)**:
 *     Top: [version & directory / borderless solid FIGlet OXE CLI] | [Information]
 *     Middle: [Log { }]
 *     Input: [input cmd]
 *     Footer: [Loading (blank when idle)]   [Framework OXE detector]
 * - **Landscape (wide desktop 2-column split)**:
 *     Left: [version & directory / borderless solid FIGlet OXE CLI / Information]
 *     Right: [Log { } / input cmd]
 *     Footer: [Framework OXE detector]   (shortcuts)   [Loading (blank when idle)]
 *
 * Log navigation & control:
 * - Auto-collapses previous unlocked logs (including errors!) whenever a new log arrives.
 * - `Ctrl+K` toggles focus between `input cmd` and collapsible `Log { }`.
 * - `Ctrl+L` locks/unlocks the selected `{}` log block so it stays open across new logs.
 * - `Ctrl+V` toggles **1-line scroll mode** (`↑`/`↓` moves viewport strictly 1 row up/down).
 * - Inside `Log { }`: `Enter`/`Space` expand/collapse `{}`, `e`/`c` expand/collapse all
 *   (keeping locked logs open), `g`/`G` top/bottom in 1-line mode, `Esc`/`Ctrl+K` return to cmd.
 */
export function OxeApp({ context, onExit, dimensions, layoutMode }: OxeAppProps) {
  const { exit } = useApp();
  const { stdout } = useStdout();

  const [size, setSize] = useState(() => ({
    columns: dimensions?.columns ?? stdout.columns ?? 116,
    rows: dimensions?.rows ?? stdout.rows ?? 28,
  }));

  useEffect(() => {
    if (dimensions) {
      setSize(dimensions);
      return undefined;
    }
    const syncSize = (): void => {
      const nextCols = stdout.columns ?? 116;
      const nextRows = stdout.rows ?? 28;
      setSize((prev) =>
        prev.columns === nextCols && prev.rows === nextRows
          ? prev
          : { columns: nextCols, rows: nextRows },
      );
    };
    stdout.on?.('resize', syncSize);
    // Re-check once after alternate-screen entry in case Termux updates PTY geometry asynchronously
    const settleTimer = setTimeout(syncSize, 60);
    settleTimer.unref?.();
    return () => {
      clearTimeout(settleTimer);
      stdout.off?.('resize', syncSize);
    };
  }, [dimensions, stdout]);

  const handleExit = useCallback(() => {
    onExit?.();
    exit();
  }, [exit, onExit]);

  const [focus, setFocus] = useState<TuiFocusPane>('input');
  const focusRef = useRef<TuiFocusPane>('input');
  const setFocusSync = useCallback((next: TuiFocusPane) => {
    focusRef.current = next;
    setFocus(next);
  }, []);

  const [scrollMode, setScrollMode] = useState<TuiScrollMode>('block');
  const scrollModeRef = useRef<TuiScrollMode>('block');
  const setScrollModeSync = useCallback((next: TuiScrollMode) => {
    scrollModeRef.current = next;
    setScrollMode(next);
  }, []);

  const [lineScrollTop, setLineScrollTop] = useState(0);
  const lineScrollTopRef = useRef(0);
  const setLineScrollTopSync = useCallback((updater: number | ((prev: number) => number)) => {
    const next =
      typeof updater === 'function' ? updater(lineScrollTopRef.current) : updater;
    lineScrollTopRef.current = next;
    setLineScrollTop(next);
  }, []);

  const [selectedLogIndex, setSelectedLogIndex] = useState(0);
  const selectedLogIndexRef = useRef(0);
  const setSelectedLogIndexSync = useCallback((updater: number | ((prev: number) => number)) => {
    const next =
      typeof updater === 'function' ? updater(selectedLogIndexRef.current) : updater;
    selectedLogIndexRef.current = next;
    setSelectedLogIndex(next);
  }, []);

  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set());
  const [lockedIds, setLockedIds] = useState<Set<number>>(() => new Set());
  const lockedIdsRef = useRef<Set<number>>(new Set());
  const [manualScrollOffset, setManualScrollOffset] = useState(0);

  const blocksRef = useRef<readonly LogBlock[]>([]);
  const terminal = useTerminalTabs({
    cwd: context.cwd,
    columns: size.columns,
    rows: size.rows,
    onShellExit: (tabId, code) => {
      flashStatus(`Terminal ${tabId} selesai (exit ${code ?? 'signal'})`, 2200);
    },
  });

  const runner = useProcessRunner(context, {
    onRequestExit: handleExit,
    onBlockCreated: (blockId, autoExpand) => {
      setSelectedLogIndexSync(blocksRef.current.length);
      setManualScrollOffset(0);
      // Auto-collapse ALL previous unlocked logs (including failed/error/internal)
      // the moment a new log arrives; keep locked (`Ctrl+L`) blocks open!
      setExpandedIds(() => {
        const next = new Set<number>(lockedIdsRef.current);
        if (autoExpand) {
          next.add(blockId);
        }
        return next;
      });
    },
    onBlockFinished: (blockId, autoExpand) => {
      if (autoExpand) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.add(blockId);
          return next;
        });
      }
    },
    onLogsCleared: () => {
      setSelectedLogIndexSync(0);
      setExpandedIds(new Set());
      lockedIdsRef.current = new Set();
      setLockedIds(new Set());
      setManualScrollOffset(0);
      setLineScrollTopSync(0);
    },
  });

  blocksRef.current = runner.blocks;
  const hasActiveProcessRef = useRef(false);
  hasActiveProcessRef.current = runner.activeProcess !== undefined;

  const clampedSelectedIndex = Math.max(
    0,
    Math.min(selectedLogIndex, Math.max(0, runner.blocks.length - 1)),
  );
  selectedLogIndexRef.current = clampedSelectedIndex;

  const history = useCommandHistory(200);
  const [inputValue, setInputValue] = useState('');
  const inputValueRef = useRef('');
  const [cursor, setCursor] = useState(0);
  const cursorRef = useRef(0);
  const setInputSync = useCallback((nextVal: string, nextCursor = nextVal.length) => {
    const clamped = Math.max(0, Math.min(nextCursor, nextVal.length));
    inputValueRef.current = nextVal;
    cursorRef.current = clamped;
    setInputValue(nextVal);
    setCursor(clamped);
  }, []);
  const setCursorSync = useCallback((updater: number | ((prev: number) => number)) => {
    const raw = typeof updater === 'function' ? updater(cursorRef.current) : updater;
    const clamped = Math.max(0, Math.min(raw, inputValueRef.current.length));
    cursorRef.current = clamped;
    setCursor(clamped);
  }, []);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | undefined>(undefined);

  // ─── Reusable OpenCode-style Popup System state (centered `/help` modal + live `/` palette) ───
  const [activeModal, setActiveModal] = useState<TuiPopupKind | undefined>(undefined);
  const activeModalRef = useRef<TuiPopupKind | undefined>(undefined);
  const setActiveModalSync = useCallback((next: TuiPopupKind | undefined) => {
    activeModalRef.current = next;
    setActiveModal(next);
  }, []);

  const [modalQuery, setModalQuery] = useState('');
  const modalQueryRef = useRef('');
  const setModalQuerySync = useCallback((next: string) => {
    modalQueryRef.current = next;
    setModalQuery(next);
  }, []);

  const [modalSelectedIndex, setModalSelectedIndex] = useState(0);
  const modalSelectedRef = useRef(0);
  const setModalSelectedSync = useCallback((updater: number | ((prev: number) => number)) => {
    const next =
      typeof updater === 'function' ? updater(modalSelectedRef.current) : updater;
    modalSelectedRef.current = next;
    setModalSelectedIndex(next);
  }, []);

  const [slashDismissed, setSlashDismissed] = useState(false);
  const slashDismissedRef = useRef(false);
  const setSlashDismissedSync = useCallback((next: boolean) => {
    slashDismissedRef.current = next;
    setSlashDismissed(next);
  }, []);

  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const slashSelectedRef = useRef(0);
  const setSlashSelectedSync = useCallback((updater: number | ((prev: number) => number)) => {
    const next =
      typeof updater === 'function' ? updater(slashSelectedRef.current) : updater;
    slashSelectedRef.current = next;
    setSlashSelectedIndex(next);
  }, []);

  const openModal = useCallback(
    (kind: TuiPopupKind) => {
      setShowSuggestions(false);
      setSlashDismissedSync(false);
      setFocusSync('input');
      setScrollModeSync('block');
      setModalQuerySync('');
      setModalSelectedSync(0);
      setActiveModalSync(kind);
    },
    [
      setActiveModalSync,
      setFocusSync,
      setModalQuerySync,
      setModalSelectedSync,
      setScrollModeSync,
      setSlashDismissedSync,
    ],
  );

  const closeModal = useCallback(() => {
    setActiveModalSync(undefined);
    setModalQuerySync('');
    setModalSelectedSync(0);
  }, [setActiveModalSync, setModalQuerySync, setModalSelectedSync]);

  const lastCtrlCRef = useRef<number>(0);
  const statusTimerRef = useRef<NodeJS.Timeout | undefined>(undefined);

  const flashStatus = useCallback((msg: string, durationMs = 2200) => {
    setStatusMessage(msg);
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = setTimeout(() => {
      setStatusMessage(undefined);
    }, durationMs);
    statusTimerRef.current.unref?.();
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const activeAdapter = runner.activeRuntimeId
    ? context.registry.get(runner.activeRuntimeId)
    : undefined;

  const packageManager =
    runner.config &&
    (!context.runtimeOverride ||
      context.registry.resolveCanonicalId(context.runtimeOverride) ===
        context.registry.resolveCanonicalId(runner.config.runtime.adapter))
      ? runner.config.runtime.packageManager
      : undefined;

  const executable = activeAdapter
    ? activeAdapter.getExecutable({
        packageManager,
        executable: runner.config?.runtime.executable,
      })
    : undefined;

  const availableCommands = useMemo(() => {
    if (!activeAdapter) {
      return [];
    }
    return context.translator.listAvailableCommands(activeAdapter.id, runner.config, {
      packageManager,
    });
  }, [activeAdapter, context.translator, packageManager, runner.config]);

  const completionCatalog = useMemo(
    () => buildCompletionCatalog(availableCommands, { includeGit: true }),
    [availableCommands],
  );

  const completion = useMemo(
    () => computeCommandCompletion(inputValue, completionCatalog),
    [completionCatalog, inputValue],
  );

  // Full slash & runtime command catalog driving BOTH live `/` palette and `/help` modal
  const slashCatalog = useMemo(
    () =>
      buildSlashCommandCatalog({
        availableCommands,
        activeRuntimeId: runner.activeRuntimeId,
        includeShortcuts: false,
      }),
    [availableCommands, runner.activeRuntimeId],
  );

  const helpAllCatalog = useMemo(
    () => [...slashCatalog, ...TUI_SHORTCUT_ITEMS],
    [slashCatalog],
  );

  const isSlashPopupOpen =
    activeModal === undefined &&
    focus === 'input' &&
    runner.activeProcess === undefined &&
    runner.pendingConfirmation === undefined &&
    inputValue.startsWith('/') &&
    !slashDismissed;

  const filteredSlashItems = useMemo(
    () => (isSlashPopupOpen ? filterSlashItems(slashCatalog, inputValue) : []),
    [inputValue, isSlashPopupOpen, slashCatalog],
  );

  const activeModalSourceItems = useMemo((): readonly SlashCommandItem[] => {
    if (activeModal === 'shortcuts') {
      return TUI_SHORTCUT_ITEMS;
    }
    if (activeModal === 'git') {
      return BUILTIN_GIT_SLASH_ITEMS;
    }
    if (activeModal === 'commands') {
      return slashCatalog;
    }
    if (activeModal === 'help') {
      return helpAllCatalog;
    }
    return [];
  }, [activeModal, helpAllCatalog, slashCatalog]);

  const filteredModalItems = useMemo(
    () => (activeModal ? filterSlashItems(activeModalSourceItems, modalQuery) : []),
    [activeModal, activeModalSourceItems, modalQuery],
  );

  const slashPopupMetaRef = useRef<{
    isOpen: boolean;
    items: readonly SlashCommandItem[];
    catalog: readonly SlashCommandItem[];
  }>({ isOpen: false, items: [], catalog: slashCatalog });
  slashPopupMetaRef.current = {
    isOpen: isSlashPopupOpen,
    items: filteredSlashItems,
    catalog: slashCatalog,
  };

  const modalItemsRef = useRef<readonly SlashCommandItem[]>([]);
  modalItemsRef.current = filteredModalItems;

  const hasVisibleSuggestions =
    !isSlashPopupOpen && !activeModal && showSuggestions && completion.matches.length > 1;
  const sizeCheck = useMemo(
    () => checkTerminalSize(size.columns, size.rows),
    [size.columns, size.rows],
  );
  const isTooSmallRef = useRef(sizeCheck.tooSmall);
  isTooSmallRef.current = sizeCheck.tooSmall;

  const geom = useMemo(
    () =>
      computeLayoutGeometry(size.columns, size.rows, {
        forceMode: layoutMode,
        hasSuggestions: hasVisibleSuggestions,
        hasConfirmation: Boolean(runner.pendingConfirmation),
      }),
    [hasVisibleSuggestions, layoutMode, runner.pendingConfirmation, size.columns, size.rows],
  );

  useEffect(() => {
    terminal.resizeAll(size.columns, size.rows);
  }, [size.columns, size.rows, terminal.resizeAll]);

  const logWidth = geom.mode === 'landscape' ? geom.rightWidth : geom.columns;
  const logInnerWidth = getLogInnerWidth(logWidth);
  const logVisibleCapacity = getLogVisibleCapacity(geom.logBoxHeight);

  const flattened = useMemo(
    () =>
      flattenLogBlocks(runner.blocks, {
        selectedIndex: clampedSelectedIndex,
        expandedIds,
        lockedIds,
        isLogFocused: focus === 'log',
        maxLineWidth: logInnerWidth,
      }),
    [clampedSelectedIndex, expandedIds, focus, lockedIds, logInnerWidth, runner.blocks],
  );

  const maxLineStart = Math.max(0, flattened.rows.length - logVisibleCapacity);
  const currentViewportStart = computeLogViewportStart({
    totalRows: flattened.rows.length,
    visibleCapacity: logVisibleCapacity,
    isFocused: focus === 'log',
    scrollMode,
    lineScrollTop,
    selectedStartRow: flattened.selectedStartRow,
    selectedEndRow: flattened.selectedEndRow,
    manualScrollOffset,
  });

  // Live refs so rapid `Ctrl+V` -> `↑`/`↓` keypresses compute exact bounds with zero stale closures
  const viewportMetaRef = useRef({ maxLineStart, currentViewportStart });
  viewportMetaRef.current = { maxLineStart, currentViewportStart };

  const toggleBlockExpanded = useCallback((blockId: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(blockId)) {
        next.delete(blockId);
      } else {
        next.add(blockId);
      }
      return next;
    });
  }, []);

  const toggleBlockLocked = useCallback(
    (blockId: number) => {
      const nextLocked = new Set(lockedIdsRef.current);
      if (nextLocked.has(blockId)) {
        nextLocked.delete(blockId);
        lockedIdsRef.current = nextLocked;
        setLockedIds(nextLocked);
        flashStatus(`Kunci log #${blockId} dilepas`, 1800);
      } else {
        nextLocked.add(blockId);
        lockedIdsRef.current = nextLocked;
        setLockedIds(nextLocked);
        // Locking also opens the log block immediately so it stays visibly pinned open
        setExpandedIds((prev) => {
          if (prev.has(blockId)) {
            return prev;
          }
          const next = new Set(prev);
          next.add(blockId);
          return next;
        });
        flashStatus(`Log #${blockId} dikunci [LOCK] (tetap terbuka)`, 2000);
      }
    },
    [flashStatus],
  );

  const runSlashAction = useCallback(
    (action: SlashCommandAction) => {
      setShowSuggestions(false);
      setSlashDismissedSync(false);
      setSlashSelectedSync(0);
      setManualScrollOffset(0);

      switch (action.type) {
        case 'open-popup':
          setInputSync('', 0);
          openModal(action.popup);
          return;
        case 'execute':
          closeModal();
          setInputSync('', 0);
          history.push(action.command);
          void runner.executeInput(action.command);
          return;
        case 'fill-input':
          closeModal();
          setFocusSync('input');
          setInputSync(action.value, action.value.length);
          flashStatus(`Isi argumen lalu Enter (${action.value.trim()})`, 1800);
          return;
        case 'exit':
          closeModal();
          runner.cancelActiveProcess();
          handleExit();
          return;
        case 'info':
          closeModal();
          return;
      }
    },
    [
      closeModal,
      flashStatus,
      handleExit,
      history,
      openModal,
      runner,
      setFocusSync,
      setInputSync,
      setSlashDismissedSync,
      setSlashSelectedSync,
    ],
  );

  const MODAL_TAB_ORDER: readonly TuiPopupKind[] = ['help', 'commands', 'shortcuts', 'git'];

  useInput((input, key) => {
    // Global exit: Ctrl+D
    if (key.ctrl && input === 'd') {
      if (focusRef.current === 'terminal') {
        terminal.writeToActive('\u0004');
        return;
      }
      runner.cancelActiveProcess();
      handleExit();
      return;
    }

    // When viewport is too small / zoomed in: single Ctrl+C also exits cleanly,
    // and all other keys are ignored so nothing executes blindly off-screen.
    if (isTooSmallRef.current) {
      if (key.ctrl && input === 'c') {
        runner.cancelActiveProcess();
        handleExit();
      }
      return;
    }

    // Integrated Terminal global shortcuts (Ctrl+Shift+<key>)
    if (key.ctrl && key.shift) {
      if (input === '+' || input === '=') {
        const created = terminal.addTab();
        flashStatus(created ? `Terminal ${terminal.tabs.length + 1} dibuat` : 'Maksimal 9 terminal tab', 1800);
        terminal.setViewMode('terminal');
        setFocusSync('terminal');
        return;
      }
      if (/^[1-9]$/.test(input)) {
        terminal.switchTab(Number(input));
        terminal.setViewMode('terminal');
        setFocusSync('terminal');
        return;
      }
      if (input.toLowerCase() === 't') {
        const nextMode = terminal.viewMode === 'log' ? 'terminal' : 'log';
        terminal.toggleView();
        if (nextMode === 'terminal') {
          setFocusSync('terminal');
        } else {
          setFocusSync('input');
        }
        return;
      }
      if (input.toLowerCase() === 'w') {
        terminal.closeTab(terminal.activeTabId);
        return;
      }
      if (key.leftArrow || input === '<') {
        terminal.cycleTab(-1);
        return;
      }
      if (key.rightArrow || input === '>') {
        terminal.cycleTab(1);
        return;
      }
    }

    // Global close popup: Ctrl+X (OpenCode-style modal & slash palette close)
    if (key.ctrl && input === 'x') {
      if (activeModalRef.current !== undefined) {
        closeModal();
        flashStatus('Popup ditutup (Ctrl+X)', 1300);
        return;
      }
      if (slashPopupMetaRef.current.isOpen) {
        if (inputValueRef.current.trim() === '/') {
          setInputSync('', 0);
          setSlashDismissedSync(false);
        } else {
          setSlashDismissedSync(true);
        }
        setSlashSelectedSync(0);
        flashStatus('Popup slash ditutup (Ctrl+X)', 1300);
        return;
      }
      return;
    }

    // ─── CENTERED POPUP MODAL MODE (`/help`, `/commands`, `/shortcuts`) ───
    if (activeModalRef.current !== undefined) {
      if (key.escape || (key.ctrl && input === 'c')) {
        closeModal();
        flashStatus('Popup ditutup', 1200);
        return;
      }

      const items = modalItemsRef.current;
      const maxIdx = Math.max(0, items.length - 1);

      if (key.upArrow) {
        setModalSelectedSync((prev) => Math.max(0, prev - 1));
        return;
      }
      if (key.downArrow) {
        setModalSelectedSync((prev) => Math.min(maxIdx, prev + 1));
        return;
      }
      if (key.pageUp) {
        setModalSelectedSync((prev) => Math.max(0, prev - 6));
        return;
      }
      if (key.pageDown) {
        setModalSelectedSync((prev) => Math.min(maxIdx, prev + 6));
        return;
      }
      if (key.leftArrow || key.rightArrow) {
        const curIdx = MODAL_TAB_ORDER.indexOf(activeModalRef.current);
        const delta = key.rightArrow ? 1 : -1;
        const nextKind =
          MODAL_TAB_ORDER[(curIdx + delta + MODAL_TAB_ORDER.length) % MODAL_TAB_ORDER.length]!;
        setActiveModalSync(nextKind);
        setModalSelectedSync(0);
        return;
      }
      if (key.return) {
        const chosen = items[Math.max(0, Math.min(modalSelectedRef.current, maxIdx))];
        if (chosen) {
          runSlashAction(chosen.action);
        } else {
          closeModal();
        }
        return;
      }
      if (key.tab) {
        const chosen = items[Math.max(0, Math.min(modalSelectedRef.current, maxIdx))];
        if (chosen?.fillValue) {
          closeModal();
          setFocusSync('input');
          setSlashDismissedSync(chosen.fillValue.startsWith('/'));
          setInputSync(chosen.fillValue, chosen.fillValue.length);
        }
        return;
      }
      if (key.ctrl && input === 'u') {
        setModalQuerySync('');
        setModalSelectedSync(0);
        return;
      }
      if (key.backspace || key.delete) {
        const q = modalQueryRef.current;
        if (q.length > 0) {
          setModalQuerySync(q.slice(0, -1));
          setModalSelectedSync(0);
        }
        return;
      }
      if (!key.ctrl && !key.meta && input.length > 0) {
        const cleaned = input.replace(/[\r\n\0]/g, '');
        if (cleaned.length > 0) {
          setModalQuerySync(modalQueryRef.current + cleaned);
          setModalSelectedSync(0);
        }
      }
      return;
    }

    // Global focus switch: Ctrl+K (toggle between `input cmd` and `Log { }`)
    if (key.ctrl && input === 'k') {
      const next: TuiFocusPane = focusRef.current === 'input' ? 'log' : 'input';
      setFocusSync(next);
      if (next === 'input') {
        terminal.setViewMode('log');
      }
      if (next === 'log') {
        setShowSuggestions(false);
        setSelectedLogIndexSync((idx) =>
          Math.max(0, Math.min(idx, Math.max(0, blocksRef.current.length - 1))),
        );
        flashStatus(
          scrollModeRef.current === 'line'
            ? 'Mode Scroll 1-Baris: ↑↓ geser · Ctrl+V per-log · Esc balik'
            : 'Mode Log: ↑↓ pilih · Enter buka · Ctrl+L lock · Ctrl+V 1-baris',
          2800,
        );
      } else {
        setScrollModeSync('block');
        setManualScrollOffset(0);
        flashStatus('Mode Command aktif', 1400);
      }
      return;
    }

    // Global lock log: Ctrl+L (pins selected/latest `{}` block so it stays open across new logs)
    if (key.ctrl && input === 'l') {
      const currentBlocks = blocksRef.current;
      if (currentBlocks.length === 0) {
        return;
      }
      const safeIdx = Math.max(
        0,
        Math.min(selectedLogIndexRef.current, currentBlocks.length - 1),
      );
      const target = currentBlocks[safeIdx];
      if (target) {
        toggleBlockLocked(target.id);
      }
      return;
    }

    // Global 1-line scroll toggle: Ctrl+V (switches between per-log and strictly 1-line scrolling)
    if (key.ctrl && input === 'v') {
      const { currentViewportStart: curStart } = viewportMetaRef.current;
      if (focusRef.current !== 'log') {
        setShowSuggestions(false);
        setFocusSync('log');
        setScrollModeSync('line');
        setLineScrollTopSync(curStart);
        setManualScrollOffset(0);
        flashStatus('Scroll 1-Baris AKTIF (↑↓ geser 1 baris · Ctrl+V normal)', 2600);
        return;
      }

      if (scrollModeRef.current === 'block') {
        setScrollModeSync('line');
        setLineScrollTopSync(curStart);
        setManualScrollOffset(0);
        flashStatus('Scroll 1-Baris AKTIF (↑↓ geser 1 baris · Ctrl+V normal)', 2600);
      } else {
        setScrollModeSync('block');
        setManualScrollOffset(0);
        flashStatus('Mode pilih per-log aktif (↑↓ pilih {})', 1800);
      }
      return;
    }

    // Global interrupt / cancel active process: Ctrl+C
    if (key.ctrl && input === 'c') {
      if (focusRef.current === 'terminal') {
        terminal.writeToActive('\u0003');
        return;
      }
      const cancelled = runner.cancelActiveProcess();
      if (cancelled) {
        flashStatus('Proses dibatalkan (Ctrl+C)');
        return;
      }
      if (focusRef.current === 'log') {
        setFocusSync('input');
        setScrollModeSync('block');
        setManualScrollOffset(0);
        flashStatus('Kembali ke command');
        return;
      }
      if (inputValueRef.current.length > 0) {
        setInputSync('', 0);
        setShowSuggestions(false);
        history.resetCursor();
        flashStatus('Input dibersihkan');
        return;
      }
      const now = Date.now();
      if (now - lastCtrlCRef.current < 2000) {
        handleExit();
        return;
      }
      lastCtrlCRef.current = now;
      flashStatus('Tekan Ctrl+C lagi atau Ctrl+D untuk keluar', 2000);
      return;
    }

  // Output half-page scrolling anytime: PageUp / PageDown (skipped while `/` palette owns arrows)
    if (key.pageUp && !slashPopupMetaRef.current.isOpen) {
      const step = Math.max(3, Math.floor(logVisibleCapacity / 2));
      if (focusRef.current === 'log' && scrollModeRef.current === 'line') {
        setLineScrollTopSync((prev) => Math.max(0, prev - step));
      } else {
        setManualScrollOffset((prev) => prev + step);
      }
      return;
    }
    if (key.pageDown && !slashPopupMetaRef.current.isOpen) {
      const step = Math.max(3, Math.floor(logVisibleCapacity / 2));
      if (focusRef.current === 'log' && scrollModeRef.current === 'line') {
        const limit = viewportMetaRef.current.maxLineStart;
        setLineScrollTopSync((prev) => Math.min(limit, prev + step));
      } else {
        setManualScrollOffset((prev) => Math.max(0, prev - step));
      }
      return;
    }

    // Interactive confirmation gate takes precedence (PRD §11)
    if (runner.hasPendingConfirmation()) {
      const lower = input.toLowerCase();
      if (lower === 'y') {
        runner.resolveConfirmation(true);
      } else if (lower === 'n' || key.escape || key.return) {
        runner.resolveConfirmation(false);
      }
      return;
    }

    // ─── INTEGRATED TERMINAL FOCUS MODE (interactive shell stdin) ───
    if (focusRef.current === 'terminal') {
      if (key.escape) {
        setFocusSync('input');
        terminal.setViewMode('log');
        flashStatus('Kembali ke command OXE', 1400);
        return;
      }
      if (key.ctrl && input === 'c') {
        terminal.writeToActive('\u0003');
        return;
      }
      if (key.ctrl && input === 'd') {
        terminal.writeToActive('\u0004');
        return;
      }
      if (key.return) {
        terminal.writeToActive('\n');
        return;
      }
      if (key.backspace || key.delete) {
        terminal.writeToActive('\u007f');
        return;
      }
      if (key.upArrow) { terminal.writeToActive('\u001b[A'); return; }
      if (key.downArrow) { terminal.writeToActive('\u001b[B'); return; }
      if (key.rightArrow) { terminal.writeToActive('\u001b[C'); return; }
      if (key.leftArrow) { terminal.writeToActive('\u001b[D'); return; }
      if (key.tab) { terminal.writeToActive('\t'); return; }
      if (!key.ctrl && !key.meta && input.length > 0) {
        terminal.writeToActive(input);
      }
      return;
    }

    // ─── LOG FOCUS MODE: per-log (`block`) OR 1-line (`line` via Ctrl+V) ───
    if (focusRef.current === 'log') {
      const currentBlocks = blocksRef.current;

      if (key.escape) {
        setFocusSync('input');
        setScrollModeSync('block');
        setManualScrollOffset(0);
        flashStatus('Kembali ke command', 1400);
        return;
      }

      // Strictly 1-row scrolling from top or bottom when Ctrl+V line mode is active
      if (scrollModeRef.current === 'line') {
        const limit = viewportMetaRef.current.maxLineStart;

        if (key.upArrow || input === 'k') {
          setLineScrollTopSync((prev) => Math.max(0, Math.min(limit, prev) - 1));
          return;
        }
        if (key.downArrow || input === 'j') {
          setLineScrollTopSync((prev) => Math.min(limit, Math.max(0, prev) + 1));
          return;
        }
        if (input === 'g') {
          setLineScrollTopSync(0);
          return;
        }
        if (input === 'G') {
          setLineScrollTopSync(limit);
          return;
        }
      } else {
        // Default: navigate per `{}` log block
        if (key.upArrow || input === 'k') {
          setSelectedLogIndexSync((prev) => Math.max(0, prev - 1));
          setManualScrollOffset(0);
          return;
        }
        if (key.downArrow || input === 'j') {
          setSelectedLogIndexSync((prev) =>
            Math.min(Math.max(0, currentBlocks.length - 1), prev + 1),
          );
          setManualScrollOffset(0);
          return;
        }
      }

      if (key.return || input === ' ') {
        const safeIdx = Math.max(
          0,
          Math.min(selectedLogIndexRef.current, Math.max(0, currentBlocks.length - 1)),
        );
        const selected = currentBlocks[safeIdx];
        if (selected) {
          toggleBlockExpanded(selected.id);
          setManualScrollOffset(0);
        }
        return;
      }

      if (input === 'e') {
        setExpandedIds(new Set(currentBlocks.map((b) => b.id)));
        flashStatus('Semua log {} dibuka', 1400);
        return;
      }

      if (input === 'c') {
        // Keep locked (`Ctrl+L`) blocks open when collapsing all!
        setExpandedIds(new Set(lockedIdsRef.current));
        setManualScrollOffset(0);
        flashStatus(
          lockedIdsRef.current.size > 0
            ? `Log diringkas (${lockedIdsRef.current.size} terkunci tetap terbuka)`
            : 'Semua log {} diringkas',
          1600,
        );
        return;
      }

      return;
    }

    // ─── INPUT CMD FOCUS MODE ───
    if (hasActiveProcessRef.current) {
      return;
    }

    const curVal = inputValueRef.current;
    const curPos = cursorRef.current;
    const slashMeta = slashPopupMetaRef.current;

    // ─── LIVE `/` SLASH PALETTE CONTROLS (arrow scroll, Tab fill, Enter pick, Esc close) ───
    if (slashMeta.isOpen) {
      const slashMaxIdx = Math.max(0, slashMeta.items.length - 1);

      if (key.upArrow) {
        setSlashSelectedSync((prev) => Math.max(0, prev - 1));
        return;
      }
      if (key.downArrow) {
        setSlashSelectedSync((prev) => Math.min(slashMaxIdx, prev + 1));
        return;
      }
      if (key.pageUp) {
        setSlashSelectedSync((prev) => Math.max(0, prev - 5));
        return;
      }
      if (key.pageDown) {
        setSlashSelectedSync((prev) => Math.min(slashMaxIdx, prev + 5));
        return;
      }
      if (key.escape) {
        if (curVal.trim() === '/') {
          setInputSync('', 0);
          setSlashDismissedSync(false);
        } else {
          setSlashDismissedSync(true);
        }
        setSlashSelectedSync(0);
        return;
      }
      if (key.tab) {
        const chosen =
          slashMeta.items[Math.max(0, Math.min(slashSelectedRef.current, slashMaxIdx))];
        if (chosen) {
          const filled = chosen.fillValue ?? chosen.label;
          setInputSync(filled, filled.length);
          setSlashSelectedSync(0);
          if (!filled.startsWith('/')) {
            setSlashDismissedSync(false);
          }
        }
        return;
      }
      if (key.return) {
        const direct = resolveDirectSlashInput(curVal, slashMeta.catalog);
        if (direct && curVal.trim().includes(' ')) {
          runSlashAction(direct);
          return;
        }
        const chosen =
          slashMeta.items[Math.max(0, Math.min(slashSelectedRef.current, slashMaxIdx))];
        if (chosen) {
          runSlashAction(chosen.action);
          return;
        }
        if (direct) {
          runSlashAction(direct);
          return;
        }
        setInputSync('', 0);
        setSlashDismissedSync(false);
        setSlashSelectedSync(0);
        flashStatus(`Command "${curVal.trim()}" tidak ditemukan — ketik /help`, 2600);
        return;
      }
    }

    // Submit command: Enter
    if (key.return) {
      const toRun = curVal.trim();
      if (toRun.startsWith('/')) {
        const direct = resolveDirectSlashInput(toRun, slashMeta.catalog);
        if (direct) {
          runSlashAction(direct);
          return;
        }
        setInputSync('', 0);
        setSlashDismissedSync(false);
        flashStatus(`Command "${toRun}" tidak ditemukan — ketik /help`, 2600);
        return;
      }
      setInputSync('', 0);
      setSlashDismissedSync(false);
      setShowSuggestions(false);
      setManualScrollOffset(0);
      if (toRun.length > 0) {
        history.push(toRun);
        void runner.executeInput(toRun);
      }
      return;
    }

    // Tab command completion
    if (key.tab) {
      const result = computeCommandCompletion(curVal, completionCatalog);
      if (result.applied) {
        setInputSync(result.nextInput, result.nextInput.length);
        setShowSuggestions(result.matches.length > 1);
      } else if (result.matches.length > 1) {
        setShowSuggestions(true);
        flashStatus(`${result.matches.length} command cocok`);
      } else if (result.matches.length === 0) {
        setShowSuggestions(false);
        flashStatus('Tidak ada command yang cocok');
      }
      return;
    }

    // Command history: Up / Down
    if (key.upArrow) {
      const next = history.stepUp(curVal);
      setInputSync(next, next.length);
      setShowSuggestions(false);
      return;
    }
    if (key.downArrow) {
      const next = history.stepDown(curVal);
      setInputSync(next, next.length);
      setShowSuggestions(false);
      return;
    }

    // Cursor navigation
    if (key.leftArrow) {
      setCursorSync((prev) => Math.max(0, prev - 1));
      return;
    }
    if (key.rightArrow) {
      setCursorSync((prev) => Math.min(curVal.length, prev + 1));
      return;
    }
    if (key.ctrl && input === 'a') {
      setCursorSync(0);
      return;
    }
    if (key.ctrl && input === 'e') {
      setCursorSync(curVal.length);
      return;
    }

    // Editing shortcuts: Ctrl+U (clear line), Ctrl+W (delete previous word)
    if (key.ctrl && input === 'u') {
      setInputSync('', 0);
      setSlashDismissedSync(false);
      setSlashSelectedSync(0);
      setShowSuggestions(false);
      history.resetCursor();
      return;
    }
    if (key.ctrl && input === 'w') {
      const before = curVal.slice(0, curPos);
      const trimmed = before.replace(/\S+\s*$/, '');
      const next = trimmed + curVal.slice(curPos);
      setInputSync(next, trimmed.length);
      if (!next.startsWith('/')) {
        setSlashDismissedSync(false);
      }
      setSlashSelectedSync(0);
      history.resetCursor();
      return;
    }

    if (key.escape) {
      setShowSuggestions(false);
      return;
    }

    // Backspace / Delete-before-cursor (handles Ink 5 `\x7f` mapping to key.delete)
    if (key.backspace || key.delete) {
      if (curPos > 0) {
        const next = curVal.slice(0, curPos - 1) + curVal.slice(curPos);
        setInputSync(next, curPos - 1);
        if (!next.startsWith('/')) {
          setSlashDismissedSync(false);
        }
        setSlashSelectedSync(0);
        setShowSuggestions(false);
        history.resetCursor();
      }
      return;
    }

    // Printable character input
    if (!key.ctrl && !key.meta && input.length > 0) {
      const cleaned = input.replace(/[\r\n\0]/g, '');
      if (cleaned.length === 0) {
        return;
      }
      const next = curVal.slice(0, curPos) + cleaned + curVal.slice(curPos);
      if (!curVal.startsWith('/') && next.startsWith('/')) {
        setSlashDismissedSync(false);
      }
      setInputSync(next, curPos + cleaned.length);
      setSlashSelectedSync(0);
      setShowSuggestions(false);
      history.resetCursor();
    }
  });

  const disabledHint = runner.pendingConfirmation
    ? 'Konfirmasi eksekusi di atas (y jalankan / n batal)…'
    : runner.activeProcess
      ? `Menjalankan "${runner.activeProcess.displayCommand}" — Ctrl+C batal…`
      : undefined;

  const isRunning = runner.activeProcess?.status === 'running';

  // ══════════════════════════════════════════════════════════════════════
  // GUARD — TERMINAL TOO SMALL / ZOOMED IN (keeps session state alive!)
  // ══════════════════════════════════════════════════════════════════════
  if (sizeCheck.tooSmall) {
    return <TerminalTooSmall check={sizeCheck} hasActiveProcess={isRunning} />;
  }

  // ══════════════════════════════════════════════════════════════════════
  // FLOATING POPUP OVERLAY (`position="absolute"`)
  // - Centered modal for `/help`, `/commands`, `/shortcuts`
  // - Anchored slash-command palette directly above `input cmd` when typing `/...`
  // ══════════════════════════════════════════════════════════════════════
  let popupOverlay: ReactNode = null;
  if (activeModal !== undefined) {
    const modalW = Math.min(Math.max(44, geom.columns - 4), 80);
    const modalH = Math.min(Math.max(12, geom.rows - 4), 24);
    const modalTop = Math.max(0, Math.floor((geom.rows - modalH) / 2));
    const modalLeft = Math.max(0, Math.floor((geom.columns - modalW) / 2));

    const modalTabs: PopupTabOption[] = [
      { id: 'help', label: 'Semua', active: activeModal === 'help' },
      { id: 'commands', label: 'Commands', active: activeModal === 'commands' },
      { id: 'shortcuts', label: 'Shortcuts', active: activeModal === 'shortcuts' },
      { id: 'git', label: 'Git', active: activeModal === 'git' },
    ];
    const modalTitle =
      activeModal === 'shortcuts'
        ? 'OXE SHORTCUTS'
        : activeModal === 'commands'
          ? 'OXE COMMANDS'
          : activeModal === 'git'
            ? 'OXE GIT COMMANDS'
            : 'OXE HELP & COMMANDS';
    const modalAccent =
      activeModal === 'shortcuts'
        ? oxeTheme.accent
        : activeModal === 'git'
          ? oxeTheme.git
          : oxeTheme.brand;

    popupOverlay = (
      <PopupModal
        title={modalTitle}
        accentColor={modalAccent}
        width={modalW}
        height={modalH}
        top={modalTop}
        left={modalLeft}
        tabs={modalTabs}
        showSearch
        searchQuery={modalQuery}
        searchPlaceholder="Ketik untuk filter command / shortcut…"
        activeRuntimeId={runner.activeRuntimeId}
        showGroups={modalQuery.trim().length === 0}
        items={filteredModalItems}
        selectedIndex={modalSelectedIndex}
        emptyMessage={`Tidak ada hasil untuk "${modalQuery.trim()}"`}
        footerChips={['↑↓ scroll', 'Enter pilih', 'Ctrl+X tutup', '←→ tab', 'Tab isi']}
      />
    );
  } else if (isSlashPopupOpen) {
    const isLand = geom.mode === 'landscape';
    const paletteW = isLand ? geom.rightWidth : geom.columns;
    const paletteLeft = isLand ? geom.leftWidth + 1 : 0;
    const inputTopY = isLand
      ? geom.rows - geom.footerHeight - geom.logTopGap - geom.inputBoxHeight
      : geom.rows - geom.footerHeight - geom.inputBoxHeight;
    const maxPaletteH = Math.max(6, Math.min(13, inputTopY - (isLand ? 0 : 1)));
    const showSlashGroups = inputValue.trim() === '/';
    const flatCount = Math.max(
      1,
      flattenPopupRows(filteredSlashItems, {
        activeRuntimeId: runner.activeRuntimeId,
        showGroups: showSlashGroups,
      }).rows.length,
    );
    // Reserve chrome rows: header(1) + topDivider(1) + footer(1) (+ footerDivider if >= 10)
    const rawH = flatCount + 3;
    const desiredH = rawH >= 10 ? rawH + 1 : rawH;
    const paletteH = Math.max(5, Math.min(maxPaletteH, desiredH));
    const paletteTop = Math.max(0, inputTopY - paletteH);
    const queryLabel = inputValue.trim();

    popupOverlay = (
      <PopupModal
        title={queryLabel === '/' ? 'COMMANDS (/)' : `COMMANDS · ${queryLabel}`}
        accentColor={oxeTheme.brand}
        width={paletteW}
        height={paletteH}
        top={paletteTop}
        left={paletteLeft}
        activeRuntimeId={runner.activeRuntimeId}
        showGroups={showSlashGroups}
        items={filteredSlashItems}
        selectedIndex={slashSelectedIndex}
        emptyMessage={`Tidak ada command cocok untuk "${queryLabel}" — ketik /help`}
        footerChips={['↑↓ scroll', 'Enter pilih', 'Ctrl+X tutup', 'Tab isi', 'PgUp/Dn cepat']}
      />
    );
  }

  // ══════════════════════════════════════════════════════════════════════
  // LAYOUT 3 — WIDE LANDSCAPE (2-column split, matching desktop wireframe)
  // ══════════════════════════════════════════════════════════════════════
  if (geom.mode === 'landscape') {
    const footerGap = geom.logTopGap;
    const mainHeight = geom.rows - geom.footerHeight - footerGap;
    const loaderWidth = Math.min(28, Math.max(18, Math.floor(geom.rightWidth * 0.34)));
    const centerBudget = Math.max(0, geom.rightWidth - loaderWidth - 2);
    const footerShortcuts = fitHintChips(
      ['/ Menu', 'Enter Run', 'Ctrl+K Log', 'Ctrl+L Lock', 'Ctrl+V 1L', 'Ctrl+D Exit'],
      centerBudget,
    );

    return (
      <Box flexDirection="column" width={geom.columns} height={geom.rows} overflow="hidden">
        <Box flexDirection="row" gap={1} height={mainHeight} flexShrink={0} overflow="hidden">
          {/* Left column: version & directory -> borderless solid FIGlet HEADER -> Information */}
          <Box flexDirection="column" width={geom.leftWidth} height={mainHeight} flexShrink={0}>
            <VersionDirBar cwd={context.cwd} width={geom.leftWidth} />
            <Header width={geom.leftWidth} height={geom.headerBoxHeight} />
            <InfoPanel
              width={geom.leftWidth}
              height={geom.infoBoxHeight}
              activeRuntimeId={runner.activeRuntimeId}
              adapterName={activeAdapter?.name}
              adapterRegistered={activeAdapter !== undefined}
              packageManager={packageManager}
              executable={executable}
              configPath={runner.configPath}
              framework={runner.framework}
              runtimeVersion={runner.runtimeVersion}
              versionLoading={runner.versionLoading}
              activeProcess={runner.activeProcess}
              lastExitCode={runner.lastExitCode}
              lastDurationMs={runner.lastDurationMs}
              availableCommands={availableCommands}
              detectedCandidates={runner.detectedCandidates}
            />
          </Box>

          {/* Right column: left-lined borderless Log { } -> optional Confirm -> elevated input cmd */}
          <Box flexDirection="column" width={geom.rightWidth} height={mainHeight} flexShrink={0}>
            {terminal.viewMode === 'terminal' ? (
              <TerminalTabBar
                tabs={terminal.tabs}
                activeTabId={terminal.activeTabId}
                viewMode={terminal.viewMode}
                width={geom.rightWidth}
                runningCount={terminal.runningCount}
              />
            ) : null}
            {terminal.viewMode === 'terminal' ? (
              <TerminalPanel
                tab={terminal.activeTab}
                width={geom.rightWidth}
                height={Math.max(1, geom.logBoxHeight - geom.tabBarHeight)}
                isFocused={focus === 'terminal'}
                scrollOffset={terminal.activeTab?.scrollOffset ?? 0}
              />
            ) : (
              <LogPanel
                rows={flattened.rows}
                blockCount={runner.blocks.length}
                selectedStartRow={flattened.selectedStartRow}
                selectedEndRow={flattened.selectedEndRow}
                width={geom.rightWidth}
                height={geom.logBoxHeight}
                isFocused={focus === 'log'}
                scrollMode={scrollMode}
                lineScrollTop={lineScrollTop}
                isRunning={isRunning}
                manualScrollOffset={manualScrollOffset}
                lockedCount={lockedIds.size}
              />
            )}

            {geom.inputTopGap > 0 ? <Box height={geom.inputTopGap} flexShrink={0} /> : null}

            {runner.pendingConfirmation ? (
              <>
                <ConfirmationPrompt
                  spec={runner.pendingConfirmation.spec}
                  maxWidth={geom.rightWidth}
                />
                <Box height={1} flexShrink={0} />
              </>
            ) : null}

            <CommandInput
              value={inputValue}
              cursor={cursor}
              ghostSuffix={isSlashPopupOpen ? '' : completion.ghostSuffix}
              suggestions={completion.matches}
              showSuggestions={showSuggestions && !isSlashPopupOpen}
              disabled={runner.activeProcess !== undefined}
              isFocused={focus === 'input' && activeModal === undefined}
              isConfirming={Boolean(runner.pendingConfirmation)}
              slashActive={isSlashPopupOpen}
              modalActive={activeModal !== undefined}
              scrollMode={scrollMode}
              disabledHint={disabledHint}
              historyCount={history.size}
              width={geom.rightWidth}
            />
          </Box>
        </Box>

        {footerGap > 0 ? <Box height={footerGap} flexShrink={0} /> : null}

        {/* Landscape Footer (borderless 1-row): Left = OXE Detector, Center = complete chips, Right = Loading (blank when idle) */}
        <Box
          flexDirection="row"
          justifyContent="space-between"
          alignItems="center"
          width={geom.columns}
          height={geom.footerHeight}
          gap={1}
          flexShrink={0}
          overflow="hidden"
        >
          <FrameworkDetectorBar
            width={geom.leftWidth}
            align="left"
            activeRuntimeId={runner.activeRuntimeId}
            adapterRegistered={activeAdapter !== undefined}
            framework={runner.framework}
            detectedCandidates={runner.detectedCandidates}
            statusMessage={statusMessage}
          />

          <Box
            flexDirection="row"
            width={geom.rightWidth}
            height={1}
            justifyContent={footerShortcuts ? 'space-between' : 'flex-end'}
            alignItems="center"
            flexShrink={0}
            overflow="hidden"
          >
            {footerShortcuts ? (
              <Box paddingLeft={1} flexShrink={1} overflow="hidden">
                <Text color={oxeTheme.dim}>{footerShortcuts}</Text>
              </Box>
            ) : null}
            <OpenCodeLoader
              activeProcess={runner.activeProcess}
              width={loaderWidth}
              align="right"
            />
          </Box>
        </Box>

        {popupOverlay}
      </Box>
    );
  }

  // ══════════════════════════════════════════════════════════════════════
  // LAYOUT 1 & 2 — PORTRAIT & MEDIUM (stacked, matching vertical wireframes)
  // ══════════════════════════════════════════════════════════════════════
  const stackedLoaderWidth =
    geom.mode === 'portrait'
      ? Math.max(15, Math.min(20, Math.floor(geom.columns * 0.34)))
      : Math.max(18, Math.min(26, Math.floor(geom.columns * 0.3)));
  const stackedDetectorWidth = Math.max(18, geom.columns - stackedLoaderWidth - 1);

  return (
    <Box flexDirection="column" width={geom.columns} height={geom.rows} overflow="hidden">
      {/* Top Row: Left (version & directory + borderless solid FIGlet HEADER) | Right (Information) */}
      <Box
        flexDirection="row"
        gap={1}
        width={geom.columns}
        height={geom.topRowHeight}
        flexShrink={0}
        overflow="hidden"
      >
        <Box flexDirection="column" width={geom.leftWidth} flexShrink={0}>
          <VersionDirBar cwd={context.cwd} width={geom.leftWidth} />
          <Header width={geom.leftWidth} height={geom.headerBoxHeight} />
        </Box>
        <InfoPanel
          width={geom.rightWidth}
          height={geom.infoBoxHeight}
          activeRuntimeId={runner.activeRuntimeId}
          adapterName={activeAdapter?.name}
          adapterRegistered={activeAdapter !== undefined}
          packageManager={packageManager}
          executable={executable}
          configPath={runner.configPath}
          framework={runner.framework}
          runtimeVersion={runner.runtimeVersion}
          versionLoading={runner.versionLoading}
          activeProcess={runner.activeProcess}
          lastExitCode={runner.lastExitCode}
          lastDurationMs={runner.lastDurationMs}
          availableCommands={availableCommands}
          detectedCandidates={runner.detectedCandidates}
        />
      </Box>

      {geom.logTopGap > 0 ? <Box height={geom.logTopGap} flexShrink={0} /> : null}

      {/* Separate Integrated Terminal output from structured Log Inspector */}
      {terminal.viewMode === 'terminal' ? (
        <TerminalTabBar
          tabs={terminal.tabs}
          activeTabId={terminal.activeTabId}
          viewMode={terminal.viewMode}
          width={geom.columns}
          runningCount={terminal.runningCount}
        />
      ) : null}
      {terminal.viewMode === 'terminal' ? (
        <TerminalPanel
          tab={terminal.activeTab}
          width={geom.columns}
          height={Math.max(1, geom.logBoxHeight - geom.tabBarHeight)}
          isFocused={focus === 'terminal'}
          scrollOffset={terminal.activeTab?.scrollOffset ?? 0}
        />
      ) : (
        <LogPanel
          rows={flattened.rows}
          blockCount={runner.blocks.length}
          selectedStartRow={flattened.selectedStartRow}
          selectedEndRow={flattened.selectedEndRow}
          width={geom.columns}
          height={Math.max(1, geom.logBoxHeight - geom.tabBarHeight)}
          isFocused={focus === 'log'}
          scrollMode={scrollMode}
          lineScrollTop={lineScrollTop}
          isRunning={isRunning}
          manualScrollOffset={manualScrollOffset}
          lockedCount={lockedIds.size}
        />
      )}

      {geom.inputTopGap > 0 ? <Box height={geom.inputTopGap} flexShrink={0} /> : null}

      {runner.pendingConfirmation ? (
        <>
          <ConfirmationPrompt
            spec={runner.pendingConfirmation.spec}
            maxWidth={geom.columns}
          />
          <Box height={1} flexShrink={0} />
        </>
      ) : null}

      {/* Command Row: full-width borderless solid elevated input slab with left accent bar */}
      <CommandInput
        value={inputValue}
        cursor={cursor}
        ghostSuffix={isSlashPopupOpen ? '' : completion.ghostSuffix}
        suggestions={completion.matches}
        showSuggestions={showSuggestions && !isSlashPopupOpen}
        disabled={runner.activeProcess !== undefined}
        isFocused={focus === 'input' && activeModal === undefined}
        isConfirming={Boolean(runner.pendingConfirmation)}
        slashActive={isSlashPopupOpen}
        modalActive={activeModal !== undefined}
        scrollMode={scrollMode}
        disabledHint={disabledHint}
        historyCount={history.size}
        width={geom.columns}
      />

      {/* Portrait / Medium Footer (borderless 1-row): Left = Loading (blank when idle), Right = OXE Detector */}
      <Box
        flexDirection="row"
        width={geom.columns}
        height={geom.footerHeight}
        gap={1}
        flexShrink={0}
        overflow="hidden"
      >
        <OpenCodeLoader
          activeProcess={runner.activeProcess}
          width={stackedLoaderWidth}
          compact={geom.mode === 'portrait'}
          align="left"
        />
        <FrameworkDetectorBar
          width={stackedDetectorWidth}
          align="right"
          activeRuntimeId={runner.activeRuntimeId}
          adapterRegistered={activeAdapter !== undefined}
          framework={runner.framework}
          detectedCandidates={runner.detectedCandidates}
          statusMessage={statusMessage}
        />
      </Box>

      {popupOverlay}
    </Box>
  );
}

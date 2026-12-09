import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addTabToList,
  createInitialTabs,
  getActiveTab,
  getNextTabId,
  removeTabFromList,
} from '../terminal/manager.js';
import { ShellSession } from '../terminal/shell-session.js';
import {
  MAX_TERMINAL_TABS,
  type TerminalTab,
  type TuiViewMode,
} from '../terminal/types.js';

export interface UseTerminalTabsResult {
  tabs: readonly TerminalTab[];
  activeTabId: number;
  activeTab: TerminalTab | undefined;
  viewMode: TuiViewMode;
  runningCount: number;
  addTab: (title?: string) => boolean;
  closeTab: (tabId: number) => void;
  switchTab: (tabId: number) => void;
  cycleTab: (direction: 1 | -1) => void;
  toggleView: () => void;
  setViewMode: (mode: TuiViewMode) => void;
  writeToActive: (input: string) => boolean;
  killActive: () => void;
  restartActive: () => void;
  clearActive: () => void;
  resizeAll: (columns: number, rows: number) => void;
  scrollActive: (delta: number) => void;
  setScrollActive: (offset: number) => void;
  appendToActive: (lines: readonly string[]) => void;
  setTitleActive: (title: string) => void;
  /** Direct access to shell sessions (for advanced embedding/testing). */
  getSession: (tabId: number) => ShellSession | undefined;
}

function cloneTab(tab: TerminalTab, patch: Partial<TerminalTab>): TerminalTab {
  return { ...tab, ...patch, outputLines: patch.outputLines ?? tab.outputLines };
}

/**
 * React hook managing Integrated Terminal tabs (max 9) + Log/Terminal view mode.
 *
 * - Each tab owns an independent ShellSession (bash/sh/cmd) so multiple
 *   long-running processes (npm dev, php serve, cargo watch, ...) run concurrently.
 * - Output scrollback is capped (1000 lines/tab) and ANSI-preserved.
 * - Resize is propagated to every running shell (PTY-like SIGWINCH + COLUMNS/LINES).
 * - Shell processes are killed on unmount / tab close (process lifecycle management).
 */
export function useTerminalTabs(params: {
  cwd: string;
  columns?: number;
  rows?: number;
  shell?: string;
  /** Called when a tab's shell exits (for status flash messages). */
  onShellExit?: (tabId: number, exitCode: number | null) => void;
}): UseTerminalTabsResult {
  const { cwd, columns = 80, rows = 24, shell, onShellExit } = params;

  const [tabs, setTabs] = useState<readonly TerminalTab[]>(() =>
    createInitialTabs(cwd, shell),
  );
  const [activeTabId, setActiveTabId] = useState(1);
  const [viewMode, setViewMode] = useState<TuiViewMode>('log');

  const sessionsRef = useRef<Map<number, ShellSession>>(new Map());
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const onShellExitRef = useRef(onShellExit);
  onShellExitRef.current = onShellExit;
  const sizeRef = useRef({ columns, rows });
  sizeRef.current = { columns, rows };

  const ensureSession = useCallback(
    (tab: TerminalTab): ShellSession => {
      let session = sessionsRef.current.get(tab.id);
      if (session) {
        return session;
      }
      session = new ShellSession(
        { cwd: tab.cwd, shell: tab.shell, columns: sizeRef.current.columns, rows: sizeRef.current.rows },
        {
          onSpawn: (pid) => {
            setTabs((prev) =>
              prev.map((t) =>
                t.id === tab.id
                  ? cloneTab(t, { status: 'running', ...(pid !== undefined ? { pid } : {}) })
                  : t,
              ),
            );
          },
          onData: () => {
            // Sync scrollback lines from session into React state (batched by shell's line buffer)
            const current = sessionsRef.current.get(tab.id);
            if (!current) return;
            const lines = [...current.lines];
            setTabs((prev) =>
              prev.map((t) =>
                t.id === tab.id
                  ? cloneTab(t, { outputLines: lines, status: t.status === 'idle' ? 'running' : t.status })
                  : t,
              ),
            );
          },
          onExit: ({ exitCode }) => {
            setTabs((prev) =>
              prev.map((t) =>
                t.id === tab.id
                  ? cloneTab(t, {
                      status: exitCode === 0 ? 'exited' : 'error',
                      exitCode: exitCode ?? undefined,
                      pid: undefined,
                    })
                  : t,
              ),
            );
            onShellExitRef.current?.(tab.id, exitCode);
          },
        },
      );
      sessionsRef.current.set(tab.id, session);
      session.start();
      // Initial banner lines are already in session.lines — sync them
      const initialLines = [...session.lines];
      if (initialLines.length > 0) {
        setTabs((prev) =>
          prev.map((t) => (t.id === tab.id ? cloneTab(t, { outputLines: initialLines }) : t)),
        );
      }
      return session;
    },
    [],
  );

  // Kill all shells on unmount (process lifecycle cleanup)
  useEffect(() => {
    return () => {
      for (const session of sessionsRef.current.values()) {
        session.kill('SIGTERM');
      }
      sessionsRef.current.clear();
    };
  }, []);

  const addTab = useCallback(
    (title?: string): boolean => {
      const current = tabsRef.current;
      if (current.length >= MAX_TERMINAL_TABS) {
        return false;
      }
      const { tabs: next, created } = addTabToList(current, cwd, shell, title);
      if (!created) {
        return false;
      }
      setTabs(next);
      setActiveTabId(created.id);
      ensureSession(created);
      return true;
    },
    [cwd, ensureSession, shell],
  );

  const closeTab = useCallback((tabId: number) => {
    const session = sessionsRef.current.get(tabId);
    if (session) {
      session.kill('SIGTERM');
      sessionsRef.current.delete(tabId);
    }
    const { tabs: next, activeTabId: nextActive } = removeTabFromList(
      tabsRef.current,
      tabId,
      activeTabIdRef.current,
    );
    tabsRef.current = next;
    activeTabIdRef.current = nextActive;
    setTabs(next);
    setActiveTabId(nextActive);
    const nextTab = getActiveTab(next, nextActive);
    if (nextTab && !sessionsRef.current.has(nextTab.id)) {
      queueMicrotask(() => ensureSession(nextTab));
    }
  }, [ensureSession]);

  const switchTab = useCallback(
    (tabId: number) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
      if (!target) {
        return;
      }
      setActiveTabId(tabId);
      ensureSession(target);
    },
    [ensureSession],
  );

  const cycleTab = useCallback(
    (direction: 1 | -1) => {
      const nextId = getNextTabId(tabsRef.current, activeTabIdRef.current, direction);
      switchTab(nextId);
    },
    [switchTab],
  );

  const toggleView = useCallback(() => {
    const next = viewMode === 'log' ? 'terminal' : 'log';
    if (next === 'terminal') {
      const tab = getActiveTab(tabsRef.current, activeTabIdRef.current);
      if (tab) ensureSession(tab);
    }
    setViewMode(next);
  }, [ensureSession, viewMode]);

  const writeToActive = useCallback(
    (input: string): boolean => {
      const tab = getActiveTab(tabsRef.current, activeTabIdRef.current);
      if (!tab) {
        return false;
      }
      const session = ensureSession(tab);
      return session.write(input);
    },
    [ensureSession],
  );

  const killActive = useCallback(() => {
    const session = sessionsRef.current.get(activeTabIdRef.current);
    session?.kill('SIGTERM');
  }, []);

  const restartActive = useCallback(() => {
    const tab = getActiveTab(tabsRef.current, activeTabIdRef.current);
    if (!tab) {
      return;
    }
    const old = sessionsRef.current.get(tab.id);
    old?.kill('SIGTERM');
    sessionsRef.current.delete(tab.id);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tab.id
          ? cloneTab(t, { status: 'idle', pid: undefined, exitCode: undefined, outputLines: [] })
          : t,
      ),
    );
    // Small delay so the old process releases the port/pty before respawn
    setTimeout(() => {
      const fresh = getActiveTab(tabsRef.current, activeTabIdRef.current);
      if (fresh) {
        ensureSession(fresh);
      }
    }, 50);
  }, [ensureSession]);

  const clearActive = useCallback(() => {
    const session = sessionsRef.current.get(activeTabIdRef.current);
    session?.clear();
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabIdRef.current ? cloneTab(t, { outputLines: [] }) : t)),
    );
  }, []);

  const resizeAll = useCallback((nextColumns: number, nextRows: number) => {
    sizeRef.current = { columns: nextColumns, rows: nextRows };
    for (const session of sessionsRef.current.values()) {
      session.resize(nextColumns, nextRows);
    }
  }, []);

  const scrollActive = useCallback((delta: number) => {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTabIdRef.current
          ? cloneTab(t, { scrollOffset: Math.max(0, t.scrollOffset + delta) })
          : t,
      ),
    );
  }, []);

  const setScrollActive = useCallback((offset: number) => {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTabIdRef.current ? cloneTab(t, { scrollOffset: Math.max(0, offset) }) : t,
      ),
    );
  }, []);

  const appendToActive = useCallback((lines: readonly string[]) => {
    if (lines.length === 0) {
      return;
    }
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTabIdRef.current) {
          return t;
        }
        const next = [...t.outputLines, ...lines];
        const capped =
          next.length > 1000 ? next.slice(next.length - 1000) : next;
        return cloneTab(t, { outputLines: capped });
      }),
    );
  }, []);

  const setTitleActive = useCallback((title: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabIdRef.current ? cloneTab(t, { title }) : t)),
    );
  }, []);

  const getSession = useCallback(
    (tabId: number) => sessionsRef.current.get(tabId),
    [],
  );

  const activeTab = getActiveTab(tabs, activeTabId);
  const runningCount = tabs.filter((t) => t.status === 'running').length;

  return {
    tabs,
    activeTabId,
    activeTab,
    viewMode,
    runningCount,
    addTab,
    closeTab,
    switchTab,
    cycleTab,
    toggleView,
    setViewMode,
    writeToActive,
    killActive,
    restartActive,
    clearActive,
    resizeAll,
    scrollActive,
    setScrollActive,
    appendToActive,
    setTitleActive,
    getSession,
  };
}

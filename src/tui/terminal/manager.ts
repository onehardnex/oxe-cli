import { MAX_TERMINAL_TABS, type TerminalTab, type TerminalTabSummary } from './types.js';

/**
 * Pure tab-management logic (no React, no child_process) — fully unit-testable.
 * Handles id allocation (smallest free 1..9), title generation, and summaries.
 */

export function getNextFreeTabId(existingIds: readonly number[]): number | undefined {
  const used = new Set(existingIds);
  for (let id = 1; id <= MAX_TERMINAL_TABS; id += 1) {
    if (!used.has(id)) {
      return id;
    }
  }
  return undefined;
}

export function createTerminalTab(params: {
  id: number;
  cwd: string;
  title?: string;
  shell?: string;
}): TerminalTab {
  return {
    id: params.id,
    title: params.title ?? `Terminal ${params.id}`,
    cwd: params.cwd,
    status: 'idle',
    outputLines: [],
    scrollOffset: 0,
    ...(params.shell ? { shell: params.shell } : {}),
  };
}

export function createInitialTabs(cwd: string, shell?: string): TerminalTab[] {
  return [createTerminalTab({ id: 1, cwd, shell })];
}

export function addTabToList(
  tabs: readonly TerminalTab[],
  cwd: string,
  shell?: string,
  title?: string,
): { tabs: TerminalTab[]; created?: TerminalTab } {
  const nextId = getNextFreeTabId(tabs.map((t) => t.id));
  if (nextId === undefined) {
    return { tabs: [...tabs] };
  }
  const created = createTerminalTab({ id: nextId, cwd, shell, title });
  const next = [...tabs, created].sort((a, b) => a.id - b.id);
  return { tabs: next, created };
}

export function removeTabFromList(
  tabs: readonly TerminalTab[],
  tabId: number,
  activeTabId: number,
): { tabs: TerminalTab[]; activeTabId: number } {
  const remaining = tabs.filter((t) => t.id !== tabId);
  if (remaining.length === 0) {
    // Never leave the UI without a tab — recreate Tab 1
    const fallback = createTerminalTab({ id: 1, cwd: tabs[0]?.cwd ?? process.cwd() });
    return { tabs: [fallback], activeTabId: 1 };
  }
  if (tabId !== activeTabId) {
    return { tabs: remaining, activeTabId };
  }
  // Switch to nearest remaining tab (prefer lower id, else first)
  const sorted = [...remaining].sort((a, b) => a.id - b.id);
  const lower = sorted.filter((t) => t.id < tabId).pop();
  const nextActive = lower ?? sorted[0]!;
  return { tabs: remaining, activeTabId: nextActive.id };
}

export function getActiveTab(
  tabs: readonly TerminalTab[],
  activeTabId: number,
): TerminalTab | undefined {
  return tabs.find((t) => t.id === activeTabId) ?? tabs[0];
}

export function getTabSummaries(
  tabs: readonly TerminalTab[],
  activeTabId: number,
): TerminalTabSummary[] {
  return [...tabs]
    .sort((a, b) => a.id - b.id)
    .map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      ...(t.pid !== undefined ? { pid: t.pid } : {}),
      isActive: t.id === activeTabId,
      ...(t.lastCommand ? { lastCommand: t.lastCommand } : {}),
      ...(t.exitCode !== undefined ? { exitCode: t.exitCode } : {}),
    }));
}

export function getNextTabId(
  tabs: readonly TerminalTab[],
  activeTabId: number,
  direction: 1 | -1,
): number {
  if (tabs.length === 0) {
    return activeTabId;
  }
  const sorted = [...tabs].sort((a, b) => a.id - b.id);
  const idx = sorted.findIndex((t) => t.id === activeTabId);
  const safeIdx = idx === -1 ? 0 : idx;
  const nextIdx = (safeIdx + direction + sorted.length) % sorted.length;
  return sorted[nextIdx]!.id;
}

/** Returns true when a Ctrl+Shift+<digit> keypress targets a valid tab number. */
export function parseTabSwitchKey(input: string): number | undefined {
  if (/^[1-9]$/.test(input)) {
    return Number(input);
  }
  return undefined;
}

/** Returns true for the "new tab" key (Ctrl+Shift++ or Ctrl+Shift+=). */
export function isNewTabKey(input: string): boolean {
  return input === '+' || input === '=';
}

import { describe, expect, it } from 'vitest';
import {
  addTabToList,
  createInitialTabs,
  getNextFreeTabId,
  getNextTabId,
  parseTabSwitchKey,
  removeTabFromList,
} from '../../src/tui/terminal/manager.js';
import { MAX_TERMINAL_TABS } from '../../src/tui/terminal/types.js';

describe('Integrated Terminal tab manager', () => {
  it('starts with one tab and allocates the smallest free id up to 9', () => {
    const tabs = createInitialTabs('/tmp/project');
    expect(tabs.map((t) => t.id)).toEqual([1]);
    expect(getNextFreeTabId([1, 2, 4])).toBe(3);
    expect(getNextFreeTabId(Array.from({ length: MAX_TERMINAL_TABS }, (_, i) => i + 1))).toBeUndefined();
  });

  it('adds independent tabs and enforces the nine-tab cap', () => {
    let tabs = createInitialTabs('/tmp/project');
    for (let i = 0; i < 8; i += 1) tabs = addTabToList(tabs, '/tmp/project').tabs;
    expect(tabs).toHaveLength(9);
    expect(addTabToList(tabs, '/tmp/project').created).toBeUndefined();
    expect(tabs.map((t) => t.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('closes active tab to nearest lower id and cycles tabs', () => {
    let tabs = createInitialTabs('/tmp');
    tabs = addTabToList(tabs, '/tmp').tabs;
    tabs = addTabToList(tabs, '/tmp').tabs;
    expect(removeTabFromList(tabs, 2, 2).activeTabId).toBe(1);
    expect(getNextTabId(tabs, 3, 1)).toBe(1);
  });

  it('parses only supported tab shortcuts 1..9', () => {
    expect(parseTabSwitchKey('1')).toBe(1);
    expect(parseTabSwitchKey('9')).toBe(9);
    expect(parseTabSwitchKey('0')).toBeUndefined();
    expect(parseTabSwitchKey('+')).toBeUndefined();
  });
});

import { BUILT_IN_GIT_COMMAND_DEFS, isBuiltInGitCommand } from '../../git/index.js';
import type { TuiPopupKind } from '../types.js';

export type PopupItemCategory = 'slash' | 'git' | 'project' | 'builtin' | 'core' | 'shortcut';

export type SlashCommandAction =
  | { type: 'open-popup'; popup: TuiPopupKind }
  | { type: 'execute'; command: string }
  | { type: 'fill-input'; value: string }
  | { type: 'exit' }
  | { type: 'info' };

export interface SlashCommandItem {
  id: string;
  /** Primary display command/key shown in the left column (e.g. `/help`, `build`, `Ctrl+K`). */
  label: string;
  /** Optional alternate lookup keywords/aliases for search filtering. */
  aliases?: readonly string[];
  category: PopupItemCategory;
  /** Short category pill rendered on the right edge (e.g. `popup`, `project`, `builtin`, `key`). */
  badge: string;
  /** Concise Indonesian description shown alongside the command. */
  description: string;
  /** Value inserted into `input cmd` when user presses `Tab`. */
  fillValue?: string;
  action: SlashCommandAction;
}

export type FlattenedPopupRow =
  | {
      kind: 'group';
      key: string;
      title: string;
      category: PopupItemCategory;
    }
  | {
      kind: 'item';
      key: string;
      item: SlashCommandItem;
      itemIndex: number;
    };

const ARG_REQUIRED_COMMANDS = new Set(['add', 'remove', 'uninstall', 'dlx', 'x', 'use']);

/** Built-in `/` slash commands available in EVERY project (even before `oxe init`). */
export const BUILTIN_SLASH_COMMANDS: readonly SlashCommandItem[] = [
  {
    id: 'slash:help',
    label: '/help',
    aliases: ['/?', '/h', '/menu', 'bantuan'],
    category: 'slash',
    badge: 'popup',
    description: 'Buka popup semua command & shortcut OXE',
    fillValue: '/help',
    action: { type: 'open-popup', popup: 'help' },
  },
  {
    id: 'slash:commands',
    label: '/commands',
    aliases: ['/cmd', '/cmds', '/list', 'daftar'],
    category: 'slash',
    badge: 'popup',
    description: 'Buka katalog lengkap command project & runtime',
    fillValue: '/commands',
    action: { type: 'open-popup', popup: 'commands' },
  },
  {
    id: 'slash:shortcuts',
    label: '/shortcuts',
    aliases: ['/keys', '/keybinds', '/kb', 'tombol'],
    category: 'slash',
    badge: 'popup',
    description: 'Lihat semua shortcut keyboard OXE TUI',
    fillValue: '/shortcuts',
    action: { type: 'open-popup', popup: 'shortcuts' },
  },
  {
    id: 'slash:git',
    label: '/git',
    aliases: ['/gitmenu', '/git-help', 'vcs'],
    category: 'slash',
    badge: 'popup',
    description: 'Buka daftar semua command Git bawaan OXE',
    fillValue: 'git ',
    action: { type: 'open-popup', popup: 'git' },
  },
  {
    id: 'slash:clear',
    label: '/clear',
    aliases: ['/cls', 'bersihkan'],
    category: 'slash',
    badge: 'tui',
    description: 'Bersihkan semua log di panel Log',
    fillValue: 'clear',
    action: { type: 'execute', command: 'clear' },
  },
  {
    id: 'slash:runtime',
    label: '/runtime',
    aliases: ['/rt', 'cek'],
    category: 'slash',
    badge: 'cli',
    description: 'Cek runtime aktif & versi executable',
    fillValue: 'runtime --check',
    action: { type: 'execute', command: 'runtime --check' },
  },
  {
    id: 'slash:adapters',
    label: '/adapters',
    aliases: ['/adapter', '/detect', 'deteksi'],
    category: 'slash',
    badge: 'cli',
    description: 'Daftar runtime adapter & deteksi project',
    fillValue: 'adapters --detect',
    action: { type: 'execute', command: 'adapters --detect' },
  },
  {
    id: 'slash:config',
    label: '/config',
    aliases: ['/cfg', '/validate'],
    category: 'slash',
    badge: 'cli',
    description: 'Lihat & validasi oxe.config.json aktif',
    fillValue: 'config --validate',
    action: { type: 'execute', command: 'config --validate' },
  },
  {
    id: 'slash:init',
    label: '/init',
    aliases: ['/setup'],
    category: 'slash',
    badge: 'cli',
    description: 'Deteksi runtime & buat oxe.config.json',
    fillValue: 'init',
    action: { type: 'execute', command: 'init' },
  },
  {
    id: 'slash:version',
    label: '/version',
    aliases: ['/ver', '/v'],
    category: 'slash',
    badge: 'cli',
    description: 'Tampilkan versi OXE CLI saat ini',
    fillValue: 'version',
    action: { type: 'execute', command: 'version' },
  },
  {
    id: 'slash:exit',
    label: '/exit',
    aliases: ['/quit', '/q', 'keluar'],
    category: 'slash',
    badge: 'tui',
    description: 'Keluar dari OXE TUI dengan aman',
    fillValue: 'exit',
    action: { type: 'exit' },
  },
  {
    id: 'slash:native',
    label: '/native',
    aliases: ['/raw', '/exec', '/run-raw'],
    category: 'core',
    badge: 'core',
    description: 'Jalankan binary native langsung tanpa translasi',
    fillValue: 'native ',
    action: { type: 'fill-input', value: 'native ' },
  },
];

/** Complete keyboard shortcut reference rendered in `/help` and `/shortcuts` popups. */
export const TUI_SHORTCUT_ITEMS: readonly SlashCommandItem[] = [
  {
    id: 'key:slash',
    label: '/',
    aliases: ['popup', 'palette', 'slash', 'menu'],
    category: 'shortcut',
    badge: 'key',
    description: 'Buka popup slash-command & pencarian cepat',
    fillValue: '/',
    action: { type: 'info' },
  },
  {
    id: 'key:ctrl-x',
    label: 'Ctrl+X',
    aliases: ['close', 'tutup', 'popup', 'modal'],
    category: 'shortcut',
    badge: 'key',
    description: 'Tutup popup / menu help yang sedang terbuka',
    action: { type: 'info' },
  },
  {
    id: 'key:ctrl-k',
    label: 'Ctrl+K',
    aliases: ['focus', 'log', 'cmd', 'fokus'],
    category: 'shortcut',
    badge: 'key',
    description: 'Pindah fokus antara input cmd ↔ Log { }',
    action: { type: 'info' },
  },
  {
    id: 'key:ctrl-l',
    label: 'Ctrl+L',
    aliases: ['lock', 'pin', 'kunci'],
    category: 'shortcut',
    badge: 'key',
    description: 'Kunci / lepas [LOCK] log agar tetap terbuka',
    action: { type: 'info' },
  },
  {
    id: 'key:ctrl-v',
    label: 'Ctrl+V',
    aliases: ['scroll', 'line', 'baris'],
    category: 'shortcut',
    badge: 'key',
    description: 'Toggle scroll per 1 baris (↑↓, g/G atas/bawah)',
    action: { type: 'info' },
  },
  {
    id: 'key:arrows',
    label: '↑ / ↓',
    aliases: ['up', 'down', 'scroll', 'history', 'panah'],
    category: 'shortcut',
    badge: 'key',
    description: 'Scroll popup / history cmd / pilih blok Log',
    action: { type: 'info' },
  },
  {
    id: 'key:enter',
    label: 'Enter',
    aliases: ['run', 'execute', 'toggle', 'buka'],
    category: 'shortcut',
    badge: 'key',
    description: 'Jalankan command / buka-tutup blok Log { }',
    action: { type: 'info' },
  },
  {
    id: 'key:tab',
    label: 'Tab',
    aliases: ['complete', 'autocomplete', 'isi'],
    category: 'shortcut',
    badge: 'key',
    description: 'Autocomplete / isi command terpilih ke input',
    action: { type: 'info' },
  },
  {
    id: 'key:pg',
    label: 'PgUp / PgDn',
    aliases: ['page', 'fast', 'scroll'],
    category: 'shortcut',
    badge: 'key',
    description: 'Scroll cepat setengah halaman (popup & log)',
    action: { type: 'info' },
  },
  {
    id: 'key:ec',
    label: 'e / c',
    aliases: ['expand', 'collapse', 'ringkas'],
    category: 'shortcut',
    badge: 'key',
    description: 'Di Log: buka semua (e) / ringkas (c, jaga LOCK)',
    action: { type: 'info' },
  },
  {
    id: 'key:esc',
    label: 'Esc',
    aliases: ['escape', 'back', 'kembali'],
    category: 'shortcut',
    badge: 'key',
    description: 'Tutup popup / kembali dari Log ke input cmd',
    action: { type: 'info' },
  },
  {
    id: 'key:ctrl-c',
    label: 'Ctrl+C',
    aliases: ['cancel', 'stop', 'batal', 'interrupt'],
    category: 'shortcut',
    badge: 'key',
    description: 'Batalkan proses aktif · tekan 2× untuk keluar',
    action: { type: 'info' },
  },
  {
    id: 'key:ctrl-d',
    label: 'Ctrl+D',
    aliases: ['exit', 'quit', 'keluar'],
    category: 'shortcut',
    badge: 'key',
    description: 'Keluar langsung dari OXE TUI (kecuali fokus terminal)',
    action: { type: 'info' },
  },
  {
    id: 'key:terminal-new',
    label: 'Ctrl+Shift++',
    aliases: ['new terminal', 'tab baru', 'session'],
    category: 'shortcut',
    badge: 'key',
    description: 'Buat sesi terminal independen (maksimum 9 tab)',
    action: { type: 'info' },
  },
  {
    id: 'key:terminal-switch',
    label: 'Ctrl+Shift+1..9',
    aliases: ['switch tab', 'pindah tab'],
    category: 'shortcut',
    badge: 'key',
    description: 'Pindah ke terminal tab nomor 1 sampai 9',
    action: { type: 'info' },
  },
  {
    id: 'key:terminal-view',
    label: 'Ctrl+Shift+T',
    aliases: ['terminal view', 'log', 'terminal'],
    category: 'shortcut',
    badge: 'key',
    description: 'Toggle Log Inspector / Terminal; Esc kembali ke input OXE',
    action: { type: 'info' },
  },
  {
    id: 'key:terminal-close',
    label: 'Ctrl+Shift+W',
    aliases: ['close tab', 'kill terminal'],
    category: 'shortcut',
    badge: 'key',
    description: 'Tutup tab aktif dan hentikan shell-nya',
    action: { type: 'info' },
  },
];

/** Universal built-in Git command items displayed in `/` palette & `/git` popup tab. */
export const BUILTIN_GIT_SLASH_ITEMS: readonly SlashCommandItem[] =
  BUILT_IN_GIT_COMMAND_DEFS.map((def) => {
    const fill = def.fillValue ?? `${def.name} `;
    const shouldFill = Boolean(def.needsArg) || def.name === 'add';
    const aliasList = [
      `/${def.name}`,
      'git',
      ...(def.aliases ?? []).flatMap((a) => [a, `/${a}`]),
    ];
    return {
      id: `git:${def.name}`,
      label: def.name,
      aliases: aliasList,
      category: 'git' as const,
      badge: 'git',
      description: def.description,
      fillValue: fill,
      action: shouldFill
        ? { type: 'fill-input' as const, value: fill }
        : { type: 'execute' as const, command: def.name },
    };
  });

/**
 * Builds the complete dynamic command catalog combining built-in `/` slash commands,
 * project-defined commands from `oxe.config.json`, active adapter built-in commands,
 * and universal built-in Git commands.
 */
export function buildSlashCommandCatalog(params: {
  availableCommands: readonly {
    command: string;
    source: 'project' | 'builtin';
    description?: string;
  }[];
  activeRuntimeId?: string;
  includeShortcuts?: boolean;
}): SlashCommandItem[] {
  const { availableCommands, activeRuntimeId, includeShortcuts = false } = params;
  const items: SlashCommandItem[] = [...BUILTIN_SLASH_COMMANDS];

  const projectCmds = availableCommands
    .filter((c) => c.source === 'project')
    .sort((a, b) => a.command.localeCompare(b.command));
  const projectNameSet = new Set(projectCmds.map((c) => c.command.toLowerCase()));
  const builtinCmds = availableCommands
    .filter((c) => c.source === 'builtin' && !isBuiltInGitCommand(c.command))
    .sort((a, b) => a.command.localeCompare(b.command));

  for (const cmd of projectCmds) {
    const needsArg = ARG_REQUIRED_COMMANDS.has(cmd.command.toLowerCase());
    items.push({
      id: `project:${cmd.command}`,
      label: cmd.command,
      aliases: [`/${cmd.command}`, 'custom', 'project'],
      category: 'project',
      badge: 'project',
      description: cmd.description ?? `Command custom project (${cmd.command})`,
      fillValue: `${cmd.command} `,
      action: needsArg
        ? { type: 'fill-input', value: `${cmd.command} ` }
        : { type: 'execute', command: cmd.command },
    });
  }

  for (const cmd of builtinCmds) {
    const needsArg = ARG_REQUIRED_COMMANDS.has(cmd.command.toLowerCase());
    const rtSuffix = activeRuntimeId ? ` · ${activeRuntimeId}` : '';
    items.push({
      id: `builtin:${cmd.command}`,
      label: cmd.command,
      aliases: [`/${cmd.command}`, activeRuntimeId ?? 'runtime'],
      category: 'builtin',
      badge: activeRuntimeId ?? 'runtime',
      description: cmd.description ?? `Jalankan "${cmd.command}"${rtSuffix}`,
      fillValue: `${cmd.command} `,
      action: needsArg
        ? { type: 'fill-input', value: `${cmd.command} ` }
        : { type: 'execute', command: cmd.command },
    });
  }

  for (const gitItem of BUILTIN_GIT_SLASH_ITEMS) {
    if (!projectNameSet.has(gitItem.label.toLowerCase())) {
      items.push(gitItem);
    }
  }

  if (includeShortcuts) {
    items.push(...TUI_SHORTCUT_ITEMS);
  }

  return items;
}

/** Simple ordered subsequence fuzzy match (e.g. `hlp` -> `help`). */
function isFuzzySubsequence(needle: string, haystack: string): boolean {
  if (needle.length === 0) {
    return true;
  }
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi += 1) {
    if (haystack[hi] === needle[ni]) {
      ni += 1;
    }
  }
  return ni === needle.length;
}

/**
 * Ranks and filters popup items against a user query (with or without leading `/`).
 */
export function filterSlashItems(
  items: readonly SlashCommandItem[],
  rawQuery: string,
): SlashCommandItem[] {
  const cleaned = rawQuery.trim().replace(/^\/+/, '').toLowerCase();
  if (cleaned.length === 0) {
    return [...items];
  }

  const scored: Array<{ item: SlashCommandItem; score: number; order: number }> = [];

  items.forEach((item, order) => {
    const normLabel = item.label.replace(/^\/+/, '').toLowerCase();
    const normAliases = (item.aliases ?? []).map((a) => a.replace(/^\/+/, '').toLowerCase());
    const normDesc = item.description.toLowerCase();
    const normBadge = item.badge.toLowerCase();

    let score = -1;
    if (normLabel === cleaned || normAliases.includes(cleaned)) {
      score = 0;
    } else if (
      normLabel.startsWith(cleaned) ||
      normAliases.some((a) => a.startsWith(cleaned))
    ) {
      score = 1;
    } else if (
      normLabel.includes(cleaned) ||
      normAliases.some((a) => a.includes(cleaned))
    ) {
      score = 2;
    } else if (normDesc.includes(cleaned) || normBadge.includes(cleaned)) {
      score = 3;
    } else if (cleaned.length >= 2 && isFuzzySubsequence(cleaned, normLabel)) {
      score = 4;
    }

    if (score !== -1) {
      scored.push({ item, score, order });
    }
  });

  scored.sort((a, b) => (a.score !== b.score ? a.score - b.score : a.order - b.order));
  return scored.map((entry) => entry.item);
}

/**
 * Resolves an exact direct slash submission (e.g. typing `/help`, `/clear`, `/native node -v`
 * and hitting Enter even if the live popup was dismissed with `Ctrl+X`).
 */
export function resolveDirectSlashInput(
  rawInput: string,
  catalog: readonly SlashCommandItem[],
): SlashCommandAction | undefined {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith('/')) {
    return undefined;
  }
  const spaceIdx = trimmed.indexOf(' ');
  const head = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const rest = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();
  const headBare = head.replace(/^\/+/, '');
  if (headBare.length === 0) {
    return undefined;
  }

  if (headBare === 'native' && rest.length > 0) {
    return { type: 'execute', command: `native ${rest}` };
  }

  if (headBare === 'git' && rest.length > 0) {
    return { type: 'execute', command: `git ${rest}` };
  }

  const matched = catalog.find((item) => {
    const bare = item.label.replace(/^\/+/, '').toLowerCase();
    if (bare === headBare) {
      return true;
    }
    return (item.aliases ?? []).some((a) => a.replace(/^\/+/, '').toLowerCase() === headBare);
  });

  if (!matched) {
    return undefined;
  }

  if (rest.length > 0) {
    if (matched.action.type === 'execute') {
      return { type: 'execute', command: `${matched.action.command} ${rest}` };
    }
    if (matched.action.type === 'fill-input') {
      const cmdToken = matched.label.replace(/^\/+/, '');
      return { type: 'execute', command: `${cmdToken} ${rest}` };
    }
  }

  return matched.action;
}

function categoryHeading(category: PopupItemCategory, activeRuntimeId?: string): string {
  switch (category) {
    case 'slash':
      return 'SLASH COMMANDS';
    case 'core':
      return 'CORE / NATIVE';
    case 'git':
      return 'GIT (BUILT-IN)';
    case 'project':
      return 'PROJECT (oxe.config.json)';
    case 'builtin':
      return activeRuntimeId ? `RUNTIME · ${activeRuntimeId.toUpperCase()}` : 'RUNTIME COMMANDS';
    case 'shortcut':
      return 'KEYBOARD SHORTCUTS';
  }
}

/**
 * Inserts sleek uppercase category header rows whenever multiple categories appear.
 */
export function flattenPopupRows(
  items: readonly SlashCommandItem[],
  options: { activeRuntimeId?: string; showGroups?: boolean } = {},
): { rows: FlattenedPopupRow[]; itemRowIndices: number[] } {
  const { activeRuntimeId, showGroups = true } = options;
  const rows: FlattenedPopupRow[] = [];
  const itemRowIndices: number[] = [];

  const distinctCategories = new Set(items.map((i) => i.category));
  const emitGroups = showGroups && distinctCategories.size > 1;
  let lastCategory: PopupItemCategory | undefined;

  items.forEach((item, itemIndex) => {
    if (emitGroups && item.category !== lastCategory) {
      rows.push({
        kind: 'group',
        key: `grp-${item.category}-${itemIndex}`,
        title: categoryHeading(item.category, activeRuntimeId),
        category: item.category,
      });
      lastCategory = item.category;
    }
    itemRowIndices.push(rows.length);
    rows.push({
      kind: 'item',
      key: item.id,
      item,
      itemIndex,
    });
  });

  return { rows, itemRowIndices };
}

/**
 * Computes the scrolled top row index so the selected item (and its immediate group heading
 * when scrolling upwards) always stays smoothly visible inside the popup list viewport.
 */
export function computePopupViewportStart(params: {
  rows: readonly FlattenedPopupRow[];
  itemRowIndices: readonly number[];
  selectedIndex: number;
  visibleCapacity: number;
}): number {
  const { rows, itemRowIndices, selectedIndex, visibleCapacity } = params;
  const total = rows.length;
  const maxStart = Math.max(0, total - visibleCapacity);
  if (total <= visibleCapacity || itemRowIndices.length === 0) {
    return 0;
  }

  const safeSel = Math.max(0, Math.min(selectedIndex, itemRowIndices.length - 1));
  const selectedRow = itemRowIndices[safeSel] ?? 0;

  // Keep selected row comfortably positioned near the middle/top when scrolling down
  const anchor = Math.floor(visibleCapacity * 0.65);
  let start = Math.max(0, selectedRow - anchor);

  // If the first item of a category is right below its group header and we're near top, reveal header
  if (selectedRow === 1 && rows[0]?.kind === 'group') {
    start = 0;
  }

  return Math.min(maxStart, start);
}

/**
 * Computes 0-based vertical scrollbar thumb range `[thumbStart, thumbEnd]` inside `visibleCapacity`.
 */
export function computePopupScrollbar(
  totalRows: number,
  visibleCapacity: number,
  startIdx: number,
): { active: boolean; thumbStart: number; thumbEnd: number } {
  if (totalRows <= visibleCapacity || visibleCapacity <= 0) {
    return { active: false, thumbStart: 0, thumbEnd: 0 };
  }
  const thumbSize = Math.max(
    1,
    Math.min(visibleCapacity - 1, Math.round((visibleCapacity * visibleCapacity) / totalRows)),
  );
  const maxStart = Math.max(1, totalRows - visibleCapacity);
  const ratio = Math.max(0, Math.min(1, startIdx / maxStart));
  const thumbStart = Math.round(ratio * (visibleCapacity - thumbSize));
  return {
    active: true,
    thumbStart,
    thumbEnd: thumbStart + thumbSize - 1,
  };
}

import { BUILT_IN_GIT_COMMAND_DEFS } from '../../git/index.js';

export interface CompletionCandidate {
  command: string;
  source: 'tui' | 'internal' | 'project' | 'builtin' | 'git' | 'native';
  description?: string;
}

export interface CompletionResult {
  /** Updated input text after applying the best completion (or unchanged if none). */
  nextInput: string;
  /** Matching completion candidates sorted deterministically. */
  matches: CompletionCandidate[];
  /** Inline ghost suffix hint for the top match (when input is a strict prefix). */
  ghostSuffix: string;
  /** True when the input was expanded by Tab completion. */
  applied: boolean;
}

export const BUILTIN_TUI_COMMANDS: readonly CompletionCandidate[] = [
  { command: 'help', source: 'tui', description: 'Show TUI & OXE commands' },
  { command: 'clear', source: 'tui', description: 'Clear output panel' },
  { command: 'exit', source: 'tui', description: 'Exit OXE TUI (Ctrl+D)' },
  { command: 'runtime', source: 'internal', description: 'Show active runtime info' },
  { command: 'adapters', source: 'internal', description: 'List registered runtime adapters' },
  { command: 'config', source: 'internal', description: 'Show project configuration' },
  { command: 'native', source: 'native', description: 'Execute a native binary directly' },
];

export const BUILTIN_GIT_COMPLETIONS: readonly CompletionCandidate[] =
  BUILT_IN_GIT_COMMAND_DEFS.map((def) => ({
    command: def.name,
    source: 'git' as const,
    description: def.description,
  }));

function longestCommonPrefix(values: readonly string[]): string {
  if (values.length === 0) {
    return '';
  }
  let prefix = values[0]!;
  for (let i = 1; i < values.length; i += 1) {
    const current = values[i]!;
    let j = 0;
    while (j < prefix.length && j < current.length && prefix[j] === current[j]) {
      j += 1;
    }
    prefix = prefix.slice(0, j);
    if (prefix.length === 0) {
      break;
    }
  }
  return prefix;
}

/**
 * Merges runtime commands, project custom commands, optional built-in Git commands,
 * and built-in TUI/internal commands without duplicates (project > git > builtin > internal/tui).
 */
export function buildCompletionCatalog(
  runtimeCommands: readonly Array<{
    command: string;
    source: 'project' | 'builtin';
    description?: string;
  }>[number][],
  options: { includeGit?: boolean } = {},
): CompletionCandidate[] {
  const map = new Map<string, CompletionCandidate>();

  for (const item of BUILTIN_TUI_COMMANDS) {
    map.set(item.command, item);
  }

  for (const cmd of runtimeCommands) {
    if (cmd.source === 'builtin') {
      const existing = map.get(cmd.command);
      if (!existing || existing.source === 'tui') {
        map.set(cmd.command, {
          command: cmd.command,
          source: 'builtin',
          description: cmd.description ?? existing?.description,
        });
      }
    }
  }

  if (options.includeGit) {
    for (const gitItem of BUILTIN_GIT_COMPLETIONS) {
      map.set(gitItem.command, gitItem);
    }
  }

  for (const cmd of runtimeCommands) {
    if (cmd.source === 'project') {
      const existing = map.get(cmd.command);
      map.set(cmd.command, {
        command: cmd.command,
        source: 'project',
        description: cmd.description ?? existing?.description,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.command.localeCompare(b.command));
}

/**
 * Computes inline ghost suggestions and Tab-completion result for the first command token
 * (optionally allowing a leading `oxe ` prefix).
 */
export function computeCommandCompletion(
  input: string,
  catalog: readonly CompletionCandidate[],
): CompletionResult {
  const leadingSpacesMatch = /^\s*/.exec(input);
  const leadingSpaces = leadingSpacesMatch ? leadingSpacesMatch[0] : '';
  const trimmedStart = input.slice(leadingSpaces.length);

  let prefixBeforeToken = leadingSpaces;
  let rest = trimmedStart;

  if (rest.startsWith('oxe ')) {
    prefixBeforeToken += 'oxe ';
    rest = rest.slice(4);
    const extraSpaces = /^\s*/.exec(rest)?.[0] ?? '';
    prefixBeforeToken += extraSpaces;
    rest = rest.slice(extraSpaces.length);
  }

  // Only complete the command token (once a space appears after it, user is typing native args)
  if (rest.length === 0 || /\s/.test(rest)) {
    return {
      nextInput: input,
      matches: rest.length === 0 ? [...catalog] : [],
      ghostSuffix: '',
      applied: false,
    };
  }

  const lower = rest.toLowerCase();
  const matches = catalog.filter((item) => item.command.toLowerCase().startsWith(lower));

  if (matches.length === 0) {
    return {
      nextInput: input,
      matches: [],
      ghostSuffix: '',
      applied: false,
    };
  }

  const top = matches[0]!;
  const ghostSuffix =
    top.command.length > rest.length ? top.command.slice(rest.length) : '';

  if (matches.length === 1) {
    const nextInput = `${prefixBeforeToken}${top.command} `;
    return {
      nextInput,
      matches,
      ghostSuffix,
      applied: nextInput !== input,
    };
  }

  const common = longestCommonPrefix(matches.map((m) => m.command));
  if (common.length > rest.length) {
    const nextInput = `${prefixBeforeToken}${common}`;
    return {
      nextInput,
      matches,
      ghostSuffix,
      applied: true,
    };
  }

  return {
    nextInput: input,
    matches,
    ghostSuffix,
    applied: false,
  };
}

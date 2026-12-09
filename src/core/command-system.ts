import { INTERNAL_COMMANDS } from './parser/types.js';

/**
 * OXE Command System — single source of truth for command resolution priority.
 *
 * Priority order (highest → lowest) for a bare command token `oxe <cmd> [args...]`:
 *
 *   0. Explicit native passthrough  `oxe native <exe> [args...]`  (always wins, bypasses everything)
 *   1. Internal OXE commands        `init | runtime | adapters | config | help | version | commands`
 *                                   (unless escaped with `oxe -- <cmd>`)
 *   2. Project custom commands      `oxe.config.json -> commands` (highest for runtime/git overlap)
 *   3. Built-in Git                 `add | commit | push | status | git | ...` (26 cmds, works without config)
 *   4. Built-in adapter mapping     `adapter.getBuiltInMappings()` (e.g. node `build`, `test`, `server`)
 *   5. Adapter default fallback     `adapter.resolveDefaultMapping()` (passthrough to runtime binary)
 *
 * Escape hatch: `oxe -- <cmd> [args...]` skips internal + git layers. A matching project
 * custom command still wins; otherwise it goes to the adapter (layer 4/5). Use it when a
 * git/internal name collides with your runtime command — e.g. `oxe -- add express` runs
 * `npm add express` instead of `git add express` (unless project config defines `add`).
 *
 * Conflict rules (same name, different layer):
 * - Project commands shadow git + builtin adapter commands (by design, for overrides).
 * - Git shadows builtin adapter commands (only overlap today is `add`; git wins).
 * - Internal commands shadow everything except explicit `native` and `--` escape.
 * - `native` as a project/adapter command name is shadowed by the native passthrough
 *   unless escaped (`oxe -- native ...`).
 */

export type CommandLayer =
  | 'native'
  | 'internal'
  | 'project'
  | 'git'
  | 'builtin'
  | 'adapter-default';

export interface CommandPriorityEntry {
  /** 0 = highest priority. */
  priority: number;
  layer: CommandLayer;
  label: string;
  description: string;
  example: string;
}

export const COMMAND_PRIORITY_TABLE: readonly CommandPriorityEntry[] = [
  {
    priority: 0,
    layer: 'native',
    label: 'Native passthrough',
    description: 'Explicit `oxe native <exe> [args...]` — bypasses all translation',
    example: 'oxe native npm install express',
  },
  {
    priority: 1,
    layer: 'internal',
    label: 'Internal OXE',
    description: 'Built-in OXE CLI commands (init, runtime, adapters, config, help, version, commands)',
    example: 'oxe runtime --check',
  },
  {
    priority: 2,
    layer: 'project',
    label: 'Project custom',
    description: '`oxe.config.json -> commands` — overrides git & builtin adapter commands',
    example: 'oxe deploy  (defined in oxe.config.json)',
  },
  {
    priority: 3,
    layer: 'git',
    label: 'Built-in Git',
    description: '26 universal Git commands — work in any repo, no config needed',
    example: 'oxe commit "feat: x"  (auto git add -A)',
  },
  {
    priority: 4,
    layer: 'builtin',
    label: 'Adapter builtin',
    description: 'Runtime adapter built-in mappings (node, composer, rust, go, python)',
    example: 'oxe build --release  (node adapter)',
  },
  {
    priority: 5,
    layer: 'adapter-default',
    label: 'Adapter default',
    description: 'Adapter fallback — forwards unknown commands to the runtime binary',
    example: 'oxe artisan migrate  (composer adapter)',
  },
] as const;

export interface CommandConflict {
  command: string;
  winner: CommandLayer;
  shadowed: CommandLayer[];
  /** Human-readable explanation for help / `oxe commands` output. */
  message: string;
  /** Suggested escape hatch when the shadowed layer is what the user likely wants. */
  hint?: string;
}

export interface CommandResolution {
  command: string;
  layer: CommandLayer;
  priority: number;
  /** Layers that also define this command but lose to `layer`. */
  shadowed: CommandLayer[];
  conflict?: CommandConflict;
}

/** Reserved names that always resolve to internal/native layers (unless escaped). */
export const RESERVED_COMMAND_NAMES: readonly string[] = [...INTERNAL_COMMANDS, 'native', 'tui'];

export function isReservedCommandName(name: string): boolean {
  return (RESERVED_COMMAND_NAMES as readonly string[]).includes(name);
}

export function isInternalCommandName(name: string): boolean {
  return (INTERNAL_COMMANDS as readonly string[]).includes(name);
}

/**
 * Detects same-name conflicts across layers.
 *
 * @param projectCommands  Keys of `oxe.config.json -> commands`
 * @param builtinCommands  Keys of the active adapter's `getBuiltInMappings()`
 * @param gitCommands      Built-in Git command names + aliases (lowercase)
 */
export function detectCommandConflicts(params: {
  projectCommands?: readonly string[];
  builtinCommands?: readonly string[];
  gitCommands?: readonly string[];
}): CommandConflict[] {
  const project = new Set((params.projectCommands ?? []).map((c) => c.toLowerCase()));
  const builtin = new Set((params.builtinCommands ?? []).map((c) => c.toLowerCase()));
  const git = new Set((params.gitCommands ?? []).map((c) => c.toLowerCase()));

  const conflicts: CommandConflict[] = [];
  const allNames = new Set<string>([...project, ...builtin, ...git]);

  for (const name of allNames) {
    const layers: CommandLayer[] = [];
    if (project.has(name)) layers.push('project');
    if (git.has(name)) layers.push('git');
    if (builtin.has(name)) layers.push('builtin');

    // Internal / native shadowing is handled separately (they win over all three)
    if (isReservedCommandName(name)) {
      const shadowed = layers;
      if (shadowed.length > 0) {
        const winner: CommandLayer = name === 'native' ? 'native' : 'internal';
        conflicts.push({
          command: name,
          winner,
          shadowed,
          message: `"${name}" is a reserved ${winner} command — your ${shadowed.join('/')} definition is shadowed. Use "oxe -- ${name} ..." to run the ${shadowed[0]} version.`,
          hint: `oxe -- ${name} ...`,
        });
      }
      continue;
    }

    if (layers.length <= 1) {
      continue;
    }

    // Priority within runtime/git/builtin: project > git > builtin
    const winner = layers[0]!;
    const shadowed = layers.slice(1);
    let message: string;
    let hint: string | undefined;

    if (winner === 'project' && shadowed.includes('git')) {
      message = `"${name}" — project custom command overrides built-in Git. Use "oxe git ${name} ..." for native git or rename your custom command.`;
      hint = `oxe git ${name} ...`;
    } else if (winner === 'project' && shadowed.includes('builtin')) {
      message = `"${name}" — project custom command overrides adapter builtin (by design). Remove it from oxe.config.json to use the builtin.`;
    } else if (winner === 'git' && shadowed.includes('builtin')) {
      message = `"${name}" — built-in Git shadows adapter builtin. Use "oxe -- ${name} ..." to run the adapter version.`;
      hint = `oxe -- ${name} ...`;
    } else {
      message = `"${name}" — ${winner} shadows ${shadowed.join(', ')}.`;
    }

    conflicts.push({ command: name, winner, shadowed, message, hint });
  }

  // Sort deterministically by command name
  conflicts.sort((a, b) => a.command.localeCompare(b.command));
  return conflicts;
}

/**
 * Resolves which layer wins for a single command token (without executing it).
 * Mirrors the actual runtime precedence in `CommandParser` → `resolveBuiltInGitPlan`
 * → `TranslationEngine.resolveMapping`.
 */
export function resolveCommandLayer(params: {
  command: string;
  escaped?: boolean;
  isNativePassthrough?: boolean;
  projectCommands?: readonly string[];
  builtinCommands?: readonly string[];
  gitCommands?: readonly string[];
}): CommandResolution {
  const command = params.command;
  const lower = command.toLowerCase();
  const escaped = Boolean(params.escaped);

  if (params.isNativePassthrough) {
    return { command, layer: 'native', priority: 0, shadowed: [] };
  }

  if (!escaped && isInternalCommandName(command)) {
    const shadowed: CommandLayer[] = [];
    if ((params.projectCommands ?? []).some((c) => c.toLowerCase() === lower)) shadowed.push('project');
    if ((params.gitCommands ?? []).some((c) => c.toLowerCase() === lower)) shadowed.push('git');
    if ((params.builtinCommands ?? []).some((c) => c.toLowerCase() === lower)) shadowed.push('builtin');
    const conflict: CommandConflict | undefined =
      shadowed.length > 0
        ? {
            command,
            winner: 'internal',
            shadowed,
            message: `"${command}" is an internal OXE command — ${shadowed.join('/')} definition is shadowed. Use "oxe -- ${command} ..." to bypass.`,
            hint: `oxe -- ${command} ...`,
          }
        : undefined;
    return { command, layer: 'internal', priority: 1, shadowed, conflict };
  }

  if (!escaped && command === 'native') {
    return { command, layer: 'native', priority: 0, shadowed: [] };
  }

  const inProject = (params.projectCommands ?? []).some((c) => c.toLowerCase() === lower);
  const inGit = !escaped && (params.gitCommands ?? []).some((c) => c.toLowerCase() === lower);
  const inBuiltin = (params.builtinCommands ?? []).some((c) => c.toLowerCase() === lower);

  if (inProject) {
    const shadowed: CommandLayer[] = [];
    if (inGit) shadowed.push('git');
    if (inBuiltin) shadowed.push('builtin');
    const conflict: CommandConflict | undefined =
      shadowed.length > 0
        ? {
            command,
            winner: 'project',
            shadowed,
            message: `"${command}" — project custom command overrides ${shadowed.join(', ')}.`,
          }
        : undefined;
    return { command, layer: 'project', priority: 2, shadowed, conflict };
  }

  if (inGit) {
    const shadowed: CommandLayer[] = inBuiltin ? ['builtin'] : [];
    const conflict: CommandConflict | undefined =
      shadowed.length > 0
        ? {
            command,
            winner: 'git',
            shadowed,
            message: `"${command}" — built-in Git shadows adapter builtin. Use "oxe -- ${command} ..." for the adapter version.`,
            hint: `oxe -- ${command} ...`,
          }
        : undefined;
    return { command, layer: 'git', priority: 3, shadowed, conflict };
  }

  if (inBuiltin) {
    return { command, layer: 'builtin', priority: 4, shadowed: [] };
  }

  // Unknown command falls through to adapter-default (or "not found" error if adapter has no default)
  return { command, layer: 'adapter-default', priority: 5, shadowed: [] };
}

/** Formats the priority table for CLI `--help` and TUI `/help` output. */
export function formatCommandPriorityTable(): string {
  const lines = ['Command resolution priority (highest → lowest):'];
  for (const entry of COMMAND_PRIORITY_TABLE) {
    lines.push(`  ${entry.priority}. ${entry.label.padEnd(20, ' ')} ${entry.example}`);
  }
  lines.push('  Escape hatch: `oxe -- <cmd>` skips internal + git (project custom commands still win).');
  lines.push('  Native hatch: `oxe native <exe> [args...]` bypasses all translation.');
  return lines.join('\n');
}

/** Formats conflicts for `oxe commands` / `oxe config --validate` output. */
export function formatCommandConflicts(conflicts: readonly CommandConflict[]): string[] {
  if (conflicts.length === 0) {
    return ['No command name conflicts detected.'];
  }
  return conflicts.map((c) => {
    const hint = c.hint ? `  → Try: ${c.hint}` : '';
    return `⚠ ${c.message}${hint}`;
  });
}

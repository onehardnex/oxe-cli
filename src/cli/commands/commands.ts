import {
  COMMAND_PRIORITY_TABLE,
  detectCommandConflicts,
  formatCommandConflicts,
  formatCommandPriorityTable,
} from '../../core/command-system.js';
import { BUILT_IN_GIT_COMMAND_DEFS } from '../../git/index.js';
import { hasFlag, type InternalCommandContext } from './adapters.js';

/**
 * `oxe commands [--json] [--conflicts]`
 *
 * Lists every command layer (internal, project, git, adapter builtin) with its
 * resolution priority and flags same-name conflicts (e.g. git `add` vs adapter `add`).
 */
export async function runCommandsCommand(ctx: InternalCommandContext): Promise<number> {
  const asJson = hasFlag(ctx.args, '--json');
  const conflictsOnly = hasFlag(ctx.args, '--conflicts');

  const activeRuntimeId = ctx.runtimeOverride ?? ctx.config?.runtime.adapter;
  const adapter = activeRuntimeId ? ctx.registry.get(activeRuntimeId) : undefined;

  const matchesConfig =
    ctx.config !== undefined &&
    (!ctx.runtimeOverride ||
      ctx.registry.resolveCanonicalId(ctx.runtimeOverride) ===
        ctx.registry.resolveCanonicalId(ctx.config.runtime.adapter));

  const runtimeOptions = {
    packageManager: matchesConfig ? ctx.config?.runtime.packageManager : undefined,
    executable: matchesConfig ? ctx.config?.runtime.executable : undefined,
    ...(matchesConfig && ctx.config?.runtime.options
      ? { options: ctx.config.runtime.options }
      : {}),
  };

  const builtinCommands = adapter
    ? Object.keys(adapter.getBuiltInMappings(runtimeOptions))
    : [];
  const projectCommands = matchesConfig && ctx.config ? Object.keys(ctx.config.commands) : [];
  const gitCommands = BUILT_IN_GIT_COMMAND_DEFS.flatMap((d) => [
    d.name,
    ...(d.aliases ?? []),
  ]);

  const conflicts = detectCommandConflicts({
    projectCommands,
    builtinCommands,
    gitCommands,
  });

  const available = adapter
    ? ctx.translator.listAvailableCommands(adapter.id, ctx.config, runtimeOptions)
    : [];

  if (asJson) {
    ctx.stdout.write(
      `${JSON.stringify(
        {
          cwd: ctx.cwd,
          activeRuntime: activeRuntimeId ?? null,
          adapterId: adapter?.id ?? null,
          priority: COMMAND_PRIORITY_TABLE,
          projectCommands,
          builtinCommands,
          gitCommands: BUILT_IN_GIT_COMMAND_DEFS.map((d) => d.name),
          available,
          conflicts,
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  const lines: string[] = [];

  if (!conflictsOnly) {
    lines.push('OXE Commands — resolution priority & available commands', '');
    lines.push(formatCommandPriorityTable(), '');

    if (adapter) {
      lines.push(`Active adapter: ${adapter.id} (${adapter.name})`, '');
      lines.push(`Available commands (${available.length}):`);
      for (const cmd of available) {
        const badge = cmd.source === 'project' ? '[project]' : '[builtin]';
        const desc = cmd.description ? ` — ${cmd.description}` : '';
        lines.push(`  oxe ${cmd.command.padEnd(16, ' ')} ${badge}${desc}`);
      }
      lines.push('');
    } else {
      lines.push('No active runtime adapter configured.');
      lines.push('Run "oxe init" to configure oxe.config.json, or pass "--runtime <adapter>".', '');
    }

    lines.push(`Built-in Git (${BUILT_IN_GIT_COMMAND_DEFS.length} commands, no config needed):`);
    for (const def of BUILT_IN_GIT_COMMAND_DEFS) {
      const aliases = def.aliases ? ` (${def.aliases.join(', ')})` : '';
      lines.push(`  oxe ${def.name.padEnd(16, ' ')} [git] ${def.description}${aliases}`);
    }
    lines.push('');
  }

  lines.push(`Name conflicts (${conflicts.length}):`);
  for (const line of formatCommandConflicts(conflicts)) {
    lines.push(`  ${line}`);
  }
  lines.push('');

  ctx.stdout.write(lines.join('\n'));
  return 0;
}

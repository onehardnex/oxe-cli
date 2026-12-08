import { hasFlag, type InternalCommandContext } from './adapters.js';

export async function runRuntimeCommand(ctx: InternalCommandContext): Promise<number> {
  const asJson = hasFlag(ctx.args, '--json');
  const checkBinary = hasFlag(ctx.args, '--check');
  const showCommands = hasFlag(ctx.args, '--commands');

  const activeRuntimeId = ctx.runtimeOverride ?? ctx.config?.runtime.adapter;
  const source = ctx.runtimeOverride
    ? 'cli-flag'
    : ctx.config?.runtime.adapter
      ? 'project-config'
      : 'none';

  const adapter = activeRuntimeId ? ctx.registry.get(activeRuntimeId) : undefined;
  const matchesConfig =
    ctx.config !== undefined &&
    (!ctx.runtimeOverride ||
      ctx.registry.resolveCanonicalId(ctx.runtimeOverride) ===
        ctx.registry.resolveCanonicalId(ctx.config.runtime.adapter));

  const packageManager = matchesConfig ? ctx.config?.runtime.packageManager : undefined;
  const executableOverride = matchesConfig ? ctx.config?.runtime.executable : undefined;
  const runtimeOptions = {
    packageManager,
    executable: executableOverride,
    ...(matchesConfig && ctx.config?.runtime.options
      ? { options: ctx.config.runtime.options }
      : {}),
  };

  const executable = adapter ? adapter.getExecutable(runtimeOptions) : undefined;
  const validation =
    checkBinary && adapter
      ? await adapter.validateRuntime({ cwd: ctx.cwd, runtimeOptions })
      : undefined;

  const commands =
    showCommands && adapter
      ? ctx.translator.listAvailableCommands(adapter.id, ctx.config, runtimeOptions)
      : undefined;

  const detectedCandidates = !activeRuntimeId ? await ctx.detector.detect(ctx.cwd) : undefined;

  const payload = {
    cwd: ctx.cwd,
    activeRuntime: activeRuntimeId ?? null,
    canonicalAdapterId: adapter?.id ?? null,
    adapterName: adapter?.name ?? null,
    adapterRegistered: adapter !== undefined,
    source,
    packageManager: packageManager ?? null,
    executable: executable ?? null,
    configPath: ctx.configPath ?? null,
    ...(validation ? { validation } : {}),
    ...(commands ? { commands } : {}),
    ...(detectedCandidates
      ? {
          detectedCandidates: detectedCandidates.map((c) => ({
            adapterId: c.adapterId,
            adapterName: c.adapterName,
            confidence: c.result.confidence,
            packageManager: c.result.packageManager ?? null,
            matchedFiles: c.result.matchedFiles,
          })),
        }
      : {}),
  };

  if (asJson) {
    ctx.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return validation && !validation.valid ? 127 : 0;
  }

  const lines = [
    'Active Runtime',
    '',
    `Working Directory: ${ctx.cwd}`,
    `Runtime          : ${activeRuntimeId ?? '(none configured)'}`,
    `Source           : ${source}`,
    `Adapter Status   : ${
      !activeRuntimeId
        ? 'unconfigured'
        : adapter
          ? `registered (${adapter.name} v${adapter.version})`
          : 'not registered'
    }`,
    ...(packageManager ? [`Package Manager  : ${packageManager}`] : []),
    ...(executable ? [`Executable       : ${executable}`] : []),
    ...(ctx.configPath ? [`Config File      : ${ctx.configPath}`] : []),
  ];

  if (validation) {
    lines.push(
      `Executable Check : ${
        validation.valid
          ? `available${validation.version ? ` (${validation.version})` : ''}`
          : `missing/invalid — ${validation.message ?? 'unavailable'}`
      }`,
    );
    if (!validation.valid && validation.hint) {
      lines.push(`Hint             : ${validation.hint}`);
    }
  }

  if (detectedCandidates && detectedCandidates.length > 0) {
    lines.push('', 'Detected Project Candidates:');
    for (const candidate of detectedCandidates) {
      const pct = Math.round(candidate.result.confidence * 100);
      const pmNote = candidate.result.packageManager
        ? ` · pm: ${candidate.result.packageManager}`
        : '';
      lines.push(
        `  - ${candidate.adapterName} (${candidate.adapterId}) [${pct}%] — ${candidate.result.matchedFiles.join(', ')}${pmNote}`,
      );
    }
    lines.push('', 'Tip: Run "oxe init" to save your runtime selection to oxe.config.json.');
  } else if (!activeRuntimeId) {
    lines.push('', 'Tip: Run "oxe init" to configure oxe.config.json or pass "--runtime <adapter>".');
  }

  if (commands && commands.length > 0) {
    lines.push('', `Available Commands (${commands.length}):`);
    for (const cmd of commands) {
      const badge = cmd.source === 'project' ? '[project]' : '[builtin]';
      const desc = cmd.description ? ` — ${cmd.description}` : '';
      lines.push(`  oxe ${cmd.command.padEnd(13, ' ')} ${badge}${desc}`);
    }
  }

  lines.push('');
  ctx.stdout.write(lines.join('\n'));
  return validation && !validation.valid ? 127 : 0;
}

import fs from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { NODE_PACKAGE_MANAGERS, PYTHON_PACKAGE_MANAGERS } from '../../adapters/index.js';
import { OxeError, OxeErrorCode } from '../../core/errors/index.js';
import { OXE_CONFIG_FILENAME } from '../../core/version.js';
import {
  getOptionValue,
  hasFlag,
  type InternalCommandContext,
  type PromptChoice,
  type PromptDriver,
  type WritableOutput,
} from './adapters.js';

const PACKAGE_MANAGER_CHOICES: Record<string, readonly string[]> = {
  node: NODE_PACKAGE_MANAGERS,
  python: PYTHON_PACKAGE_MANAGERS,
};

export function createReadlinePromptDriver(stdout: WritableOutput): PromptDriver {
  return {
    async select<T extends string>(
      message: string,
      choices: readonly PromptChoice<T>[],
      defaultValue?: T,
    ): Promise<T> {
      const defaultIdx = Math.max(
        0,
        defaultValue ? choices.findIndex((c) => c.value === defaultValue) : 0,
      );

      stdout.write(`\n${message}\n`);
      choices.forEach((choice, idx) => {
        const marker = idx === defaultIdx ? '*' : ' ';
        const hint = choice.hint ? ` (${choice.hint})` : '';
        stdout.write(`  ${marker} [${idx + 1}] ${choice.label}${hint}\n`);
      });

      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        while (true) {
          const raw = (await rl.question(`Select [1-${choices.length}] (default ${defaultIdx + 1}): `)).trim();
          if (raw === '') {
            return choices[defaultIdx]!.value;
          }
          const num = Number.parseInt(raw, 10);
          if (Number.isInteger(num) && num >= 1 && num <= choices.length) {
            return choices[num - 1]!.value;
          }
          const byValue = choices.find((c) => c.value.toLowerCase() === raw.toLowerCase());
          if (byValue) {
            return byValue.value;
          }
          stdout.write(`Invalid selection "${raw}". Please enter a number between 1 and ${choices.length}.\n`);
        }
      } finally {
        rl.close();
      }
    },

    async confirm(message: string, defaultValue = false): Promise<boolean> {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const hint = defaultValue ? '[Y/n]' : '[y/N]';
      try {
        const raw = (await rl.question(`${message} ${hint} `)).trim().toLowerCase();
        if (raw === '') {
          return defaultValue;
        }
        return raw === 'y' || raw === 'yes';
      } finally {
        rl.close();
      }
    },
  };
}

/**
 * Full 9-step OXE Project Initialization flow (`oxe init`) implementing PRD Section 9.1.
 *
 * Flags:
 *   --runtime, -r <adapter>           Explicitly select runtime adapter
 *   --pm, --package-manager <tool>    Select package manager (for node / python)
 *   --force                           Overwrite existing oxe.config.json
 *   --yes, -y                         Accept detected defaults non-interactively
 *   --skip-check                      Skip live runtime executable probe
 *   --json                            Output initialization summary as JSON
 */
export async function runInitCommand(ctx: InternalCommandContext): Promise<number> {
  const asJson = hasFlag(ctx.args, '--json');
  const force = hasFlag(ctx.args, '--force', '-f');
  const autoYes = ctx.yes || hasFlag(ctx.args, '--yes', '-y');
  const skipCheck = hasFlag(ctx.args, '--skip-check');
  const requestedRuntime =
    getOptionValue(ctx.args, ['--runtime', '-r']) ?? ctx.runtimeOverride;
  const requestedPm = getOptionValue(ctx.args, ['--pm', '--package-manager']);

  // Step 2: Inspect project directory
  if (!fs.existsSync(ctx.cwd) || !fs.statSync(ctx.cwd).isDirectory()) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Project directory does not exist: ${ctx.cwd}`,
      hint: 'Verify the path passed to "--cwd".',
    });
  }

  const allAdapters = ctx.registry.list();
  if (allAdapters.length === 0) {
    throw new OxeError({
      code: OxeErrorCode.ADAPTER_NOT_REGISTERED,
      message: 'Cannot initialize project: no runtime adapters are registered.',
      hint: 'Register at least one RuntimeAdapter before running "oxe init".',
    });
  }

  const prompt: PromptDriver | undefined =
    ctx.prompt ?? (ctx.isTTY && !asJson ? createReadlinePromptDriver(ctx.stdout) : undefined);

  const targetConfigPath = ctx.configManager.resolveConfigPath(ctx.cwd, ctx.explicitConfigPath);
  const alreadyExists = fs.existsSync(targetConfigPath);
  let allowOverwrite = force;

  if (alreadyExists && !allowOverwrite) {
    if (prompt && !autoYes) {
      allowOverwrite = await prompt.confirm(
        `${OXE_CONFIG_FILENAME} already exists at ${targetConfigPath}. Overwrite?`,
        false,
      );
      if (!allowOverwrite) {
        ctx.stdout.write('Initialization cancelled. Existing configuration was not modified.\n');
        return 0;
      }
    } else {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Configuration file already exists: ${targetConfigPath}`,
        hint: 'Run "oxe init --force" to overwrite the existing file.',
        details: { filePath: targetConfigPath },
      });
    }
  }

  // Step 3: Detect runtimes from project files
  const candidates = await ctx.detector.detect(ctx.cwd);
  const candidateMap = new Map(candidates.map((c) => [c.adapterId, c]));

  // Step 4: Display candidate runtimes (in human mode)
  if (!asJson && !ctx.quiet) {
    ctx.stdout.write(`Inspecting project directory: ${ctx.cwd}\n`);
    if (candidates.length > 0) {
      ctx.stdout.write(`\nDetected runtime candidate(s):\n`);
      for (const candidate of candidates) {
        const pct = Math.round(candidate.result.confidence * 100);
        const pmInfo = candidate.result.packageManager
          ? ` · suggested pm: ${candidate.result.packageManager}`
          : '';
        ctx.stdout.write(
          `  • ${candidate.adapterName} (${candidate.adapterId}) — ${pct}% [${candidate.result.matchedFiles.join(', ')}]${pmInfo}\n`,
        );
      }
    } else {
      ctx.stdout.write('\nNo runtime indicator files were automatically detected.\n');
    }
  }

  // Step 5: Choose runtime
  let selectedAdapterId: string;
  if (requestedRuntime) {
    const resolved = ctx.registry.resolve(requestedRuntime);
    selectedAdapterId = resolved.id;
  } else if (candidates.length === 1 && autoYes) {
    selectedAdapterId = candidates[0]!.adapterId;
  } else if (candidates.length > 1 && autoYes) {
    selectedAdapterId = candidates[0]!.adapterId;
    if (!asJson && !ctx.quiet) {
      ctx.stdout.write(
        `\nMultiple runtimes detected; selecting highest-confidence candidate "${selectedAdapterId}" (--yes).\n`,
      );
    }
  } else if (prompt) {
    const choices: PromptChoice<string>[] = [
      ...candidates.map((c) => ({
        value: c.adapterId,
        label: `${c.adapterName} (${c.adapterId})`,
        hint: `detected ${Math.round(c.result.confidence * 100)}% via ${c.result.matchedFiles.join(', ')}`,
      })),
      ...allAdapters
        .filter((a) => !candidateMap.has(a.id))
        .map((a) => ({
          value: a.id,
          label: `${a.name} (${a.id})`,
          hint: a.metadata.defaultExecutable,
        })),
    ];

    selectedAdapterId = await prompt.select(
      candidates.length > 1
        ? 'Multiple runtimes detected. Choose the primary runtime adapter:'
        : 'Choose the runtime adapter for this project:',
      choices,
      candidates[0]?.adapterId ?? choices[0]?.value,
    );
  } else if (candidates.length === 1) {
    selectedAdapterId = candidates[0]!.adapterId;
  } else if (candidates.length > 1) {
    const ids = candidates.map((c) => c.adapterId).join(', ');
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: `Multiple runtimes detected (${ids}) in non-interactive mode.`,
      hint: `Specify an explicit runtime with "oxe init --runtime <id>" (or pass "--yes" to accept "${candidates[0]!.adapterId}").`,
      details: { candidates: candidates.map((c) => c.adapterId) },
    });
  } else {
    throw new OxeError({
      code: OxeErrorCode.UNSUPPORTED_RUNTIME,
      message: 'Could not auto-detect a runtime in this directory.',
      hint: `Specify a runtime explicitly: oxe init --runtime <${ctx.registry.listIds().join('|')}>`,
    });
  }

  const selectedAdapter = ctx.registry.resolve(selectedAdapterId);
  const matchedCandidate = candidateMap.get(selectedAdapter.id);

  // Step 6: Choose package manager if the runtime supports multiple options
  const pmOptions = PACKAGE_MANAGER_CHOICES[selectedAdapter.id];
  let selectedPm: string | undefined;

  if (requestedPm) {
    const normalizedPm = requestedPm.trim().toLowerCase();
    const allowed = pmOptions ?? selectedAdapter.metadata.supportedTools;
    if (allowed.length > 0 && !allowed.map((x) => x.toLowerCase()).includes(normalizedPm)) {
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: `Unsupported package manager "${requestedPm}" for adapter "${selectedAdapter.id}".`,
        hint: `Allowed options: ${allowed.join(', ')}.`,
        details: { adapterId: selectedAdapter.id, packageManager: requestedPm, allowed },
      });
    }
    selectedPm = normalizedPm;
  } else if (pmOptions && pmOptions.length > 1) {
    const defaultPm = matchedCandidate?.result.packageManager ?? pmOptions[0]!;
    if (prompt && !autoYes) {
      selectedPm = await prompt.select(
        `Choose package manager for ${selectedAdapter.name}:`,
        pmOptions.map((tool) => ({
          value: tool,
          label: tool,
          hint: tool === matchedCandidate?.result.packageManager ? 'detected' : undefined,
        })),
        defaultPm,
      );
    } else {
      selectedPm = defaultPm;
    }
  } else if (matchedCandidate?.result.packageManager && selectedAdapter.id === 'composer') {
    selectedPm = 'composer';
  }

  // Step 7: Create & save oxe.config.json
  const newConfig = ctx.configManager.createDefaultConfig({
    adapter: selectedAdapter.id,
    ...(selectedPm ? { packageManager: selectedPm } : {}),
    commands: {},
  });

  const saved = ctx.configManager.save(ctx.cwd, newConfig, {
    configPath: ctx.explicitConfigPath,
    overwrite: allowOverwrite,
  });

  // Step 8: Re-read & validate configuration against schema + adapter registry
  const reloaded = ctx.configManager.loadRequired(ctx.cwd, ctx.explicitConfigPath);
  const report = ctx.configManager.validateWithRegistry(reloaded.config, ctx.registry);
  if (!report.valid) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Generated configuration failed validation: ${saved.filePath}`,
      hint: report.errors.map((e) => `- ${e}`).join('\n'),
      details: { errors: report.errors },
    });
  }

  const runtimeProbe = skipCheck
    ? undefined
    : await selectedAdapter.validateRuntime({
        cwd: ctx.cwd,
        runtimeOptions: { packageManager: selectedPm },
      });

  // Step 9: Report ready status
  if (asJson) {
    ctx.stdout.write(
      `${JSON.stringify(
        {
          created: true,
          overwritten: alreadyExists,
          path: saved.filePath,
          config: reloaded.config,
          detectedCandidates: candidates.map((c) => ({
            adapterId: c.adapterId,
            confidence: c.result.confidence,
            matchedFiles: c.result.matchedFiles,
            packageManager: c.result.packageManager ?? null,
          })),
          ...(runtimeProbe ? { runtimeValidation: runtimeProbe } : {}),
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  const lines = [
    '',
    `✓ ${alreadyExists ? 'Updated' : 'Created'} ${saved.filePath}`,
    `  Runtime        : ${selectedAdapter.name} (${selectedAdapter.id})`,
    ...(selectedPm ? [`  Package Manager: ${selectedPm}`] : []),
    `  Config Status  : valid (schema v${reloaded.config.version})`,
  ];

  if (runtimeProbe) {
    if (runtimeProbe.valid) {
      lines.push(
        `  Executable     : ${runtimeProbe.executable}${runtimeProbe.version ? ` (${runtimeProbe.version})` : ' (ready)'}`,
      );
    } else {
      lines.push(`  Warning        : ${runtimeProbe.message ?? `Executable "${runtimeProbe.executable}" not found in PATH`}`);
    }
  }

  lines.push(
    '',
    'Project is ready to use OXE! Try:',
    '  oxe runtime --commands    View available commands for this runtime',
    '  oxe --dry-run build       Preview translated native build command',
    '  oxe                       Launch interactive TUI',
    '',
  );

  ctx.stdout.write(lines.join('\n'));
  return 0;
}

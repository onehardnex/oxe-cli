import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Command } from 'commander';
import { registerBuiltInAdapters } from '../adapters/index.js';
import { ProjectConfigManager } from '../config/index.js';
import {
  OxeError,
  OxeErrorCode,
  isOxeError,
} from '../core/errors/index.js';
import {
  CommandExecutor,
  type ExecutionHandle,
} from '../core/executor/index.js';
import {
  CommandParser,
  type ParsedCommand,
} from '../core/parser/index.js';
import { AdapterRegistry } from '../core/registry/index.js';
import {
  TranslationEngine,
  type ExecutionSpec,
} from '../core/translator/index.js';
import { OXE_NAME, OXE_VERSION } from '../core/version.js';
import { ProjectRuntimeDetector } from '../detection/index.js';
import {
  formatGitDryRunOutput,
  resolveBuiltInGitPlan,
  type GitExecutionPlan,
} from '../git/index.js';
import { Logger } from '../logger/index.js';
import type { TuiLaunchContext } from '../tui/types.js';
import {
  hasFlag,
  runAdaptersCommand,
  runCommandsCommand,
  runConfigCommand,
  runInitCommand,
  runRuntimeCommand,
  type InternalCommandContext,
  type PromptDriver,
  type WritableOutput,
} from './commands/index.js';

export interface CliStreams {
  stdout: WritableOutput;
  stderr: WritableOutput;
  isTTY?: boolean;
}

export interface CliDependencies {
  cwd?: string;
  registry?: AdapterRegistry;
  parser?: CommandParser;
  translator?: TranslationEngine;
  executor?: CommandExecutor;
  configManager?: ProjectConfigManager;
  detector?: ProjectRuntimeDetector;
  logger?: Logger;
  streams?: CliStreams;
  signal?: AbortSignal;
  prompt?: PromptDriver;
  confirm?: (spec: ExecutionSpec) => Promise<boolean> | boolean;
  onActiveHandle?: (handle: ExecutionHandle | undefined) => void;
  tuiLauncher?: (context: TuiLaunchContext) => Promise<number>;
}

/**
 * Builds the declarative Commander.js specification used for structured help & documentation.
 * Actual argument parsing for execution goes through `CommandParser` so runtime flags
 * (e.g. `--port=3000`, `--release`, `--help`) are preserved verbatim for native runtimes.
 */
export function createProgram(): Command {
  const program = new Command();

  program
    .name('oxe')
    .description(
      `${OXE_NAME} — Unified command translation layer & TUI for multi-runtime projects.\n` +
        'One Interface. Multiple Runtimes. Native Execution.',
    )
    .version(OXE_VERSION, '-v, --version', 'Display the OXE CLI version')
    .usage('[global-options] [command] [args...]')
    .option('--cwd <dir>', 'Run OXE in the specified project directory')
    .option('-r, --runtime <adapter>', 'Override the active runtime adapter ID')
    .option('-c, --config <path>', 'Path to configuration file (relative to project root)')
    .option('--dry-run', 'Show the translated native command without executing it')
    .option('--verbose', 'Enable verbose diagnostic logging')
    .option('-q, --quiet', 'Suppress non-essential OXE status messages')
    .option('-y, --yes', 'Automatically confirm prompts and accept defaults')
    .enablePositionalOptions()
    .passThroughOptions()
    .allowUnknownOption(true);

  program
    .command('init')
    .description('Detect project runtime and create oxe.config.json')
    .option('-r, --runtime <adapter>', 'Explicitly choose the runtime adapter')
    .option('--pm, --package-manager <tool>', 'Select package manager (e.g. npm, pnpm, uv, poetry)')
    .option('-f, --force', 'Overwrite an existing oxe.config.json')
    .option('-y, --yes', 'Accept detected runtime and package manager defaults')
    .option('--skip-check', 'Skip probing native executable availability')
    .option('--json', 'Output initialization summary as JSON');

  program
    .command('runtime')
    .description('Display the active runtime, detected candidates, and adapter status')
    .option('--check', 'Validate that the native runtime executable is available in PATH')
    .option('--commands', 'List built-in and custom commands for the active runtime')
    .option('--json', 'Output runtime details as JSON');

  program
    .command('adapters [id]')
    .description('List registered runtime adapters or inspect built-in mappings for one adapter')
    .option('--detect', 'Run runtime detection in the current project directory')
    .option('--json', 'Output adapter metadata as JSON');

  program
    .command('config')
    .description('Display the loaded project configuration (env values redacted)')
    .option('--validate', 'Validate config against schema and registered adapters')
    .option('--json', 'Output configuration as JSON');

  program
    .command('commands')
    .description('List all command layers with resolution priority and name conflicts')
    .option('--json', 'Output command layers & conflicts as JSON')
    .option('--conflicts', 'Show only command name conflicts');

  program
    .command('native <executable> [args...]')
    .description('Execute a native runtime command directly without adapter translation');

  program
    .command('git [args...]')
    .description('Pass commands directly to native git (regular `git` also works anytime)');

  program.addHelpText(
    'after',
    [
      '',
      'Command resolution priority (highest → lowest):',
      '  0. Native passthrough   oxe native <exe> [args...]  (bypasses everything)',
      '  1. Internal OXE         init, runtime, adapters, config, commands, help, version',
      '  2. Project custom       oxe.config.json -> commands (overrides git & builtin)',
      '  3. Built-in Git         add, commit, push, status, git, ... (26 cmds, no config needed)',
      '  4. Adapter builtin      runtime adapter mappings (node, composer, rust, go, python)',
      '  5. Adapter default      fallback to runtime binary',
      '  Escape: oxe -- <cmd> skips internal + git (e.g. oxe -- add express → npm add express)',
      '  Inspect: oxe commands [--json] [--conflicts] · oxe config --validate (shows conflicts)',
      '',
      'Built-in Git Commands (work in any repo, no oxe.config.json needed):',
      '  status (gst)                  Short git status (default: git status -sb)',
      '  add [files...]                Stage files (default with no args: git add -A)',
      '  commit "msg" [--staged]       Auto git add -A + commit (use --staged to skip add)',
      '  push [remote] [branch]        Push commits (e.g. oxe push origin main)',
      '  pull [remote] [branch]        Pull latest changes from remote',
      '  ship "msg" [remote] [branch]  One-shot: git add -A && commit -m "msg" && push',
      '  sync [remote] [branch]        Pull (--rebase) then push',
      '  undo                          Soft reset last commit (keeps file changes)',
      '  fetch, branch, checkout, switch, diff, log, show, stash, merge,',
      '  rebase, cherry-pick, reset, restore, remote, tag, clone, ginit, git',
      '  Note: Regular `git ...` always works normally. Use `oxe -- add <pkg>`',
      '        to invoke your runtime package-manager `add` instead of Git.',
      '',
      'Examples:',
      '  $ oxe                                  Open interactive TUI',
      '  $ oxe init                             Detect runtime and generate oxe.config.json',
      '  $ oxe add                              Stage all changes (git add -A)',
      '  $ oxe commit "feat: tambah login"      Auto-stage and commit without running add first',
      '  $ oxe push origin main                 Push directly to origin main',
      '  $ oxe ship "fix: navbar" origin main   Add + commit + push in one command',
      '  $ oxe git status                       Run native git directly through OXE',
      '  $ oxe -- add express                   Escape to runtime package manager (npm/pnpm/cargo)',
      '  $ oxe build --release                  Translate and run "build" with forwarded flags',
      '  $ oxe server --port=3000               Forward arguments in original order',
      '  $ oxe runtime --check --commands       Check native tool and list mapped commands',
      '  $ oxe adapters node                    Inspect built-in Node.js command mappings',
      '  $ oxe --dry-run commit "test"          Preview git steps without executing',
      '  $ oxe native npm install express       Bypass translation and run npm directly',
      '  $ oxe -- config --flag                 Run a custom command named "config"',
      '',
    ].join('\n'),
  );

  return program;
}

function renderHelp(targetCommand: string | undefined, stdout: WritableOutput): number {
  const program = createProgram();
  program.configureOutput({
    writeOut: (str) => {
      stdout.write(str);
    },
    writeErr: (str) => {
      stdout.write(str);
    },
  });

  if (!targetCommand) {
    program.outputHelp();
    return 0;
  }

  const sub = program.commands.find((cmd) => cmd.name() === targetCommand);
  if (sub) {
    sub.configureOutput({
      writeOut: (str) => {
        stdout.write(str);
      },
      writeErr: (str) => {
        stdout.write(str);
      },
    });
    sub.outputHelp();
    return 0;
  }

  throw new OxeError({
    code: OxeErrorCode.INVALID_ARGUMENTS,
    message: `No help topic found for internal command "${targetCommand}".`,
    hint: 'Run "oxe --help" to list valid commands. For runtime commands, pass "--help" after the command name (e.g. "oxe build --help").',
    details: { topic: targetCommand },
  });
}

function formatDryRunOutput(spec: ExecutionSpec): string {
  const lines = [
    '[OXE DRY RUN]',
    '',
    `OXE Command  : ${spec.oxeCommand}`,
    `Source       : ${spec.source}`,
    ...(spec.adapterId ? [`Adapter      : ${spec.adapterId}`] : []),
    `Executable   : ${spec.executable}`,
    `Arguments    : ${JSON.stringify(spec.args)}`,
    `Working Dir  : ${spec.cwd}`,
    `Confirmation : ${spec.requiresConfirmation ? 'required' : 'not required'}`,
    `Command      : ${spec.displayCommand}`,
    '',
  ];
  return lines.join('\n');
}

async function promptInteractiveConfirmation(
  spec: ExecutionSpec,
  stdout: WritableOutput,
): Promise<boolean> {
  stdout.write(
    [
      '[OXE CONFIRM]',
      `Command    : ${spec.displayCommand}`,
      `Working Dir: ${spec.cwd}`,
      `Source     : ${spec.source}${spec.adapterId ? ` (${spec.adapterId})` : ''}`,
      '',
    ].join('\n'),
  );

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question('Proceed with execution? [y/N] ');
    const normalized = answer.trim().toLowerCase();
    return normalized === 'y' || normalized === 'yes';
  } finally {
    rl.close();
  }
}

/**
 * Executes the OXE CLI pipeline without calling `process.exit()`.
 * Returns the process exit code (preserving native process exit codes).
 */
export async function runCli(
  argv: readonly string[],
  deps: CliDependencies = {},
): Promise<number> {
  const usingDefaultStreams = deps.streams === undefined;
  const streams: CliStreams = deps.streams ?? {
    stdout: process.stdout,
    stderr: process.stderr,
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  };

  const parser = deps.parser ?? new CommandParser();
  let parsed: ParsedCommand;
  let verboseMode = false;

  try {
    parsed = parser.parse(argv);
    verboseMode = parsed.globalOptions.verbose;

    const logger =
      deps.logger ??
      new Logger({
        level: parsed.globalOptions.verbose ? 'debug' : 'info',
        write: parsed.globalOptions.verbose
          ? (formatted, entry) => {
              if (entry.category === 'stdout' || entry.category === 'stderr') {
                return;
              }
              streams.stderr.write(`${formatted}\n`);
            }
          : undefined,
      });

    // Immediate commands that don't require loading config or adapters
    if (parsed.type === 'internal' && parsed.command === 'help') {
      return renderHelp(parsed.args[0], streams.stdout);
    }

    if (parsed.type === 'internal' && parsed.command === 'version') {
      streams.stdout.write(`${OXE_VERSION}\n`);
      return 0;
    }

    if (
      parsed.type === 'internal' &&
      parsed.command !== 'tui' &&
      hasFlag(parsed.args, '--help', '-h')
    ) {
      return renderHelp(parsed.command, streams.stdout);
    }

    const baseCwd = path.resolve(deps.cwd ?? process.cwd());
    const workingDir = parsed.globalOptions.cwd
      ? path.resolve(baseCwd, parsed.globalOptions.cwd)
      : baseCwd;

    const registry = deps.registry ?? new AdapterRegistry();
    if (!deps.registry) {
      registerBuiltInAdapters(registry);
    }

    const translator = deps.translator ?? new TranslationEngine(registry);
    const executor = deps.executor ?? new CommandExecutor({ logger });
    const configManager = deps.configManager ?? new ProjectConfigManager();
    const detector = deps.detector ?? new ProjectRuntimeDetector(registry, { logger });

    // Skip eager config load for `oxe init` so `--force` can recover a corrupted oxe.config.json
    const loaded =
      parsed.type === 'internal' && parsed.command === 'init'
        ? undefined
        : configManager.load(workingDir, parsed.globalOptions.config);

    // TUI Mode (`oxe` with no command) — lazily imports React + Ink for fast CLI startup (PRD §13)
    if (parsed.mode === 'tui') {
      const tuiLauncher =
        deps.tuiLauncher ??
        (async (ctx: TuiLaunchContext) => {
          const mod = await import('../tui/launcher.js');
          return mod.launchTui(ctx);
        });

      return await tuiLauncher({
        cwd: workingDir,
        config: loaded?.config,
        configPath: loaded?.filePath,
        runtimeOverride: parsed.globalOptions.runtime,
        parser,
        registry,
        translator,
        executor,
        configManager,
        detector,
        logger,
        stdout: streams.stdout,
        stderr: streams.stderr,
        isTTY: streams.isTTY,
      });
    }

    // Internal CLI commands
    if (parsed.type === 'internal') {
      const ctx: InternalCommandContext = {
        cwd: workingDir,
        args: parsed.args,
        runtimeOverride: parsed.globalOptions.runtime,
        explicitConfigPath: parsed.globalOptions.config,
        config: loaded?.config,
        configPath: loaded?.filePath,
        registry,
        translator,
        configManager,
        detector,
        stdout: streams.stdout,
        stderr: streams.stderr,
        quiet: parsed.globalOptions.quiet,
        verbose: parsed.globalOptions.verbose,
        yes: parsed.globalOptions.yes,
        isTTY: Boolean(streams.isTTY),
        prompt: deps.prompt,
      };

      switch (parsed.command) {
        case 'init':
          return await runInitCommand(ctx);
        case 'runtime':
          return await runRuntimeCommand(ctx);
        case 'adapters':
          return await runAdaptersCommand(ctx);
        case 'config':
          return runConfigCommand(ctx);
        case 'commands':
          return runCommandsCommand(ctx);
        default:
          return renderHelp(undefined, streams.stdout);
      }
    }

    // Universal built-in Git commands (work even without oxe.config.json!).
    // Project overrides (`oxe.config.json -> commands`) and `oxe -- <cmd>` escape take priority.
    const gitPlan: GitExecutionPlan | undefined =
      parsed.type === 'runtime'
        ? resolveBuiltInGitPlan(parsed, {
            cwd: workingDir,
            config: loaded?.config,
            colorOutput: false,
          })
        : undefined;

    if (gitPlan) {
      if (parsed.globalOptions.dryRun) {
        streams.stdout.write(formatGitDryRunOutput(gitPlan));
        return 0;
      }

      const useInherit = usingDefaultStreams && Boolean(streams.isTTY);
      const onConfirm =
        deps.confirm ??
        (streams.isTTY
          ? (targetSpec: ExecutionSpec) =>
              promptInteractiveConfirmation(targetSpec, streams.stdout)
          : undefined);

      // Ask confirmation once for the whole multi-step plan (e.g. `oxe ship "msg" origin main --force`)
      if (gitPlan.requiresConfirmation && !parsed.globalOptions.yes) {
        const summarySpec: ExecutionSpec = Object.freeze({
          ...gitPlan.steps[0]!,
          displayCommand: gitPlan.displayCommand,
          requiresConfirmation: true,
        });
        if (!onConfirm) {
          throw new OxeError({
            code: OxeErrorCode.PROCESS_INTERRUPTED,
            message: `Confirmation required to execute "${gitPlan.displayCommand}".`,
            hint: 'Re-run interactively in a TTY or pass "--yes" (-y) to confirm non-interactively.',
            details: { command: gitPlan.displayCommand },
          });
        }
        const approved = await onConfirm(summarySpec);
        if (!approved) {
          throw new OxeError({
            code: OxeErrorCode.PROCESS_INTERRUPTED,
            message: `Execution cancelled by user for "${gitPlan.displayCommand}".`,
            details: { command: gitPlan.displayCommand },
          });
        }
      }

      for (let i = 0; i < gitPlan.steps.length; i += 1) {
        const stepSpec = gitPlan.steps[i]!;
        if (gitPlan.steps.length > 1 && !parsed.globalOptions.quiet) {
          streams.stdout.write(
            `[oxe git ${i + 1}/${gitPlan.steps.length}] ${stepSpec.displayCommand}\n`,
          );
        }

        const handle = executor.start(stepSpec, {
          cwd: stepSpec.cwd,
          stdio: useInherit ? 'inherit' : 'pipe',
          captureOutput: false,
          signal: deps.signal,
          skipConfirmation: true,
          onStdout: useInherit
            ? undefined
            : (chunk) => {
                streams.stdout.write(chunk);
              },
          onStderr: useInherit
            ? undefined
            : (chunk) => {
                streams.stderr.write(chunk);
              },
        });

        deps.onActiveHandle?.(handle);
        let result;
        try {
          result = await handle.result;
        } finally {
          deps.onActiveHandle?.(undefined);
        }

        if (result.cancelled || result.exitCode !== 0) {
          return result.exitCode;
        }
      }

      return 0;
    }

    // Runtime or direct Native execution
    let spec: ExecutionSpec;
    try {
      spec = translator.translate({
        parsedCommand: parsed,
        cwd: workingDir,
        projectRoot: workingDir,
        config: loaded?.config,
        runtimeOverride: parsed.globalOptions.runtime,
      });
    } catch (err) {
      if (isOxeError(err) && err.code === OxeErrorCode.UNSUPPORTED_RUNTIME) {
        const candidates = await detector.detect(workingDir);
        if (candidates.length > 0) {
          const list = candidates
            .map((c) => `${c.adapterId} (${c.result.matchedFiles.join(', ')})`)
            .join(', ');
          throw new OxeError({
            code: err.code,
            message: err.message,
            hint: `Detected runtime candidate(s): ${list}.\nRun "oxe init" to save a configuration, or pass "--runtime ${candidates[0]!.adapterId}".`,
            details: { ...err.details, detected: candidates.map((c) => c.adapterId) },
          });
        }
      }
      throw err;
    }

    if (parsed.globalOptions.dryRun) {
      streams.stdout.write(formatDryRunOutput(spec));
      return 0;
    }

    const useInherit = usingDefaultStreams && Boolean(streams.isTTY);
    const onConfirm =
      deps.confirm ??
      (streams.isTTY
        ? (targetSpec: ExecutionSpec) =>
            promptInteractiveConfirmation(targetSpec, streams.stdout)
        : undefined);

    const handle = executor.start(spec, {
      cwd: spec.cwd,
      stdio: useInherit ? 'inherit' : 'pipe',
      captureOutput: false,
      signal: deps.signal,
      skipConfirmation: parsed.globalOptions.yes,
      onConfirm,
      onStdout: useInherit
        ? undefined
        : (chunk) => {
            streams.stdout.write(chunk);
          },
      onStderr: useInherit
        ? undefined
        : (chunk) => {
            streams.stderr.write(chunk);
          },
    });

    deps.onActiveHandle?.(handle);
    try {
      const result = await handle.result;
      return result.exitCode;
    } finally {
      deps.onActiveHandle?.(undefined);
    }
  } catch (error) {
    if (isOxeError(error)) {
      streams.stderr.write(`${error.format({ verbose: verboseMode })}\n`);
      return error.exitCode;
    }

    const fallbackMessage = error instanceof Error ? error.message : String(error);
    const unexpected = new OxeError({
      code: OxeErrorCode.NATIVE_PROCESS_FAILED,
      message: `Unexpected error: ${fallbackMessage}`,
      cause: error,
    });
    streams.stderr.write(`${unexpected.format({ verbose: verboseMode })}\n`);
    return unexpected.exitCode;
  }
}

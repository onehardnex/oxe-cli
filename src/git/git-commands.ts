import path from 'node:path';
import { OxeError, OxeErrorCode } from '../core/errors/index.js';
import { formatCommandForDisplay, type ParsedRuntimeCommand } from '../core/parser/index.js';
import type { ExecutionSpec } from '../core/translator/index.js';
import type { OxeConfig } from '../core/types/index.js';

export interface BuiltInGitCommandDef {
  /** Primary OXE command name (e.g. `add`, `commit`, `push`, `status`, `git`). */
  readonly name: string;
  /** Optional shorthand aliases (e.g. `gst` for `status`, `glog` for `log`). */
  readonly aliases?: readonly string[];
  /** Concise usage signature shown in help & popup. */
  readonly usage: string;
  /** Concise Indonesian description. */
  readonly description: string;
  /** Whether selecting this item in TUI popup should fill input for arguments instead of running immediately. */
  readonly needsArg?: boolean;
  /** Default template filled into TUI input when `Tab` (or `Enter` if `needsArg`) is pressed. */
  readonly fillValue?: string;
}

export interface GitExecutionPlan {
  readonly command: string;
  readonly description: string;
  readonly steps: readonly ExecutionSpec[];
  readonly displayCommand: string;
  readonly requiresConfirmation: boolean;
}

export interface ResolveGitPlanOptions {
  cwd: string;
  config?: OxeConfig;
  /** When true (e.g. inside piped TUI LogPanel), injects `-c color.ui=always` for rich ANSI colors. */
  colorOutput?: boolean;
}

/**
 * Single source of truth for OXE's universal built-in Git integration.
 * Works in ANY directory/runtime — even before `oxe init` — while regular `git`
 * remains completely usable both in the shell and directly inside OXE (`git ...` / `oxe git ...`).
 */
export const BUILT_IN_GIT_COMMAND_DEFS: readonly BuiltInGitCommandDef[] = [
  {
    name: 'status',
    aliases: ['gst'],
    usage: 'status [args...]',
    description: 'Cek status file & branch git (default: -sb)',
    fillValue: 'status',
  },
  {
    name: 'add',
    usage: 'add [files...]',
    description: 'Stage perubahan git (tanpa arg → git add -A)',
    fillValue: 'add ',
  },
  {
    name: 'commit',
    usage: 'commit "pesan" [--staged]',
    description: 'Auto git add -A lalu commit tanpa perlu add dulu',
    needsArg: true,
    fillValue: 'commit "',
  },
  {
    name: 'push',
    usage: 'push [remote] [branch]',
    description: 'Push commit ke remote (cth: oxe push origin main)',
    fillValue: 'push ',
  },
  {
    name: 'pull',
    usage: 'pull [remote] [branch]',
    description: 'Tarik update terbaru dari remote repository',
    fillValue: 'pull ',
  },
  {
    name: 'ship',
    usage: 'ship "pesan" [remote] [branch]',
    description: 'Shortcut 1 langkah: add -A + commit + push',
    needsArg: true,
    fillValue: 'ship "',
  },
  {
    name: 'sync',
    usage: 'sync [remote] [branch]',
    description: 'Tarik (pull --rebase) lalu push ke remote',
    fillValue: 'sync',
  },
  {
    name: 'fetch',
    usage: 'fetch [args...]',
    description: 'Ambil update remote (default: --all --prune)',
    fillValue: 'fetch',
  },
  {
    name: 'branch',
    usage: 'branch [args...]',
    description: 'Lihat, buat, atau kelola branch git',
    fillValue: 'branch ',
  },
  {
    name: 'checkout',
    usage: 'checkout <branch/file>',
    description: 'Pindah branch / buat branch baru (-b)',
    needsArg: true,
    fillValue: 'checkout ',
  },
  {
    name: 'switch',
    usage: 'switch <branch>',
    description: 'Pindah branch modern (git switch)',
    needsArg: true,
    fillValue: 'switch ',
  },
  {
    name: 'diff',
    usage: 'diff [args...]',
    description: 'Lihat perubahan baris kode (berwarna ANSI)',
    fillValue: 'diff',
  },
  {
    name: 'log',
    aliases: ['glog'],
    usage: 'log [args...]',
    description: 'Riwayat commit ringkas (--oneline -n 20)',
    fillValue: 'log',
  },
  {
    name: 'show',
    usage: 'show [ref]',
    description: 'Tampilkan detail commit / objek git',
    fillValue: 'show ',
  },
  {
    name: 'stash',
    usage: 'stash [pop|list|apply|drop]',
    description: 'Simpan sementara perubahan working tree',
    fillValue: 'stash ',
  },
  {
    name: 'merge',
    usage: 'merge <branch>',
    description: 'Gabungkan branch ke branch aktif',
    needsArg: true,
    fillValue: 'merge ',
  },
  {
    name: 'rebase',
    usage: 'rebase <branch>',
    description: 'Rebase commit di atas branch target',
    needsArg: true,
    fillValue: 'rebase ',
  },
  {
    name: 'cherry-pick',
    usage: 'cherry-pick <commit>',
    description: 'Terapkan satu commit spesifik ke branch aktif',
    needsArg: true,
    fillValue: 'cherry-pick ',
  },
  {
    name: 'undo',
    usage: 'undo',
    description: 'Batalkan commit terakhir (soft reset, file aman)',
    fillValue: 'undo',
  },
  {
    name: 'reset',
    usage: 'reset [args...]',
    description: 'Unstage / reset HEAD (--hard minta konfirmasi)',
    fillValue: 'reset ',
  },
  {
    name: 'restore',
    usage: 'restore <files...>',
    description: 'Kembalikan file / unstage (--staged)',
    needsArg: true,
    fillValue: 'restore ',
  },
  {
    name: 'remote',
    usage: 'remote [args...]',
    description: 'Kelola remote repository (default: remote -v)',
    fillValue: 'remote',
  },
  {
    name: 'tag',
    usage: 'tag [args...]',
    description: 'Lihat atau buat tag rilis git',
    fillValue: 'tag ',
  },
  {
    name: 'clone',
    usage: 'clone <repo-url> [dir]',
    description: 'Clone repository git ke folder lokal',
    needsArg: true,
    fillValue: 'clone ',
  },
  {
    name: 'ginit',
    usage: 'ginit [args...]',
    description: 'Inisialisasi repo git baru (git init)',
    fillValue: 'ginit',
  },
  {
    name: 'git',
    usage: 'git <subcommand> [args...]',
    description: 'Jalankan command git native secara langsung',
    needsArg: true,
    fillValue: 'git ',
  },
];

const DEF_BY_TOKEN = new Map<string, BuiltInGitCommandDef>();
for (const def of BUILT_IN_GIT_COMMAND_DEFS) {
  DEF_BY_TOKEN.set(def.name, def);
  if (def.aliases) {
    for (const alias of def.aliases) {
      DEF_BY_TOKEN.set(alias, def);
    }
  }
}

const COLORABLE_GIT_SUBCOMMANDS = new Set([
  'status',
  'diff',
  'log',
  'branch',
  'show',
  'grep',
]);

const COMMIT_VALUE_FLAGS = new Set([
  '-m',
  '--message',
  '-F',
  '--file',
  '-C',
  '--reuse-message',
  '-c',
  '--reedit-message',
  '--fixup',
  '--squash',
  '--author',
  '--date',
  '--cleanup',
  '--trailer',
  '-u',
  '--untracked-files',
  '-t',
  '--template',
  '--pathspec-from-file',
]);

const COMMIT_MESSAGE_PROVIDING_FLAGS = new Set([
  '-m',
  '--message',
  '-F',
  '--file',
  '-C',
  '--reuse-message',
  '-c',
  '--reedit-message',
  '--fixup',
  '--squash',
  '--no-edit',
]);

/** Returns true if `token` matches any built-in OXE Git command or alias. */
export function isBuiltInGitCommand(token: string): boolean {
  return DEF_BY_TOKEN.has(token.toLowerCase());
}

/** Returns the command definition for a built-in Git command or alias. */
export function getBuiltInGitCommandDef(token: string): BuiltInGitCommandDef | undefined {
  return DEF_BY_TOKEN.get(token.toLowerCase());
}

function hasDangerousPushFlag(args: readonly string[]): boolean {
  return args.some(
    (a) =>
      a === '-f' ||
      a === '--force' ||
      a === '--force-with-lease' ||
      a.startsWith('--force-with-lease=') ||
      a === '--mirror',
  );
}

function hasDangerousResetFlag(args: readonly string[]): boolean {
  return args.includes('--hard');
}

function hasDangerousCleanFlag(args: readonly string[]): boolean {
  return args.some((a) => a === '--force' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(a));
}

function makeGitSpec(params: {
  oxeCommand: string;
  gitArgs: readonly string[];
  originalArgs: readonly string[];
  cwd: string;
  requiresConfirmation: boolean;
  colorOutput?: boolean;
  stepIndex?: number;
  totalSteps?: number;
  description?: string;
}): ExecutionSpec {
  const {
    oxeCommand,
    gitArgs,
    originalArgs,
    cwd,
    requiresConfirmation,
    colorOutput = false,
    stepIndex,
    totalSteps,
    description,
  } = params;

  const sub = gitArgs[0];
  const shouldInjectColor =
    colorOutput &&
    sub !== undefined &&
    COLORABLE_GIT_SUBCOMMANDS.has(sub) &&
    !gitArgs.includes('--no-color') &&
    !gitArgs.includes('--porcelain');

  const finalArgs = shouldInjectColor ? ['-c', 'color.ui=always', ...gitArgs] : [...gitArgs];
  // Display clean human-friendly command without internal `-c color.ui=always` noise
  const displayCommand = formatCommandForDisplay('git', gitArgs);

  return Object.freeze({
    executable: 'git',
    args: Object.freeze(finalArgs),
    cwd,
    source: 'builtin' as const,
    adapterId: 'git',
    oxeCommand,
    originalArgs: Object.freeze([...originalArgs]),
    requiresConfirmation,
    displayCommand,
    metadata: Object.freeze({
      builtInGit: true,
      ...(description ? { description } : {}),
      ...(stepIndex !== undefined ? { stepIndex, totalSteps } : {}),
    }),
  });
}

function buildCommitSteps(
  rawArgs: readonly string[],
  cwd: string,
  requiresConfirmation: boolean,
  colorOutput: boolean,
): ExecutionSpec[] {
  let skipAutoStage = false;
  let hasExplicitMessageSource = false;
  const flagArgs: string[] = [];
  const positionals: string[] = [];
  const pathspecs: string[] = [];
  let afterDoubleDash = false;

  for (let i = 0; i < rawArgs.length; i += 1) {
    const token = rawArgs[i]!;
    if (afterDoubleDash) {
      pathspecs.push(token);
      continue;
    }
    if (token === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (token === '--staged' || token === '--staged-only' || token === '--no-add') {
      skipAutoStage = true;
      continue;
    }

    // Long option with inline value (--message=..., --fixup=...)
    if (token.startsWith('--') && token.includes('=')) {
      const name = token.slice(0, token.indexOf('='));
      if (COMMIT_MESSAGE_PROVIDING_FLAGS.has(name)) {
        hasExplicitMessageSource = true;
      }
      flagArgs.push(token);
      continue;
    }

    // Option consuming the next argument token (-m "msg", --message "msg", etc.)
    if (COMMIT_VALUE_FLAGS.has(token)) {
      const next = rawArgs[i + 1];
      if (next === undefined) {
        throw new OxeError({
          code: OxeErrorCode.INVALID_ARGUMENTS,
          message: `Opsi "${token}" pada "oxe commit" membutuhkan nilai.`,
          hint: 'Contoh: oxe commit "feat: tambah login" atau oxe commit -m "feat: tambah login"',
        });
      }
      if (COMMIT_MESSAGE_PROVIDING_FLAGS.has(token)) {
        hasExplicitMessageSource = true;
      }
      flagArgs.push(token, next);
      i += 1;
      continue;
    }

    // Short clustered flag containing `m`, `F`, `C`, or `c` (e.g. `-am`, `-sm`, `-mfix`)
    if (token.startsWith('-') && !token.startsWith('--') && token.length > 1) {
      const body = token.slice(1);
      const mIdx = body.search(/[mFCc]/);
      if (mIdx !== -1) {
        hasExplicitMessageSource = true;
        flagArgs.push(token);
        if (mIdx === body.length - 1) {
          const next = rawArgs[i + 1];
          if (next === undefined) {
            throw new OxeError({
              code: OxeErrorCode.INVALID_ARGUMENTS,
              message: `Opsi "${token}" pada "oxe commit" membutuhkan pesan commit.`,
              hint: 'Contoh: oxe commit "fix: perbaiki typo"',
            });
          }
          flagArgs.push(next);
          i += 1;
        }
        continue;
      }
      flagArgs.push(token);
      continue;
    }

    if (token.startsWith('--')) {
      if (COMMIT_MESSAGE_PROVIDING_FLAGS.has(token)) {
        hasExplicitMessageSource = true;
      }
      flagArgs.push(token);
      continue;
    }

    positionals.push(token);
  }

  const commitArgs: string[] = ['commit', ...flagArgs];

  if (hasExplicitMessageSource) {
    // Preserve any extra positional pathspecs verbatim
    if (positionals.length > 0) {
      commitArgs.push(...positionals);
    }
  } else if (positionals.length > 0) {
    const message = positionals.join(' ').trim();
    if (message.length === 0) {
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: 'Pesan commit tidak boleh kosong.',
        hint: 'Contoh: oxe commit "feat: tambah fitur git"',
      });
    }
    commitArgs.push('-m', message);
  } else {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: 'Pesan commit belum diisi.',
      hint: [
        'Contoh penggunaan:',
        '  oxe commit "feat: tambah fitur baru"          (auto git add -A + commit)',
        '  oxe commit --staged "fix: hanya yg di-stage"  (tanpa auto git add)',
        '  oxe commit --amend --no-edit                  (ubah commit terakhir)',
        '  git commit                                    (buka editor git biasa)',
      ].join('\n'),
    });
  }

  if (pathspecs.length > 0) {
    commitArgs.push('--', ...pathspecs);
  }

  const steps: ExecutionSpec[] = [];
  if (!skipAutoStage) {
    const addArgs = pathspecs.length > 0 ? ['add', '--', ...pathspecs] : ['add', '-A'];
    steps.push(
      makeGitSpec({
        oxeCommand: 'commit',
        gitArgs: addArgs,
        originalArgs: rawArgs,
        cwd,
        requiresConfirmation,
        colorOutput,
        stepIndex: 1,
        totalSteps: 2,
        description: 'Auto-stage semua perubahan sebelum commit',
      }),
    );
  }

  steps.push(
    makeGitSpec({
      oxeCommand: 'commit',
      gitArgs: commitArgs,
      originalArgs: rawArgs,
      cwd,
      requiresConfirmation,
      colorOutput,
      stepIndex: steps.length + 1,
      totalSteps: steps.length + 1,
      description: 'Buat commit git',
    }),
  );

  return steps;
}

function buildShipSteps(
  rawArgs: readonly string[],
  cwd: string,
  baseConfirm: boolean,
  colorOutput: boolean,
): { steps: ExecutionSpec[]; requiresConfirmation: boolean } {
  let skipAutoStage = false;
  const rest: string[] = [];

  for (const token of rawArgs) {
    if (token === '--staged' || token === '--staged-only' || token === '--no-add') {
      skipAutoStage = true;
      continue;
    }
    rest.push(token);
  }

  const message = rest[0]?.trim();
  if (!message || message.startsWith('-')) {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: '"oxe ship" membutuhkan pesan commit sebagai argumen pertama.',
      hint: [
        'Contoh penggunaan:',
        '  oxe ship "feat: update UI"',
        '  oxe ship "fix: login" origin main',
        '  oxe ship --staged "chore: release" origin main',
      ].join('\n'),
    });
  }

  const pushExtraArgs = rest.slice(1);
  const requiresConfirmation = baseConfirm || hasDangerousPushFlag(pushExtraArgs);
  const totalSteps = skipAutoStage ? 2 : 3;
  const steps: ExecutionSpec[] = [];

  if (!skipAutoStage) {
    steps.push(
      makeGitSpec({
        oxeCommand: 'ship',
        gitArgs: ['add', '-A'],
        originalArgs: rawArgs,
        cwd,
        requiresConfirmation,
        colorOutput,
        stepIndex: 1,
        totalSteps,
        description: 'Stage semua perubahan',
      }),
    );
  }

  steps.push(
    makeGitSpec({
      oxeCommand: 'ship',
      gitArgs: ['commit', '-m', message],
      originalArgs: rawArgs,
      cwd,
      requiresConfirmation,
      colorOutput,
      stepIndex: steps.length + 1,
      totalSteps,
      description: 'Commit perubahan',
    }),
  );

  steps.push(
    makeGitSpec({
      oxeCommand: 'ship',
      gitArgs: ['push', ...pushExtraArgs],
      originalArgs: rawArgs,
      cwd,
      requiresConfirmation,
      colorOutput,
      stepIndex: steps.length + 1,
      totalSteps,
      description: 'Push ke remote repository',
    }),
  );

  return { steps, requiresConfirmation };
}

/**
 * Resolves a parsed runtime command into a built-in Git execution plan (1 to 3 steps).
 *
 * Precedence rules:
 * 1. If the command was escaped via `oxe -- <cmd>` (e.g. `oxe -- add express`), returns `undefined`
 *    so the active runtime adapter handles it instead.
 * 2. If `oxe.config.json -> commands` explicitly defines a custom mapping with the same name,
 *    returns `undefined` so the user's project mapping takes priority.
 * 3. Otherwise resolves any built-in Git command (`add`, `commit`, `push`, `status`, `git`, etc.)
 *    even when no `oxe.config.json` or runtime adapter is configured!
 */
export function resolveBuiltInGitPlan(
  parsed: ParsedRuntimeCommand,
  options: ResolveGitPlanOptions,
): GitExecutionPlan | undefined {
  if (parsed.escaped) {
    return undefined;
  }

  const projectCommands = options.config?.commands;
  if (
    projectCommands &&
    Object.prototype.hasOwnProperty.call(projectCommands, parsed.command)
  ) {
    return undefined;
  }

  const def = getBuiltInGitCommandDef(parsed.command);
  if (!def) {
    return undefined;
  }

  const cwd = path.resolve(options.cwd);
  const colorOutput = Boolean(options.colorOutput);
  const baseConfirm = Boolean(options.config?.confirmBeforeExecute);
  const args = [...parsed.args];

  let steps: ExecutionSpec[];
  let requiresConfirmation = baseConfirm;

  switch (def.name) {
    case 'git': {
      const sub = args[0]?.toLowerCase();
      const rest = args.slice(1);
      if (
        (sub === 'push' && hasDangerousPushFlag(rest)) ||
        (sub === 'reset' && hasDangerousResetFlag(rest)) ||
        (sub === 'clean' && hasDangerousCleanFlag(rest))
      ) {
        requiresConfirmation = true;
      }
      steps = [
        makeGitSpec({
          oxeCommand: 'git',
          gitArgs: args,
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'status': {
      const gitArgs =
        args.length === 0
          ? ['status', '-sb']
          : args.length === 1 && args[0] === '--long'
            ? ['status']
            : ['status', ...args];
      steps = [
        makeGitSpec({
          oxeCommand: parsed.command,
          gitArgs,
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'add': {
      const gitArgs = args.length === 0 ? ['add', '-A'] : ['add', ...args];
      steps = [
        makeGitSpec({
          oxeCommand: 'add',
          gitArgs,
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'commit': {
      steps = buildCommitSteps(args, cwd, requiresConfirmation, colorOutput);
      break;
    }

    case 'push': {
      if (hasDangerousPushFlag(args)) {
        requiresConfirmation = true;
      }
      steps = [
        makeGitSpec({
          oxeCommand: 'push',
          gitArgs: ['push', ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'fetch': {
      const gitArgs = args.length === 0 ? ['fetch', '--all', '--prune'] : ['fetch', ...args];
      steps = [
        makeGitSpec({
          oxeCommand: 'fetch',
          gitArgs,
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'log': {
      const gitArgs =
        args.length === 0 ? ['log', '--oneline', '--decorate', '-n', '20'] : ['log', ...args];
      steps = [
        makeGitSpec({
          oxeCommand: parsed.command,
          gitArgs,
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'remote': {
      const gitArgs = args.length === 0 ? ['remote', '-v'] : ['remote', ...args];
      steps = [
        makeGitSpec({
          oxeCommand: 'remote',
          gitArgs,
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'reset': {
      if (hasDangerousResetFlag(args)) {
        requiresConfirmation = true;
      }
      steps = [
        makeGitSpec({
          oxeCommand: 'reset',
          gitArgs: ['reset', ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'clone': {
      if (args.length === 0) {
        throw new OxeError({
          code: OxeErrorCode.INVALID_ARGUMENTS,
          message: 'URL repository belum diisi untuk "oxe clone".',
          hint: 'Contoh: oxe clone https://github.com/user/repo.git [folder]',
        });
      }
      steps = [
        makeGitSpec({
          oxeCommand: 'clone',
          gitArgs: ['clone', ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'undo': {
      steps = [
        makeGitSpec({
          oxeCommand: 'undo',
          gitArgs: ['reset', '--soft', 'HEAD~1', ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    case 'sync': {
      steps = [
        makeGitSpec({
          oxeCommand: 'sync',
          gitArgs: ['pull', '--rebase', ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          stepIndex: 1,
          totalSteps: 2,
          description: 'Tarik perubahan remote (rebase)',
        }),
        makeGitSpec({
          oxeCommand: 'sync',
          gitArgs: ['push', ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          stepIndex: 2,
          totalSteps: 2,
          description: 'Push commit lokal ke remote',
        }),
      ];
      break;
    }

    case 'ship': {
      const built = buildShipSteps(args, cwd, baseConfirm, colorOutput);
      steps = built.steps;
      requiresConfirmation = built.requiresConfirmation;
      break;
    }

    case 'ginit': {
      steps = [
        makeGitSpec({
          oxeCommand: 'ginit',
          gitArgs: ['init', ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }

    // Standard direct subcommands: pull, branch, checkout, switch, diff, show,
    // stash, merge, rebase, cherry-pick, restore, tag
    default: {
      steps = [
        makeGitSpec({
          oxeCommand: def.name,
          gitArgs: [def.name, ...args],
          originalArgs: args,
          cwd,
          requiresConfirmation,
          colorOutput,
          description: def.description,
        }),
      ];
      break;
    }
  }

  return Object.freeze({
    command: def.name,
    description: def.description,
    steps: Object.freeze(steps),
    displayCommand: steps.map((s) => s.displayCommand).join(' && '),
    requiresConfirmation,
  });
}

/**
 * Formats a clean `--dry-run` preview string for single- or multi-step Git plans.
 */
export function formatGitDryRunOutput(plan: GitExecutionPlan): string {
  const firstCwd = plan.steps[0]?.cwd ?? '';
  const lines = [
    '[OXE dry-run] Built-in Git plan (no process executed)',
    `  Source      : builtin (git)`,
    `  OXE Command : ${plan.command}`,
    `  Working Dir : ${firstCwd}`,
  ];
  if (plan.steps.length === 1) {
    lines.push(`  Native Cmd  : ${plan.steps[0]!.displayCommand}`);
  } else {
    lines.push(`  Steps (${plan.steps.length})   :`);
    plan.steps.forEach((step, idx) => {
      lines.push(`    ${idx + 1}. ${step.displayCommand}`);
    });
  }
  if (plan.requiresConfirmation) {
    lines.push('  Confirm     : required (pass --yes to skip)');
  }
  lines.push('');
  return lines.join('\n');
}

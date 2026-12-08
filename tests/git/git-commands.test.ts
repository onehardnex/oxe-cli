import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/program.js';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';
import { CommandParser, type ParsedRuntimeCommand } from '../../src/core/parser/index.js';
import type { OxeConfig } from '../../src/core/types/index.js';
import {
  BUILT_IN_GIT_COMMAND_DEFS,
  formatGitDryRunOutput,
  isBuiltInGitCommand,
  resolveBuiltInGitPlan,
} from '../../src/git/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function captureStreams(isTTY = false) {
  let stdout = '';
  let stderr = '';
  return {
    streams: {
      isTTY,
      stdout: {
        write(chunk: string) {
          stdout += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          stderr += chunk;
          return true;
        },
      },
    },
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

function parseRuntime(argv: readonly string[]): ParsedRuntimeCommand {
  const parsed = new CommandParser().parse(argv);
  if (parsed.type !== 'runtime') {
    throw new Error(`Expected runtime command for ${JSON.stringify(argv)}, got ${parsed.type}`);
  }
  return parsed;
}

function runNativeGit(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
    },
  }).trim();
}

function hasGitBinary(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Built-in Git plan resolution (unit)', () => {
  const cwd = '/tmp/oxe-git-unit';

  it('recognizes all built-in Git commands and aliases', () => {
    expect(BUILT_IN_GIT_COMMAND_DEFS.length).toBeGreaterThanOrEqual(20);
    for (const token of [
      'add',
      'commit',
      'push',
      'pull',
      'status',
      'gst',
      'log',
      'glog',
      'diff',
      'branch',
      'checkout',
      'switch',
      'stash',
      'fetch',
      'merge',
      'rebase',
      'cherry-pick',
      'reset',
      'restore',
      'remote',
      'tag',
      'show',
      'clone',
      'undo',
      'sync',
      'ship',
      'ginit',
      'git',
    ]) {
      expect(isBuiltInGitCommand(token)).toBe(true);
    }
    expect(isBuiltInGitCommand('build')).toBe(false);
    expect(isBuiltInGitCommand('migrate')).toBe(false);
  });

  it('translates `add` with no args to `git add -A` and forwards explicit paths/flags', () => {
    const allPlan = resolveBuiltInGitPlan(parseRuntime(['add']), { cwd });
    expect(allPlan?.steps).toHaveLength(1);
    expect(allPlan?.steps[0]?.executable).toBe('git');
    expect(allPlan?.steps[0]?.args).toEqual(['add', '-A']);

    const specificPlan = resolveBuiltInGitPlan(
      parseRuntime(['add', 'src/index.ts', 'README.md']),
      { cwd },
    );
    expect(specificPlan?.steps[0]?.args).toEqual(['add', 'src/index.ts', 'README.md']);

    const patchPlan = resolveBuiltInGitPlan(parseRuntime(['add', '-p']), { cwd });
    expect(patchPlan?.steps[0]?.args).toEqual(['add', '-p']);
  });

  it('auto-stages on `commit "message"` without requiring `add` first', () => {
    const plan = resolveBuiltInGitPlan(parseRuntime(['commit', 'feat: tambah fitur git']), {
      cwd,
    });
    expect(plan?.steps).toHaveLength(2);
    expect(plan?.steps[0]?.args).toEqual(['add', '-A']);
    expect(plan?.steps[1]?.args).toEqual(['commit', '-m', 'feat: tambah fitur git']);
    expect(plan?.displayCommand).toBe('git add -A && git commit -m "feat: tambah fitur git"');
  });

  it('supports unquoted multi-word commit messages, standard flags, pathspecs, and --staged/--no-add', () => {
    const unquoted = resolveBuiltInGitPlan(parseRuntime(['commit', 'fix', 'typo', 'navbar']), {
      cwd,
    });
    expect(unquoted?.steps[0]?.args).toEqual(['add', '-A']);
    expect(unquoted?.steps[1]?.args).toEqual(['commit', '-m', 'fix typo navbar']);

    const stagedOnly = resolveBuiltInGitPlan(
      parseRuntime(['commit', '--staged', 'chore: only staged']),
      { cwd },
    );
    expect(stagedOnly?.steps).toHaveLength(1);
    expect(stagedOnly?.steps[0]?.args).toEqual(['commit', '-m', 'chore: only staged']);

    const noAdd = resolveBuiltInGitPlan(parseRuntime(['commit', '--no-add', '-m', 'direct']), {
      cwd,
    });
    expect(noAdd?.steps).toHaveLength(1);
    expect(noAdd?.steps[0]?.args).toEqual(['commit', '-m', 'direct']);

    const multiMsg = resolveBuiltInGitPlan(
      parseRuntime(['commit', '-m', 'title', '-m', 'body text']),
      { cwd },
    );
    expect(multiMsg?.steps).toHaveLength(2);
    expect(multiMsg?.steps[1]?.args).toEqual(['commit', '-m', 'title', '-m', 'body text']);

    const amendNoEdit = resolveBuiltInGitPlan(
      parseRuntime(['commit', '--amend', '--no-edit']),
      { cwd },
    );
    expect(amendNoEdit?.steps).toHaveLength(2);
    expect(amendNoEdit?.steps[1]?.args).toEqual(['commit', '--amend', '--no-edit']);

    const clustered = resolveBuiltInGitPlan(parseRuntime(['commit', '-sm', 'signed']), { cwd });
    expect(clustered?.steps[1]?.args).toEqual(['commit', '-sm', 'signed']);

    const withPathspec = resolveBuiltInGitPlan(
      parseRuntime(['commit', 'update readme', '--', 'README.md']),
      { cwd },
    );
    expect(withPathspec?.steps[0]?.args).toEqual(['add', '--', 'README.md']);
    expect(withPathspec?.steps[1]?.args).toEqual([
      'commit',
      '-m',
      'update readme',
      '--',
      'README.md',
    ]);
  });

  it('throws friendly INVALID_ARGUMENTS on empty `commit`, dangling `-m`, empty `clone`, or empty `ship`', () => {
    for (const argv of [['commit'], ['commit', '-m'], ['clone'], ['ship']]) {
      try {
        resolveBuiltInGitPlan(parseRuntime(argv), { cwd });
        expect.unreachable(`Expected error for ${argv.join(' ')}`);
      } catch (err) {
        expect(err).toBeInstanceOf(OxeError);
        expect((err as OxeError).code).toBe(OxeErrorCode.INVALID_ARGUMENTS);
      }
    }
  });

  it('handles `push`, `ship`, `sync`, `undo`, defaults, and dangerous-flag confirmations', () => {
    const pushDefault = resolveBuiltInGitPlan(parseRuntime(['push']), { cwd });
    expect(pushDefault?.steps[0]?.args).toEqual(['push']);
    expect(pushDefault?.requiresConfirmation).toBe(false);

    const pushMain = resolveBuiltInGitPlan(parseRuntime(['push', 'origin', 'main']), { cwd });
    expect(pushMain?.steps[0]?.args).toEqual(['push', 'origin', 'main']);
    expect(pushMain?.requiresConfirmation).toBe(false);

    const pushForce = resolveBuiltInGitPlan(parseRuntime(['push', '--force', 'origin', 'main']), {
      cwd,
    });
    expect(pushForce?.requiresConfirmation).toBe(true);

    const pushShortForce = resolveBuiltInGitPlan(parseRuntime(['push', '-f']), { cwd });
    expect(pushShortForce?.requiresConfirmation).toBe(true);

    const resetHard = resolveBuiltInGitPlan(parseRuntime(['reset', '--hard', 'HEAD~1']), { cwd });
    expect(resetHard?.requiresConfirmation).toBe(true);

    const rawGitClean = resolveBuiltInGitPlan(parseRuntime(['git', 'clean', '-fd']), { cwd });
    expect(rawGitClean?.requiresConfirmation).toBe(true);

    const shipPlan = resolveBuiltInGitPlan(
      parseRuntime(['ship', 'feat: release', 'origin', 'main']),
      { cwd },
    );
    expect(shipPlan?.steps.map((s) => s.args)).toEqual([
      ['add', '-A'],
      ['commit', '-m', 'feat: release'],
      ['push', 'origin', 'main'],
    ]);

    const syncPlan = resolveBuiltInGitPlan(parseRuntime(['sync', 'origin', 'main']), { cwd });
    expect(syncPlan?.steps.map((s) => s.args)).toEqual([
      ['pull', '--rebase', 'origin', 'main'],
      ['push', 'origin', 'main'],
    ]);

    const undoPlan = resolveBuiltInGitPlan(parseRuntime(['undo']), { cwd });
    expect(undoPlan?.steps[0]?.args).toEqual(['reset', '--soft', 'HEAD~1']);

    expect(resolveBuiltInGitPlan(parseRuntime(['status']), { cwd })?.steps[0]?.args).toEqual([
      'status',
      '-sb',
    ]);
    expect(
      resolveBuiltInGitPlan(parseRuntime(['status', '--long']), { cwd })?.steps[0]?.args,
    ).toEqual(['status']);
    expect(resolveBuiltInGitPlan(parseRuntime(['fetch']), { cwd })?.steps[0]?.args).toEqual([
      'fetch',
      '--all',
      '--prune',
    ]);
    expect(resolveBuiltInGitPlan(parseRuntime(['log']), { cwd })?.steps[0]?.args).toEqual([
      'log',
      '--oneline',
      '--decorate',
      '-n',
      '20',
    ]);
    expect(resolveBuiltInGitPlan(parseRuntime(['remote']), { cwd })?.steps[0]?.args).toEqual([
      'remote',
      '-v',
    ]);
    expect(resolveBuiltInGitPlan(parseRuntime(['ginit', '-b', 'main']), { cwd })?.steps[0]?.args).toEqual([
      'init',
      '-b',
      'main',
    ]);
  });

  it('injects `-c color.ui=always` only when `colorOutput: true` on colorable subcommands', () => {
    const colored = resolveBuiltInGitPlan(parseRuntime(['diff']), { cwd, colorOutput: true });
    expect(colored?.steps[0]?.args).toEqual(['-c', 'color.ui=always', 'diff']);
    expect(colored?.steps[0]?.displayCommand).toBe('git diff');

    const porcelain = resolveBuiltInGitPlan(parseRuntime(['status', '--porcelain']), {
      cwd,
      colorOutput: true,
    });
    expect(porcelain?.steps[0]?.args).toEqual(['status', '--porcelain']);

    const addColored = resolveBuiltInGitPlan(parseRuntime(['add']), { cwd, colorOutput: true });
    expect(addColored?.steps[0]?.args).toEqual(['add', '-A']);
  });

  it('yields to `oxe -- <cmd>` escape and explicit project overrides in `oxe.config.json`', () => {
    const escaped = resolveBuiltInGitPlan(parseRuntime(['--', 'add', 'express']), { cwd });
    expect(escaped).toBeUndefined();

    const customConfig: OxeConfig = {
      version: 1,
      runtime: { adapter: 'node' },
      commands: {
        add: { command: 'npm', args: ['install'] },
      },
    };
    expect(
      resolveBuiltInGitPlan(parseRuntime(['add', 'zod']), { cwd, config: customConfig }),
    ).toBeUndefined();
    // Non-overridden Git commands still work
    expect(
      resolveBuiltInGitPlan(parseRuntime(['commit', 'hi']), { cwd, config: customConfig })?.steps,
    ).toHaveLength(2);
  });

  it('formats crisp multi-step dry-run output', () => {
    const plan = resolveBuiltInGitPlan(parseRuntime(['commit', 'test msg']), { cwd })!;
    const text = formatGitDryRunOutput(plan);
    expect(text).toContain('Steps (2)');
    expect(text).toContain('1. git add -A');
    expect(text).toContain('2. git commit -m "test msg"');
  });
});

describe.skipIf(!hasGitBinary())('Built-in Git CLI end-to-end (real temp repository)', () => {
  it('supports ginit, add, auto-stage commit (no add needed), --staged, push origin main, ship, undo, and native git passthrough', async () => {
    const remoteDir = makeTempDir('oxe-git-remote-');
    const workDir = makeTempDir('oxe-git-work-');

    // Create local bare remote repo
    runNativeGit(remoteDir, ['init', '--bare', '-b', 'main']);

    // 1. Initialize working repo via `oxe ginit` (NO oxe.config.json needed!)
    const initCap = captureStreams();
    const initCode = await runCli(['ginit', '-b', 'main'], {
      cwd: workDir,
      streams: initCap.streams,
    });
    expect(initCode).toBe(0);

    // Configure local git identity & origin remote via `oxe git` & `oxe remote`
    expect(
      await runCli(['git', 'config', 'user.name', 'OXE Tester'], {
        cwd: workDir,
        streams: captureStreams().streams,
      }),
    ).toBe(0);
    expect(
      await runCli(['git', 'config', 'user.email', 'tester@oxe.local'], {
        cwd: workDir,
        streams: captureStreams().streams,
      }),
    ).toBe(0);
    expect(
      await runCli(['remote', 'add', 'origin', remoteDir], {
        cwd: workDir,
        streams: captureStreams().streams,
      }),
    ).toBe(0);

    // 2. Dry-run auto-stage commit does NOT touch working tree or create commit
    fs.writeFileSync(path.join(workDir, 'a.txt'), 'hello oxe\n', 'utf8');
    const dryCap = captureStreams();
    expect(
      await runCli(['--dry-run', 'commit', 'feat: initial'], {
        cwd: workDir,
        streams: dryCap.streams,
      }),
    ).toBe(0);
    expect(dryCap.getStdout()).toContain('git add -A');
    expect(dryCap.getStdout()).toContain('git commit -m "feat: initial"');
    expect(runNativeGit(workDir, ['status', '--porcelain'])).toBe('?? a.txt');

    // 3. Auto-stage commit WITHOUT calling `oxe add` first!
    // Also verifies shell metacharacters are passed literally (`shell: false`).
    const literalMsg = 'feat: auto stage $(echo SHOULD_NOT_RUN)';
    const commitCap = captureStreams();
    expect(
      await runCli(['commit', literalMsg], {
        cwd: workDir,
        streams: commitCap.streams,
      }),
    ).toBe(0);
    expect(runNativeGit(workDir, ['log', '-1', '--pretty=%s'])).toBe(literalMsg);
    expect(runNativeGit(workDir, ['status', '--porcelain'])).toBe('');

    // 4. `oxe add <file>` + `oxe commit --staged` commits ONLY staged file
    fs.writeFileSync(path.join(workDir, 'b.txt'), 'staged file\n', 'utf8');
    fs.writeFileSync(path.join(workDir, 'c.txt'), 'untracked file\n', 'utf8');
    expect(
      await runCli(['add', 'b.txt'], {
        cwd: workDir,
        streams: captureStreams().streams,
      }),
    ).toBe(0);
    expect(
      await runCli(['commit', '--staged', 'feat: only b'], {
        cwd: workDir,
        streams: captureStreams().streams,
      }),
    ).toBe(0);
    expect(runNativeGit(workDir, ['status', '--porcelain'])).toBe('?? c.txt');

    // 5. `oxe push origin main` pushes directly to bare remote
    const pushCap = captureStreams();
    expect(
      await runCli(['push', 'origin', 'main'], {
        cwd: workDir,
        streams: pushCap.streams,
      }),
    ).toBe(0);
    expect(runNativeGit(remoteDir, ['log', '-1', '--pretty=%s', 'main'])).toBe('feat: only b');

    // 6. `oxe ship "feat: include c" origin main` runs add -A + commit + push in one command
    const shipCap = captureStreams();
    expect(
      await runCli(['ship', 'feat: include c', 'origin', 'main'], {
        cwd: workDir,
        streams: shipCap.streams,
      }),
    ).toBe(0);
    expect(runNativeGit(remoteDir, ['log', '-1', '--pretty=%s', 'main'])).toBe('feat: include c');
    expect(runNativeGit(workDir, ['status', '--porcelain'])).toBe('');

    // 7. `oxe undo` soft-resets the last commit while keeping c.txt staged
    expect(
      await runCli(['undo'], {
        cwd: workDir,
        streams: captureStreams().streams,
      }),
    ).toBe(0);
    expect(runNativeGit(workDir, ['log', '-1', '--pretty=%s'])).toBe('feat: only b');
    expect(runNativeGit(workDir, ['status', '--porcelain'])).toBe('A  c.txt');

    // 8. `oxe push --force` requires confirmation in non-TTY unless `-y` is passed
    const blockedCap = captureStreams(false);
    const blockedCode = await runCli(['push', '--force', 'origin', 'main'], {
      cwd: workDir,
      streams: blockedCap.streams,
    });
    expect(blockedCode).not.toBe(0);
    expect(blockedCap.getStderr()).toContain('Confirmation required');

    // 9. `oxe git log --oneline` native passthrough works & matches direct `git`
    const logCap = captureStreams();
    expect(
      await runCli(['git', 'log', '-1', '--pretty=%s'], {
        cwd: workDir,
        streams: logCap.streams,
      }),
    ).toBe(0);
    expect(logCap.getStdout().trim()).toBe('feat: only b');
  });

  it('allows escaping `oxe -- add <pkg>` back to active runtime adapter', async () => {
    const nodeDir = makeTempDir('oxe-node-escape-');
    fs.writeFileSync(
      path.join(nodeDir, 'oxe.config.json'),
      JSON.stringify({ version: 1, runtime: { adapter: 'node', packageManager: 'npm' } }),
      'utf8',
    );
    const cap = captureStreams();
    const code = await runCli(['--dry-run', '--', 'add', 'lodash'], {
      cwd: nodeDir,
      streams: cap.streams,
    });
    expect(code).toBe(0);
    expect(cap.getStdout()).toContain('npm install lodash');
  });
});

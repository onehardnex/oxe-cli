import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';
import { CommandExecutor } from '../../src/core/executor/index.js';
import type { ExecutionSpec } from '../../src/core/translator/index.js';
import { Logger } from '../../src/logger/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeNodeSpec(
  code: string,
  extraArgs: string[] = [],
  overrides: Partial<ExecutionSpec> = {},
): ExecutionSpec {
  const args = ['-e', code, ...extraArgs];
  return {
    executable: process.execPath,
    args,
    cwd: process.cwd(),
    source: 'native',
    oxeCommand: 'native',
    originalArgs: args,
    requiresConfirmation: false,
    displayCommand: `node -e ...`,
    metadata: {},
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('CommandExecutor', () => {
  it('streams stdout and stderr in real time and preserves exit code 0', async () => {
    const executor = new CommandExecutor();
    const outChunks: string[] = [];
    const errChunks: string[] = [];
    let spawnedPid: number | undefined;

    const spec = makeNodeSpec(
      `process.stdout.write("hello "); process.stderr.write("warn!"); process.stdout.write("world");`,
    );

    const result = await executor.execute(spec, {
      onSpawn: ({ pid }) => {
        spawnedPid = pid;
      },
      onStdout: (chunk) => outChunks.push(chunk),
      onStderr: (chunk) => errChunks.push(chunk),
    });

    expect(spawnedPid).toBeTypeOf('number');
    expect(result.status).toBe('completed');
    expect(result.exitCode).toBe(0);
    expect(result.signal).toBeNull();
    expect(result.cancelled).toBe(false);
    expect(result.stdout).toBe('hello world');
    expect(result.stderr).toBe('warn!');
    expect(outChunks.join('')).toBe('hello world');
    expect(errChunks.join('')).toBe('warn!');
  });

  it('preserves exact non-zero native exit codes', async () => {
    const executor = new CommandExecutor();
    const spec = makeNodeSpec(`process.stderr.write("boom"); process.exit(42);`);
    const result = await executor.execute(spec);

    expect(result.status).toBe('failed');
    expect(result.exitCode).toBe(42);
    expect(result.stderr).toBe('boom');
  });

  it('spawns WITHOUT shell evaluation so shell metacharacters stay literal (PRD Section 11)', async () => {
    const executor = new CommandExecutor();
    const dangerousArgs = ['$(echo INJECTED)', 'foo; echo BAR', '`uname`', '$HOME', 'a && b'];
    const spec = makeNodeSpec(`process.stdout.write(JSON.stringify(process.argv.slice(1)));`, dangerousArgs);

    const result = await executor.execute(spec);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(dangerousArgs);
  });

  it('forwards layered environment variables without exposing values in logs', async () => {
    const logger = new Logger({ level: 'debug' });
    const executor = new CommandExecutor({ logger });

    const spec = makeNodeSpec(
      `process.stdout.write(JSON.stringify({ a: process.env.OXE_SPEC_VAR, b: process.env.OXE_OPT_VAR }));`,
      [],
      {
        env: { OXE_SPEC_VAR: 'super-secret-spec', OXE_OPT_VAR: 'overridden' },
      },
    );

    const result = await executor.execute(spec, {
      env: { OXE_OPT_VAR: 'super-secret-opt' },
    });

    expect(JSON.parse(result.stdout)).toEqual({
      a: 'super-secret-spec',
      b: 'super-secret-opt',
    });

    // Exclude the child's intentional stdout echo from log inspection:
    const nonStdoutLogs = logger
      .getEntries()
      .filter((entry) => entry.category !== 'stdout')
      .map((entry) => JSON.stringify(entry))
      .join('\n');

    expect(nonStdoutLogs).not.toContain('super-secret-spec');
    expect(nonStdoutLogs).not.toContain('super-secret-opt');
    expect(nonStdoutLogs).not.toContain('OXE_SPEC_VAR');
  });

  it('executes in the specified working directory and rejects missing cwd cleanly', async () => {
    const dir = makeTempDir('oxe-cwd-');
    const executor = new CommandExecutor();

    const spec = makeNodeSpec(`process.stdout.write(process.cwd());`, [], { cwd: dir });
    const result = await executor.execute(spec);
    expect(fs.realpathSync(result.stdout)).toBe(fs.realpathSync(dir));

    const missingSpec = makeNodeSpec(`process.exit(0);`, [], {
      cwd: path.join(dir, 'does-not-exist'),
    });
    await expect(executor.execute(missingSpec)).rejects.toMatchObject({
      code: OxeErrorCode.CONFIGURATION_INVALID,
    });
  });

  it('maps ENOENT spawn errors to OxeError(RUNTIME_NOT_FOUND) with exitCode 127', async () => {
    const executor = new CommandExecutor();
    const spec: ExecutionSpec = {
      executable: 'oxe-nonexistent-binary-xyz-99999',
      args: ['--version'],
      cwd: process.cwd(),
      source: 'builtin',
      adapterId: 'node',
      oxeCommand: 'build',
      originalArgs: [],
      requiresConfirmation: false,
      displayCommand: 'oxe-nonexistent-binary-xyz-99999 --version',
      metadata: { adapterName: 'Node.js' },
    };

    try {
      await executor.execute(spec);
      expect.fail('Expected RUNTIME_NOT_FOUND');
    } catch (error) {
      expect(error).toBeInstanceOf(OxeError);
      const oxeErr = error as OxeError;
      expect(oxeErr.code).toBe(OxeErrorCode.RUNTIME_NOT_FOUND);
      expect(oxeErr.exitCode).toBe(127);
      expect(oxeErr.format()).toContain('[OXE ERROR]');
      expect(oxeErr.format()).toContain('oxe-nonexistent-binary-xyz-99999');
    }
  });

  it('cancels a running process cleanly via handle.cancel()', async () => {
    const executor = new CommandExecutor({ defaultKillTimeoutMs: 500 });
    const spec = makeNodeSpec(`setInterval(() => {}, 1000); console.log("READY");`);

    const handle = executor.start(spec, {
      onStdout: (chunk) => {
        if (chunk.includes('READY')) {
          handle.cancel('SIGTERM');
        }
      },
    });

    const result = await handle.result;
    expect(result.cancelled).toBe(true);
    expect(result.status).toBe('cancelled');
    expect(handle.getStatus()).toBe('cancelled');
    expect(result.exitCode).not.toBe(0);
  });

  it('cancels via AbortSignal (both pre-aborted and mid-execution)', async () => {
    const executor = new CommandExecutor({ defaultKillTimeoutMs: 500 });

    // Pre-aborted
    const preAborted = new AbortController();
    preAborted.abort();
    const preRes = await executor.execute(makeNodeSpec(`console.log("never");`), {
      signal: preAborted.signal,
    });
    expect(preRes.cancelled).toBe(true);
    expect(preRes.stdout).toBe('');
    expect(preRes.exitCode).toBe(130);

    // Mid-execution
    const mid = new AbortController();
    const midRes = await executor.execute(
      makeNodeSpec(`setInterval(() => {}, 1000); console.log("STARTED");`),
      {
        signal: mid.signal,
        onStdout: (chunk) => {
          if (chunk.includes('STARTED')) {
            mid.abort();
          }
        },
      },
    );
    expect(midRes.cancelled).toBe(true);
    expect(midRes.status).toBe('cancelled');
  });

  it('enforces confirmation gates fail-closed when requiresConfirmation is true', async () => {
    const executor = new CommandExecutor();
    const spec = makeNodeSpec(`process.stdout.write("executed");`, [], {
      requiresConfirmation: true,
    });

    // Fail-closed when no handler and no skipConfirmation
    await expect(executor.execute(spec)).rejects.toMatchObject({
      code: OxeErrorCode.PERMISSION_DENIED,
    });

    // Declined by user
    const declined = await executor.execute(spec, {
      onConfirm: async () => false,
    });
    expect(declined.cancelled).toBe(true);
    expect(declined.stdout).toBe('');

    // Approved by user
    const approved = await executor.execute(spec, {
      onConfirm: async () => true,
    });
    expect(approved.exitCode).toBe(0);
    expect(approved.stdout).toBe('executed');

    // Skipped explicitly
    const skipped = await executor.execute(spec, {
      skipConfirmation: true,
    });
    expect(skipped.exitCode).toBe(0);
    expect(skipped.stdout).toBe('executed');
  });

  it('caps captured output buffer with maxCaptureBytes while continuing to stream', async () => {
    const executor = new CommandExecutor();
    let streamedLength = 0;
    const spec = makeNodeSpec(`process.stdout.write("A".repeat(200));`);

    const result = await executor.execute(spec, {
      maxCaptureBytes: 50,
      onStdout: (chunk) => {
        streamedLength += chunk.length;
      },
    });

    expect(streamedLength).toBe(200);
    expect(result.stdout.length).toBe(50);
    expect(result.stdoutTruncated).toBe(true);
    expect(result.stderrTruncated).toBe(false);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PromptDriver } from '../../src/cli/commands/index.js';
import { runCli, type CliDependencies } from '../../src/cli/program.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { OXE_VERSION } from '../../src/core/version.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createMemoryStreams(isTTY = false): {
  stdout: string;
  stderr: string;
  streams: NonNullable<CliDependencies['streams']>;
} {
  const state = {
    stdout: '',
    stderr: '',
    streams: {
      stdout: {
        write(chunk: string) {
          state.stdout += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          state.stderr += chunk;
          return true;
        },
      },
      isTTY,
    },
  };
  return state;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('CLI integration (runCli)', () => {
  it('falls back gracefully when opening TUI in non-TTY environment', async () => {
    const dir = makeTempDir('oxe-cli-');
    const io = createMemoryStreams(false);

    const code = await runCli([], { cwd: dir, streams: io.streams });
    expect(code).toBe(0);
    expect(io.stdout).toContain('requires a TTY terminal');
    expect(io.stdout).toContain('node, composer, rust, go, python');
    expect(io.stderr).toBe('');
  });

  it('prints help, subcommand help, and version output', async () => {
    const ioHelp = createMemoryStreams();
    expect(await runCli(['--help'], { streams: ioHelp.streams })).toBe(0);
    expect(ioHelp.stdout).toContain('Usage: oxe');
    expect(ioHelp.stdout).toContain('Examples:');
    expect(ioHelp.stdout).toContain('native');

    const ioVer = createMemoryStreams();
    expect(await runCli(['--version'], { streams: ioVer.streams })).toBe(0);
    expect(ioVer.stdout.trim()).toBe(OXE_VERSION);

    const ioInitHelp = createMemoryStreams();
    expect(await runCli(['init', '--help'], { streams: ioInitHelp.streams })).toBe(0);
    expect(ioInitHelp.stdout).toContain('--package-manager');
  });

  it('lists all 5 built-in adapters by default and inspects individual adapter mappings', async () => {
    const dir = makeTempDir('oxe-cli-');

    const ioJson = createMemoryStreams();
    expect(await runCli(['adapters', '--json'], { cwd: dir, streams: ioJson.streams })).toBe(0);
    const parsed = JSON.parse(ioJson.stdout) as Array<{ id: string }>;
    expect(parsed.map((item) => item.id)).toEqual(['node', 'composer', 'rust', 'go', 'python']);

    // Inspect single adapter via alias (`php` -> `composer`)
    const ioPhp = createMemoryStreams();
    expect(await runCli(['adapters', 'php'], { cwd: dir, streams: ioPhp.streams })).toBe(0);
    expect(ioPhp.stdout).toContain('PHP / Composer (composer)');
    expect(ioPhp.stdout).toContain('php artisan migrate');

    // Empty custom registry still works cleanly
    const ioEmpty = createMemoryStreams();
    expect(
      await runCli(['adapters'], {
        cwd: dir,
        registry: new AdapterRegistry(),
        streams: ioEmpty.streams,
      }),
    ).toBe(0);
    expect(ioEmpty.stdout).toContain('Registered Runtime Adapters (0)');
  });

  it('initializes oxe.config.json automatically for a single detected runtime (`oxe init`)', async () => {
    const dir = makeTempDir('oxe-init-');
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"demo"}');
    fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');

    const io = createMemoryStreams();
    const code = await runCli(['init', '--skip-check', '--json'], {
      cwd: dir,
      streams: io.streams,
    });
    expect(code).toBe(0);

    const summary = JSON.parse(io.stdout) as {
      created: boolean;
      config: { version: number; runtime: { adapter: string; packageManager: string } };
    };
    expect(summary.created).toBe(true);
    expect(summary.config.version).toBe(1);
    expect(summary.config.runtime).toEqual({ adapter: 'node', packageManager: 'pnpm' });
    expect(fs.existsSync(path.join(dir, 'oxe.config.json'))).toBe(true);

    // Re-running without --force fails safely
    const ioAgain = createMemoryStreams();
    expect(await runCli(['init', '--skip-check'], { cwd: dir, streams: ioAgain.streams })).toBe(78);
  });

  it('handles multi-runtime detection interactively via PromptDriver and requires choice in non-TTY', async () => {
    const dir = makeTempDir('oxe-multi-');
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');
    fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[package]\nname="x"\n');

    // Non-interactive without --runtime or --yes refuses to guess
    const ioNonInteractive = createMemoryStreams(false);
    const codeFail = await runCli(['init', '--skip-check'], {
      cwd: dir,
      streams: ioNonInteractive.streams,
    });
    expect(codeFail).toBe(2);
    expect(ioNonInteractive.stderr).toContain('Multiple runtimes detected');

    // Interactive prompt lets user choose `node` and `bun`
    const select = vi
      .fn<PromptDriver['select']>()
      .mockResolvedValueOnce('node' as never)
      .mockResolvedValueOnce('bun' as never);
    const prompt: PromptDriver = {
      select,
      confirm: vi.fn().mockResolvedValue(true),
    };

    const ioInteractive = createMemoryStreams(true);
    const codeOk = await runCli(['init', '--skip-check'], {
      cwd: dir,
      streams: ioInteractive.streams,
      prompt,
    });
    expect(codeOk).toBe(0);
    expect(select).toHaveBeenCalledTimes(2);

    const saved = JSON.parse(
      fs.readFileSync(path.join(dir, 'oxe.config.json'), 'utf8'),
    ) as { runtime: { adapter: string; packageManager: string } };
    expect(saved.runtime).toEqual({ adapter: 'node', packageManager: 'bun' });
  });

  it('recovers a corrupted oxe.config.json with `oxe init --force --runtime rust`', async () => {
    const dir = makeTempDir('oxe-recover-');
    fs.writeFileSync(path.join(dir, 'oxe.config.json'), '{ broken json', 'utf8');

    const io = createMemoryStreams();
    const code = await runCli(
      ['init', '--force', '--runtime', 'rust', '--skip-check'],
      { cwd: dir, streams: io.streams },
    );
    expect(code).toBe(0);
    const saved = JSON.parse(
      fs.readFileSync(path.join(dir, 'oxe.config.json'), 'utf8'),
    ) as { runtime: { adapter: string } };
    expect(saved.runtime.adapter).toBe('rust');
  });

  it('inspects runtime (--check, --commands), detects candidates when unconfigured, and redacts config env', async () => {
    const unconfiguredDir = makeTempDir('oxe-unconf-');
    fs.writeFileSync(path.join(unconfiguredDir, 'go.mod'), 'module demo\n');
    const ioUnconf = createMemoryStreams();
    expect(await runCli(['runtime'], { cwd: unconfiguredDir, streams: ioUnconf.streams })).toBe(0);
    expect(ioUnconf.stdout).toContain('Go (go)');

    // Also enriches error hint when running a runtime command without config
    const ioNoCfgRun = createMemoryStreams();
    expect(await runCli(['build'], { cwd: unconfiguredDir, streams: ioNoCfgRun.streams })).toBe(2);
    expect(ioNoCfgRun.stderr).toContain('Detected runtime candidate(s): go');

    // Configured Node project with secret env
    const dir = makeTempDir('oxe-cli-');
    fs.writeFileSync(
      path.join(dir, 'oxe.config.json'),
      JSON.stringify({
        version: 1,
        runtime: { adapter: 'node', packageManager: 'npm', executable: process.execPath },
        commands: {
          deploy: {
            command: 'run',
            args: ['deploy'],
            env: { DEPLOY_TOKEN: 'ultra-secret-value' },
            confirm: true,
          },
        },
      }),
      'utf8',
    );

    const ioRuntime = createMemoryStreams();
    expect(
      await runCli(['runtime', '--check', '--commands', '--json'], {
        cwd: dir,
        streams: ioRuntime.streams,
      }),
    ).toBe(0);
    const runtimePayload = JSON.parse(ioRuntime.stdout) as {
      activeRuntime: string;
      validation: { valid: boolean };
      commands: Array<{ command: string }>;
    };
    expect(runtimePayload.activeRuntime).toBe('node');
    expect(runtimePayload.validation.valid).toBe(true);
    expect(runtimePayload.commands.some((c) => c.command === 'deploy')).toBe(true);

    const ioConfig = createMemoryStreams();
    expect(
      await runCli(['config', '--validate', '--json'], { cwd: dir, streams: ioConfig.streams }),
    ).toBe(0);
    expect(ioConfig.stdout).not.toContain('ultra-secret-value');
    const cfgPayload = JSON.parse(ioConfig.stdout) as {
      found: boolean;
      valid: boolean;
      config: { commands: { deploy: { env: Record<string, string> } } };
    };
    expect(cfgPayload.found).toBe(true);
    expect(cfgPayload.valid).toBe(true);
    expect(cfgPayload.config.commands.deploy.env.DEPLOY_TOKEN).toBe('[REDACTED]');
  });

  it('supports --dry-run preview across all 5 built-in adapters', async () => {
    const dir = makeTempDir('oxe-dry-');
    const cases: Array<{ argv: string[]; expected: string }> = [
      { argv: ['--runtime', 'node', '--dry-run', 'server', '--port=3000'], expected: 'npm run server -- --port=3000' },
      { argv: ['--runtime', 'php', '--dry-run', 'migrate'], expected: 'php artisan migrate' },
      { argv: ['--runtime', 'rust', '--dry-run', 'build', '--release'], expected: 'cargo build --release' },
      { argv: ['--runtime', 'go', '--dry-run', 'test', './src/...'], expected: 'go test ./src/...' },
      { argv: ['--runtime', 'python', '--dry-run', 'install'], expected: 'pip install -r requirements.txt' },
    ];

    for (const tc of cases) {
      const io = createMemoryStreams();
      expect(await runCli(tc.argv, { cwd: dir, streams: io.streams })).toBe(0);
      expect(io.stdout).toContain('[OXE DRY RUN]');
      expect(io.stdout).toContain(tc.expected);
    }
  });

  it('executes `oxe native` directly and preserves stdout, stderr, and exit code', async () => {
    const dir = makeTempDir('oxe-cli-');
    const io = createMemoryStreams();

    const code = await runCli(
      [
        'native',
        process.execPath,
        '-e',
        'process.stdout.write("ok:" + process.argv[1]); process.stderr.write("err"); process.exit(7);',
        '--',
        '--port=3000',
      ],
      { cwd: dir, streams: io.streams },
    );

    expect(code).toBe(7);
    expect(io.stdout).toBe('ok:--port=3000');
    expect(io.stderr).toBe('err');
  });

  it('allows executing a custom project command named "config" via `--` escape', async () => {
    const dir = makeTempDir('oxe-cli-');
    fs.writeFileSync(
      path.join(dir, 'oxe.config.json'),
      JSON.stringify({
        version: 1,
        runtime: { adapter: 'node' },
        commands: {
          config: {
            executable: process.execPath,
            args: ['-e', 'process.stdout.write("custom-config:" + process.argv[1])'],
            argSeparator: '--',
          },
        },
      }),
      'utf8',
    );

    const io = createMemoryStreams();
    const code = await runCli(['--', 'config', '--check'], {
      cwd: dir,
      streams: io.streams,
    });

    expect(code).toBe(0);
    expect(io.stdout).toBe('custom-config:--check');
  });

  it('enforces confirmation prompt and blocks path traversal in `--config`', async () => {
    const dir = makeTempDir('oxe-cli-');

    const ioTraversal = createMemoryStreams();
    expect(await runCli(['--config', '../evil.json', 'config'], { cwd: dir, streams: ioTraversal.streams })).toBe(78);
    expect(ioTraversal.stderr).toContain('escapes the project root');

    fs.writeFileSync(
      path.join(dir, 'oxe.config.json'),
      JSON.stringify({
        version: 1,
        runtime: { adapter: 'node' },
        confirmBeforeExecute: true,
      }),
      'utf8',
    );

    const ioDenied = createMemoryStreams();
    expect(
      await runCli(['native', process.execPath, '-e', 'console.log("hi")'], {
        cwd: dir,
        streams: ioDenied.streams,
      }),
    ).toBe(126);

    const ioYes = createMemoryStreams();
    expect(
      await runCli(
        ['--yes', 'native', process.execPath, '-e', 'process.stdout.write("confirmed")'],
        { cwd: dir, streams: ioYes.streams },
      ),
    ).toBe(0);
    expect(ioYes.stdout).toBe('confirmed');
  });

  it('reports invalid config on `oxe config --validate`', async () => {
    const dir = makeTempDir('oxe-badcfg-');
    fs.writeFileSync(
      path.join(dir, 'oxe.config.json'),
      JSON.stringify({
        version: 1,
        runtime: { adapter: 'node', packageManager: 'poetry' },
      }),
      'utf8',
    );

    const io = createMemoryStreams();
    expect(await runCli(['config', '--validate'], { cwd: dir, streams: io.streams })).toBe(78);
    expect(io.stdout).toContain('invalid');
  });
});

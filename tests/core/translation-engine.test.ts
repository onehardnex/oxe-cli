import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateOxeConfig } from '../../src/config/index.js';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';
import {
  CommandParser,
  type ParsedNativeCommand,
  type ParsedRuntimeCommand,
} from '../../src/core/parser/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { TranslationEngine } from '../../src/core/translator/index.js';
import {
  MockGoAdapter,
  MockNodeAdapter,
  MockRustAdapter,
} from '../helpers/mock-adapters.js';

function setupEngine(): {
  parser: CommandParser;
  registry: AdapterRegistry;
  engine: TranslationEngine;
} {
  const parser = new CommandParser();
  const registry = new AdapterRegistry();
  registry.register(new MockNodeAdapter());
  registry.register(new MockRustAdapter());
  registry.register(new MockGoAdapter());
  const engine = new TranslationEngine(registry);
  return { parser, registry, engine };
}

function parseRuntime(parser: CommandParser, argv: string[]): ParsedRuntimeCommand {
  const parsed = parser.parse(argv);
  if (parsed.type !== 'runtime') {
    throw new Error(`Expected runtime command, got ${parsed.type}`);
  }
  return parsed;
}

function parseNative(parser: CommandParser, argv: string[]): ParsedNativeCommand {
  const parsed = parser.parse(argv);
  if (parsed.type !== 'native') {
    throw new Error(`Expected native command, got ${parsed.type}`);
  }
  return parsed;
}

describe('TranslationEngine', () => {
  const projectDir = path.resolve('/tmp/oxe-sample-project');

  it('implements Hybrid Command Translation priority: Project -> Built-in -> Adapter Default', () => {
    const { parser, engine } = setupEngine();
    const config = validateOxeConfig({
      version: 1,
      runtime: {
        adapter: 'node',
        packageManager: 'npm',
      },
      commands: {
        // Overrides built-in `build`
        build: {
          command: 'run',
          args: ['build:prod'],
          description: 'Custom production build',
        },
        // Adds brand-new custom command
        seed: {
          command: 'run',
          args: ['db:seed'],
          confirm: true,
        },
      },
    });

    // 1. Project mapping overrides built-in
    const overridden = engine.translate({
      parsedCommand: parseRuntime(parser, ['build', '--sourcemap']),
      cwd: projectDir,
      config,
    });
    expect(overridden.source).toBe('project');
    expect(overridden.executable).toBe('npm');
    expect(overridden.args).toEqual(['run', 'build:prod', '--', '--sourcemap']);
    expect(overridden.requiresConfirmation).toBe(false);

    // 2. Built-in mapping used when not overridden
    const builtin = engine.translate({
      parsedCommand: parseRuntime(parser, ['migrate']),
      cwd: projectDir,
      config,
    });
    expect(builtin.source).toBe('builtin');
    expect(builtin.executable).toBe('npm');
    expect(builtin.args).toEqual(['run', 'migrate']);

    // 3. Adapter default fallback used when neither project nor built-in matches
    const fallback = engine.translate({
      parsedCommand: parseRuntime(parser, ['script:lint', '--fix']),
      cwd: projectDir,
      config,
    });
    expect(fallback.source).toBe('adapter-default');
    expect(fallback.args).toEqual(['run', 'lint', '--', '--fix']);

    // Custom mapping confirmation flag propagates
    const seed = engine.translate({
      parsedCommand: parseRuntime(parser, ['seed']),
      cwd: projectDir,
      config,
    });
    expect(seed.source).toBe('project');
    expect(seed.requiresConfirmation).toBe(true);
  });

  it('matches PRD Section 5.2 argument forwarding examples and preserves exact order', () => {
    const { parser, engine } = setupEngine();

    const nodeServer = engine.translate({
      parsedCommand: parseRuntime(parser, ['server', '--port=3000']),
      cwd: projectDir,
      runtimeOverride: 'node',
    });
    expect(nodeServer.displayCommand).toBe('npm run server -- --port=3000');

    const rustRelease = engine.translate({
      parsedCommand: parseRuntime(parser, ['build', '--release', '--target', 'x86_64']),
      cwd: projectDir,
      runtimeOverride: 'rust',
    });
    expect(rustRelease.executable).toBe('cargo');
    expect(rustRelease.args).toEqual(['build', '--release', '--target', 'x86_64']);

    const goDefaultTest = engine.translate({
      parsedCommand: parseRuntime(parser, ['test']),
      cwd: projectDir,
      runtimeOverride: 'go',
    });
    expect(goDefaultTest.displayCommand).toBe('go test ./...');

    const goScopedTest = engine.translate({
      parsedCommand: parseRuntime(parser, ['test', './src/...', '-v']),
      cwd: projectDir,
      runtimeOverride: 'go',
    });
    expect(goScopedTest.displayCommand).toBe('go test ./src/... -v');
  });

  it('supports native command passthrough even with zero adapters registered', () => {
    const parser = new CommandParser();
    const emptyRegistry = new AdapterRegistry();
    const engine = new TranslationEngine(emptyRegistry);

    const spec = engine.translate({
      parsedCommand: parseNative(parser, ['native', 'npm', 'install', 'express']),
      cwd: projectDir,
    });

    expect(spec.source).toBe('native');
    expect(spec.adapterId).toBeUndefined();
    expect(spec.executable).toBe('npm');
    expect(spec.args).toEqual(['install', 'express']);
    expect(spec.displayCommand).toBe('npm install express');
  });

  it('rejects extra arguments when a mapping sets forwardArgs: false', () => {
    const { parser, engine } = setupEngine();
    const config = validateOxeConfig({
      version: 1,
      runtime: { adapter: 'rust' },
      commands: {
        release: {
          command: 'build',
          args: ['--release'],
          forwardArgs: false,
        },
      },
    });

    const ok = engine.translate({
      parsedCommand: parseRuntime(parser, ['release']),
      cwd: projectDir,
      config,
    });
    expect(ok.args).toEqual(['build', '--release']);

    try {
      engine.translate({
        parsedCommand: parseRuntime(parser, ['release', '--verbose']),
        cwd: projectDir,
        config,
      });
      expect.fail('Expected INVALID_ARGUMENTS');
    } catch (error) {
      expect(error).toBeInstanceOf(OxeError);
      expect((error as OxeError).code).toBe(OxeErrorCode.INVALID_ARGUMENTS);
    }
  });

  it('does not leak config commands from another runtime when overridden via --runtime', () => {
    const { parser, engine } = setupEngine();
    const nodeConfig = validateOxeConfig({
      version: 1,
      runtime: { adapter: 'node', packageManager: 'pnpm' },
      commands: {
        build: { command: 'run', args: ['node-only-build'] },
      },
    });

    const rustSpec = engine.translate({
      parsedCommand: parseRuntime(parser, ['--runtime', 'rust', 'build']),
      cwd: projectDir,
      config: nodeConfig,
    });

    expect(rustSpec.adapterId).toBe('rust');
    expect(rustSpec.source).toBe('builtin');
    expect(rustSpec.executable).toBe('cargo');
    expect(rustSpec.args).toEqual(['build']);
  });

  it('resolves safe relative mapping cwd and blocks path traversal', () => {
    const { parser, engine } = setupEngine();
    const safeConfig = validateOxeConfig({
      version: 1,
      runtime: { adapter: 'rust' },
      commands: {
        api: { command: 'build', cwd: 'services/api', executable: 'cargo' },
        escape: { command: 'build', cwd: '../../outside' },
      },
    });

    const ok = engine.translate({
      parsedCommand: parseRuntime(parser, ['api']),
      cwd: projectDir,
      config: safeConfig,
    });
    expect(ok.cwd).toBe(path.join(projectDir, 'services/api'));

    expect(() =>
      engine.translate({
        parsedCommand: parseRuntime(parser, ['escape']),
        cwd: projectDir,
        config: safeConfig,
      }),
    ).toThrow(/escapes the project root/i);
  });

  it('rejects Object.prototype property names like toString or constructor', () => {
    const { parser, engine } = setupEngine();
    expect(() =>
      engine.translate({
        parsedCommand: parseRuntime(parser, ['toString']),
        cwd: projectDir,
        runtimeOverride: 'rust',
      }),
    ).toThrow(OxeError);

    expect(() =>
      engine.translate({
        parsedCommand: parseRuntime(parser, ['constructor']),
        cwd: projectDir,
        runtimeOverride: 'rust',
      }),
    ).toThrow(OxeError);
  });

  it('throws UNSUPPORTED_RUNTIME when no runtime is configured or overridden', () => {
    const { parser, engine } = setupEngine();
    try {
      engine.translate({
        parsedCommand: parseRuntime(parser, ['build']),
        cwd: projectDir,
      });
      expect.fail('Expected UNSUPPORTED_RUNTIME');
    } catch (error) {
      expect((error as OxeError).code).toBe(OxeErrorCode.UNSUPPORTED_RUNTIME);
    }
  });

  it('validates adapter-specific configuration before translating', () => {
    const { parser, engine } = setupEngine();
    const badConfig = validateOxeConfig({
      version: 1,
      runtime: {
        adapter: 'node',
        options: { strictScripts: 'invalid-type' },
      },
    });

    try {
      engine.translate({
        parsedCommand: parseRuntime(parser, ['build']),
        cwd: projectDir,
        config: badConfig,
      });
      expect.fail('Expected CONFIGURATION_INVALID');
    } catch (error) {
      expect((error as OxeError).code).toBe(OxeErrorCode.CONFIGURATION_INVALID);
    }
  });

  it('merges and sorts available commands across built-in and project mappings', () => {
    const { engine } = setupEngine();
    const config = validateOxeConfig({
      version: 1,
      runtime: { adapter: 'nodejs' }, // alias of `node`!
      commands: {
        build: { command: 'run', args: ['custom-build'], description: 'Override' },
        alpha: { command: 'run', args: ['alpha'] },
      },
    });

    const list = engine.listAvailableCommands('node', config);
    expect(list.find((c) => c.command === 'alpha')).toEqual({
      command: 'alpha',
      source: 'project',
    });
    expect(list.find((c) => c.command === 'build')).toEqual({
      command: 'build',
      source: 'project',
      description: 'Override',
    });
    expect(list.find((c) => c.command === 'install')?.source).toBe('builtin');
  });
});

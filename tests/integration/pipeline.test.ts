import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadProjectConfig } from '../../src/config/index.js';
import {
  AdapterRegistry,
  BaseRuntimeAdapter,
  CommandExecutor,
  CommandParser,
  TranslationEngine,
  type AdapterCommandMapping,
  type DetectionResult,
  type RuntimeValidationResult,
} from '../../src/core/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Custom test adapter proving PRD Section 4.2 extensibility:
 * adding a new adapter requires ZERO changes to Core Parser, Translator, or Executor.
 */
class EchoNodeScriptAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'echo-runtime',
      name: 'Echo Script Runtime',
      version: '1.0.0',
      defaultExecutable: process.execPath,
      supportedTools: ['node'],
      indicatorFiles: ['oxe.config.json'],
      isCustom: true,
    });
  }

  public detect(): DetectionResult {
    return { detected: true, confidence: 1, matchedFiles: ['oxe.config.json'] };
  }

  public getBuiltInMappings(): Record<string, AdapterCommandMapping> {
    return {
      greet: {
        args: ['-e', 'console.log("HELLO:" + process.argv.slice(1).join("|"))'],
        argSeparator: '--',
        forwardArgs: true,
      },
    };
  }

  public validateRuntime(): RuntimeValidationResult {
    return { valid: true, executable: process.execPath, version: process.version };
  }
}

describe('End-to-end Core Pipeline', () => {
  it('runs User Input -> Parser -> Translator -> Registry -> Executor -> Native Process', async () => {
    const projectRoot = makeTempDir('oxe-pipeline-');
    fs.writeFileSync(
      path.join(projectRoot, 'oxe.config.json'),
      JSON.stringify(
        {
          version: 1,
          runtime: { adapter: 'echo-runtime' },
          commands: {
            custom: {
              args: [
                '-e',
                'console.log(JSON.stringify({ mode: process.env.APP_MODE, args: process.argv.slice(1) }))',
              ],
              argSeparator: '--',
              env: { APP_MODE: 'production' },
              forwardArgs: true,
            },
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    const parser = new CommandParser();
    const registry = new AdapterRegistry();
    registry.register(new EchoNodeScriptAdapter());
    const translator = new TranslationEngine(registry);
    const executor = new CommandExecutor();

    const loaded = loadProjectConfig(projectRoot);
    expect(loaded).toBeDefined();

    // 1. Built-in mapping with preserved flag ordering
    const builtInParsed = parser.parseLine('oxe greet --first one --second=2', {
      stripLeadingOxe: true,
    });
    expect(builtInParsed.type).toBe('runtime');
    if (builtInParsed.type === 'runtime') {
      const spec = translator.translate({
        parsedCommand: builtInParsed,
        cwd: projectRoot,
        config: loaded!.config,
      });
      const result = await executor.execute(spec);
      expect(result.exitCode).toBe(0);
      expect(result.stdout.trim()).toBe('HELLO:--first|one|--second=2');
    }

    // 2. Project custom mapping with scoped env
    const customParsed = parser.parse(['custom', '--release', 'target/app']);
    if (customParsed.type === 'runtime') {
      const spec = translator.translate({
        parsedCommand: customParsed,
        cwd: projectRoot,
        config: loaded!.config,
      });
      expect(spec.source).toBe('project');
      const result = await executor.execute(spec);
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        mode: 'production',
        args: ['--release', 'target/app'],
      });
    }
  });
});

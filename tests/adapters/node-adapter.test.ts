import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NodeAdapter } from '../../src/adapters/index.js';
import { validateOxeConfig } from '../../src/config/index.js';
import { CommandParser, type ParsedRuntimeCommand } from '../../src/core/parser/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { TranslationEngine } from '../../src/core/translator/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-node-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function createTranslator() {
  const parser = new CommandParser();
  const registry = new AdapterRegistry();
  registry.register(new NodeAdapter());
  const engine = new TranslationEngine(registry);
  const translate = (argv: string[], pm?: string, options?: Record<string, unknown>) => {
    const parsed = parser.parse(argv) as ParsedRuntimeCommand;
    const config = validateOxeConfig({
      version: 1,
      runtime: {
        adapter: 'node',
        ...(pm ? { packageManager: pm } : {}),
        ...(options ? { options } : {}),
      },
    });
    return engine.translate({ parsedCommand: parsed, cwd: '/tmp/proj', config });
  };
  return { translate, registry };
}

describe('NodeAdapter', () => {
  it('matches all PRD Section 4.1 & 5.2 npm translation examples', () => {
    const { translate } = createTranslator();

    expect(translate(['install'], 'npm').displayCommand).toBe('npm install');
    expect(translate(['migrate'], 'npm').displayCommand).toBe('npm run migrate');
    expect(translate(['build'], 'npm').displayCommand).toBe('npm run build');
    expect(translate(['server', '--port=3000'], 'npm').displayCommand).toBe(
      'npm run server -- --port=3000',
    );
    // Avoids duplicating `--` if user already passed it
    expect(translate(['server', '--', '--port=3000'], 'npm').displayCommand).toBe(
      'npm run server -- --port=3000',
    );
    expect(translate(['add', 'express', '--save-dev'], 'npm').displayCommand).toBe(
      'npm install express --save-dev',
    );
    expect(translate(['remove', 'lodash'], 'npm').displayCommand).toBe('npm uninstall lodash');
  });

  it('supports pnpm, yarn, and bun without inserting extra `--`', () => {
    const { translate } = createTranslator();

    expect(translate(['server', '--port=3000'], 'pnpm').displayCommand).toBe(
      'pnpm run server --port=3000',
    );
    expect(translate(['add', 'zod'], 'pnpm').displayCommand).toBe('pnpm add zod');
    expect(translate(['update'], 'yarn').displayCommand).toBe('yarn upgrade');
    expect(translate(['build', '--minify'], 'bun').displayCommand).toBe('bun run build --minify');
  });

  it('supports opt-in script fallback via runtime.options.useScriptFallback', () => {
    const { translate } = createTranslator();

    expect(() => translate(['codegen'], 'npm')).toThrow(/Command mapping not found/);

    const fallback = translate(['codegen', '--watch'], 'npm', { useScriptFallback: true });
    expect(fallback.source).toBe('adapter-default');
    expect(fallback.displayCommand).toBe('npm run codegen -- --watch');
  });

  it('detects package.json, lockfiles, and packageManager field accurately', () => {
    const adapter = new NodeAdapter();

    const empty = makeTempDir();
    expect(adapter.detect({ cwd: empty }).detected).toBe(false);

    const pnpmDir = makeTempDir();
    fs.writeFileSync(path.join(pnpmDir, 'package.json'), '{}');
    fs.writeFileSync(path.join(pnpmDir, 'pnpm-lock.yaml'), '');
    expect(adapter.detect({ cwd: pnpmDir })).toMatchObject({
      detected: true,
      packageManager: 'pnpm',
      confidence: 0.95,
    });

    const fieldDir = makeTempDir();
    fs.writeFileSync(
      path.join(fieldDir, 'package.json'),
      JSON.stringify({ name: 'demo', packageManager: 'yarn@4.5.0' }),
    );
    expect(adapter.detect({ cwd: fieldDir })).toMatchObject({
      detected: true,
      packageManager: 'yarn',
      confidence: 0.95,
    });

    const bunDir = makeTempDir();
    fs.writeFileSync(path.join(bunDir, 'package.json'), '{}');
    fs.writeFileSync(path.join(bunDir, 'bun.lock'), '');
    expect(adapter.detect({ cwd: bunDir }).packageManager).toBe('bun');
  });

  it('validates config options and resolves aliases', () => {
    const adapter = new NodeAdapter();
    expect(adapter.validateConfig({ packageManager: 'pnpm', useScriptFallback: true }).valid).toBe(
      true,
    );
    expect(adapter.validateConfig({ packageManager: 'cargo' }).valid).toBe(false);
    expect(adapter.validateConfig({ useScriptFallback: 'yes' }).valid).toBe(false);

    const { registry } = createTranslator();
    expect(registry.resolveCanonicalId('nodejs')).toBe('node');
    expect(registry.resolveCanonicalId('ts')).toBe('node');
  });

  it('probes executable availability safely via validateRuntime', async () => {
    const adapter = new NodeAdapter();
    const ok = await adapter.validateRuntime({
      cwd: process.cwd(),
      runtimeOptions: { executable: process.execPath },
    });
    expect(ok.valid).toBe(true);
    expect(ok.version).toMatch(/^v\d+\./);

    const missing = await adapter.validateRuntime({
      cwd: process.cwd(),
      runtimeOptions: { executable: 'oxe-missing-npm-binary-999' },
    });
    expect(missing.valid).toBe(false);
    expect(missing.message).toContain('not found');
  });
});

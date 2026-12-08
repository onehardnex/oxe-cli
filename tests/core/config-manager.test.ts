import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { registerBuiltInAdapters } from '../../src/adapters/index.js';
import {
  ProjectConfigManager,
  redactConfigForDisplay,
} from '../../src/config/index.js';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-cfg-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ProjectConfigManager', () => {
  const manager = new ProjectConfigManager();

  it('creates, saves, loads, updates, and removes custom command mappings cleanly', () => {
    const dir = makeTempDir();
    expect(manager.exists(dir)).toBe(false);

    const cfg = manager.createDefaultConfig({
      adapter: 'node',
      packageManager: 'pnpm',
    });

    const saved = manager.save(dir, cfg);
    expect(manager.exists(dir)).toBe(true);

    // Refuses overwrite unless overwrite: true
    expect(() => manager.save(dir, cfg)).toThrow(/already exists/i);

    // Written JSON omits noisy false defaults
    const rawOnDisk = JSON.parse(fs.readFileSync(saved.filePath, 'utf8')) as Record<string, unknown>;
    expect(rawOnDisk).toEqual({
      version: 1,
      runtime: { adapter: 'node', packageManager: 'pnpm' },
      commands: {},
    });

    // Add custom command mapping
    const afterSet = manager.setCommandMapping(dir, 'deploy', {
      command: 'run',
      args: ['deploy:prod'],
      confirm: true,
      env: { TOKEN: 'secret-123' },
    });
    expect(afterSet.config.commands.deploy?.confirm).toBe(true);

    // Redaction hides env secrets
    const redacted = redactConfigForDisplay(afterSet.config);
    expect(JSON.stringify(redacted)).not.toContain('secret-123');

    // Remove custom mapping
    const removed = manager.removeCommandMapping(dir, 'deploy');
    expect(removed.removed).toBe(true);
    expect(removed.result.config.commands.deploy).toBeUndefined();

    const removedAgain = manager.removeCommandMapping(dir, 'deploy');
    expect(removedAgain.removed).toBe(false);
  });

  it('rejects unsupported future schema versions clearly', () => {
    try {
      manager.validate({ version: 2, runtime: { adapter: 'node' } });
      expect.fail('Expected CONFIGURATION_INVALID');
    } catch (err) {
      expect(err).toBeInstanceOf(OxeError);
      expect((err as OxeError).code).toBe(OxeErrorCode.CONFIGURATION_INVALID);
      expect((err as OxeError).message).toContain('Unsupported configuration schema version (2)');
    }
  });

  it('validates config against registered adapters, tools, options, and safe cwds', () => {
    const registry = new AdapterRegistry();
    registerBuiltInAdapters(registry);

    // Valid alias produces warning, still valid
    const phpCfg = manager.createDefaultConfig({ adapter: 'php' });
    const phpReport = manager.validateWithRegistry(phpCfg, registry);
    expect(phpReport.valid).toBe(true);
    expect(phpReport.canonicalAdapterId).toBe('composer');
    expect(phpReport.warnings[0]).toContain('alias');

    // Invalid packageManager for Node
    const badPm = manager.createDefaultConfig({ adapter: 'node', packageManager: 'poetry' });
    const badPmReport = manager.validateWithRegistry(badPm, registry);
    expect(badPmReport.valid).toBe(false);
    expect(badPmReport.errors[0]).toContain('not listed as a supported tool');

    // Unregistered adapter
    const missingAdapter = manager.createDefaultConfig({ adapter: 'elixir' });
    expect(manager.validateWithRegistry(missingAdapter, registry).valid).toBe(false);

    // Path traversal inside commands.<name>.cwd
    const traversalCfg = manager.createDefaultConfig({
      adapter: 'rust',
      commands: { evil: { command: 'build', cwd: '../../etc' } },
    });
    const traversalReport = manager.validateWithRegistry(traversalCfg, registry);
    expect(traversalReport.valid).toBe(false);
    expect(traversalReport.errors[0]).toContain('escapes the project root');
  });
});

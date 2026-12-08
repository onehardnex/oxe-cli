import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { registerBuiltInAdapters } from '../../src/adapters/index.js';
import type { RuntimeAdapter } from '../../src/core/adapter/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { ProjectRuntimeDetector } from '../../src/detection/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-detect-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ProjectRuntimeDetector', () => {
  it('returns empty array for empty or missing directories', async () => {
    const registry = new AdapterRegistry();
    registerBuiltInAdapters(registry);
    const detector = new ProjectRuntimeDetector(registry);

    const empty = makeTempDir();
    expect(await detector.detect(empty)).toEqual([]);
    expect(await detector.detect(path.join(empty, 'nope'))).toEqual([]);
  });

  it('ranks multiple detected runtimes by descending confidence (e.g. Laravel + Vite)', async () => {
    const registry = new AdapterRegistry();
    registerBuiltInAdapters(registry);
    const detector = new ProjectRuntimeDetector(registry);

    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'composer.json'), '{}');
    fs.writeFileSync(path.join(dir, 'artisan'), '');
    fs.writeFileSync(path.join(dir, 'package.json'), '{}'); // no lockfile -> 0.85 vs 0.95

    const candidates = await detector.detect(dir);
    expect(detector.hasMultipleCandidates(candidates)).toBe(true);
    expect(candidates.map((c) => c.adapterId)).toEqual(['composer', 'node']);
    expect(candidates[0]!.result.confidence).toBeGreaterThan(candidates[1]!.result.confidence);

    const primary = await detector.detectPrimary(dir);
    expect(primary?.adapterId).toBe('composer');
  });

  it('isolates exceptions thrown by a faulty custom adapter', async () => {
    const registry = new AdapterRegistry();
    registerBuiltInAdapters(registry);
    const brokenAdapter: RuntimeAdapter = {
      id: 'broken',
      name: 'Broken',
      version: '1.0.0',
      metadata: {
        id: 'broken',
        name: 'Broken',
        version: '1.0.0',
        defaultExecutable: 'broken',
        supportedTools: ['broken'],
        indicatorFiles: ['broken.toml'],
        isCustom: true,
      },
      detect() {
        throw new Error('boom during detect');
      },
      getExecutable: () => 'broken',
      getBuiltInMappings: () => ({}),
      transformArguments: () => [],
      validateRuntime: () => ({ valid: false, executable: 'broken' }),
    };
    registry.register(brokenAdapter);

    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'go.mod'), 'module test\n');

    const detector = new ProjectRuntimeDetector(registry);
    const found = await detector.detect(dir);
    expect(found.map((c) => c.adapterId)).toEqual(['go']);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PythonAdapter } from '../../src/adapters/index.js';
import { validateOxeConfig } from '../../src/config/index.js';
import { CommandParser, type ParsedRuntimeCommand } from '../../src/core/parser/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { TranslationEngine } from '../../src/core/translator/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-py-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('PythonAdapter (pip, uv, Poetry)', () => {
  const parser = new CommandParser();
  const registry = new AdapterRegistry();
  registry.register(new PythonAdapter());
  const engine = new TranslationEngine(registry);

  const translate = (argv: string[], pm?: string, options?: Record<string, unknown>) => {
    const config = validateOxeConfig({
      version: 1,
      runtime: {
        adapter: 'python',
        ...(pm ? { packageManager: pm } : {}),
        ...(options ? { options } : {}),
      },
    });
    return engine.translate({
      parsedCommand: parser.parse(argv) as ParsedRuntimeCommand,
      cwd: '/tmp/py-app',
      config,
    });
  };

  it('matches PRD Section 4.1 pip defaults and pytest mapping', () => {
    expect(translate(['install']).displayCommand).toBe('pip install -r requirements.txt');
    expect(translate(['test']).displayCommand).toBe('pytest');
    expect(translate(['test', '-k', 'auth', '-q']).displayCommand).toBe('pytest -k auth -q');
    expect(translate(['build']).displayCommand).toBe('python3 -m build');
    expect(translate(['add', 'fastapi']).displayCommand).toBe('pip install fastapi');

    const custom = translate(['install'], 'pip', {
      requirementsFile: 'requirements-dev.txt',
    });
    expect(custom.displayCommand).toBe('pip install -r requirements-dev.txt');
  });

  it('translates commands cleanly for uv and Poetry', () => {
    expect(translate(['install'], 'uv').displayCommand).toBe('uv sync');
    expect(translate(['add', 'httpx'], 'uv').displayCommand).toBe('uv add httpx');
    expect(translate(['test', '-v'], 'uv').displayCommand).toBe('uv run pytest -v');
    expect(translate(['build'], 'uv').displayCommand).toBe('uv build');

    expect(translate(['install'], 'poetry').displayCommand).toBe('poetry install');
    expect(translate(['test'], 'poetry').displayCommand).toBe('poetry run pytest');
    expect(translate(['build'], 'poetry').displayCommand).toBe('poetry build');
  });

  it('detects uv.lock, poetry.lock, pyproject.toml tool tables, and requirements.txt', () => {
    const adapter = new PythonAdapter();

    const uvDir = makeTempDir();
    fs.writeFileSync(path.join(uvDir, 'pyproject.toml'), '[project]\nname = "demo"\n');
    fs.writeFileSync(path.join(uvDir, 'uv.lock'), '');
    expect(adapter.detect({ cwd: uvDir })).toMatchObject({
      detected: true,
      packageManager: 'uv',
      confidence: 0.95,
    });

    const poetryDir = makeTempDir();
    fs.writeFileSync(path.join(poetryDir, 'pyproject.toml'), '[tool.poetry]\nname = "demo"\n');
    expect(adapter.detect({ cwd: poetryDir })).toMatchObject({
      detected: true,
      packageManager: 'poetry',
      confidence: 0.92,
    });

    const pipDir = makeTempDir();
    fs.writeFileSync(path.join(pipDir, 'requirements.txt'), 'pytest==8.0.0\n');
    expect(adapter.detect({ cwd: pipDir })).toMatchObject({
      detected: true,
      packageManager: 'pip',
      confidence: 0.84,
    });
  });

  it('validates python adapter options', () => {
    const adapter = new PythonAdapter();
    expect(
      adapter.validateConfig({
        packageManager: 'uv',
        pythonExecutable: 'python3.12',
        requirementsFile: 'reqs.txt',
      }).valid,
    ).toBe(true);
    expect(adapter.validateConfig({ packageManager: 'conda' }).valid).toBe(false);
    expect(adapter.validateConfig({ pythonExecutable: '' }).valid).toBe(false);
  });
});

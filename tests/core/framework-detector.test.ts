import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NodeAdapter } from '../../src/adapters/index.js';
import {
  detectProjectFramework,
  extractCleanVersion,
  probeLiveRuntimeVersion,
} from '../../src/detection/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-fw-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('detectProjectFramework', () => {
  it('returns detected: false on empty directories', () => {
    const dir = makeTempDir();
    expect(detectProjectFramework(dir)).toEqual({
      detected: false,
      allDetected: [],
    });
  });

  it('detects Node.js frameworks (Next.js, React + Vite, React + Ink)', () => {
    const nextDir = makeTempDir();
    fs.writeFileSync(
      path.join(nextDir, 'package.json'),
      JSON.stringify({ dependencies: { next: '^15.1.0', react: '^19.0.0' } }),
    );
    expect(detectProjectFramework(nextDir)).toMatchObject({
      detected: true,
      name: 'Next.js',
      version: 'v15.1.0',
      runtimeId: 'node',
    });

    const viteDir = makeTempDir();
    fs.writeFileSync(
      path.join(viteDir, 'package.json'),
      JSON.stringify({ dependencies: { react: '^18.3.1' }, devDependencies: { vite: '^6.0.0' } }),
    );
    expect(detectProjectFramework(viteDir)).toMatchObject({
      detected: true,
      name: 'React + Vite',
      runtimeId: 'node',
    });

    const inkDir = makeTempDir();
    fs.writeFileSync(
      path.join(inkDir, 'package.json'),
      JSON.stringify({ dependencies: { ink: '^5.0.1', react: '^18.3.1' } }),
    );
    expect(detectProjectFramework(inkDir)).toMatchObject({
      detected: true,
      name: 'React + Ink',
      version: 'v5.0.1',
      category: 'cli-tui',
    });
  });

  it('detects Laravel, Rust Axum, Go Gin, and Python FastAPI', () => {
    const phpDir = makeTempDir();
    fs.writeFileSync(
      path.join(phpDir, 'composer.json'),
      JSON.stringify({ require: { 'laravel/framework': '^11.9.0' } }),
    );
    fs.writeFileSync(path.join(phpDir, 'artisan'), '');
    expect(detectProjectFramework(phpDir)).toMatchObject({
      detected: true,
      name: 'Laravel',
      version: 'v11.9.0',
      runtimeId: 'composer',
    });

    const rustDir = makeTempDir();
    fs.writeFileSync(
      path.join(rustDir, 'Cargo.toml'),
      '[package]\nname = "api"\n[dependencies]\naxum = { version = "0.7.5", features = ["macros"] }\n',
    );
    expect(detectProjectFramework(rustDir)).toMatchObject({
      detected: true,
      name: 'Axum',
      version: 'v0.7.5',
      runtimeId: 'rust',
    });

    const goDir = makeTempDir();
    fs.writeFileSync(
      path.join(goDir, 'go.mod'),
      'module example.com/api\nrequire github.com/gin-gonic/gin v1.10.0\n',
    );
    expect(detectProjectFramework(goDir)).toMatchObject({
      detected: true,
      name: 'Gin',
      version: 'v1.10.0',
      runtimeId: 'go',
    });

    const pyDir = makeTempDir();
    fs.writeFileSync(path.join(pyDir, 'requirements.txt'), 'fastapi==0.115.0\nuvicorn>=0.30\n');
    expect(detectProjectFramework(pyDir)).toMatchObject({
      detected: true,
      name: 'FastAPI',
      version: 'v0.115.0',
      runtimeId: 'python',
    });
  });

  it('prioritizes framework matching preferredRuntimeId in multi-runtime repos', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'composer.json'),
      JSON.stringify({ require: { 'laravel/framework': '^11.0' } }),
    );
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ devDependencies: { vite: '^5.4.0' } }),
    );

    expect(detectProjectFramework(dir, 'composer').name).toBe('Laravel');
    expect(detectProjectFramework(dir, 'node').name).toBe('Vite');
    expect(detectProjectFramework(dir).allDetected).toHaveLength(2);
  });
});

describe('runtime version probe', () => {
  it('extracts clean vX.Y.Z versions from common runtime outputs', () => {
    expect(extractCleanVersion('v20.20.2')).toBe('v20.20.2');
    expect(extractCleanVersion('10.8.2')).toBe('v10.8.2');
    expect(extractCleanVersion('go version go1.23.1 linux/amd64')).toBe('v1.23.1');
    expect(extractCleanVersion('PHP 8.3.12 (cli) (built: Sep 2024)')).toBe('v8.3.12');
    expect(extractCleanVersion('Python 3.12.4')).toBe('v3.12.4');
    expect(extractCleanVersion('rustc 1.82.0 (f6e511eec 2024-10-15)')).toBe('v1.82.0');
    expect(extractCleanVersion(undefined)).toBeUndefined();
  });

  it('probes live Node.js version cleanly with shell: false', async () => {
    const info = await probeLiveRuntimeVersion(new NodeAdapter(), process.cwd(), {
      packageManager: 'npm',
    });
    expect(info.runtimeName).toBe('Node.js');
    expect(info.runtimeAvailable).toBe(true);
    expect(info.runtimeVersion).toMatch(/^v\d+\.\d+/);
    expect(info.packageManagerName).toBe('npm');
  });
});

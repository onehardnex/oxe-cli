import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RustAdapter } from '../../src/adapters/index.js';
import { CommandParser, type ParsedRuntimeCommand } from '../../src/core/parser/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { TranslationEngine } from '../../src/core/translator/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-rust-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('RustAdapter (Cargo)', () => {
  const parser = new CommandParser();
  const registry = new AdapterRegistry();
  registry.register(new RustAdapter());
  const engine = new TranslationEngine(registry);

  const translate = (argv: string[]) =>
    engine.translate({
      parsedCommand: parser.parse(argv) as ParsedRuntimeCommand,
      cwd: '/tmp/rust-crate',
      runtimeOverride: 'rust',
    });

  it('matches all PRD Section 4.1 & 5.2 Cargo translation examples', () => {
    expect(translate(['build']).displayCommand).toBe('cargo build');
    expect(translate(['build', '--release']).displayCommand).toBe('cargo build --release');
    expect(translate(['run', '--', '--port', '8080']).displayCommand).toBe(
      'cargo run -- --port 8080',
    );
    expect(translate(['test', '--workspace']).displayCommand).toBe('cargo test --workspace');
    expect(translate(['check']).displayCommand).toBe('cargo check');
    expect(translate(['lint']).displayCommand).toBe('cargo clippy');
    expect(translate(['format', '--check']).displayCommand).toBe('cargo fmt --check');
    expect(translate(['install']).displayCommand).toBe('cargo fetch');
  });

  it('detects Cargo.toml and Cargo.lock', () => {
    const adapter = new RustAdapter();
    const dir = makeTempDir();
    expect(adapter.detect({ cwd: dir }).detected).toBe(false);

    fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[package]\nname = "demo"\n');
    expect(adapter.detect({ cwd: dir })).toMatchObject({
      detected: true,
      confidence: 0.88,
      packageManager: 'cargo',
    });

    fs.writeFileSync(path.join(dir, 'Cargo.lock'), '');
    expect(adapter.detect({ cwd: dir }).confidence).toBe(0.95);
  });
});

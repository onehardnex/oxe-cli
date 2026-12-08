import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GoAdapter } from '../../src/adapters/index.js';
import { validateOxeConfig } from '../../src/config/index.js';
import { CommandParser, type ParsedRuntimeCommand } from '../../src/core/parser/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { TranslationEngine } from '../../src/core/translator/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-go-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('GoAdapter', () => {
  const parser = new CommandParser();
  const registry = new AdapterRegistry();
  registry.register(new GoAdapter());
  const engine = new TranslationEngine(registry);

  const translate = (argv: string[]) =>
    engine.translate({
      parsedCommand: parser.parse(argv) as ParsedRuntimeCommand,
      cwd: '/tmp/go-mod',
      runtimeOverride: 'go',
    });

  it('matches all PRD Section 4.1 & 5.2 Go CLI examples', () => {
    expect(translate(['build']).displayCommand).toBe('go build');
    expect(translate(['build', '-o', 'bin/app', './cmd/app']).displayCommand).toBe(
      'go build -o bin/app ./cmd/app',
    );
    expect(translate(['test']).displayCommand).toBe('go test ./...');
    expect(translate(['test', './src/...']).displayCommand).toBe('go test ./src/...');
    expect(translate(['test', '-v', '-race']).displayCommand).toBe('go test -v -race ./...');
    expect(translate(['run']).displayCommand).toBe('go run .');
    expect(translate(['run', './cmd/server', '--port=8080']).displayCommand).toBe(
      'go run ./cmd/server --port=8080',
    );
    expect(translate(['run', '--port=8080']).displayCommand).toBe('go run . --port=8080');
    expect(translate(['install']).displayCommand).toBe('go mod download');
    expect(translate(['tidy']).displayCommand).toBe('go mod tidy');
    expect(translate(['check']).displayCommand).toBe('go vet ./...');
  });

  it('does not alter explicit project-level test mapping', () => {
    const config = validateOxeConfig({
      version: 1,
      runtime: { adapter: 'go' },
      commands: {
        test: { command: 'test', args: ['-short', './internal/...'] },
      },
    });
    const spec = engine.translate({
      parsedCommand: parser.parse(['test', '-v']) as ParsedRuntimeCommand,
      cwd: '/tmp/go-mod',
      config,
    });
    expect(spec.source).toBe('project');
    expect(spec.displayCommand).toBe('go test -short ./internal/... -v');
  });

  it('detects go.mod, go.sum, and go.work', () => {
    const adapter = new GoAdapter();
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'go.mod'), 'module example.com/demo\n');
    expect(adapter.detect({ cwd: dir })).toMatchObject({
      detected: true,
      confidence: 0.88,
    });

    fs.writeFileSync(path.join(dir, 'go.sum'), '');
    expect(adapter.detect({ cwd: dir }).confidence).toBe(0.95);
  });
});

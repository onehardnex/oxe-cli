import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ComposerAdapter } from '../../src/adapters/index.js';
import { validateOxeConfig } from '../../src/config/index.js';
import { CommandParser, type ParsedRuntimeCommand } from '../../src/core/parser/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { TranslationEngine } from '../../src/core/translator/index.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-php-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ComposerAdapter (PHP / Composer + Laravel Artisan)', () => {
  const parser = new CommandParser();
  const registry = new AdapterRegistry();
  registry.register(new ComposerAdapter());
  const engine = new TranslationEngine(registry);

  const translate = (argv: string[], adapterKey = 'composer', options?: Record<string, unknown>) => {
    const parsed = parser.parse(argv) as ParsedRuntimeCommand;
    const config = validateOxeConfig({
      version: 1,
      runtime: { adapter: adapterKey, ...(options ? { options } : {}) },
    });
    return engine.translate({ parsedCommand: parsed, cwd: '/tmp/php-app', config });
  };

  it('matches PRD Section 4.1 Composer & Laravel Artisan examples', () => {
    expect(translate(['install']).displayCommand).toBe('composer install');
    expect(translate(['update', '--with-all-dependencies']).displayCommand).toBe(
      'composer update --with-all-dependencies',
    );
    expect(translate(['migrate']).displayCommand).toBe('php artisan migrate');
    expect(translate(['migrate', '--force', '--seed']).displayCommand).toBe(
      'php artisan migrate --force --seed',
    );
    expect(translate(['server', '--port=8080']).displayCommand).toBe(
      'php artisan serve --port=8080',
    );
    expect(translate(['add', 'monolog/monolog']).displayCommand).toBe(
      'composer require monolog/monolog',
    );
  });

  it('resolves `php` and `laravel` aliases and supports custom phpExecutable', () => {
    const viaPhp = translate(['migrate'], 'php', { phpExecutable: 'php8.3' });
    expect(viaPhp.adapterId).toBe('composer');
    expect(viaPhp.executable).toBe('php8.3');
    expect(viaPhp.args).toEqual(['artisan', 'migrate']);

    expect(registry.resolveCanonicalId('laravel')).toBe('composer');
  });

  it('inserts `--` for composer run-script when forwarding flags', () => {
    expect(translate(['lint', '--fix']).displayCommand).toBe('composer run-script lint -- --fix');
    expect(translate(['lint']).displayCommand).toBe('composer run-script lint');
  });

  it('detects composer.json and boosts confidence with Laravel artisan', () => {
    const adapter = new ComposerAdapter();
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'composer.json'), '{}');
    expect(adapter.detect({ cwd: dir })).toMatchObject({
      detected: true,
      confidence: 0.86,
      packageManager: 'composer',
    });

    fs.writeFileSync(path.join(dir, 'artisan'), '#!/usr/bin/env php');
    const laravelDet = adapter.detect({ cwd: dir });
    expect(laravelDet.confidence).toBe(0.95);
    expect(laravelDet.matchedFiles).toContain('artisan');
    expect(laravelDet.reason).toContain('Laravel Artisan');
  });

  it('validates phpExecutable config option', () => {
    const adapter = new ComposerAdapter();
    expect(adapter.validateConfig({ phpExecutable: '/usr/bin/php' }).valid).toBe(true);
    expect(adapter.validateConfig({ phpExecutable: '' }).valid).toBe(false);
    expect(adapter.validateConfig({ phpExecutable: 123 }).valid).toBe(false);
  });
});

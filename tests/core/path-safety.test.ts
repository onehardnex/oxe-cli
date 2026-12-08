import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isPathInsideRoot, resolveSafeProjectPath } from '../../src/config/path-safety.js';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';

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

describe('path-safety', () => {
  it('accepts paths within project root', () => {
    const root = makeTempDir('oxe-root-');
    expect(resolveSafeProjectPath(root, '.')).toBe(path.resolve(root));
    expect(resolveSafeProjectPath(root, 'packages/api')).toBe(path.join(root, 'packages/api'));
    expect(resolveSafeProjectPath(root, 'packages/api/../web')).toBe(path.join(root, 'packages/web'));
    expect(isPathInsideRoot(root, path.join(root, 'oxe.config.json'))).toBe(true);
  });

  it('rejects parent-directory path traversal and outside absolute paths', () => {
    const root = makeTempDir('oxe-root-');
    expect(() => resolveSafeProjectPath(root, '../outside.json')).toThrow(OxeError);
    expect(() => resolveSafeProjectPath(root, 'sub/../../outside')).toThrow(OxeError);
    expect(() => resolveSafeProjectPath(root, '/etc/passwd')).toThrow(OxeError);

    try {
      resolveSafeProjectPath(root, '../escape');
    } catch (error) {
      expect((error as OxeError).code).toBe(OxeErrorCode.CONFIGURATION_INVALID);
    }
  });

  it('does not confuse sibling directories sharing a prefix', () => {
    expect(isPathInsideRoot('/tmp/project', '/tmp/project-evil/file.json')).toBe(false);
  });

  it('rejects empty paths and null bytes', () => {
    const root = makeTempDir('oxe-root-');
    expect(() => resolveSafeProjectPath(root, '   ')).toThrow(OxeError);
    expect(() => resolveSafeProjectPath(root, 'bad\0path')).toThrow(OxeError);
  });

  it('rejects symbolic links that resolve outside project root', () => {
    const root = makeTempDir('oxe-root-');
    const outside = makeTempDir('oxe-outside-');
    const secretFile = path.join(outside, 'secret.json');
    fs.writeFileSync(secretFile, '{}', 'utf8');

    const linkPath = path.join(root, 'linked.json');
    fs.symlinkSync(secretFile, linkPath);

    expect(() => resolveSafeProjectPath(root, 'linked.json')).toThrow(
      /symbolic link/i,
    );
  });
});

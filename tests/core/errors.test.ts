import { describe, expect, it } from 'vitest';
import {
  OxeError,
  OxeErrorCode,
  createAdapterNotRegisteredError,
  createCommandMappingNotFoundError,
  createPermissionDeniedError,
  createRuntimeNotFoundError,
  isOxeError,
} from '../../src/core/errors/index.js';

describe('OxeError', () => {
  it('defines all 9 PRD Section 10 error categories', () => {
    expect(Object.keys(OxeErrorCode)).toEqual([
      'RUNTIME_NOT_FOUND',
      'ADAPTER_NOT_REGISTERED',
      'COMMAND_MAPPING_NOT_FOUND',
      'INVALID_ARGUMENTS',
      'CONFIGURATION_INVALID',
      'NATIVE_PROCESS_FAILED',
      'PERMISSION_DENIED',
      'PROCESS_INTERRUPTED',
      'UNSUPPORTED_RUNTIME',
    ]);
  });

  it('formats runtime not found errors matching PRD Section 10 layout', () => {
    const err = createRuntimeNotFoundError('npm', 'Node.js');
    expect(err.code).toBe(OxeErrorCode.RUNTIME_NOT_FOUND);
    expect(err.exitCode).toBe(127);
    expect(err.format()).toBe(
      [
        '[OXE ERROR]',
        'Runtime executable not found: npm',
        'Please ensure Node.js and npm are installed\nand available in your PATH.',
      ].join('\n\n'),
    );
  });

  it('includes diagnostic metadata in verbose format', () => {
    const err = createAdapterNotRegisteredError('ruby', ['node', 'rust']);
    const formatted = err.format({ verbose: true });
    expect(formatted).toContain('Code: ADAPTER_NOT_REGISTERED');
    expect(formatted).toContain('Exit code: 2');
    expect(formatted).toContain('"adapterId":"ruby"');
  });

  it('supports permission denied and command mapping helpers', () => {
    const perm = createPermissionDeniedError('/usr/local/bin/tool');
    expect(perm.exitCode).toBe(126);
    expect(isOxeError(perm)).toBe(true);
    expect(isOxeError(new Error('plain'))).toBe(false);

    const missing = createCommandMappingNotFoundError('deploy', 'rust', ['build', 'test']);
    expect(missing.code).toBe(OxeErrorCode.COMMAND_MAPPING_NOT_FOUND);
    expect(missing.hint).toContain('build, test');
    expect(missing.toJSON()).toMatchObject({
      name: 'OxeError',
      code: 'COMMAND_MAPPING_NOT_FOUND',
      exitCode: 2,
    });
  });

  it('allows overriding default exitCode', () => {
    const err = new OxeError({
      code: OxeErrorCode.NATIVE_PROCESS_FAILED,
      message: 'Custom failure',
      exitCode: 42,
    });
    expect(err.exitCode).toBe(42);
  });
});

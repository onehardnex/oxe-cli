import { describe, expect, it } from 'vitest';
import { validateAdapter } from '../../src/core/adapter/index.js';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';
import { MockNodeAdapter } from '../helpers/mock-adapters.js';

describe('validateAdapter', () => {
  it('accepts a valid RuntimeAdapter implementation', () => {
    const adapter = new MockNodeAdapter();
    expect(validateAdapter(adapter)).toBe(adapter);
  });

  it('rejects non-objects or adapters missing required methods', () => {
    expect(() => validateAdapter(null)).toThrow(OxeError);
    expect(() => validateAdapter({ id: 'broken' })).toThrow(OxeError);
  });

  it('rejects invalid adapter IDs (uppercase or spaces)', () => {
    const invalid = {
      id: 'Node JS',
      name: 'Node',
      version: '1.0.0',
      metadata: {
        id: 'Node JS',
        name: 'Node',
        version: '1.0.0',
        defaultExecutable: 'npm',
        supportedTools: ['npm'],
        indicatorFiles: ['package.json'],
      },
      detect: () => ({ detected: false, confidence: 0, matchedFiles: [] }),
      getExecutable: () => 'npm',
      getBuiltInMappings: () => ({}),
      transformArguments: () => [],
      validateRuntime: () => ({ valid: true, executable: 'npm' }),
    };

    try {
      validateAdapter(invalid);
      expect.fail('Expected validation error');
    } catch (error) {
      expect(error).toBeInstanceOf(OxeError);
      expect((error as OxeError).code).toBe(OxeErrorCode.CONFIGURATION_INVALID);
    }
  });

  it('rejects mismatched metadata fields and self-referential aliases', () => {
    const base = {
      id: 'demo',
      name: 'Demo',
      version: '1.0.0',
      metadata: {
        id: 'other',
        name: 'Demo',
        version: '1.0.0',
        defaultExecutable: 'demo',
        supportedTools: ['demo'],
        indicatorFiles: [],
      },
      detect: () => ({ detected: false, confidence: 0, matchedFiles: [] }),
      getExecutable: () => 'demo',
      getBuiltInMappings: () => ({}),
      transformArguments: () => [],
      validateRuntime: () => ({ valid: true, executable: 'demo' }),
    };

    expect(() => validateAdapter(base)).toThrow(/ID mismatch/i);

    expect(() =>
      validateAdapter({
        ...base,
        metadata: { ...base.metadata, id: 'demo', name: 'Different' },
      }),
    ).toThrow(/name mismatch/i);

    expect(() =>
      validateAdapter({
        ...base,
        metadata: { ...base.metadata, id: 'demo', version: '2.0.0' },
      }),
    ).toThrow(/version mismatch/i);

    expect(() =>
      validateAdapter({
        ...base,
        metadata: { ...base.metadata, id: 'demo', aliases: ['demo'] },
      }),
    ).toThrow(/own ID as an alias/i);
  });
});

import { describe, expect, it } from 'vitest';
import type { RuntimeAdapter } from '../../src/core/adapter/index.js';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { MockNodeAdapter, MockRustAdapter } from '../helpers/mock-adapters.js';

describe('AdapterRegistry', () => {
  it('registers, resolves (including aliases & case-insensitivity), lists, and unregisters adapters', () => {
    const registry = new AdapterRegistry();
    const node = new MockNodeAdapter();
    const rust = new MockRustAdapter();

    registry.register(node);
    registry.register(rust);

    expect(registry.size).toBe(2);
    expect(registry.has('node')).toBe(true);
    expect(registry.isSupported('NODEJS')).toBe(true);
    expect(registry.resolve('nodejs')).toBe(node);
    expect(registry.resolveCanonicalId('cargo')).toBe('rust');
    expect(registry.listIds()).toEqual(['node', 'rust']);
    expect(registry.listMetadata().map((m) => m.id)).toEqual(['node', 'rust']);

    expect(registry.unregister('nodejs')).toBe(true);
    expect(registry.has('node')).toBe(false);
    expect(registry.has('nodejs')).toBe(false);
    expect(registry.unregister('missing')).toBe(false);

    registry.clear();
    expect(registry.size).toBe(0);
  });

  it('rejects duplicate registrations unless override is true, and cleans old aliases', () => {
    const registry = new AdapterRegistry();
    registry.register(new MockNodeAdapter());

    expect(() => registry.register(new MockNodeAdapter())).toThrow(/already registered/i);

    const replacement: RuntimeAdapter = {
      id: 'node',
      name: 'Custom Node',
      version: '2.0.0',
      metadata: {
        id: 'node',
        name: 'Custom Node',
        version: '2.0.0',
        aliases: ['js'],
        defaultExecutable: 'pnpm',
        supportedTools: ['pnpm'],
        indicatorFiles: ['package.json'],
        isCustom: true,
      },
      detect: () => ({ detected: false, confidence: 0, matchedFiles: [] }),
      getExecutable: () => 'pnpm',
      getBuiltInMappings: () => ({}),
      transformArguments: () => [],
      validateRuntime: () => ({ valid: true, executable: 'pnpm' }),
    };

    registry.register(replacement, { override: true });
    expect(registry.resolve('node').version).toBe('2.0.0');
    expect(registry.has('js')).toBe(true);
    // Old alias must be removed
    expect(registry.has('nodejs')).toBe(false);
  });

  it('rejects alias collisions with existing adapters', () => {
    const registry = new AdapterRegistry();
    registry.register(new MockNodeAdapter());

    const conflicting: RuntimeAdapter = {
      id: 'deno',
      name: 'Deno',
      version: '1.0.0',
      metadata: {
        id: 'deno',
        name: 'Deno',
        version: '1.0.0',
        aliases: ['nodejs'],
        defaultExecutable: 'deno',
        supportedTools: ['deno'],
        indicatorFiles: ['deno.json'],
      },
      detect: () => ({ detected: false, confidence: 0, matchedFiles: [] }),
      getExecutable: () => 'deno',
      getBuiltInMappings: () => ({}),
      transformArguments: () => [],
      validateRuntime: () => ({ valid: true, executable: 'deno' }),
    };

    expect(() => registry.register(conflicting)).toThrow(/already registered/i);
  });

  it('throws ADAPTER_NOT_REGISTERED with helpful list on resolve failure', () => {
    const registry = new AdapterRegistry();
    registry.register(new MockRustAdapter());

    try {
      registry.resolve('python');
      expect.fail('Expected ADAPTER_NOT_REGISTERED');
    } catch (error) {
      expect(error).toBeInstanceOf(OxeError);
      expect((error as OxeError).code).toBe(OxeErrorCode.ADAPTER_NOT_REGISTERED);
      expect((error as OxeError).hint).toContain('rust');
    }
  });

  it('delegates adapter config validation to the registered adapter', () => {
    const registry = new AdapterRegistry();
    registry.register(new MockNodeAdapter());

    expect(registry.validateAdapterConfig('node', { strictScripts: true })).toEqual({
      valid: true,
      errors: [],
    });

    const bad = registry.validateAdapterConfig('node', { strictScripts: 'yes' });
    expect(bad.valid).toBe(false);
    expect(bad.errors[0]).toContain('strictScripts');
  });
});

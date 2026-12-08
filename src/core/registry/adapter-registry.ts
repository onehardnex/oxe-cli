import {
  validateAdapter,
  type AdapterConfigValidationResult,
  type AdapterMetadata,
  type RuntimeAdapter,
} from '../adapter/index.js';
import {
  OxeError,
  OxeErrorCode,
  createAdapterNotRegisteredError,
} from '../errors/index.js';
import type { RegisterAdapterOptions } from './types.js';

function normalizeId(rawId: string): string {
  return rawId.trim().toLowerCase();
}

/**
 * Central registry for OXE Runtime Adapters (PRD Section 3.2.E).
 *
 * Allows registering, resolving, validating, and unregistering runtime adapters
 * dynamically without modifying the Translation Engine, Executor, CLI, or TUI.
 */
export class AdapterRegistry {
  private readonly adapters = new Map<string, RuntimeAdapter>();
  private readonly aliasToId = new Map<string, string>();

  public register(candidate: RuntimeAdapter, options: RegisterAdapterOptions = {}): void {
    const adapter = validateAdapter(candidate);
    const id = normalizeId(adapter.id);
    const aliases = (adapter.metadata.aliases ?? []).map(normalizeId);

    // Check canonical ID collision with an existing adapter
    if (this.adapters.has(id) && !options.override) {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Adapter "${id}" is already registered.`,
        hint: 'Pass { override: true } if you intend to replace the existing adapter.',
        details: { adapterId: id },
      });
    }

    // Check canonical ID collision with an existing alias owned by another adapter
    const aliasOwnerForId = this.aliasToId.get(id);
    if (aliasOwnerForId && aliasOwnerForId !== id) {
      if (!options.override) {
        throw new OxeError({
          code: OxeErrorCode.CONFIGURATION_INVALID,
          message: `Adapter ID "${id}" conflicts with an alias registered by adapter "${aliasOwnerForId}".`,
          details: { adapterId: id, conflictingAdapterId: aliasOwnerForId },
        });
      }
      this.aliasToId.delete(id);
    }

    // Check alias collisions
    for (const alias of aliases) {
      const existingAdapter = this.adapters.has(alias);
      if (existingAdapter && alias !== id) {
        throw new OxeError({
          code: OxeErrorCode.CONFIGURATION_INVALID,
          message: `Alias "${alias}" for adapter "${id}" conflicts with existing adapter ID "${alias}".`,
          details: { adapterId: id, alias },
        });
      }

      const existingAliasOwner = this.aliasToId.get(alias);
      if (existingAliasOwner && existingAliasOwner !== id && !options.override) {
        throw new OxeError({
          code: OxeErrorCode.CONFIGURATION_INVALID,
          message: `Alias "${alias}" for adapter "${id}" is already registered by adapter "${existingAliasOwner}".`,
          details: { adapterId: id, alias, conflictingAdapterId: existingAliasOwner },
        });
      }
    }

    // If replacing an existing adapter, clean up its previous aliases first
    if (this.adapters.has(id)) {
      this.removeAliasesFor(id);
    }

    this.adapters.set(id, adapter);
    for (const alias of aliases) {
      this.aliasToId.set(alias, id);
    }
  }

  public unregister(idOrAlias: string): boolean {
    const canonicalId = this.resolveCanonicalId(idOrAlias);
    if (!canonicalId) {
      return false;
    }

    this.adapters.delete(canonicalId);
    this.removeAliasesFor(canonicalId);
    return true;
  }

  public get(idOrAlias: string): RuntimeAdapter | undefined {
    const canonicalId = this.resolveCanonicalId(idOrAlias);
    if (!canonicalId) {
      return undefined;
    }
    return this.adapters.get(canonicalId);
  }

  public resolve(idOrAlias: string): RuntimeAdapter {
    const adapter = this.get(idOrAlias);
    if (!adapter) {
      throw createAdapterNotRegisteredError(idOrAlias, this.listIds());
    }
    return adapter;
  }

  public has(idOrAlias: string): boolean {
    return this.resolveCanonicalId(idOrAlias) !== undefined;
  }

  public isSupported(runtimeId: string): boolean {
    return this.has(runtimeId);
  }

  public resolveCanonicalId(idOrAlias: string): string | undefined {
    const normalized = normalizeId(idOrAlias);
    if (normalized.length === 0) {
      return undefined;
    }
    if (this.adapters.has(normalized)) {
      return normalized;
    }
    return this.aliasToId.get(normalized);
  }

  public list(): RuntimeAdapter[] {
    return Array.from(this.adapters.values());
  }

  public listIds(): string[] {
    return Array.from(this.adapters.keys());
  }

  public getMetadata(idOrAlias: string): AdapterMetadata {
    const adapter = this.resolve(idOrAlias);
    return {
      ...adapter.metadata,
      aliases: adapter.metadata.aliases ? [...adapter.metadata.aliases] : undefined,
      supportedTools: [...adapter.metadata.supportedTools],
      indicatorFiles: [...adapter.metadata.indicatorFiles],
    };
  }

  public listMetadata(): AdapterMetadata[] {
    return this.list().map((adapter) => this.getMetadata(adapter.id));
  }

  public validateAdapterConfig(
    idOrAlias: string,
    config: Record<string, unknown>,
  ): AdapterConfigValidationResult {
    const adapter = this.resolve(idOrAlias);

    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
      return {
        valid: false,
        errors: [`Configuration for adapter "${adapter.id}" must be a plain object.`],
      };
    }

    if (adapter.validateConfig) {
      return adapter.validateConfig(config);
    }

    return { valid: true, errors: [] };
  }

  public get size(): number {
    return this.adapters.size;
  }

  public clear(): void {
    this.adapters.clear();
    this.aliasToId.clear();
  }

  private removeAliasesFor(canonicalId: string): void {
    for (const [alias, owner] of this.aliasToId.entries()) {
      if (owner === canonicalId) {
        this.aliasToId.delete(alias);
      }
    }
  }
}

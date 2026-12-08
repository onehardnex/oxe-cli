import path from 'node:path';
import { resolveSafeProjectPath } from '../../config/path-safety.js';
import type {
  AdapterCommandMapping,
  AdapterRuntimeOptions,
  RuntimeAdapter,
} from '../adapter/index.js';
import {
  OxeError,
  OxeErrorCode,
  createCommandMappingNotFoundError,
} from '../errors/index.js';
import { formatCommandForDisplay, type ParsedCommand } from '../parser/index.js';
import type { AdapterRegistry } from '../registry/index.js';
import type { CommandMappingConfig, OxeConfig } from '../types/index.js';
import type { ExecutionSpec, TranslationRequest, TranslationSource } from './types.js';

function convertConfigMapping(mapping: CommandMappingConfig): AdapterCommandMapping {
  return {
    executable: mapping.executable,
    command: mapping.command,
    args: [...mapping.args],
    forwardArgs: mapping.forwardArgs,
    argSeparator: mapping.argSeparator,
    cwd: mapping.cwd,
    env: mapping.env ? { ...mapping.env } : undefined,
    confirm: mapping.confirm,
    description: mapping.description,
  };
}

function assertSafeExecutable(executable: string, context: string): void {
  if (executable.trim().length === 0) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Resolved executable for ${context} must not be empty.`,
    });
  }
  if (executable.includes('\0')) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Resolved executable for ${context} contains invalid null byte characters.`,
    });
  }
}

/**
 * Core Hybrid Command Translation Engine (PRD Sections 3.2.D & 5).
 *
 * Resolution priority:
 *   1. Project Mapping (`oxe.config.json -> commands`)
 *   2. Built-in Adapter Mapping (`adapter.getBuiltInMappings()`)
 *   3. Adapter Default (`adapter.resolveDefaultMapping()`)
 *
 * Completely independent from CLI, TUI, and Process Execution.
 */
export class TranslationEngine {
  private readonly registry: AdapterRegistry;

  constructor(registry: AdapterRegistry) {
    this.registry = registry;
  }

  public translate(request: TranslationRequest): ExecutionSpec {
    const parsed = request.parsedCommand;

    // Runtime guard for untyped/JS callers passing an internal command directly
    if ((parsed as ParsedCommand).type === 'internal') {
      const internalCmd = parsed as ParsedCommand;
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: `Internal command "${internalCmd.command}" cannot be translated to a native runtime command.`,
      });
    }

    const baseCwd = path.resolve(request.cwd);
    const projectRoot = path.resolve(request.projectRoot ?? baseCwd);

    // Direct native passthrough (`oxe native <executable> [args...]`)
    if (parsed.type === 'native') {
      assertSafeExecutable(parsed.executable, 'native command');
      const args = [...parsed.args];
      return Object.freeze({
        executable: parsed.executable,
        args: Object.freeze(args),
        cwd: baseCwd,
        source: 'native' as const,
        oxeCommand: 'native',
        originalArgs: Object.freeze([...parsed.args]),
        requiresConfirmation: Boolean(request.config?.confirmBeforeExecute),
        displayCommand: formatCommandForDisplay(parsed.executable, args),
        metadata: Object.freeze({
          nativePassthrough: true,
          translationSource: 'native',
        }),
      });
    }

    // Runtime / custom command translation
    const targetRuntimeId =
      request.runtimeOverride ??
      parsed.globalOptions.runtime ??
      request.config?.runtime.adapter;

    if (!targetRuntimeId) {
      throw new OxeError({
        code: OxeErrorCode.UNSUPPORTED_RUNTIME,
        message: `No active runtime configured for command "${parsed.command}".`,
        hint: 'Run "oxe init" to create oxe.config.json, specify "--runtime <adapter>", or execute directly with "oxe native <executable> [args...]".',
        details: { command: parsed.command },
      });
    }

    const adapter = this.registry.resolve(targetRuntimeId);
    const runtimeOptions = this.buildRuntimeOptions(adapter, request.config, request.runtimeOptionsOverride);

    // Validate adapter-specific config when present
    this.validateAdapterSettings(adapter, request.config, runtimeOptions);

    // Resolve mapping according to hybrid priority
    const builtInMappings = adapter.getBuiltInMappings(runtimeOptions);
    const { mapping, source } = this.resolveMapping(
      parsed.command,
      adapter,
      builtInMappings,
      runtimeOptions,
      request.config,
    );

    if (mapping.forwardArgs === false && parsed.args.length > 0) {
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: `Command "${parsed.command}" does not accept additional arguments (forwardArgs is set to false).`,
        hint: `Remove the extra arguments (${parsed.args.join(' ')}) or set "forwardArgs": true in oxe.config.json.`,
        details: {
          command: parsed.command,
          adapterId: adapter.id,
          rejectedArgs: [...parsed.args],
        },
      });
    }

    const executable = mapping.executable ?? adapter.getExecutable(runtimeOptions);
    assertSafeExecutable(executable, `command "${parsed.command}" (adapter "${adapter.id}")`);

    const transformedArgs = adapter.transformArguments({
      oxeCommand: parsed.command,
      mapping,
      userArgs: [...parsed.args],
      hasFlags: parsed.hasFlags,
      runtimeOptions,
      source,
    });

    for (const arg of transformedArgs) {
      if (arg.includes('\0')) {
        throw new OxeError({
          code: OxeErrorCode.INVALID_ARGUMENTS,
          message: `Translated argument for "${parsed.command}" contains invalid null byte characters.`,
        });
      }
    }

    const resolvedCwd = mapping.cwd
      ? resolveSafeProjectPath(
          projectRoot,
          mapping.cwd,
          `Working directory for command "${parsed.command}"`,
        )
      : baseCwd;

    const adapterMeta = adapter.getExecutionMetadata
      ? adapter.getExecutionMetadata(parsed.command, runtimeOptions)
      : {};

    const metadata: Record<string, unknown> = {
      ...adapterMeta,
      adapterId: adapter.id,
      adapterName: adapter.name,
      translationSource: source,
      escaped: parsed.escaped,
      ...(mapping.description ? { description: mapping.description } : {}),
    };

    const env = mapping.env ? Object.freeze({ ...mapping.env }) : undefined;

    return Object.freeze({
      executable,
      args: Object.freeze([...transformedArgs]),
      cwd: resolvedCwd,
      ...(env ? { env } : {}),
      source,
      adapterId: adapter.id,
      oxeCommand: parsed.command,
      originalArgs: Object.freeze([...parsed.args]),
      requiresConfirmation: Boolean(mapping.confirm || request.config?.confirmBeforeExecute),
      displayCommand: formatCommandForDisplay(executable, transformedArgs),
      metadata: Object.freeze(metadata),
    });
  }

  /**
   * Lists all commands currently available for a given adapter + optional project config.
   */
  public listAvailableCommands(
    adapterId: string,
    config?: OxeConfig,
    runtimeOptionsOverride?: AdapterRuntimeOptions,
  ): Array<{ command: string; source: 'project' | 'builtin'; description?: string }> {
    const adapter = this.registry.resolve(adapterId);
    const runtimeOptions = this.buildRuntimeOptions(adapter, config, runtimeOptionsOverride);
    const builtIn = adapter.getBuiltInMappings(runtimeOptions);
    const entries = new Map<
      string,
      { command: string; source: 'project' | 'builtin'; description?: string }
    >();

    for (const [cmd, mapping] of Object.entries(builtIn)) {
      entries.set(cmd, {
        command: cmd,
        source: 'builtin',
        ...(mapping.description ? { description: mapping.description } : {}),
      });
    }

    if (config && this.isConfigForAdapter(config, adapter)) {
      for (const [cmd, mapping] of Object.entries(config.commands)) {
        entries.set(cmd, {
          command: cmd,
          source: 'project',
          ...(mapping.description ? { description: mapping.description } : {}),
        });
      }
    }

    return Array.from(entries.values()).sort((a, b) => a.command.localeCompare(b.command));
  }

  private isConfigForAdapter(config: OxeConfig, adapter: RuntimeAdapter): boolean {
    const configCanonical = this.registry.resolveCanonicalId(config.runtime.adapter);
    if (configCanonical) {
      return configCanonical === adapter.id;
    }
    return config.runtime.adapter.trim().toLowerCase() === adapter.id;
  }

  private buildRuntimeOptions(
    adapter: RuntimeAdapter,
    config?: OxeConfig,
    override?: AdapterRuntimeOptions,
  ): AdapterRuntimeOptions {
    const useConfigRuntime = config !== undefined && this.isConfigForAdapter(config, adapter);
    const adapterBlock = config?.adapters?.[adapter.id];

    const mergedOptions: Record<string, unknown> | undefined =
      adapterBlock || (useConfigRuntime ? config.runtime.options : undefined) || override?.options
        ? {
            ...(adapterBlock ?? {}),
            ...(useConfigRuntime ? config.runtime.options ?? {} : {}),
            ...(override?.options ?? {}),
          }
        : undefined;

    return {
      packageManager:
        override?.packageManager ?? (useConfigRuntime ? config.runtime.packageManager : undefined),
      executable:
        override?.executable ?? (useConfigRuntime ? config.runtime.executable : undefined),
      ...(mergedOptions ? { options: mergedOptions } : {}),
    };
  }

  private validateAdapterSettings(
    adapter: RuntimeAdapter,
    config: OxeConfig | undefined,
    runtimeOptions: AdapterRuntimeOptions,
  ): void {
    const settings = runtimeOptions.options ?? config?.adapters?.[adapter.id];
    if (!settings) {
      return;
    }

    const validation = this.registry.validateAdapterConfig(adapter.id, settings);
    if (!validation.valid) {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Invalid configuration for adapter "${adapter.id}".`,
        hint: validation.errors.map((err) => `- ${err}`).join('\n'),
        details: { adapterId: adapter.id, errors: validation.errors },
      });
    }
  }

  private resolveMapping(
    commandName: string,
    adapter: RuntimeAdapter,
    builtInMappings: Record<string, AdapterCommandMapping>,
    runtimeOptions: AdapterRuntimeOptions,
    config?: OxeConfig,
  ): { mapping: AdapterCommandMapping; source: Exclude<TranslationSource, 'native'> } {
    // 1. Project Mapping (only when config targets this adapter)
    if (config && this.isConfigForAdapter(config, adapter)) {
      const projectMapping = Object.prototype.hasOwnProperty.call(config.commands, commandName)
        ? config.commands[commandName]
        : undefined;
      if (projectMapping) {
        return {
          mapping: convertConfigMapping(projectMapping),
          source: 'project',
        };
      }
    }

    // 2. Built-in Adapter Mapping
    const builtInMapping = Object.prototype.hasOwnProperty.call(builtInMappings, commandName)
      ? builtInMappings[commandName]
      : undefined;
    if (builtInMapping) {
      return {
        mapping: builtInMapping,
        source: 'builtin',
      };
    }

    // 3. Adapter Default Fallback
    if (adapter.resolveDefaultMapping) {
      const fallback = adapter.resolveDefaultMapping(commandName, runtimeOptions);
      if (fallback) {
        return {
          mapping: fallback,
          source: 'adapter-default',
        };
      }
    }

    const availableSet = new Set<string>(Object.keys(builtInMappings));
    if (config && this.isConfigForAdapter(config, adapter)) {
      for (const key of Object.keys(config.commands)) {
        availableSet.add(key);
      }
    }

    throw createCommandMappingNotFoundError(
      commandName,
      adapter.id,
      Array.from(availableSet).sort(),
    );
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { OxeError, OxeErrorCode } from '../core/errors/index.js';
import type { AdapterRegistry } from '../core/registry/index.js';
import {
  CommandMappingConfigSchema,
  OxeConfigSchema,
  type CommandMappingConfigInput,
  type OxeConfig,
  type OxeConfigInput,
} from '../core/types/index.js';
import { OXE_CONFIG_FILENAME, OXE_CONFIG_VERSION } from '../core/version.js';
import { loadProjectConfig, validateOxeConfig, type LoadedConfigResult } from './config-loader.js';
import { resolveSafeProjectPath } from './path-safety.js';

export interface CreateDefaultConfigOptions {
  adapter: string;
  packageManager?: string;
  executable?: string;
  options?: Record<string, unknown>;
  commands?: Record<string, CommandMappingConfigInput>;
  confirmBeforeExecute?: boolean;
  adapters?: Record<string, Record<string, unknown>>;
}

export interface SaveConfigOptions {
  configPath?: string;
  overwrite?: boolean;
}

export interface RegistryConfigValidationReport {
  valid: boolean;
  canonicalAdapterId?: string;
  errors: string[];
  warnings: string[];
}

/**
 * Checks the configuration version field and prepares future schema migrations (PRD Section 6).
 */
export function ensureSupportedConfigVersion(
  raw: unknown,
  sourceLabel = OXE_CONFIG_FILENAME,
): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Configuration in ${sourceLabel} must be a JSON object.`,
      hint: 'Check oxe.config.json syntax or regenerate it with "oxe init --force".',
    });
  }

  const record = raw as Record<string, unknown>;
  if (record.version !== undefined && record.version !== OXE_CONFIG_VERSION) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Unsupported configuration schema version (${String(record.version)}) in ${sourceLabel}.`,
      hint: `This version of OXE CLI supports schema version ${OXE_CONFIG_VERSION}. Update "version": ${OXE_CONFIG_VERSION} or upgrade OXE CLI.`,
      details: {
        foundVersion: record.version,
        supportedVersion: OXE_CONFIG_VERSION,
      },
    });
  }

  return record;
}

/**
 * Produces a display-safe copy of `OxeConfig` with all command-level `env` values redacted
 * (PRD Section 11: never expose environment variables in logs or display output).
 */
export function redactConfigForDisplay(config: OxeConfig): Record<string, unknown> {
  const safeCommands: Record<string, unknown> = {};
  for (const [name, mapping] of Object.entries(config.commands)) {
    const safeEnv = mapping.env
      ? Object.fromEntries(Object.keys(mapping.env).map((key) => [key, '[REDACTED]']))
      : undefined;
    safeCommands[name] = {
      ...mapping,
      ...(safeEnv ? { env: safeEnv } : {}),
    };
  }

  return {
    ...config,
    commands: safeCommands,
  };
}

/**
 * Produces a concise, human-friendly JSON payload for writing `oxe.config.json`
 * (omitting noisy default fields like `confirm: false` and `confirmBeforeExecute: false`).
 */
export function serializeConfigForDisk(config: OxeConfig): string {
  const runtime: Record<string, unknown> = {
    adapter: config.runtime.adapter,
  };
  if (config.runtime.packageManager !== undefined) {
    runtime.packageManager = config.runtime.packageManager;
  }
  if (config.runtime.executable !== undefined) {
    runtime.executable = config.runtime.executable;
  }
  if (config.runtime.options && Object.keys(config.runtime.options).length > 0) {
    runtime.options = config.runtime.options;
  }

  const commands: Record<string, unknown> = {};
  for (const [name, mapping] of Object.entries(config.commands)) {
    const entry: Record<string, unknown> = {};
    if (mapping.executable !== undefined) entry.executable = mapping.executable;
    if (mapping.command !== undefined) entry.command = mapping.command;
    if (mapping.args.length > 0) entry.args = [...mapping.args];
    if (mapping.forwardArgs === false) entry.forwardArgs = false;
    if (mapping.argSeparator !== undefined) entry.argSeparator = mapping.argSeparator;
    if (mapping.cwd !== undefined) entry.cwd = mapping.cwd;
    if (mapping.env && Object.keys(mapping.env).length > 0) entry.env = { ...mapping.env };
    if (mapping.confirm) entry.confirm = true;
    if (mapping.description !== undefined) entry.description = mapping.description;
    commands[name] = entry;
  }

  const out: Record<string, unknown> = {
    version: config.version,
    runtime,
    commands,
  };

  if (config.confirmBeforeExecute) {
    out.confirmBeforeExecute = true;
  }
  if (config.adapters && Object.keys(config.adapters).length > 0) {
    out.adapters = config.adapters;
  }

  return `${JSON.stringify(out, null, 2)}\n`;
}

/**
 * Project Configuration Manager (PRD Section 3.2.H & Section 6).
 *
 * Manages reading, validating, creating defaults, saving, updating custom mappings,
 * version checking, and path-traversal protection for `oxe.config.json`.
 */
export class ProjectConfigManager {
  public resolveConfigPath(projectRoot: string, explicitConfigPath?: string): string {
    const target = explicitConfigPath ?? OXE_CONFIG_FILENAME;
    return resolveSafeProjectPath(path.resolve(projectRoot), target, 'Configuration file path');
  }

  public exists(projectRoot: string, explicitConfigPath?: string): boolean {
    const filePath = this.resolveConfigPath(projectRoot, explicitConfigPath);
    return fs.existsSync(filePath);
  }

  public load(projectRoot: string, explicitConfigPath?: string): LoadedConfigResult | undefined {
    return loadProjectConfig(projectRoot, explicitConfigPath);
  }

  public loadRequired(projectRoot: string, explicitConfigPath?: string): LoadedConfigResult {
    const loaded = loadProjectConfig(projectRoot, explicitConfigPath);
    if (!loaded) {
      const expected = this.resolveConfigPath(projectRoot, explicitConfigPath);
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Configuration file not found: ${expected}`,
        hint: 'Run "oxe init" to generate oxe.config.json for this project.',
        details: { filePath: expected },
      });
    }
    return loaded;
  }

  public createDefaultConfig(options: CreateDefaultConfigOptions): OxeConfig {
    const input: OxeConfigInput = {
      version: OXE_CONFIG_VERSION,
      runtime: {
        adapter: options.adapter.trim().toLowerCase(),
        ...(options.packageManager ? { packageManager: options.packageManager } : {}),
        ...(options.executable ? { executable: options.executable } : {}),
        ...(options.options ? { options: options.options } : {}),
      },
      commands: options.commands ?? {},
      ...(options.confirmBeforeExecute !== undefined
        ? { confirmBeforeExecute: options.confirmBeforeExecute }
        : {}),
      ...(options.adapters ? { adapters: options.adapters } : {}),
    };

    return validateOxeConfig(input, OXE_CONFIG_FILENAME);
  }

  public validate(raw: unknown, sourceLabel = OXE_CONFIG_FILENAME): OxeConfig {
    const versioned = ensureSupportedConfigVersion(raw, sourceLabel);
    return validateOxeConfig(versioned, sourceLabel);
  }

  /**
   * Validates a parsed `OxeConfig` against registered adapters and adapter-specific config hooks.
   */
  public validateWithRegistry(
    config: OxeConfig,
    registry: AdapterRegistry,
  ): RegistryConfigValidationReport {
    const errors: string[] = [];
    const warnings: string[] = [];

    const adapter = registry.get(config.runtime.adapter);
    if (!adapter) {
      errors.push(
        `Configured runtime adapter "${config.runtime.adapter}" is not registered (available: ${registry.listIds().join(', ') || 'none'}).`,
      );
      return { valid: false, errors, warnings };
    }

    if (config.runtime.adapter.toLowerCase() !== adapter.id) {
      warnings.push(
        `Runtime "${config.runtime.adapter}" is an alias for canonical adapter "${adapter.id}".`,
      );
    }

    if (config.runtime.packageManager) {
      const pmLower = config.runtime.packageManager.toLowerCase();
      const supported = adapter.metadata.supportedTools.map((t) => t.toLowerCase());
      if (supported.length > 0 && !supported.includes(pmLower)) {
        errors.push(
          `Package manager "${config.runtime.packageManager}" is not listed as a supported tool for adapter "${adapter.id}" (supported: ${adapter.metadata.supportedTools.join(', ')}).`,
        );
      }
    }

    const mergedOptions: Record<string, unknown> = {
      ...(config.adapters?.[adapter.id] ?? {}),
      ...(config.runtime.options ?? {}),
    };
    if (Object.keys(mergedOptions).length > 0) {
      const adapterCheck = registry.validateAdapterConfig(adapter.id, mergedOptions);
      if (!adapterCheck.valid) {
        errors.push(...adapterCheck.errors.map((err) => `[${adapter.id}] ${err}`));
      }
    }

    // Validate any additional adapter blocks declared under `adapters`
    if (config.adapters) {
      for (const [id, block] of Object.entries(config.adapters)) {
        if (id === adapter.id) {
          continue;
        }
        if (!registry.has(id)) {
          warnings.push(`Adapter settings block "${id}" refers to an unregistered adapter.`);
          continue;
        }
        const check = registry.validateAdapterConfig(id, block);
        if (!check.valid) {
          errors.push(...check.errors.map((err) => `[${id}] ${err}`));
        }
      }
    }

    // Validate safe relative `cwd` fields inside command mappings
    for (const [cmdName, mapping] of Object.entries(config.commands)) {
      if (mapping.cwd) {
        try {
          resolveSafeProjectPath('/oxe-virtual-root', mapping.cwd, `commands.${cmdName}.cwd`);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }

    return {
      valid: errors.length === 0,
      canonicalAdapterId: adapter.id,
      errors,
      warnings,
    };
  }

  public save(
    projectRoot: string,
    configInput: OxeConfigInput,
    options: SaveConfigOptions = {},
  ): LoadedConfigResult {
    const filePath = this.resolveConfigPath(projectRoot, options.configPath);
    const validated = OxeConfigSchema.safeParse(configInput);

    if (!validated.success) {
      const issues = validated.error.issues.map(
        (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`,
      );
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Cannot write invalid OXE configuration to ${filePath}.`,
        hint: `Fix the following errors:\n- ${issues.join('\n- ')}`,
        details: { filePath, issues },
      });
    }

    if (fs.existsSync(filePath) && !options.overwrite) {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Configuration file already exists: ${filePath}`,
        hint: 'Pass "--force" to overwrite the existing configuration file.',
        details: { filePath },
      });
    }

    const parentDir = path.dirname(filePath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    const serialized = serializeConfigForDisk(validated.data);
    fs.writeFileSync(filePath, serialized, 'utf8');

    return {
      config: validated.data,
      filePath,
    };
  }

  public setCommandMapping(
    projectRoot: string,
    commandName: string,
    mappingInput: CommandMappingConfigInput,
    explicitConfigPath?: string,
  ): LoadedConfigResult {
    if (commandName.trim().length === 0 || commandName.includes('\0')) {
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: 'Command mapping name must be a non-empty string without null bytes.',
      });
    }

    const parsedMapping = CommandMappingConfigSchema.safeParse(mappingInput);
    if (!parsedMapping.success) {
      const issues = parsedMapping.error.issues.map(
        (issue) => `${issue.path.join('.') || 'mapping'}: ${issue.message}`,
      );
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Invalid mapping for command "${commandName}".`,
        hint: `- ${issues.join('\n- ')}`,
        details: { commandName, issues },
      });
    }

    const loaded = this.loadRequired(projectRoot, explicitConfigPath);
    const updated: OxeConfig = {
      ...loaded.config,
      commands: {
        ...loaded.config.commands,
        [commandName]: parsedMapping.data,
      },
    };

    return this.save(projectRoot, updated, {
      configPath: explicitConfigPath,
      overwrite: true,
    });
  }

  public removeCommandMapping(
    projectRoot: string,
    commandName: string,
    explicitConfigPath?: string,
  ): { removed: boolean; result: LoadedConfigResult } {
    const loaded = this.loadRequired(projectRoot, explicitConfigPath);
    if (!Object.prototype.hasOwnProperty.call(loaded.config.commands, commandName)) {
      return { removed: false, result: loaded };
    }

    const nextCommands = { ...loaded.config.commands };
    delete nextCommands[commandName];

    const saved = this.save(
      projectRoot,
      { ...loaded.config, commands: nextCommands },
      { configPath: explicitConfigPath, overwrite: true },
    );

    return { removed: true, result: saved };
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { OxeError, OxeErrorCode } from '../core/errors/index.js';
import { OxeConfigSchema, type OxeConfig } from '../core/types/index.js';
import { OXE_CONFIG_FILENAME, OXE_CONFIG_VERSION } from '../core/version.js';
import { resolveSafeProjectPath } from './path-safety.js';

export interface LoadedConfigResult {
  config: OxeConfig;
  filePath: string;
}

/**
 * Parses and validates an unknown config object against `OxeConfigSchema`
 * (with explicit schema version diagnostics for future versioning support).
 */
export function validateOxeConfig(raw: unknown, sourceLabel = OXE_CONFIG_FILENAME): OxeConfig {
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    const maybeVersion = (raw as Record<string, unknown>).version;
    if (maybeVersion !== undefined && maybeVersion !== OXE_CONFIG_VERSION) {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Unsupported configuration schema version (${String(maybeVersion)}) in ${sourceLabel}.`,
        hint: `This version of OXE CLI supports schema version ${OXE_CONFIG_VERSION}.`,
        details: {
          source: sourceLabel,
          foundVersion: maybeVersion,
          supportedVersion: OXE_CONFIG_VERSION,
        },
      });
    }
  }

  const result = OxeConfigSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`,
    );
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Invalid OXE configuration in ${sourceLabel}.`,
      hint: `Fix the following validation errors:\n- ${issues.join('\n- ')}`,
      details: { source: sourceLabel, issues },
    });
  }
  return result.data;
}

/**
 * Loads and validates `oxe.config.json` (or a custom relative config path inside `projectRoot`).
 *
 * Returns `undefined` when the default config file does not exist.
 * Throws `OxeError(CONFIGURATION_INVALID)` when an explicit `configPath` is missing,
 * when path traversal is attempted, or when JSON/schema validation fails.
 */
export function loadProjectConfig(
  projectRoot: string,
  explicitConfigPath?: string,
): LoadedConfigResult | undefined {
  const resolvedRoot = path.resolve(projectRoot);
  const targetRelative = explicitConfigPath ?? OXE_CONFIG_FILENAME;
  const filePath = resolveSafeProjectPath(resolvedRoot, targetRelative, 'Configuration file path');

  if (!fs.existsSync(filePath)) {
    if (explicitConfigPath !== undefined) {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `Configuration file not found: ${filePath}`,
        hint: 'Check the path passed to "--config" or run "oxe init" to generate oxe.config.json.',
        details: { filePath },
      });
    }
    return undefined;
  }

  let rawText: string;
  try {
    rawText = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Unable to read configuration file: ${filePath}`,
      cause: error,
      details: { filePath },
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText) as unknown;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Failed to parse JSON in ${filePath}: ${reason}`,
      hint: 'Verify that oxe.config.json contains valid JSON syntax.',
      cause: error,
      details: { filePath },
    });
  }

  const config = validateOxeConfig(parsedJson, filePath);
  return { config, filePath };
}

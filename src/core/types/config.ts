import { z } from 'zod';
import { OXE_CONFIG_VERSION } from '../version.js';

const SafeEnvKeySchema = z
  .string()
  .min(1)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Environment variable key must be a valid identifier');

const NonEmptyNoNullString = z
  .string()
  .min(1)
  .refine((val) => !val.includes('\0'), 'Value must not contain null bytes');

/**
 * Schema for a single project-level command mapping in `oxe.config.json`.
 * Supports overriding built-in adapter commands or declaring custom commands.
 */
export const CommandMappingConfigSchema = z
  .object({
    /** Optional executable override (e.g. "php", "npx", "uv"). Defaults to adapter executable. */
    executable: NonEmptyNoNullString.optional(),
    /** Subcommand passed after the executable (e.g. "run", "build", "artisan"). */
    command: NonEmptyNoNullString.optional(),
    /** Fixed arguments appended after `command`. */
    args: z.array(z.string().refine((v) => !v.includes('\0'), 'Arg must not contain null bytes')).default([]),
    /** Whether CLI arguments passed by the user should be forwarded (default: true). */
    forwardArgs: z.boolean().default(true),
    /** Optional separator inserted before forwarded arguments (e.g. "--"). */
    argSeparator: z.string().optional(),
    /** Optional working directory relative to project root. */
    cwd: NonEmptyNoNullString.optional(),
    /** Optional environment variables scoped to this command. */
    env: z.record(SafeEnvKeySchema, z.string()).optional(),
    /** If true, prompt/display confirmation before executing this command (PRD Section 11). */
    confirm: z.boolean().default(false),
    /** Human-readable description shown in help / TUI. */
    description: z.string().optional(),
  })
  .strict()
  .refine(
    (mapping) => mapping.executable !== undefined || mapping.command !== undefined || mapping.args.length > 0,
    {
      message: 'Command mapping must specify at least one of "executable", "command", or non-empty "args".',
    },
  );

/**
 * Runtime configuration block inside `oxe.config.json`.
 */
export const RuntimeConfigSchema = z
  .object({
    adapter: z
      .string()
      .min(1)
      .regex(/^[a-z0-9][a-z0-9-_]*$/i, 'Adapter ID must be alphanumeric (may include "-" or "_")'),
    packageManager: NonEmptyNoNullString.optional(),
    executable: NonEmptyNoNullString.optional(),
    options: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/**
 * Top-level `oxe.config.json` schema (version 1).
 * Matches PRD Section 6 while supporting future configuration versioning.
 */
export const OxeConfigSchema = z
  .object({
    version: z.literal(OXE_CONFIG_VERSION).default(OXE_CONFIG_VERSION),
    runtime: RuntimeConfigSchema,
    commands: z.record(NonEmptyNoNullString, CommandMappingConfigSchema).default({}),
    confirmBeforeExecute: z.boolean().default(false),
    adapters: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  })
  .strict();

export type CommandMappingConfig = z.infer<typeof CommandMappingConfigSchema>;
export type CommandMappingConfigInput = z.input<typeof CommandMappingConfigSchema>;
export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;
export type OxeConfig = z.infer<typeof OxeConfigSchema>;
export type OxeConfigInput = z.input<typeof OxeConfigSchema>;

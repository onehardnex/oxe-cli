import { z } from 'zod';
import { OxeError, OxeErrorCode } from '../errors/index.js';
import type { RuntimeAdapter } from './types.js';

const AdapterIdSchema = z
  .string()
  .min(1, 'Adapter ID must not be empty')
  .max(64, 'Adapter ID must be at most 64 characters')
  .regex(/^[a-z0-9][a-z0-9-_]*$/, 'Adapter ID must be lowercase alphanumeric (may include "-" or "_")');

const NonEmptyNoNull = z
  .string()
  .min(1)
  .refine((val) => !val.includes('\0'), 'Value must not contain null bytes');

export const AdapterMetadataSchema = z.object({
  id: AdapterIdSchema,
  name: NonEmptyNoNull,
  version: NonEmptyNoNull,
  description: z.string().optional(),
  aliases: z.array(AdapterIdSchema).optional(),
  defaultExecutable: NonEmptyNoNull,
  supportedTools: z.array(NonEmptyNoNull),
  indicatorFiles: z.array(NonEmptyNoNull),
  isCustom: z.boolean().optional(),
});

const AdapterShapeSchema = z.object({
  id: AdapterIdSchema,
  name: NonEmptyNoNull,
  version: NonEmptyNoNull,
  metadata: AdapterMetadataSchema,
  detect: z.function(),
  getExecutable: z.function(),
  getBuiltInMappings: z.function(),
  transformArguments: z.function(),
  validateRuntime: z.function(),
  resolveDefaultMapping: z.function().optional(),
  validateConfig: z.function().optional(),
  getExecutionMetadata: z.function().optional(),
});

/**
 * Validates that an adapter object satisfies the `RuntimeAdapter` contract at runtime.
 * Required by PRD Section 11 ("Custom adapters harus divalidasi sebelum digunakan").
 */
export function validateAdapter(candidate: unknown): RuntimeAdapter {
  const parsed = AdapterShapeSchema.safeParse(candidate);

  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'adapter'}: ${issue.message}`,
    );
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: 'Runtime adapter failed contract validation.',
      hint: `Ensure the adapter implements all required RuntimeAdapter fields and methods.\nIssues:\n- ${issues.join('\n- ')}`,
      details: { issues },
    });
  }

  const adapter = candidate as RuntimeAdapter;

  if (adapter.id !== adapter.metadata.id) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Adapter ID mismatch: adapter.id ("${adapter.id}") does not match metadata.id ("${adapter.metadata.id}").`,
      details: { id: adapter.id, metadataId: adapter.metadata.id },
    });
  }

  if (adapter.name !== adapter.metadata.name) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Adapter name mismatch: adapter.name ("${adapter.name}") does not match metadata.name ("${adapter.metadata.name}").`,
      details: { name: adapter.name, metadataName: adapter.metadata.name },
    });
  }

  if (adapter.version !== adapter.metadata.version) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Adapter version mismatch: adapter.version ("${adapter.version}") does not match metadata.version ("${adapter.metadata.version}").`,
      details: { version: adapter.version, metadataVersion: adapter.metadata.version },
    });
  }

  if (adapter.metadata.aliases?.includes(adapter.id)) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Adapter "${adapter.id}" must not declare its own ID as an alias.`,
      details: { id: adapter.id, aliases: adapter.metadata.aliases },
    });
  }

  return adapter;
}

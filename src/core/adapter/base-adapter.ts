import type {
  AdapterCommandMapping,
  AdapterConfigValidationResult,
  AdapterMetadata,
  AdapterRuntimeOptions,
  ArgumentTransformContext,
  DetectionContext,
  DetectionResult,
  RuntimeAdapter,
  RuntimeValidationContext,
  RuntimeValidationResult,
} from './types.js';

/**
 * Reusable abstract base class implementing common argument-forwarding
 * and metadata conventions for concrete runtime adapters (Phase 2+).
 */
export abstract class BaseRuntimeAdapter implements RuntimeAdapter {
  public readonly id: string;
  public readonly name: string;
  public readonly version: string;
  public readonly metadata: AdapterMetadata;

  protected constructor(metadata: AdapterMetadata) {
    this.id = metadata.id;
    this.name = metadata.name;
    this.version = metadata.version;
    this.metadata = Object.freeze({
      ...metadata,
      aliases: metadata.aliases ? [...metadata.aliases] : undefined,
      supportedTools: [...metadata.supportedTools],
      indicatorFiles: [...metadata.indicatorFiles],
    });
  }

  public abstract detect(context: DetectionContext): Promise<DetectionResult> | DetectionResult;

  public abstract getBuiltInMappings(
    runtimeOptions?: AdapterRuntimeOptions,
  ): Record<string, AdapterCommandMapping>;

  public abstract validateRuntime(
    context: RuntimeValidationContext,
  ): Promise<RuntimeValidationResult> | RuntimeValidationResult;

  public getExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
    return (
      runtimeOptions?.executable ??
      runtimeOptions?.packageManager ??
      this.metadata.defaultExecutable
    );
  }

  /**
   * Default argument builder:
   *   [mapping.command?, ...mapping.args, mapping.argSeparator?, ...userArgs]
   * Preserves exact order of `userArgs`.
   */
  public transformArguments(context: ArgumentTransformContext): string[] {
    const { mapping, userArgs } = context;
    const result: string[] = [];

    if (mapping.command !== undefined && mapping.command.length > 0) {
      result.push(mapping.command);
    }

    if (mapping.args && mapping.args.length > 0) {
      result.push(...mapping.args);
    }

    const shouldForward = mapping.forwardArgs !== false;
    if (shouldForward && userArgs.length > 0) {
      if (mapping.argSeparator !== undefined && mapping.argSeparator.length > 0) {
        const onlyWhenArgs = mapping.argSeparatorOnlyWhenArgs !== false;
        const alreadyStartsWithSeparator = userArgs[0] === mapping.argSeparator;
        if ((!onlyWhenArgs || userArgs.length > 0) && !alreadyStartsWithSeparator) {
          result.push(mapping.argSeparator);
        }
      }
      result.push(...userArgs);
    }

    return result;
  }

  public validateConfig(config: Record<string, unknown>): AdapterConfigValidationResult {
    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
      return { valid: false, errors: ['Adapter configuration must be a plain object.'] };
    }
    return { valid: true, errors: [] };
  }

  public getExecutionMetadata(
    oxeCommand: string,
    runtimeOptions?: AdapterRuntimeOptions,
  ): Record<string, unknown> {
    return {
      adapterId: this.id,
      adapterName: this.name,
      adapterVersion: this.version,
      oxeCommand,
      ...(runtimeOptions?.packageManager
        ? { packageManager: runtimeOptions.packageManager }
        : {}),
    };
  }
}

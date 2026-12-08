/**
 * Standardized OXE error categories matching PRD Section 10.
 */
export const OxeErrorCode = {
  RUNTIME_NOT_FOUND: 'RUNTIME_NOT_FOUND',
  ADAPTER_NOT_REGISTERED: 'ADAPTER_NOT_REGISTERED',
  COMMAND_MAPPING_NOT_FOUND: 'COMMAND_MAPPING_NOT_FOUND',
  INVALID_ARGUMENTS: 'INVALID_ARGUMENTS',
  CONFIGURATION_INVALID: 'CONFIGURATION_INVALID',
  NATIVE_PROCESS_FAILED: 'NATIVE_PROCESS_FAILED',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  PROCESS_INTERRUPTED: 'PROCESS_INTERRUPTED',
  UNSUPPORTED_RUNTIME: 'UNSUPPORTED_RUNTIME',
} as const;

export type OxeErrorCodeType = (typeof OxeErrorCode)[keyof typeof OxeErrorCode];

export interface OxeErrorOptions {
  code: OxeErrorCodeType;
  message: string;
  hint?: string;
  exitCode?: number;
  details?: Record<string, unknown>;
  cause?: unknown;
}

const DEFAULT_EXIT_CODES: Record<OxeErrorCodeType, number> = {
  [OxeErrorCode.RUNTIME_NOT_FOUND]: 127,
  [OxeErrorCode.ADAPTER_NOT_REGISTERED]: 2,
  [OxeErrorCode.COMMAND_MAPPING_NOT_FOUND]: 2,
  [OxeErrorCode.INVALID_ARGUMENTS]: 2,
  [OxeErrorCode.CONFIGURATION_INVALID]: 78,
  [OxeErrorCode.NATIVE_PROCESS_FAILED]: 1,
  [OxeErrorCode.PERMISSION_DENIED]: 126,
  [OxeErrorCode.PROCESS_INTERRUPTED]: 130,
  [OxeErrorCode.UNSUPPORTED_RUNTIME]: 2,
};

/**
 * Structured error class for all OXE Core, Adapter, Config, and Executor failures.
 */
export class OxeError extends Error {
  public readonly code: OxeErrorCodeType;
  public readonly hint?: string;
  public readonly exitCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(options: OxeErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'OxeError';
    this.code = options.code;
    this.hint = options.hint;
    this.exitCode = options.exitCode ?? DEFAULT_EXIT_CODES[options.code];
    this.details = options.details;

    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * Formats the error following the PRD Section 10 output style:
   *
   * [OXE ERROR]
   *
   * <message>
   *
   * <hint>
   */
  public format(options?: { verbose?: boolean }): string {
    const sections: string[] = ['[OXE ERROR]', this.message];

    if (this.hint) {
      sections.push(this.hint);
    }

    if (options?.verbose) {
      const metaLines: string[] = [`Code: ${this.code}`, `Exit code: ${this.exitCode}`];
      if (this.details && Object.keys(this.details).length > 0) {
        metaLines.push(`Details: ${JSON.stringify(this.details)}`);
      }
      sections.push(metaLines.join('\n'));
    }

    return sections.join('\n\n');
  }

  public toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      hint: this.hint,
      exitCode: this.exitCode,
      details: this.details,
    };
  }
}

export function isOxeError(value: unknown): value is OxeError {
  return value instanceof OxeError;
}

export function createRuntimeNotFoundError(executable: string, runtimeName?: string): OxeError {
  const hint = runtimeName
    ? `Please ensure ${runtimeName} and ${executable} are installed\nand available in your PATH.`
    : `Please ensure ${executable} is installed\nand available in your PATH.`;
  return new OxeError({
    code: OxeErrorCode.RUNTIME_NOT_FOUND,
    message: `Runtime executable not found: ${executable}`,
    hint,
    details: { executable, ...(runtimeName ? { runtimeName } : {}) },
  });
}

export function createPermissionDeniedError(executable: string, cause?: unknown): OxeError {
  return new OxeError({
    code: OxeErrorCode.PERMISSION_DENIED,
    message: `Permission denied when executing: ${executable}`,
    hint: `Verify file permissions for "${executable}" and ensure it is executable.`,
    details: { executable },
    cause,
  });
}

export function createAdapterNotRegisteredError(
  adapterId: string,
  availableAdapters: string[] = [],
): OxeError {
  const hint =
    availableAdapters.length > 0
      ? `Registered adapters: ${availableAdapters.join(', ')}.\nRun "oxe adapters" to inspect available adapters.`
      : 'No runtime adapters are currently registered.\nRegister an adapter or run "oxe native <command>" to invoke a runtime directly.';

  return new OxeError({
    code: OxeErrorCode.ADAPTER_NOT_REGISTERED,
    message: `Runtime adapter is not registered: ${adapterId}`,
    hint,
    details: { adapterId, availableAdapters },
  });
}

export function createCommandMappingNotFoundError(
  command: string,
  adapterId: string,
  availableCommands: string[] = [],
): OxeError {
  const hint =
    availableCommands.length > 0
      ? `Available commands for "${adapterId}": ${availableCommands.join(', ')}.\nYou can also add a custom mapping in oxe.config.json or use "oxe native <executable> ...".`
      : `Define "${command}" under "commands" in oxe.config.json or use "oxe native <executable> ...".`;

  return new OxeError({
    code: OxeErrorCode.COMMAND_MAPPING_NOT_FOUND,
    message: `Command mapping not found: "${command}" for adapter "${adapterId}"`,
    hint,
    details: { command, adapterId, availableCommands },
  });
}

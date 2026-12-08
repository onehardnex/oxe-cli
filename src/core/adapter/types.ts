/**
 * Runtime detection context passed to an adapter's `detect()` method.
 */
export interface DetectionContext {
  cwd: string;
  /** Optional pre-scanned list of top-level file/directory names to avoid redundant fs I/O. */
  files?: readonly string[];
}

export interface DetectionResult {
  detected: boolean;
  /** Confidence score between 0 and 1 (higher wins when ranking candidates). */
  confidence: number;
  /** Project files that triggered detection (e.g. ["package.json", "package-lock.json"]). */
  matchedFiles: string[];
  /** Suggested package manager if applicable (e.g. "npm", "pnpm", "uv", "poetry"). */
  packageManager?: string;
  /** Optional descriptive note for `oxe init`. */
  reason?: string;
}

/**
 * Runtime options passed from `oxe.config.json` or CLI overrides.
 */
export interface AdapterRuntimeOptions {
  packageManager?: string;
  executable?: string;
  options?: Record<string, unknown>;
}

/**
 * Single command mapping definition returned by an adapter (or adapted from project config).
 */
export interface AdapterCommandMapping {
  /** Override executable for this command (e.g. "php" for Laravel Artisan inside PHP adapter). */
  executable?: string;
  /** Primary subcommand passed after the executable (e.g. "run", "build", "test"). */
  command?: string;
  /** Fixed arguments placed immediately after `command`. */
  args?: string[];
  /** Whether user-supplied arguments should be forwarded (defaults to true). */
  forwardArgs?: boolean;
  /** Optional separator inserted before forwarded user arguments (e.g. "--"). */
  argSeparator?: string;
  /** When true, `argSeparator` is only inserted if forwarded args are non-empty (default: true). */
  argSeparatorOnlyWhenArgs?: boolean;
  /** Optional relative working directory override inside project root. */
  cwd?: string;
  /** Optional command-scoped environment variables. */
  env?: Record<string, string>;
  /** If true, request confirmation before executing. */
  confirm?: boolean;
  /** Description shown in help/TUI. */
  description?: string;
}

export interface ArgumentTransformContext {
  oxeCommand: string;
  mapping: AdapterCommandMapping;
  userArgs: readonly string[];
  hasFlags: boolean;
  runtimeOptions: AdapterRuntimeOptions;
  source: 'project' | 'builtin' | 'adapter-default';
}

export interface RuntimeValidationContext {
  cwd: string;
  runtimeOptions: AdapterRuntimeOptions;
}

export interface RuntimeValidationResult {
  valid: boolean;
  executable: string;
  version?: string;
  message?: string;
  hint?: string;
}

export interface AdapterConfigValidationResult {
  valid: boolean;
  errors: string[];
}

export interface AdapterMetadata {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** Optional alternative names resolving to this adapter (e.g. ["nodejs"] or ["php"]). */
  aliases?: string[];
  /** Primary default executable (e.g. "npm", "cargo", "go", "composer", "pip"). */
  defaultExecutable: string;
  /** Tools supported by this adapter (e.g. ["npm", "pnpm", "yarn", "bun"]). */
  supportedTools: string[];
  /** Project indicator files used for runtime detection. */
  indicatorFiles: string[];
  /** Indicates whether this adapter ships built-in or was registered externally. */
  isCustom?: boolean;
}

export interface AdapterExecutionResolution {
  executable: string;
  args: string[];
  metadata?: Record<string, unknown>;
}

/**
 * Core contract every OXE Runtime Adapter must implement (PRD Sections 3.2.F & 4.2).
 * Adding a new runtime adapter requires only implementing this interface and registering it
 * in `AdapterRegistry` — with zero changes to Core CLI, Translation Engine, Executor, or TUI.
 */
export interface RuntimeAdapter {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly metadata: AdapterMetadata;

  /** Inspects a project directory and reports whether this runtime applies. */
  detect(context: DetectionContext): Promise<DetectionResult> | DetectionResult;

  /** Returns the executable used for the given runtime configuration (e.g. pnpm vs npm). */
  getExecutable(runtimeOptions?: AdapterRuntimeOptions): string;

  /** Returns built-in OXE command mappings provided by this adapter. */
  getBuiltInMappings(
    runtimeOptions?: AdapterRuntimeOptions,
  ): Record<string, AdapterCommandMapping>;

  /**
   * Transforms mapping args and user-provided args into the final ordered native argument array.
   * Must preserve user argument ordering unless the runtime explicitly requires transformation.
   */
  transformArguments(context: ArgumentTransformContext): string[];

  /** Verifies that the native runtime executable is available and usable. */
  validateRuntime(
    context: RuntimeValidationContext,
  ): Promise<RuntimeValidationResult> | RuntimeValidationResult;

  /**
   * Optional adapter-default fallback mapping when neither project config nor built-in mappings
   * define the requested command (PRD Section 5.1: Project -> Built-in -> Adapter Default).
   */
  resolveDefaultMapping?(
    oxeCommand: string,
    runtimeOptions?: AdapterRuntimeOptions,
  ): AdapterCommandMapping | undefined;

  /** Optional validator for adapter-specific configuration objects. */
  validateConfig?(
    config: Record<string, unknown>,
  ): AdapterConfigValidationResult;

  /** Optional extra metadata attached to `ExecutionSpec.metadata`. */
  getExecutionMetadata?(
    oxeCommand: string,
    runtimeOptions?: AdapterRuntimeOptions,
  ): Record<string, unknown>;
}

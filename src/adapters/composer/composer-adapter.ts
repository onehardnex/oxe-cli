import {
  BaseRuntimeAdapter,
  type AdapterCommandMapping,
  type AdapterConfigValidationResult,
  type AdapterRuntimeOptions,
  type ArgumentTransformContext,
  type DetectionContext,
  type DetectionResult,
  type RuntimeValidationContext,
  type RuntimeValidationResult,
} from '../../core/adapter/index.js';
import {
  getDirectoryFileSet,
  probeExecutableVersion,
} from '../shared/runtime-probe.js';

function resolvePhpExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
  const configured = runtimeOptions?.options?.phpExecutable;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  return 'php';
}

/**
 * PHP / Composer Runtime Adapter with Laravel Artisan support (PRD Section 4.1 & 12.2).
 * Registered under canonical ID `composer` with aliases `php` and `laravel`.
 */
export class ComposerAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'composer',
      name: 'PHP / Composer',
      version: '1.0.0',
      description: 'PHP projects using Composer and Laravel Artisan',
      aliases: ['php', 'laravel'],
      defaultExecutable: 'composer',
      supportedTools: ['composer', 'php', 'artisan'],
      indicatorFiles: ['composer.json', 'composer.lock', 'artisan'],
    });
  }

  public detect(context: DetectionContext): DetectionResult {
    const files = getDirectoryFileSet(context.cwd, context.files);
    const hasComposerJson = files.has('composer.json');
    const hasComposerLock = files.has('composer.lock');
    const hasArtisan = files.has('artisan');

    const matchedFiles: string[] = [];
    if (hasComposerJson) matchedFiles.push('composer.json');
    if (hasComposerLock) matchedFiles.push('composer.lock');
    if (hasArtisan) matchedFiles.push('artisan');

    if (matchedFiles.length === 0) {
      return {
        detected: false,
        confidence: 0,
        matchedFiles: [],
      };
    }

    const confidence = hasComposerJson
      ? hasArtisan || hasComposerLock
        ? 0.95
        : 0.86
      : hasArtisan
        ? 0.7
        : 0.55;

    const reason = hasArtisan
      ? 'Detected PHP project with Composer and Laravel Artisan'
      : hasComposerLock
        ? 'Detected composer.json and composer.lock'
        : 'Detected composer.json';

    return {
      detected: true,
      confidence,
      matchedFiles,
      packageManager: 'composer',
      reason,
    };
  }

  public override getExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
    return runtimeOptions?.executable ?? this.metadata.defaultExecutable;
  }

  public getBuiltInMappings(
    runtimeOptions?: AdapterRuntimeOptions,
  ): Record<string, AdapterCommandMapping> {
    const phpBin = resolvePhpExecutable(runtimeOptions);

    return {
      install: {
        command: 'install',
        description: 'Install PHP dependencies via Composer',
      },
      update: {
        command: 'update',
        description: 'Update PHP dependencies via Composer',
      },
      add: {
        command: 'require',
        description: 'Require a Composer package',
      },
      remove: {
        command: 'remove',
        description: 'Remove a Composer package',
      },
      autoload: {
        command: 'dump-autoload',
        description: 'Regenerate Composer autoloader files',
      },
      check: {
        command: 'validate',
        description: 'Validate composer.json and composer.lock',
      },
      run: {
        command: 'run-script',
        description: 'Run a Composer script',
      },
      build: {
        command: 'run-script',
        args: ['build'],
        description: 'Run Composer build script',
      },
      test: {
        command: 'test',
        description: 'Run Composer test script',
      },
      lint: {
        command: 'run-script',
        args: ['lint'],
        description: 'Run Composer lint script',
      },
      // Laravel Artisan commands (PRD Section 4.1)
      migrate: {
        executable: phpBin,
        command: 'artisan',
        args: ['migrate'],
        description: 'Run Laravel database migrations',
      },
      seed: {
        executable: phpBin,
        command: 'artisan',
        args: ['db:seed'],
        description: 'Seed database via Laravel Artisan',
      },
      server: {
        executable: phpBin,
        command: 'artisan',
        args: ['serve'],
        description: 'Start Laravel development server',
      },
      dev: {
        executable: phpBin,
        command: 'artisan',
        args: ['serve'],
        description: 'Start Laravel development server',
      },
      artisan: {
        executable: phpBin,
        command: 'artisan',
        description: 'Invoke a Laravel Artisan command',
      },
      tinker: {
        executable: phpBin,
        command: 'artisan',
        args: ['tinker'],
        description: 'Launch Laravel Tinker REPL',
      },
      'cache-clear': {
        executable: phpBin,
        command: 'artisan',
        args: ['cache:clear'],
        description: 'Flush Laravel application cache',
      },
    };
  }

  public override transformArguments(context: ArgumentTransformContext): string[] {
    // Composer `run-script <name> -- <args>` requires `--` before script flags
    const isComposerScript =
      !context.mapping.executable &&
      context.mapping.command === 'run-script' &&
      (context.mapping.args?.length ?? 0) > 0;

    if (
      isComposerScript &&
      context.mapping.forwardArgs !== false &&
      context.hasFlags &&
      !context.mapping.argSeparator
    ) {
      return super.transformArguments({
        ...context,
        mapping: {
          ...context.mapping,
          argSeparator: '--',
        },
      });
    }

    return super.transformArguments(context);
  }

  public override validateConfig(config: Record<string, unknown>): AdapterConfigValidationResult {
    const errors: string[] = [];
    if (config.phpExecutable !== undefined) {
      if (
        typeof config.phpExecutable !== 'string' ||
        config.phpExecutable.trim().length === 0 ||
        config.phpExecutable.includes('\0')
      ) {
        errors.push('"phpExecutable" must be a non-empty string without null bytes.');
      }
    }
    return { valid: errors.length === 0, errors };
  }

  public validateRuntime(context: RuntimeValidationContext): Promise<RuntimeValidationResult> {
    const executable = this.getExecutable(context.runtimeOptions);
    return probeExecutableVersion(executable, {
      cwd: context.cwd,
      runtimeName: 'PHP',
      versionArgs: ['--version'],
    });
  }
}

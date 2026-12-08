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
  readTextFileSafe,
} from '../shared/runtime-probe.js';

export const NODE_PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const;
export type NodePackageManager = (typeof NODE_PACKAGE_MANAGERS)[number];

const NODE_PM_SET = new Set<string>(NODE_PACKAGE_MANAGERS);

function parsePackageManagerField(cwd: string): NodePackageManager | undefined {
  const raw = readTextFileSafe(cwd, 'package.json');
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as { packageManager?: unknown };
    if (typeof parsed.packageManager !== 'string') {
      return undefined;
    }
    const name = parsed.packageManager.split('@')[0]?.trim().toLowerCase();
    if (name && NODE_PM_SET.has(name)) {
      return name as NodePackageManager;
    }
  } catch {
    // Ignore malformed package.json during heuristic detection
  }
  return undefined;
}

function resolvePackageManager(runtimeOptions?: AdapterRuntimeOptions): NodePackageManager {
  const raw = runtimeOptions?.packageManager?.trim().toLowerCase();
  if (raw && NODE_PM_SET.has(raw)) {
    return raw as NodePackageManager;
  }
  return 'npm';
}

/**
 * Node.js Runtime Adapter supporting npm, pnpm, yarn, and bun (PRD Section 4.1).
 */
export class NodeAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'node',
      name: 'Node.js',
      version: '1.0.0',
      description: 'JavaScript/TypeScript projects using npm, pnpm, yarn, or bun',
      aliases: ['nodejs', 'js', 'ts'],
      defaultExecutable: 'npm',
      supportedTools: [...NODE_PACKAGE_MANAGERS],
      indicatorFiles: [
        'package.json',
        'package-lock.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'bun.lock',
        'bun.lockb',
      ],
    });
  }

  public detect(context: DetectionContext): DetectionResult {
    const files = getDirectoryFileSet(context.cwd, context.files);
    const hasPackageJson = files.has('package.json');
    const matchedFiles: string[] = [];

    if (hasPackageJson) {
      matchedFiles.push('package.json');
    }

    let detectedPm: NodePackageManager | undefined;
    if (files.has('pnpm-lock.yaml')) {
      matchedFiles.push('pnpm-lock.yaml');
      detectedPm = 'pnpm';
    } else if (files.has('yarn.lock')) {
      matchedFiles.push('yarn.lock');
      detectedPm = 'yarn';
    } else if (files.has('bun.lock')) {
      matchedFiles.push('bun.lock');
      detectedPm = 'bun';
    } else if (files.has('bun.lockb')) {
      matchedFiles.push('bun.lockb');
      detectedPm = 'bun';
    } else if (files.has('package-lock.json')) {
      matchedFiles.push('package-lock.json');
      detectedPm = 'npm';
    }

    if (!hasPackageJson && matchedFiles.length === 0) {
      return {
        detected: false,
        confidence: 0,
        matchedFiles: [],
      };
    }

    const fieldPm = hasPackageJson ? parsePackageManagerField(context.cwd) : undefined;
    const packageManager = detectedPm ?? fieldPm ?? 'npm';
    const hasLockfile = matchedFiles.length > (hasPackageJson ? 1 : 0);
    const confidence = hasPackageJson ? (hasLockfile || fieldPm ? 0.95 : 0.85) : 0.55;

    return {
      detected: true,
      confidence,
      matchedFiles,
      packageManager,
      reason: hasLockfile
        ? `Detected package.json with ${packageManager} lockfile`
        : fieldPm
          ? `Detected package.json with packageManager="${fieldPm}"`
          : 'Detected package.json',
    };
  }

  public override getExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
    if (runtimeOptions?.executable) {
      return runtimeOptions.executable;
    }
    return resolvePackageManager(runtimeOptions);
  }

  public getBuiltInMappings(
    runtimeOptions?: AdapterRuntimeOptions,
  ): Record<string, AdapterCommandMapping> {
    const pm = resolvePackageManager(runtimeOptions);

    return {
      install: {
        command: 'install',
        description: 'Install project dependencies',
      },
      add: {
        command: pm === 'npm' ? 'install' : 'add',
        description: 'Add a package dependency',
      },
      remove: {
        command: pm === 'npm' ? 'uninstall' : 'remove',
        description: 'Remove a package dependency',
      },
      update: {
        command: pm === 'yarn' ? 'upgrade' : 'update',
        description: 'Update installed dependencies',
      },
      run: {
        command: 'run',
        description: 'Run a package.json script by name',
      },
      dev: {
        command: 'run',
        args: ['dev'],
        description: 'Start development server script',
      },
      start: {
        command: 'run',
        args: ['start'],
        description: 'Run start script',
      },
      server: {
        command: 'run',
        args: ['server'],
        forwardArgs: true,
        description: 'Run server script',
      },
      build: {
        command: 'run',
        args: ['build'],
        description: 'Run build script',
      },
      test: {
        command: 'run',
        args: ['test'],
        description: 'Run test script',
      },
      lint: {
        command: 'run',
        args: ['lint'],
        description: 'Run linter script',
      },
      format: {
        command: 'run',
        args: ['format'],
        description: 'Run formatter script',
      },
      typecheck: {
        command: 'run',
        args: ['typecheck'],
        description: 'Run typecheck script',
      },
      migrate: {
        command: 'run',
        args: ['migrate'],
        description: 'Run database migration script',
      },
      clean: {
        command: 'run',
        args: ['clean'],
        description: 'Run clean script',
      },
    };
  }

  public override transformArguments(context: ArgumentTransformContext): string[] {
    const pm = resolvePackageManager(context.runtimeOptions);
    const isNpmRun =
      pm === 'npm' &&
      context.mapping.command === 'run' &&
      !context.mapping.executable;

    // For `npm run <script> <args...>`, npm requires `--` so flags reach the script
    // instead of being intercepted by npm (PRD Section 4.1 & 5.2).
    if (
      isNpmRun &&
      context.mapping.forwardArgs !== false &&
      context.userArgs.length > 0 &&
      !context.mapping.argSeparator &&
      (context.mapping.args?.length ?? 0) > 0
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

  public resolveDefaultMapping(
    oxeCommand: string,
    runtimeOptions?: AdapterRuntimeOptions,
  ): AdapterCommandMapping | undefined {
    if (runtimeOptions?.options?.useScriptFallback === true) {
      return {
        command: 'run',
        args: [oxeCommand],
        forwardArgs: true,
        description: `Fallback package.json script "${oxeCommand}"`,
      };
    }
    return undefined;
  }

  public override validateConfig(config: Record<string, unknown>): AdapterConfigValidationResult {
    const errors: string[] = [];
    if (config.packageManager !== undefined) {
      if (typeof config.packageManager !== 'string' || !NODE_PM_SET.has(config.packageManager.toLowerCase())) {
        errors.push(
          `"packageManager" must be one of: ${NODE_PACKAGE_MANAGERS.join(', ')}.`,
        );
      }
    }
    if (config.useScriptFallback !== undefined && typeof config.useScriptFallback !== 'boolean') {
      errors.push('"useScriptFallback" must be a boolean.');
    }
    return { valid: errors.length === 0, errors };
  }

  public validateRuntime(context: RuntimeValidationContext): Promise<RuntimeValidationResult> {
    const executable = this.getExecutable(context.runtimeOptions);
    return probeExecutableVersion(executable, {
      cwd: context.cwd,
      runtimeName: this.name,
      versionArgs: ['--version'],
    });
  }
}

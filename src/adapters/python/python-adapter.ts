import {
  BaseRuntimeAdapter,
  type AdapterCommandMapping,
  type AdapterConfigValidationResult,
  type AdapterRuntimeOptions,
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

export const PYTHON_PACKAGE_MANAGERS = ['pip', 'uv', 'poetry'] as const;
export type PythonPackageManager = (typeof PYTHON_PACKAGE_MANAGERS)[number];

const PYTHON_PM_SET = new Set<string>(PYTHON_PACKAGE_MANAGERS);

function resolvePythonPm(runtimeOptions?: AdapterRuntimeOptions): PythonPackageManager {
  const raw = runtimeOptions?.packageManager?.trim().toLowerCase();
  if (raw && PYTHON_PM_SET.has(raw)) {
    return raw as PythonPackageManager;
  }
  return 'pip';
}

function resolvePythonExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
  const custom = runtimeOptions?.options?.pythonExecutable;
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom.trim();
  }
  return 'python3';
}

function resolveRequirementsFile(runtimeOptions?: AdapterRuntimeOptions): string {
  const custom = runtimeOptions?.options?.requirementsFile;
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom.trim();
  }
  return 'requirements.txt';
}

function detectToolFromPyproject(cwd: string): PythonPackageManager | undefined {
  const content = readTextFileSafe(cwd, 'pyproject.toml');
  if (!content) {
    return undefined;
  }
  if (/^\s*\[tool\.poetry(?:\]|\.)/m.test(content)) {
    return 'poetry';
  }
  if (/^\s*\[tool\.uv(?:\]|\.)/m.test(content)) {
    return 'uv';
  }
  return undefined;
}

/**
 * Python Runtime Adapter supporting pip, uv, and Poetry (PRD Section 4.1).
 */
export class PythonAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'python',
      name: 'Python',
      version: '1.0.0',
      description: 'Python projects using pip, uv, or Poetry with pytest',
      aliases: ['py'],
      defaultExecutable: 'pip',
      supportedTools: [...PYTHON_PACKAGE_MANAGERS, 'pytest'],
      indicatorFiles: [
        'pyproject.toml',
        'requirements.txt',
        'uv.lock',
        'poetry.lock',
        'setup.py',
        'Pipfile',
      ],
    });
  }

  public detect(context: DetectionContext): DetectionResult {
    const files = getDirectoryFileSet(context.cwd, context.files);
    const hasPyproject = files.has('pyproject.toml');
    const hasRequirements = files.has('requirements.txt');
    const hasUvLock = files.has('uv.lock');
    const hasPoetryLock = files.has('poetry.lock');
    const hasSetupPy = files.has('setup.py');
    const hasPipfile = files.has('Pipfile');

    const matchedFiles: string[] = [];
    if (hasPyproject) matchedFiles.push('pyproject.toml');
    if (hasRequirements) matchedFiles.push('requirements.txt');
    if (hasUvLock) matchedFiles.push('uv.lock');
    if (hasPoetryLock) matchedFiles.push('poetry.lock');
    if (hasSetupPy) matchedFiles.push('setup.py');
    if (hasPipfile) matchedFiles.push('Pipfile');

    if (matchedFiles.length === 0) {
      return {
        detected: false,
        confidence: 0,
        matchedFiles: [],
      };
    }

    let packageManager: PythonPackageManager = 'pip';
    let confidence = 0.8;
    let reason = `Detected ${matchedFiles.join(', ')}`;

    if (hasUvLock) {
      packageManager = 'uv';
      confidence = 0.95;
      reason = 'Detected Python project with uv.lock';
    } else if (hasPoetryLock) {
      packageManager = 'poetry';
      confidence = 0.95;
      reason = 'Detected Python project with poetry.lock';
    } else if (hasPyproject) {
      const inferred = detectToolFromPyproject(context.cwd);
      packageManager = inferred ?? 'pip';
      confidence = inferred ? 0.92 : 0.86;
      reason = inferred
        ? `Detected pyproject.toml configured for ${inferred}`
        : 'Detected pyproject.toml';
    } else if (hasRequirements) {
      packageManager = 'pip';
      confidence = 0.84;
      reason = 'Detected requirements.txt';
    }

    return {
      detected: true,
      confidence,
      matchedFiles,
      packageManager,
      reason,
    };
  }

  public override getExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
    if (runtimeOptions?.executable) {
      return runtimeOptions.executable;
    }
    return resolvePythonPm(runtimeOptions);
  }

  public getBuiltInMappings(
    runtimeOptions?: AdapterRuntimeOptions,
  ): Record<string, AdapterCommandMapping> {
    const pm = resolvePythonPm(runtimeOptions);
    const pythonBin = resolvePythonExecutable(runtimeOptions);
    const reqFile = resolveRequirementsFile(runtimeOptions);

    if (pm === 'uv') {
      return {
        install: { command: 'sync', description: 'Sync dependencies with uv' },
        add: { command: 'add', description: 'Add a dependency with uv' },
        remove: { command: 'remove', description: 'Remove a dependency with uv' },
        update: {
          command: 'sync',
          args: ['--upgrade'],
          description: 'Upgrade dependencies with uv',
        },
        test: { command: 'run', args: ['pytest'], description: 'Run pytest via uv' },
        build: { command: 'build', description: 'Build distribution packages with uv' },
        run: { command: 'run', description: 'Run a command inside the uv environment' },
        lint: { command: 'run', args: ['ruff', 'check'], description: 'Run ruff linter via uv' },
        format: { command: 'run', args: ['ruff', 'format'], description: 'Format code with ruff via uv' },
        check: { command: 'run', args: ['mypy', '.'], description: 'Run mypy typecheck via uv' },
        typecheck: { command: 'run', args: ['mypy', '.'], description: 'Run mypy typecheck via uv' },
      };
    }

    if (pm === 'poetry') {
      return {
        install: { command: 'install', description: 'Install dependencies with Poetry' },
        add: { command: 'add', description: 'Add a dependency with Poetry' },
        remove: { command: 'remove', description: 'Remove a dependency with Poetry' },
        update: { command: 'update', description: 'Update dependencies with Poetry' },
        test: { command: 'run', args: ['pytest'], description: 'Run pytest via Poetry' },
        build: { command: 'build', description: 'Build distribution packages with Poetry' },
        run: { command: 'run', description: 'Run a command inside the Poetry virtualenv' },
        lint: { command: 'run', args: ['ruff', 'check'], description: 'Run ruff linter via Poetry' },
        format: { command: 'run', args: ['ruff', 'format'], description: 'Format code with ruff via Poetry' },
        check: { command: 'run', args: ['mypy', '.'], description: 'Run mypy typecheck via Poetry' },
        typecheck: { command: 'run', args: ['mypy', '.'], description: 'Run mypy typecheck via Poetry' },
      };
    }

    // Default: pip (matches PRD Section 4.1 verbatim)
    return {
      install: {
        command: 'install',
        args: ['-r', reqFile],
        description: `Install dependencies from ${reqFile}`,
      },
      add: {
        command: 'install',
        description: 'Install one or more packages via pip',
      },
      remove: {
        command: 'uninstall',
        description: 'Uninstall packages via pip',
      },
      update: {
        command: 'install',
        args: ['--upgrade', '-r', reqFile],
        description: `Upgrade dependencies from ${reqFile}`,
      },
      test: {
        executable: 'pytest',
        description: 'Run test suite with pytest',
      },
      build: {
        executable: pythonBin,
        args: ['-m', 'build'],
        description: 'Build Python distribution via python -m build (override in oxe.config.json)',
      },
      run: {
        executable: pythonBin,
        description: 'Execute a Python script or module',
      },
      lint: {
        executable: 'ruff',
        command: 'check',
        description: 'Lint Python source with ruff',
      },
      format: {
        executable: 'ruff',
        command: 'format',
        description: 'Format Python source with ruff',
      },
      check: {
        executable: 'mypy',
        args: ['.'],
        description: 'Typecheck Python source with mypy',
      },
      typecheck: {
        executable: 'mypy',
        args: ['.'],
        description: 'Typecheck Python source with mypy',
      },
      freeze: {
        command: 'freeze',
        description: 'Output installed packages in requirements format',
      },
    };
  }

  public override validateConfig(config: Record<string, unknown>): AdapterConfigValidationResult {
    const errors: string[] = [];
    if (config.packageManager !== undefined) {
      if (
        typeof config.packageManager !== 'string' ||
        !PYTHON_PM_SET.has(config.packageManager.toLowerCase())
      ) {
        errors.push(`"packageManager" must be one of: ${PYTHON_PACKAGE_MANAGERS.join(', ')}.`);
      }
    }
    if (config.pythonExecutable !== undefined) {
      if (
        typeof config.pythonExecutable !== 'string' ||
        config.pythonExecutable.trim().length === 0 ||
        config.pythonExecutable.includes('\0')
      ) {
        errors.push('"pythonExecutable" must be a non-empty string without null bytes.');
      }
    }
    if (config.requirementsFile !== undefined) {
      if (
        typeof config.requirementsFile !== 'string' ||
        config.requirementsFile.trim().length === 0 ||
        config.requirementsFile.includes('\0')
      ) {
        errors.push('"requirementsFile" must be a non-empty string without null bytes.');
      }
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

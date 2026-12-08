import {
  BaseRuntimeAdapter,
  type AdapterCommandMapping,
  type AdapterRuntimeOptions,
  type DetectionContext,
  type DetectionResult,
  type RuntimeValidationContext,
  type RuntimeValidationResult,
} from '../../core/adapter/index.js';
import {
  getDirectoryFileSet,
  probeExecutableVersion,
} from '../shared/runtime-probe.js';

/**
 * Rust Runtime Adapter powered by Cargo (PRD Section 4.1).
 */
export class RustAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'rust',
      name: 'Rust',
      version: '1.0.0',
      description: 'Rust crates and workspaces managed with Cargo',
      aliases: ['cargo', 'rs'],
      defaultExecutable: 'cargo',
      supportedTools: ['cargo'],
      indicatorFiles: ['Cargo.toml', 'Cargo.lock'],
    });
  }

  public detect(context: DetectionContext): DetectionResult {
    const files = getDirectoryFileSet(context.cwd, context.files);
    const hasCargoToml = files.has('Cargo.toml');
    const hasCargoLock = files.has('Cargo.lock');

    const matchedFiles: string[] = [];
    if (hasCargoToml) matchedFiles.push('Cargo.toml');
    if (hasCargoLock) matchedFiles.push('Cargo.lock');

    if (matchedFiles.length === 0) {
      return {
        detected: false,
        confidence: 0,
        matchedFiles: [],
      };
    }

    return {
      detected: true,
      confidence: hasCargoToml ? (hasCargoLock ? 0.95 : 0.88) : 0.55,
      matchedFiles,
      packageManager: 'cargo',
      reason: hasCargoLock
        ? 'Detected Cargo.toml and Cargo.lock'
        : 'Detected Cargo.toml',
    };
  }

  public override getExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
    return runtimeOptions?.executable ?? this.metadata.defaultExecutable;
  }

  public getBuiltInMappings(): Record<string, AdapterCommandMapping> {
    return {
      build: {
        command: 'build',
        description: 'Compile the current Cargo package',
      },
      release: {
        command: 'build',
        args: ['--release'],
        description: 'Compile optimized release artifacts',
      },
      run: {
        command: 'run',
        description: 'Build and run a binary target',
      },
      test: {
        command: 'test',
        description: 'Execute unit and integration tests',
      },
      check: {
        command: 'check',
        description: 'Analyze code for errors without producing binaries',
      },
      install: {
        command: 'fetch',
        description: 'Fetch crate dependencies into Cargo cache',
      },
      add: {
        command: 'add',
        description: 'Add a dependency to Cargo.toml',
      },
      remove: {
        command: 'remove',
        description: 'Remove a dependency from Cargo.toml',
      },
      update: {
        command: 'update',
        description: 'Update dependencies recorded in Cargo.lock',
      },
      clean: {
        command: 'clean',
        description: 'Remove generated target artifacts',
      },
      format: {
        command: 'fmt',
        description: 'Format Rust source code with rustfmt',
      },
      lint: {
        command: 'clippy',
        description: 'Run Clippy lints',
      },
      doc: {
        command: 'doc',
        description: 'Build crate documentation',
      },
      bench: {
        command: 'bench',
        description: 'Execute benchmarks',
      },
    };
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

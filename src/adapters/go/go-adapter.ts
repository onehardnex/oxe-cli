import {
  BaseRuntimeAdapter,
  type AdapterCommandMapping,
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

function hasGoPackageTarget(args: readonly string[]): boolean {
  for (const token of args) {
    if (token === '--') {
      break;
    }
    if (!token.startsWith('-') && token.length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Go Runtime Adapter powered by the Go CLI (PRD Section 4.1).
 */
export class GoAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'go',
      name: 'Go',
      version: '1.0.0',
      description: 'Go modules and workspaces managed with the Go CLI',
      aliases: ['golang'],
      defaultExecutable: 'go',
      supportedTools: ['go'],
      indicatorFiles: ['go.mod', 'go.sum', 'go.work'],
    });
  }

  public detect(context: DetectionContext): DetectionResult {
    const files = getDirectoryFileSet(context.cwd, context.files);
    const hasGoMod = files.has('go.mod');
    const hasGoSum = files.has('go.sum');
    const hasGoWork = files.has('go.work');

    const matchedFiles: string[] = [];
    if (hasGoMod) matchedFiles.push('go.mod');
    if (hasGoSum) matchedFiles.push('go.sum');
    if (hasGoWork) matchedFiles.push('go.work');

    if (matchedFiles.length === 0) {
      return {
        detected: false,
        confidence: 0,
        matchedFiles: [],
      };
    }

    return {
      detected: true,
      confidence: hasGoMod || hasGoWork ? (hasGoSum ? 0.95 : 0.88) : 0.55,
      matchedFiles,
      packageManager: 'go',
      reason: hasGoWork
        ? 'Detected Go workspace (go.work)'
        : hasGoSum
          ? 'Detected go.mod and go.sum'
          : 'Detected go.mod',
    };
  }

  public override getExecutable(runtimeOptions?: AdapterRuntimeOptions): string {
    return runtimeOptions?.executable ?? this.metadata.defaultExecutable;
  }

  public getBuiltInMappings(): Record<string, AdapterCommandMapping> {
    return {
      build: {
        command: 'build',
        description: 'Compile Go packages and dependencies',
      },
      test: {
        command: 'test',
        description: 'Run Go tests (defaults to ./... when no target specified)',
      },
      run: {
        command: 'run',
        args: ['.'],
        description: 'Compile and run Go main package (defaults to ".")',
      },
      install: {
        command: 'mod',
        args: ['download'],
        description: 'Download Go module dependencies',
      },
      tidy: {
        command: 'mod',
        args: ['tidy'],
        description: 'Add missing and remove unused modules',
      },
      add: {
        command: 'get',
        description: 'Add a Go module dependency',
      },
      update: {
        command: 'get',
        args: ['-u', './...'],
        description: 'Update Go module dependencies',
      },
      check: {
        command: 'vet',
        args: ['./...'],
        description: 'Report likely mistakes with go vet',
      },
      lint: {
        command: 'vet',
        args: ['./...'],
        description: 'Run go vet checks',
      },
      format: {
        command: 'fmt',
        args: ['./...'],
        description: 'Format Go packages with go fmt',
      },
      clean: {
        command: 'clean',
        description: 'Remove object files and cached files',
      },
      generate: {
        command: 'generate',
        args: ['./...'],
        description: 'Run code generation directives',
      },
    };
  }

  public override transformArguments(context: ArgumentTransformContext): string[] {
    // Only apply smart default target injection for built-in Go mappings (never alter explicit project mappings)
    if (context.source === 'builtin') {
      if (context.oxeCommand === 'test') {
        if (context.userArgs.length === 0) {
          return ['test', './...'];
        }
        // If user passes only flags (e.g. `oxe test -v`), append `./...`
        // If user passes a package target (e.g. `oxe test ./src/...`), keep exact order!
        if (!hasGoPackageTarget(context.userArgs)) {
          return ['test', ...context.userArgs, './...'];
        }
        return ['test', ...context.userArgs];
      }

      if (context.oxeCommand === 'run' && context.userArgs.length > 0) {
        const first = context.userArgs[0]!;
        // If the first argument is a Go file or relative package target (e.g. `./cmd/api` or `main.go`),
        // don't prepend the default `.` target.
        if (
          !first.startsWith('-') &&
          (first.endsWith('.go') || first.startsWith('./') || first.startsWith('../') || first === '.')
        ) {
          return ['run', ...context.userArgs];
        }
      }
    }

    return super.transformArguments(context);
  }

  public validateRuntime(context: RuntimeValidationContext): Promise<RuntimeValidationResult> {
    const executable = this.getExecutable(context.runtimeOptions);
    // Go uses `go version` (not `go --version`).
    return probeExecutableVersion(executable, {
      cwd: context.cwd,
      runtimeName: this.name,
      versionArgs: ['version'],
    });
  }
}

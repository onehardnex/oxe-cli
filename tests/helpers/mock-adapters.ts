import {
  BaseRuntimeAdapter,
  type AdapterCommandMapping,
  type AdapterConfigValidationResult,
  type ArgumentTransformContext,
  type DetectionContext,
  type DetectionResult,
  type RuntimeValidationContext,
  type RuntimeValidationResult,
} from '../../src/core/adapter/index.js';

export class MockNodeAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'node',
      name: 'Node.js',
      version: '1.0.0',
      description: 'Mock Node.js adapter for Phase 1 core testing',
      aliases: ['nodejs'],
      defaultExecutable: 'npm',
      supportedTools: ['npm', 'pnpm', 'yarn', 'bun'],
      indicatorFiles: ['package.json'],
    });
  }

  public detect(context: DetectionContext): DetectionResult {
    const matched = context.files?.includes('package.json') ? ['package.json'] : [];
    return {
      detected: matched.length > 0,
      confidence: matched.length > 0 ? 0.9 : 0,
      matchedFiles: matched,
      packageManager: 'npm',
    };
  }

  public getBuiltInMappings(): Record<string, AdapterCommandMapping> {
    return {
      install: { command: 'install', description: 'Install dependencies' },
      build: { command: 'run', args: ['build'], description: 'Build project' },
      test: { command: 'run', args: ['test'], description: 'Run test suite' },
      migrate: { command: 'run', args: ['migrate'], description: 'Run migrations' },
      server: {
        command: 'run',
        args: ['server'],
        forwardArgs: true,
        description: 'Start server',
      },
    };
  }

  public override transformArguments(context: ArgumentTransformContext): string[] {
    const pm = context.runtimeOptions.packageManager ?? 'npm';
    const isNpmRun = pm === 'npm' && context.mapping.command === 'run';

    // Model npm's `--` requirement when forwarding args to `npm run <script>`
    if (isNpmRun && context.userArgs.length > 0 && !context.mapping.argSeparator) {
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

  public resolveDefaultMapping(oxeCommand: string): AdapterCommandMapping | undefined {
    // Only demonstrate default fallback for commands prefixed with `script:`
    if (oxeCommand.startsWith('script:')) {
      const scriptName = oxeCommand.slice('script:'.length);
      if (scriptName.length > 0) {
        return { command: 'run', args: [scriptName], forwardArgs: true };
      }
    }
    return undefined;
  }

  public override validateConfig(config: Record<string, unknown>): AdapterConfigValidationResult {
    if (config.strictScripts !== undefined && typeof config.strictScripts !== 'boolean') {
      return {
        valid: false,
        errors: ['"strictScripts" must be a boolean.'],
      };
    }
    return { valid: true, errors: [] };
  }

  public validateRuntime(context: RuntimeValidationContext): RuntimeValidationResult {
    return {
      valid: true,
      executable: this.getExecutable(context.runtimeOptions),
      version: '10.0.0',
    };
  }
}

export class MockRustAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'rust',
      name: 'Rust',
      version: '1.0.0',
      description: 'Mock Rust/Cargo adapter for Phase 1 core testing',
      aliases: ['cargo'],
      defaultExecutable: 'cargo',
      supportedTools: ['cargo'],
      indicatorFiles: ['Cargo.toml'],
    });
  }

  public detect(): DetectionResult {
    return { detected: false, confidence: 0, matchedFiles: [] };
  }

  public getBuiltInMappings(): Record<string, AdapterCommandMapping> {
    return {
      build: { command: 'build', description: 'Compile Cargo package' },
      run: { command: 'run', description: 'Run binary target' },
      test: { command: 'test', description: 'Run Cargo tests' },
      check: { command: 'check', description: 'Typecheck without codegen' },
    };
  }

  public validateRuntime(): RuntimeValidationResult {
    return { valid: true, executable: 'cargo', version: '1.82.0' };
  }
}

export class MockGoAdapter extends BaseRuntimeAdapter {
  constructor() {
    super({
      id: 'go',
      name: 'Go',
      version: '1.0.0',
      defaultExecutable: 'go',
      supportedTools: ['go'],
      indicatorFiles: ['go.mod'],
    });
  }

  public detect(): DetectionResult {
    return { detected: false, confidence: 0, matchedFiles: [] };
  }

  public getBuiltInMappings(): Record<string, AdapterCommandMapping> {
    return {
      build: { command: 'build' },
      test: { command: 'test' },
      run: { command: 'run', args: ['.'] },
    };
  }

  public override transformArguments(context: ArgumentTransformContext): string[] {
    if (context.oxeCommand === 'test' && context.userArgs.length === 0) {
      return ['test', './...'];
    }
    return super.transformArguments(context);
  }

  public validateRuntime(): RuntimeValidationResult {
    return { valid: true, executable: 'go' };
  }
}

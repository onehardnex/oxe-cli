import { probeExecutableVersion } from '../adapters/shared/runtime-probe.js';
import type { AdapterRuntimeOptions, RuntimeAdapter } from '../core/adapter/index.js';

export interface LiveRuntimeVersionInfo {
  runtimeName: string;
  runtimeVersion?: string;
  runtimeAvailable: boolean;
  packageManagerName?: string;
  packageManagerVersion?: string;
  packageManagerAvailable?: boolean;
}

/**
 * Extracts a concise `vX.Y.Z` version tag from raw CLI version lines such as:
 * - `v20.20.2` -> `v20.20.2`
 * - `10.8.2` -> `v10.8.2`
 * - `go version go1.23.1 linux/amd64` -> `v1.23.1`
 * - `PHP 8.3.12 (cli) ...` -> `v8.3.12`
 * - `Python 3.12.4` -> `v3.12.4`
 * - `rustc 1.82.0 (f6e511eec 2024-10-15)` -> `v1.82.0`
 */
export function extractCleanVersion(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const goMatch = /\bgo(\d+\.\d+(?:\.\d+)?)\b/.exec(raw);
  if (goMatch?.[1]) {
    return `v${goMatch[1]}`;
  }
  const match = /(?:^|[\s/:=(])v?(\d+\.\d+(?:\.\d+)?)\b/i.exec(raw);
  if (match?.[1]) {
    return `v${match[1]}`;
  }
  return undefined;
}

/**
 * Probes the native language runtime binary AND package manager version asynchronously
 * with `shell: false` (PRD Section 11). Never throws.
 */
export async function probeLiveRuntimeVersion(
  adapter: RuntimeAdapter,
  cwd: string,
  runtimeOptions: AdapterRuntimeOptions = {},
): Promise<LiveRuntimeVersionInfo> {
  const pmExecutable = adapter.getExecutable(runtimeOptions);

  switch (adapter.id) {
    case 'node': {
      const [nodeRes, pmRes] = await Promise.all([
        probeExecutableVersion('node', { cwd, versionArgs: ['--version'], timeoutMs: 2500 }),
        probeExecutableVersion(pmExecutable, { cwd, versionArgs: ['--version'], timeoutMs: 2500 }),
      ]);
      const nodeVer = nodeRes.valid
        ? extractCleanVersion(nodeRes.version)
        : extractCleanVersion(process.version);
      return {
        runtimeName: 'Node.js',
        runtimeVersion: nodeVer,
        runtimeAvailable: nodeRes.valid || Boolean(nodeVer),
        packageManagerName: pmExecutable,
        packageManagerVersion: pmRes.valid ? extractCleanVersion(pmRes.version) : undefined,
        packageManagerAvailable: pmRes.valid,
      };
    }

    case 'composer': {
      const phpBin =
        typeof runtimeOptions.options?.phpExecutable === 'string'
          ? runtimeOptions.options.phpExecutable
          : 'php';
      const [phpRes, composerRes] = await Promise.all([
        probeExecutableVersion(phpBin, { cwd, versionArgs: ['-v'], timeoutMs: 2500 }),
        probeExecutableVersion(pmExecutable, { cwd, versionArgs: ['--version'], timeoutMs: 2500 }),
      ]);
      return {
        runtimeName: 'PHP',
        runtimeVersion: phpRes.valid ? extractCleanVersion(phpRes.version) : undefined,
        runtimeAvailable: phpRes.valid,
        packageManagerName: pmExecutable,
        packageManagerVersion: composerRes.valid
          ? extractCleanVersion(composerRes.version)
          : undefined,
        packageManagerAvailable: composerRes.valid,
      };
    }

    case 'rust': {
      const [rustcRes, cargoRes] = await Promise.all([
        probeExecutableVersion('rustc', { cwd, versionArgs: ['--version'], timeoutMs: 2500 }),
        probeExecutableVersion(pmExecutable, { cwd, versionArgs: ['--version'], timeoutMs: 2500 }),
      ]);
      return {
        runtimeName: 'Rust',
        runtimeVersion: rustcRes.valid ? extractCleanVersion(rustcRes.version) : undefined,
        runtimeAvailable: rustcRes.valid || cargoRes.valid,
        packageManagerName: pmExecutable,
        packageManagerVersion: cargoRes.valid ? extractCleanVersion(cargoRes.version) : undefined,
        packageManagerAvailable: cargoRes.valid,
      };
    }

    case 'go': {
      const goRes = await probeExecutableVersion(pmExecutable, {
        cwd,
        versionArgs: ['version'],
        timeoutMs: 2500,
      });
      const ver = goRes.valid ? extractCleanVersion(goRes.version) : undefined;
      return {
        runtimeName: 'Go',
        runtimeVersion: ver,
        runtimeAvailable: goRes.valid,
        packageManagerName: 'go',
        packageManagerVersion: ver,
        packageManagerAvailable: goRes.valid,
      };
    }

    case 'python': {
      const pyBin =
        typeof runtimeOptions.options?.pythonExecutable === 'string'
          ? runtimeOptions.options.pythonExecutable
          : 'python3';
      let pyRes = await probeExecutableVersion(pyBin, {
        cwd,
        versionArgs: ['--version'],
        timeoutMs: 2500,
      });
      if (!pyRes.valid && pyBin === 'python3') {
        pyRes = await probeExecutableVersion('python', {
          cwd,
          versionArgs: ['--version'],
          timeoutMs: 2500,
        });
      }
      const pmRes = await probeExecutableVersion(pmExecutable, {
        cwd,
        versionArgs: ['--version'],
        timeoutMs: 2500,
      });
      return {
        runtimeName: 'Python',
        runtimeVersion: pyRes.valid ? extractCleanVersion(pyRes.version) : undefined,
        runtimeAvailable: pyRes.valid,
        packageManagerName: pmExecutable,
        packageManagerVersion: pmRes.valid ? extractCleanVersion(pmRes.version) : undefined,
        packageManagerAvailable: pmRes.valid,
      };
    }

    default: {
      const check = await adapter.validateRuntime({ cwd, runtimeOptions });
      return {
        runtimeName: adapter.name,
        runtimeVersion: check.valid ? extractCleanVersion(check.version) : undefined,
        runtimeAvailable: check.valid,
        packageManagerName: pmExecutable,
        packageManagerAvailable: check.valid,
      };
    }
  }
}

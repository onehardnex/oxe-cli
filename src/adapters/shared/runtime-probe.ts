import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { RuntimeValidationResult } from '../../core/adapter/index.js';

const DEFAULT_PROBE_TIMEOUT_MS = 4000;

/**
 * Returns top-level filenames inside `cwd`, reusing a pre-scanned list when provided.
 */
export function getDirectoryFileSet(
  cwd: string,
  preScanned?: readonly string[],
): Set<string> {
  if (preScanned) {
    return new Set(preScanned);
  }
  try {
    return new Set(fs.readdirSync(cwd));
  } catch {
    return new Set();
  }
}

/**
 * Safely reads a small UTF-8 project file (returns `undefined` if missing or unreadable).
 */
export function readTextFileSafe(cwd: string, relativeFile: string, maxBytes = 256 * 1024): string | undefined {
  const fullPath = path.join(cwd, relativeFile);
  try {
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size > maxBytes) {
      return undefined;
    }
    return fs.readFileSync(fullPath, 'utf8');
  } catch {
    return undefined;
  }
}

/**
 * Safely probes a native executable using `child_process.spawn` with `shell: false` (PRD Section 11).
 * Never throws; returns a structured `RuntimeValidationResult`.
 */
export function probeExecutableVersion(
  executable: string,
  options: {
    versionArgs?: readonly string[];
    cwd?: string;
    runtimeName?: string;
    timeoutMs?: number;
  } = {},
): Promise<RuntimeValidationResult> {
  const versionArgs = options.versionArgs ?? ['--version'];
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const runtimeLabel = options.runtimeName
    ? `${options.runtimeName} and ${executable}`
    : executable;

  if (executable.trim().length === 0 || executable.includes('\0')) {
    return Promise.resolve({
      valid: false,
      executable,
      message: 'Executable name is empty or contains invalid characters.',
    });
  }

  return new Promise<RuntimeValidationResult>((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';

    const finish = (result: RuntimeValidationResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const child = spawn(executable, [...versionArgs], {
      cwd: options.cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      finish({
        valid: false,
        executable,
        message: `Timed out while checking executable "${executable}" (${timeoutMs}ms).`,
        hint: `Verify "${executable} ${versionArgs.join(' ')}" responds normally in your terminal.`,
      });
    }, timeoutMs);
    timer.unref();

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < 4096) {
        stdout += chunk.toString('utf8');
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 4096) {
        stderr += chunk.toString('utf8');
      }
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') {
        finish({
          valid: false,
          executable,
          message: `Runtime executable not found: ${executable}`,
          hint: options.runtimeName
            ? `Please ensure ${runtimeLabel} are installed and available in your PATH.`
            : `Please ensure ${executable} is installed and available in your PATH.`,
        });
        return;
      }
      if (err.code === 'EACCES' || err.code === 'EPERM') {
        finish({
          valid: false,
          executable,
          message: `Permission denied when executing: ${executable}`,
          hint: `Verify execute permissions on "${executable}".`,
        });
        return;
      }
      finish({
        valid: false,
        executable,
        message: `Failed to validate executable "${executable}": ${err.message}`,
      });
    });

    child.on('close', (code) => {
      const combined = (stdout.trim() || stderr.trim()).split(/\r?\n/)[0]?.trim();
      if (code === 0) {
        finish({
          valid: true,
          executable,
          ...(combined ? { version: combined } : {}),
        });
      } else {
        finish({
          valid: false,
          executable,
          message: combined || `Executable "${executable}" exited with code ${code ?? 'unknown'}.`,
        });
      }
    });
  });
}

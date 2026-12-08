import fs from 'node:fs';
import path from 'node:path';
import { OxeError, OxeErrorCode } from '../core/errors/index.js';

/**
 * Checks whether a target path contains null bytes or other illegal path characters.
 */
export function assertNoNullBytes(inputPath: string, label = 'Path'): void {
  if (inputPath.includes('\0')) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `${label} contains invalid null byte characters.`,
    });
  }
}

/**
 * Checks whether `candidatePath` is contained inside `rootDir` (or equals `rootDir`).
 */
export function isPathInsideRoot(rootDir: string, candidatePath: string): boolean {
  const normalizedRoot = path.resolve(rootDir);
  const normalizedCandidate = path.resolve(candidatePath);
  const relative = path.relative(normalizedRoot, normalizedCandidate);

  if (relative === '') {
    return true;
  }

  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Resolves a path relative to `projectRoot` and rejects any path traversal
 * attempting to escape the project boundary (including symlink escape when targets exist).
 */
export function resolveSafeProjectPath(
  projectRoot: string,
  targetPath: string,
  label = 'Configured path',
): string {
  assertNoNullBytes(projectRoot, 'Project root');
  assertNoNullBytes(targetPath, label);

  if (targetPath.trim().length === 0) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `${label} must not be empty.`,
    });
  }

  const resolvedRoot = path.resolve(projectRoot);
  const resolvedTarget = path.resolve(resolvedRoot, targetPath);

  if (!isPathInsideRoot(resolvedRoot, resolvedTarget)) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `${label} escapes the project root directory: "${targetPath}"`,
      hint: `Keep paths inside "${resolvedRoot}" to prevent path traversal.`,
      details: { projectRoot: resolvedRoot, targetPath },
    });
  }

  // If both root and target exist on disk, verify symlink realpaths as well.
  if (fs.existsSync(resolvedRoot) && fs.existsSync(resolvedTarget)) {
    const realRoot = fs.realpathSync(resolvedRoot);
    const realTarget = fs.realpathSync(resolvedTarget);
    if (!isPathInsideRoot(realRoot, realTarget)) {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `${label} resolves outside the project root via symbolic link: "${targetPath}"`,
        hint: `Keep symlink targets inside "${realRoot}".`,
        details: { projectRoot: realRoot, targetPath },
      });
    }
  }

  return resolvedTarget;
}

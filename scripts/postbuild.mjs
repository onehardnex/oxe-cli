import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const rootDir = process.cwd();
const pkgPath = path.join(rootDir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

// 1. Verify CLI bin exists, has LF shebang, and is executable (0755)
const binEntries =
  typeof pkg.bin === 'string'
    ? [['default', pkg.bin]]
    : Object.entries(pkg.bin ?? {});

for (const [name, relPath] of binEntries) {
  const fullPath = path.resolve(rootDir, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`[postbuild] Missing bin "${name}" at ${relPath}`);
  }

  const raw = fs.readFileSync(fullPath, 'utf8');
  if (!raw.startsWith('#!/usr/bin/env node')) {
    throw new Error(`[postbuild] Bin "${name}" (${relPath}) is missing #!/usr/bin/env node shebang`);
  }

  // Normalize CRLF -> LF defensively so Windows builds work on Linux/macOS/Termux
  if (raw.includes('\r\n')) {
    fs.writeFileSync(fullPath, raw.replace(/\r\n/g, '\n'), 'utf8');
  }

  try {
    fs.chmodSync(fullPath, 0o755);
  } catch {
    // Non-POSIX filesystems (e.g. Windows NTFS) do not support POSIX chmod bits
  }
}

// 2. Verify main, types, and all declared subpath export targets exist
const declaredPaths = [];
if (pkg.main) declaredPaths.push(['main', pkg.main]);
if (pkg.types) declaredPaths.push(['types', pkg.types]);

for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
  if (typeof target === 'string') {
    declaredPaths.push([`exports["${subpath}"]`, target]);
  } else if (target && typeof target === 'object') {
    for (const [cond, file] of Object.entries(target)) {
      if (typeof file === 'string') {
        declaredPaths.push([`exports["${subpath}"].${cond}`, file]);
      }
    }
  }
}

for (const [label, relPath] of declaredPaths) {
  const fullPath = path.resolve(rootDir, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`[postbuild] Missing declared ${label} file: ${relPath}`);
  }
}

// 3. Verify OXE_VERSION matches package.json version (prevents release drift)
const versionModulePath = path.resolve(rootDir, 'dist/core/version.js');
const versionMod = await import(pathToFileURL(versionModulePath).href);
if (versionMod.OXE_VERSION !== pkg.version) {
  throw new Error(
    `[postbuild] Version mismatch: src/core/version.ts OXE_VERSION="${versionMod.OXE_VERSION}" !== package.json version="${pkg.version}"`,
  );
}

console.log(
  `[postbuild] Verified ${pkg.name}@${pkg.version} (${binEntries.length} bin, ${declaredPaths.length} export targets, chmod 755, LF shebang)`,
);

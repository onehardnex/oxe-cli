import type { RuntimeAdapter } from '../core/adapter/index.js';
import type { AdapterRegistry } from '../core/registry/index.js';
import { ComposerAdapter } from './composer/index.js';
import { GoAdapter } from './go/index.js';
import { NodeAdapter } from './node/index.js';
import { PythonAdapter } from './python/index.js';
import { RustAdapter } from './rust/index.js';

export { NodeAdapter, NODE_PACKAGE_MANAGERS, type NodePackageManager } from './node/index.js';
export { ComposerAdapter } from './composer/index.js';
export { RustAdapter } from './rust/index.js';
export { GoAdapter } from './go/index.js';
export {
  PythonAdapter,
  PYTHON_PACKAGE_MANAGERS,
  type PythonPackageManager,
} from './python/index.js';
export {
  getDirectoryFileSet,
  probeExecutableVersion,
  readTextFileSafe,
} from './shared/runtime-probe.js';

/**
 * Creates fresh instances of all built-in OXE Phase 2 runtime adapters.
 */
export function createBuiltInAdapters(): RuntimeAdapter[] {
  return [
    new NodeAdapter(),
    new ComposerAdapter(),
    new RustAdapter(),
    new GoAdapter(),
    new PythonAdapter(),
  ];
}

/**
 * Registers all built-in runtime adapters (Node.js, PHP/Composer, Rust, Go, Python)
 * into the provided `AdapterRegistry` without touching Core Engine, Executor, or TUI.
 */
export function registerBuiltInAdapters(
  registry: AdapterRegistry,
  options?: { override?: boolean },
): void {
  for (const adapter of createBuiltInAdapters()) {
    registry.register(adapter, options);
  }
}

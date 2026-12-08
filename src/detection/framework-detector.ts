import fs from 'node:fs';
import path from 'node:path';
import { readTextFileSafe } from '../adapters/shared/runtime-probe.js';

export interface DetectedFrameworkItem {
  name: string;
  version?: string;
  runtimeId: 'node' | 'composer' | 'rust' | 'go' | 'python';
  category:
    | 'fullstack'
    | 'frontend'
    | 'backend'
    | 'web'
    | 'desktop'
    | 'mobile'
    | 'cli'
    | 'cli-tui'
    | 'cms'
    | 'game'
    | 'ml';
  indicatorFile: string;
}

export interface FrameworkDetectionResult {
  detected: boolean;
  name?: string;
  version?: string;
  category?: DetectedFrameworkItem['category'];
  runtimeId?: DetectedFrameworkItem['runtimeId'];
  indicatorFile?: string;
  allDetected: DetectedFrameworkItem[];
}

function cleanDependencyVersion(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const match = /\d+(?:\.\d+){0,2}/.exec(raw.trim());
  return match ? `v${match[0]}` : undefined;
}

function detectNodeFrameworks(cwd: string): DetectedFrameworkItem[] {
  const raw = readTextFileSafe(cwd, 'package.json');
  if (!raw) {
    return [];
  }

  let pkg: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  try {
    pkg = JSON.parse(raw) as typeof pkg;
  } catch {
    return [];
  }

  const deps: Record<string, string> = {
    ...(pkg.peerDependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
    ...(pkg.dependencies ?? {}),
  };

  const has = (name: string): boolean => Object.prototype.hasOwnProperty.call(deps, name);
  const ver = (name: string): string | undefined => cleanDependencyVersion(deps[name]);

  const found: DetectedFrameworkItem[] = [];
  const rules: Array<{
    check: () => boolean;
    name: string;
    verKey: string;
    category: DetectedFrameworkItem['category'];
  }> = [
    { check: () => has('next'), name: 'Next.js', verKey: 'next', category: 'fullstack' },
    { check: () => has('nuxt'), name: 'Nuxt', verKey: 'nuxt', category: 'fullstack' },
    { check: () => has('@sveltejs/kit'), name: 'SvelteKit', verKey: '@sveltejs/kit', category: 'fullstack' },
    { check: () => has('@remix-run/react'), name: 'Remix', verKey: '@remix-run/react', category: 'fullstack' },
    { check: () => has('astro'), name: 'Astro', verKey: 'astro', category: 'web' },
    { check: () => has('@nestjs/core'), name: 'NestJS', verKey: '@nestjs/core', category: 'backend' },
    { check: () => has('@angular/core'), name: 'Angular', verKey: '@angular/core', category: 'frontend' },
    { check: () => has('gatsby'), name: 'Gatsby', verKey: 'gatsby', category: 'web' },
    { check: () => has('electron'), name: 'Electron', verKey: 'electron', category: 'desktop' },
    { check: () => has('expo'), name: 'Expo', verKey: 'expo', category: 'mobile' },
    { check: () => has('react-native'), name: 'React Native', verKey: 'react-native', category: 'mobile' },
    { check: () => has('ink') && has('react'), name: 'React + Ink', verKey: 'ink', category: 'cli-tui' },
    { check: () => has('ink'), name: 'Ink TUI', verKey: 'ink', category: 'cli-tui' },
    { check: () => has('vite') && has('react'), name: 'React + Vite', verKey: 'vite', category: 'frontend' },
    { check: () => has('vite') && has('vue'), name: 'Vue + Vite', verKey: 'vite', category: 'frontend' },
    { check: () => has('vite') && has('svelte'), name: 'Svelte + Vite', verKey: 'vite', category: 'frontend' },
    { check: () => has('vite'), name: 'Vite', verKey: 'vite', category: 'web' },
    { check: () => has('hono'), name: 'Hono', verKey: 'hono', category: 'backend' },
    { check: () => has('fastify'), name: 'Fastify', verKey: 'fastify', category: 'backend' },
    { check: () => has('express'), name: 'Express', verKey: 'express', category: 'backend' },
    { check: () => has('koa'), name: 'Koa', verKey: 'koa', category: 'backend' },
    { check: () => has('react'), name: 'React', verKey: 'react', category: 'frontend' },
    { check: () => has('vue'), name: 'Vue.js', verKey: 'vue', category: 'frontend' },
    { check: () => has('svelte'), name: 'Svelte', verKey: 'svelte', category: 'frontend' },
    { check: () => has('commander'), name: 'Node CLI (Commander)', verKey: 'commander', category: 'cli' },
    { check: () => has('yargs'), name: 'Node CLI (yargs)', verKey: 'yargs', category: 'cli' },
  ];

  for (const rule of rules) {
    if (rule.check()) {
      found.push({
        name: rule.name,
        version: ver(rule.verKey),
        runtimeId: 'node',
        category: rule.category,
        indicatorFile: 'package.json',
      });
      // Pick the highest-priority framework per manifest plus allow other ecosystems
      break;
    }
  }

  return found;
}

function detectPhpFrameworks(cwd: string): DetectedFrameworkItem[] {
  const hasArtisan = fs.existsSync(path.join(cwd, 'artisan'));
  const raw = readTextFileSafe(cwd, 'composer.json');
  const found: DetectedFrameworkItem[] = [];

  if (raw) {
    try {
      const composer = JSON.parse(raw) as {
        require?: Record<string, string>;
        'require-dev'?: Record<string, string>;
      };
      const req: Record<string, string> = {
        ...(composer['require-dev'] ?? {}),
        ...(composer.require ?? {}),
      };
      const has = (k: string): boolean => Object.prototype.hasOwnProperty.call(req, k);
      const ver = (k: string): string | undefined => cleanDependencyVersion(req[k]);

      if (has('laravel/framework')) {
        found.push({
          name: 'Laravel',
          version: ver('laravel/framework'),
          runtimeId: 'composer',
          category: 'fullstack',
          indicatorFile: hasArtisan ? 'composer.json + artisan' : 'composer.json',
        });
      } else if (has('laravel/lumen-framework')) {
        found.push({
          name: 'Lumen',
          version: ver('laravel/lumen-framework'),
          runtimeId: 'composer',
          category: 'backend',
          indicatorFile: 'composer.json',
        });
      } else if (has('symfony/framework-bundle')) {
        found.push({
          name: 'Symfony',
          version: ver('symfony/framework-bundle'),
          runtimeId: 'composer',
          category: 'fullstack',
          indicatorFile: 'composer.json',
        });
      } else if (has('codeigniter4/framework')) {
        found.push({
          name: 'CodeIgniter 4',
          version: ver('codeigniter4/framework'),
          runtimeId: 'composer',
          category: 'fullstack',
          indicatorFile: 'composer.json',
        });
      } else if (has('slim/slim')) {
        found.push({
          name: 'Slim',
          version: ver('slim/slim'),
          runtimeId: 'composer',
          category: 'backend',
          indicatorFile: 'composer.json',
        });
      } else if (has('cakephp/cakephp')) {
        found.push({
          name: 'CakePHP',
          version: ver('cakephp/cakephp'),
          runtimeId: 'composer',
          category: 'fullstack',
          indicatorFile: 'composer.json',
        });
      }
    } catch {
      // Ignore invalid composer.json during heuristic scan
    }
  }

  if (found.length === 0 && hasArtisan) {
    found.push({
      name: 'Laravel',
      runtimeId: 'composer',
      category: 'fullstack',
      indicatorFile: 'artisan',
    });
  } else if (found.length === 0 && fs.existsSync(path.join(cwd, 'wp-config.php'))) {
    found.push({
      name: 'WordPress',
      runtimeId: 'composer',
      category: 'cms',
      indicatorFile: 'wp-config.php',
    });
  }

  return found;
}

function extractTomlCrateVersion(toml: string, crateName: string): string | undefined {
  const escaped = crateName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const direct = new RegExp(`^\\s*${escaped}\\s*=\\s*"([^"]+)"`, 'm').exec(toml);
  if (direct?.[1]) {
    return cleanDependencyVersion(direct[1]);
  }
  const inlineTable = new RegExp(
    `^\\s*${escaped}\\s*=\\s*\\{[^}]*version\\s*=\\s*"([^"]+)"`,
    'm',
  ).exec(toml);
  if (inlineTable?.[1]) {
    return cleanDependencyVersion(inlineTable[1]);
  }
  return undefined;
}

function detectRustFrameworks(cwd: string): DetectedFrameworkItem[] {
  const raw = readTextFileSafe(cwd, 'Cargo.toml');
  if (!raw) {
    return [];
  }

  const rules: Array<{ crate: string; name: string; category: DetectedFrameworkItem['category'] }> = [
    { crate: 'tauri', name: 'Tauri', category: 'desktop' },
    { crate: 'actix-web', name: 'Actix Web', category: 'backend' },
    { crate: 'axum', name: 'Axum', category: 'backend' },
    { crate: 'rocket', name: 'Rocket', category: 'backend' },
    { crate: 'leptos', name: 'Leptos', category: 'fullstack' },
    { crate: 'yew', name: 'Yew', category: 'frontend' },
    { crate: 'bevy', name: 'Bevy', category: 'game' },
    { crate: 'ratatui', name: 'Ratatui', category: 'cli-tui' },
    { crate: 'clap', name: 'Rust CLI (clap)', category: 'cli' },
  ];

  for (const rule of rules) {
    const escaped = rule.crate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`^\\s*${escaped}\\s*=`, 'm').test(raw)) {
      return [
        {
          name: rule.name,
          version: extractTomlCrateVersion(raw, rule.crate),
          runtimeId: 'rust',
          category: rule.category,
          indicatorFile: 'Cargo.toml',
        },
      ];
    }
  }

  return [];
}

function detectGoFrameworks(cwd: string): DetectedFrameworkItem[] {
  const raw = readTextFileSafe(cwd, 'go.mod');
  if (!raw) {
    return [];
  }

  const rules: Array<{ mod: string; name: string; category: DetectedFrameworkItem['category'] }> = [
    { mod: 'github.com/gin-gonic/gin', name: 'Gin', category: 'backend' },
    { mod: 'github.com/gofiber/fiber', name: 'Fiber', category: 'backend' },
    { mod: 'github.com/labstack/echo', name: 'Echo', category: 'backend' },
    { mod: 'github.com/go-chi/chi', name: 'Chi', category: 'backend' },
    { mod: 'github.com/charmbracelet/bubbletea', name: 'Bubble Tea', category: 'cli-tui' },
    { mod: 'github.com/spf13/cobra', name: 'Go CLI (Cobra)', category: 'cli' },
  ];

  for (const rule of rules) {
    const escaped = rule.mod.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`${escaped}(?:/v\\d+)?\\s+(v[\\d.]+)`).exec(raw);
    if (match) {
      return [
        {
          name: rule.name,
          version: cleanDependencyVersion(match[1]),
          runtimeId: 'go',
          category: rule.category,
          indicatorFile: 'go.mod',
        },
      ];
    }
  }

  return [];
}

function detectPythonFrameworks(cwd: string): DetectedFrameworkItem[] {
  const pyproject = readTextFileSafe(cwd, 'pyproject.toml');
  const requirements = readTextFileSafe(cwd, 'requirements.txt');
  const hasManagePy = fs.existsSync(path.join(cwd, 'manage.py'));
  const combined = `${pyproject ?? ''}\n${requirements ?? ''}`;
  const indicator = pyproject ? 'pyproject.toml' : requirements ? 'requirements.txt' : 'manage.py';

  if (combined.trim().length > 0) {
    const rules: Array<{ pkg: string; name: string; category: DetectedFrameworkItem['category'] }> = [
      { pkg: 'django', name: 'Django', category: 'fullstack' },
      { pkg: 'fastapi', name: 'FastAPI', category: 'backend' },
      { pkg: 'flask', name: 'Flask', category: 'backend' },
      { pkg: 'streamlit', name: 'Streamlit', category: 'web' },
      { pkg: 'textual', name: 'Textual', category: 'cli-tui' },
      { pkg: 'typer', name: 'Typer CLI', category: 'cli' },
      { pkg: 'starlette', name: 'Starlette', category: 'backend' },
      { pkg: 'torch', name: 'PyTorch', category: 'ml' },
    ];

    for (const rule of rules) {
      const pattern = new RegExp(
        `(?:^|["'\\s,])${rule.pkg}(?:\\[[^\\]]+\\])?(?:\\s*(?:==|>=|~=|^=|\\^|=)\\s*["']?([\\d.]+))?`,
        'im',
      );
      const match = pattern.exec(combined);
      if (match) {
        return [
          {
            name: rule.name,
            version: cleanDependencyVersion(match[1]),
            runtimeId: 'python',
            category: rule.category,
            indicatorFile: indicator,
          },
        ];
      }
    }
  }

  if (hasManagePy) {
    return [
      {
        name: 'Django',
        runtimeId: 'python',
        category: 'fullstack',
        indicatorFile: 'manage.py',
      },
    ];
  }

  return [];
}

/**
 * Inspects project manifest files in `cwd` to identify the active application framework
 * (Next.js, Laravel, FastAPI, Gin, Axum, React + Ink, etc.).
 *
 * When `preferredRuntimeId` is supplied (e.g. from `oxe.config.json`), a framework belonging
 * to that runtime is prioritized over secondary frameworks (e.g. Laravel + Vite repos).
 */
export function detectProjectFramework(
  cwd: string,
  preferredRuntimeId?: string,
): FrameworkDetectionResult {
  const allDetected: DetectedFrameworkItem[] = [
    ...detectPhpFrameworks(cwd),
    ...detectNodeFrameworks(cwd),
    ...detectRustFrameworks(cwd),
    ...detectGoFrameworks(cwd),
    ...detectPythonFrameworks(cwd),
  ];

  if (allDetected.length === 0) {
    return {
      detected: false,
      allDetected: [],
    };
  }

  const normalizedPref = preferredRuntimeId?.trim().toLowerCase();
  const primary =
    (normalizedPref
      ? allDetected.find((item) => item.runtimeId === normalizedPref)
      : undefined) ?? allDetected[0]!;

  return {
    detected: true,
    name: primary.name,
    version: primary.version,
    category: primary.category,
    runtimeId: primary.runtimeId,
    indicatorFile: primary.indicatorFile,
    allDetected,
  };
}

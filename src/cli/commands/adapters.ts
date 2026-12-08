import type { AdapterRegistry } from '../../core/registry/index.js';
import type { TranslationEngine } from '../../core/translator/index.js';
import type { OxeConfig } from '../../core/types/index.js';
import { ProjectRuntimeDetector } from '../../detection/index.js';
import type { ProjectConfigManager } from '../../config/index.js';

export interface WritableOutput {
  write(chunk: string): unknown;
}

export interface PromptChoice<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

export interface PromptDriver {
  select<T extends string>(
    message: string,
    choices: readonly PromptChoice<T>[],
    defaultValue?: T,
  ): Promise<T>;
  confirm(message: string, defaultValue?: boolean): Promise<boolean>;
}

export interface InternalCommandContext {
  cwd: string;
  args: readonly string[];
  runtimeOverride?: string;
  explicitConfigPath?: string;
  config?: OxeConfig;
  configPath?: string;
  registry: AdapterRegistry;
  translator: TranslationEngine;
  configManager: ProjectConfigManager;
  detector: ProjectRuntimeDetector;
  stdout: WritableOutput;
  stderr: WritableOutput;
  quiet: boolean;
  verbose: boolean;
  yes: boolean;
  isTTY: boolean;
  prompt?: PromptDriver;
}

export function hasFlag(args: readonly string[], longFlag: string, shortFlag?: string): boolean {
  return args.some((token) => token === longFlag || (shortFlag !== undefined && token === shortFlag));
}

export function getOptionValue(
  args: readonly string[],
  names: readonly string[],
): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    for (const name of names) {
      if (token === name) {
        return args[i + 1];
      }
      if (token.startsWith(`${name}=`)) {
        return token.slice(name.length + 1);
      }
    }
  }
  return undefined;
}

export function getFirstPositional(args: readonly string[], valueFlags: readonly string[] = []): string | undefined {
  const flagSet = new Set(valueFlags);
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (flagSet.has(token)) {
      i += 1;
      continue;
    }
    if (token.startsWith('-')) {
      continue;
    }
    return token;
  }
  return undefined;
}

export async function runAdaptersCommand(ctx: InternalCommandContext): Promise<number> {
  const asJson = hasFlag(ctx.args, '--json');
  const showDetect = hasFlag(ctx.args, '--detect');
  const filterId = getFirstPositional(ctx.args);

  if (filterId) {
    const adapter = ctx.registry.resolve(filterId);
    const mappings = adapter.getBuiltInMappings();
    const detection = showDetect ? await adapter.detect({ cwd: ctx.cwd }) : undefined;

    if (asJson) {
      ctx.stdout.write(
        `${JSON.stringify(
          {
            metadata: ctx.registry.getMetadata(adapter.id),
            builtInCommands: Object.entries(mappings).map(([command, mapping]) => ({
              command,
              ...mapping,
            })),
            ...(detection ? { detection } : {}),
          },
          null,
          2,
        )}\n`,
      );
      return 0;
    }

    const meta = adapter.metadata;
    const lines: string[] = [
      `Adapter: ${meta.name} (${meta.id}) v${meta.version}`,
      '',
      ...(meta.description ? [`Description: ${meta.description}`] : []),
      ...(meta.aliases && meta.aliases.length > 0 ? [`Aliases    : ${meta.aliases.join(', ')}`] : []),
      `Executable : ${meta.defaultExecutable}`,
      `Tools      : ${meta.supportedTools.join(', ')}`,
      `Detects    : ${meta.indicatorFiles.join(', ')}`,
    ];

    if (detection) {
      lines.push(
        `In CWD     : ${detection.detected ? `detected (${Math.round(detection.confidence * 100)}% via ${detection.matchedFiles.join(', ')})` : 'not detected'}`,
      );
    }

    lines.push('', 'Built-in Commands:');
    const sorted = Object.entries(mappings).sort(([a], [b]) => a.localeCompare(b));
    for (const [cmd, mapping] of sorted) {
      const exec = mapping.executable ?? meta.defaultExecutable;
      const preview = [exec, mapping.command, ...(mapping.args ?? [])].filter(Boolean).join(' ');
      const desc = mapping.description ? ` — ${mapping.description}` : '';
      lines.push(`  oxe ${cmd.padEnd(13, ' ')} → ${preview}${desc}`);
    }
    lines.push('');

    ctx.stdout.write(lines.join('\n'));
    return 0;
  }

  const metadataList = ctx.registry.listMetadata();
  const detections = showDetect ? await ctx.detector.detect(ctx.cwd) : [];
  const detectionMap = new Map(detections.map((d) => [d.adapterId, d.result]));

  if (asJson) {
    const output = showDetect
      ? metadataList.map((meta) => ({
          ...meta,
          detection: detectionMap.get(meta.id) ?? { detected: false, confidence: 0, matchedFiles: [] },
        }))
      : metadataList;
    ctx.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return 0;
  }

  if (metadataList.length === 0) {
    ctx.stdout.write(
      [
        'Registered Runtime Adapters (0)',
        '',
        'No runtime adapters are currently registered.',
        'Custom adapters can be registered programmatically via AdapterRegistry.register().',
        '',
      ].join('\n'),
    );
    return 0;
  }

  const lines: string[] = [`Registered Runtime Adapters (${metadataList.length})`, ''];
  for (const meta of metadataList) {
    const aliases =
      meta.aliases && meta.aliases.length > 0 ? ` (aliases: ${meta.aliases.join(', ')})` : '';
    const tools =
      meta.supportedTools.length > 0 ? meta.supportedTools.join(', ') : meta.defaultExecutable;
    const tag = meta.isCustom ? ' [custom]' : '';
    const det = detectionMap.get(meta.id);
    const detectedBadge = det?.detected ? ` [detected ${Math.round(det.confidence * 100)}%]` : '';

    lines.push(`  ${meta.id}${aliases}${tag}${detectedBadge}`);
    lines.push(`    Name      : ${meta.name} v${meta.version}`);
    lines.push(`    Executable: ${meta.defaultExecutable}`);
    lines.push(`    Tools     : ${tools}`);
    if (meta.indicatorFiles.length > 0) {
      lines.push(`    Detects   : ${meta.indicatorFiles.join(', ')}`);
    }
    if (meta.description) {
      lines.push(`    Summary   : ${meta.description}`);
    }
    lines.push('');
  }

  lines.push('Tip: Run "oxe adapters <id>" to view built-in command mappings for an adapter.');
  lines.push('');

  ctx.stdout.write(lines.join('\n'));
  return 0;
}

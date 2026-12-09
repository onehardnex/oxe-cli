import { redactConfigForDisplay } from '../../config/index.js';
import { detectCommandConflicts, formatCommandConflicts } from '../../core/command-system.js';
import { OxeError, OxeErrorCode } from '../../core/errors/index.js';
import { OXE_CONFIG_FILENAME } from '../../core/version.js';
import { BUILT_IN_GIT_COMMAND_DEFS } from '../../git/index.js';
import { hasFlag, type InternalCommandContext } from './adapters.js';

export function runConfigCommand(ctx: InternalCommandContext): number {
  const asJson = hasFlag(ctx.args, '--json');
  const validateFlag = hasFlag(ctx.args, '--validate');

  if (!ctx.config || !ctx.configPath) {
    if (validateFlag) {
      throw new OxeError({
        code: OxeErrorCode.CONFIGURATION_INVALID,
        message: `No ${OXE_CONFIG_FILENAME} found in ${ctx.cwd}.`,
        hint: 'Run "oxe init" to create a validated project configuration.',
      });
    }

    if (asJson) {
      ctx.stdout.write(
        `${JSON.stringify({ found: false, cwd: ctx.cwd, expectedFile: OXE_CONFIG_FILENAME }, null, 2)}\n`,
      );
      return 0;
    }

    ctx.stdout.write(
      [
        'Project Configuration',
        '',
        `Status: No ${OXE_CONFIG_FILENAME} found in ${ctx.cwd}.`,
        'Tip   : Run "oxe init" to detect your runtime and generate oxe.config.json.',
        '',
      ].join('\n'),
    );
    return 0;
  }

  const safeConfig = redactConfigForDisplay(ctx.config);
  const report = ctx.configManager.validateWithRegistry(ctx.config, ctx.registry);
  const activeAdapter = ctx.registry.get(ctx.config.runtime.adapter);
  const builtinNames = activeAdapter
    ? Object.keys(activeAdapter.getBuiltInMappings({
        packageManager: ctx.config.runtime.packageManager,
        executable: ctx.config.runtime.executable,
        ...(ctx.config.runtime.options ? { options: ctx.config.runtime.options } : {}),
      }))
    : [];
  const commandConflicts = detectCommandConflicts({
    projectCommands: Object.keys(ctx.config.commands),
    builtinCommands: builtinNames,
    gitCommands: BUILT_IN_GIT_COMMAND_DEFS.flatMap((d) => [d.name, ...(d.aliases ?? [])]),
  });

  if (asJson) {
    ctx.stdout.write(
      `${JSON.stringify(
        {
          found: true,
          path: ctx.configPath,
          valid: report.valid,
          errors: report.errors,
          warnings: report.warnings,
          commandConflicts,
          config: safeConfig,
        },
        null,
        2,
      )}\n`,
    );
    return validateFlag && !report.valid ? 78 : 0;
  }

  const commandNames = Object.keys(ctx.config.commands);
  const lines = [
    'Project Configuration',
    '',
    `File               : ${ctx.configPath}`,
    `Schema Version     : ${ctx.config.version}`,
    `Validation         : ${report.valid ? 'valid' : `invalid (${report.errors.length} error(s))`}`,
    `Runtime Adapter    : ${ctx.config.runtime.adapter}${
      report.canonicalAdapterId && report.canonicalAdapterId !== ctx.config.runtime.adapter
        ? ` (alias of ${report.canonicalAdapterId})`
        : ''
    }`,
    ...(ctx.config.runtime.packageManager
      ? [`Package Manager    : ${ctx.config.runtime.packageManager}`]
      : []),
    ...(ctx.config.runtime.executable
      ? [`Executable Override: ${ctx.config.runtime.executable}`]
      : []),
    `Confirm Execution  : ${ctx.config.confirmBeforeExecute ? 'yes' : 'no'}`,
    `Custom Commands    : ${commandNames.length > 0 ? commandNames.join(', ') : '(none)'}`,
  ];

  if (report.warnings.length > 0) {
    lines.push('', 'Warnings:');
    for (const warning of report.warnings) {
      lines.push(`  - ${warning}`);
    }
  }

  if (report.errors.length > 0) {
    lines.push('', 'Errors:');
    for (const err of report.errors) {
      lines.push(`  - ${err}`);
    }
  }

  lines.push('');

  if (ctx.verbose) {
    lines.push('Resolved JSON (env values redacted):');
    lines.push(JSON.stringify(safeConfig, null, 2));
    lines.push('');
  }

  ctx.stdout.write(lines.join('\n'));
  return validateFlag && !report.valid ? 78 : 0;
}

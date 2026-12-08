import { OxeError, OxeErrorCode } from '../errors/index.js';
import { tokenizeCommandLine } from './tokenizer.js';
import {
  INTERNAL_COMMANDS,
  type GlobalCliOptions,
  type InternalCommandName,
  type ParsedCommand,
  type ParsedFlag,
  type ParseLineOptions,
} from './types.js';

const INTERNAL_COMMAND_SET = new Set<string>(INTERNAL_COMMANDS);

const VALUE_OPTIONS = new Set(['--cwd', '--runtime', '-r', '--config', '-c']);

function createDefaultGlobalOptions(): GlobalCliOptions {
  return {
    help: false,
    version: false,
    dryRun: false,
    verbose: false,
    quiet: false,
    yes: false,
  };
}

function assertValidToken(token: string, label: string): void {
  if (token.includes('\0')) {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: `${label} contains invalid null byte characters.`,
    });
  }
}

function assignValueOption(
  options: GlobalCliOptions,
  flag: string,
  value: string,
): void {
  assertValidToken(value, `Option "${flag}"`);
  if (value.trim().length === 0) {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: `Global option "${flag}" requires a non-empty value.`,
      hint: `Example: oxe ${flag} <value> <command>`,
    });
  }

  switch (flag) {
    case '--cwd':
      options.cwd = value;
      break;
    case '--runtime':
    case '-r':
      options.runtime = value;
      break;
    case '--config':
    case '-c':
      options.config = value;
      break;
  }
}

/**
 * Produces a non-destructive metadata view of flags and positionals in `args`.
 * Does NOT alter or reorder `args`. Stops interpreting flags after literal `--`.
 */
export function extractFlagsAndPositionals(args: readonly string[]): {
  flags: ParsedFlag[];
  positionals: string[];
} {
  const flags: ParsedFlag[] = [];
  const positionals: string[] = [];
  let afterDoubleDash = false;

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;

    if (afterDoubleDash) {
      positionals.push(token);
      continue;
    }

    if (token === '--') {
      afterDoubleDash = true;
      continue;
    }

    if (token.startsWith('--') && token.length > 2) {
      const body = token.slice(2);
      const eqIndex = body.indexOf('=');
      if (eqIndex !== -1) {
        flags.push({
          raw: token,
          name: body.slice(0, eqIndex),
          isLong: true,
          value: body.slice(eqIndex + 1),
          index: i,
        });
      } else {
        flags.push({
          raw: token,
          name: body,
          isLong: true,
          index: i,
        });
      }
      continue;
    }

    if (token.startsWith('-') && token.length > 1 && token !== '-') {
      const body = token.slice(1);
      const eqIndex = body.indexOf('=');
      if (eqIndex !== -1) {
        flags.push({
          raw: token,
          name: body.slice(0, eqIndex),
          isLong: false,
          value: body.slice(eqIndex + 1),
          index: i,
        });
      } else {
        flags.push({
          raw: token,
          name: body,
          isLong: false,
          index: i,
        });
      }
      continue;
    }

    positionals.push(token);
  }

  return { flags, positionals };
}

/**
 * Parses CLI argument arrays and interactive command lines into structured `ParsedCommand` objects.
 *
 * Design guarantees:
 * - Global OXE options are only parsed BEFORE the command token.
 * - Every token after the command token is preserved verbatim and in exact order for native runtimes.
 * - Distinguishes internal OXE commands, direct native passthrough (`oxe native`), and runtime commands.
 * - Supports explicit `--` separator to run runtime commands whose name matches an internal command.
 */
export class CommandParser {
  public isInternalCommand(name: string): name is InternalCommandName {
    return INTERNAL_COMMAND_SET.has(name);
  }

  public parseLine(line: string, options: ParseLineOptions = {}): ParsedCommand {
    const tokens = tokenizeCommandLine(line);
    if (options.stripLeadingOxe && tokens[0] === 'oxe') {
      return this.parse(tokens.slice(1));
    }
    return this.parse(tokens);
  }

  public parse(argv: readonly string[]): ParsedCommand {
    const rawArgs = [...argv];
    for (const token of rawArgs) {
      assertValidToken(token, 'Argument');
    }

    const globalOptions = createDefaultGlobalOptions();
    let index = 0;
    let escaped = false;

    while (index < rawArgs.length) {
      const token = rawArgs[index]!;

      if (token === '--') {
        escaped = true;
        index += 1;
        break;
      }

      if (!token.startsWith('-') || token === '-') {
        break;
      }

      // Check inline --option=value or -r=value forms
      const eqIndex = token.indexOf('=');
      if (eqIndex !== -1) {
        const flagName = token.slice(0, eqIndex);
        const flagValue = token.slice(eqIndex + 1);
        if (VALUE_OPTIONS.has(flagName)) {
          assignValueOption(globalOptions, flagName, flagValue);
          index += 1;
          continue;
        }
        throw new OxeError({
          code: OxeErrorCode.INVALID_ARGUMENTS,
          message: `Unknown global option: "${flagName}"`,
          hint: 'Run "oxe --help" to see valid global options.\nPlace runtime-specific flags after the command name (e.g. "oxe server --port=3000").',
          details: { option: flagName },
        });
      }

      if (VALUE_OPTIONS.has(token)) {
        const nextValue = rawArgs[index + 1];
        if (nextValue === undefined) {
          throw new OxeError({
            code: OxeErrorCode.INVALID_ARGUMENTS,
            message: `Global option "${token}" is missing its value.`,
            hint: `Example: oxe ${token} <value> <command>`,
            details: { option: token },
          });
        }
        assignValueOption(globalOptions, token, nextValue);
        index += 2;
        continue;
      }

      switch (token) {
        case '-h':
        case '--help':
          globalOptions.help = true;
          index += 1;
          break;
        case '-v':
        case '--version':
          globalOptions.version = true;
          index += 1;
          break;
        case '--dry-run':
          globalOptions.dryRun = true;
          index += 1;
          break;
        case '--verbose':
          globalOptions.verbose = true;
          index += 1;
          break;
        case '-q':
        case '--quiet':
          globalOptions.quiet = true;
          index += 1;
          break;
        case '-y':
        case '--yes':
          globalOptions.yes = true;
          index += 1;
          break;
        default:
          throw new OxeError({
            code: OxeErrorCode.INVALID_ARGUMENTS,
            message: `Unknown global option: "${token}"`,
            hint: 'Run "oxe --help" to see valid global options.\nPlace runtime-specific flags after the command name (e.g. "oxe build --release").',
            details: { option: token },
          });
      }
    }

    if (globalOptions.verbose && globalOptions.quiet) {
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: 'Options "--verbose" and "--quiet" cannot be used together.',
      });
    }

    const commandToken = rawArgs[index];

    // Top-level --help / --version take precedence when specified before any command
    if (globalOptions.help) {
      const targetArgs = commandToken ? [commandToken] : [];
      return {
        mode: 'cli',
        type: 'internal',
        command: 'help',
        args: targetArgs,
        flags: [],
        positionals: targetArgs,
        hasFlags: false,
        globalOptions,
        rawArgs,
      };
    }

    if (globalOptions.version && !commandToken) {
      return {
        mode: 'cli',
        type: 'internal',
        command: 'version',
        args: [],
        flags: [],
        positionals: [],
        hasFlags: false,
        globalOptions,
        rawArgs,
      };
    }

    if (commandToken === undefined) {
      if (escaped) {
        throw new OxeError({
          code: OxeErrorCode.INVALID_ARGUMENTS,
          message: 'Expected a command after "--".',
          hint: 'Example: oxe -- build --release',
        });
      }

      return {
        mode: 'tui',
        type: 'internal',
        command: 'tui',
        args: [],
        flags: [],
        positionals: [],
        hasFlags: false,
        globalOptions,
        rawArgs,
      };
    }

    if (commandToken.trim().length === 0) {
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: 'Command name must not be empty.',
        hint: 'Run "oxe --help" to view available commands.',
      });
    }

    const commandArgs = rawArgs.slice(index + 1);

    // Direct native execution: `oxe native <executable> [args...]`
    if (!escaped && commandToken === 'native') {
      if (commandArgs.length === 0) {
        throw new OxeError({
          code: OxeErrorCode.INVALID_ARGUMENTS,
          message: 'Missing native executable after "oxe native".',
          hint: 'Usage: oxe native <executable> [args...]\nExample: oxe native npm install express',
        });
      }

      const firstArg = commandArgs[0]!;
      if (firstArg === '--help' || firstArg === '-h') {
        return {
          mode: 'cli',
          type: 'internal',
          command: 'help',
          args: ['native'],
          flags: [],
          positionals: ['native'],
          hasFlags: false,
          globalOptions,
          rawArgs,
        };
      }

      let executable: string;
      let nativeArgs: string[];

      if (firstArg === '--') {
        if (commandArgs.length < 2) {
          throw new OxeError({
            code: OxeErrorCode.INVALID_ARGUMENTS,
            message: 'Missing native executable after "oxe native --".',
            hint: 'Usage: oxe native -- <executable> [args...]',
          });
        }
        executable = commandArgs[1]!;
        nativeArgs = commandArgs.slice(2);
      } else {
        executable = firstArg;
        nativeArgs = commandArgs.slice(1);
      }

      if (executable.trim().length === 0) {
        throw new OxeError({
          code: OxeErrorCode.INVALID_ARGUMENTS,
          message: 'Native executable name must not be empty.',
        });
      }

      const extracted = extractFlagsAndPositionals(nativeArgs);
      return {
        mode: 'cli',
        type: 'native',
        command: 'native',
        executable,
        args: nativeArgs,
        flags: extracted.flags,
        positionals: extracted.positionals,
        hasFlags: extracted.flags.length > 0,
        globalOptions,
        rawArgs,
      };
    }

    // Internal OXE command (unless escaped with `--`)
    if (!escaped && this.isInternalCommand(commandToken)) {
      const extracted = extractFlagsAndPositionals(commandArgs);
      return {
        mode: 'cli',
        type: 'internal',
        command: commandToken,
        args: commandArgs,
        flags: extracted.flags,
        positionals: extracted.positionals,
        hasFlags: extracted.flags.length > 0,
        globalOptions,
        rawArgs,
      };
    }

    // Runtime / custom command — forward all args verbatim in input order
    const extracted = extractFlagsAndPositionals(commandArgs);
    return {
      mode: 'cli',
      type: 'runtime',
      command: commandToken,
      args: commandArgs,
      flags: extracted.flags,
      positionals: extracted.positionals,
      hasFlags: extracted.flags.length > 0,
      escaped,
      globalOptions,
      rawArgs,
    };
  }
}

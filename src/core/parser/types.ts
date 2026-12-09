export const INTERNAL_COMMANDS = [
  'init',
  'runtime',
  'adapters',
  'config',
  'commands',
  'help',
  'version',
] as const;

export type InternalCommandName = (typeof INTERNAL_COMMANDS)[number] | 'tui';

export type ExecutionMode = 'cli' | 'tui';

export type CommandType = 'internal' | 'runtime' | 'native';

export interface GlobalCliOptions {
  help: boolean;
  version: boolean;
  cwd?: string;
  runtime?: string;
  config?: string;
  dryRun: boolean;
  verbose: boolean;
  quiet: boolean;
  yes: boolean;
}

export interface ParsedFlag {
  /** Raw token as received (e.g. "--port=3000", "--release", "-v"). */
  raw: string;
  /** Flag name without leading dashes (e.g. "port", "release", "v"). */
  name: string;
  /** True for `--long` flags, false for `-s` short flags. */
  isLong: boolean;
  /** Inline value when provided via `--key=value` or `-k=value`. */
  value?: string;
  /** Zero-based index inside the command's `args` array. */
  index: number;
}

export interface ParseLineOptions {
  /** When true, strips an optional leading `oxe` token (convenient for interactive TUI input). */
  stripLeadingOxe?: boolean;
}

interface ParsedCommandBase {
  mode: ExecutionMode;
  type: CommandType;
  command: string;
  /** Exact, ordered arguments following the command (never reordered or dropped). */
  args: string[];
  /** Non-destructive metadata view of flags present in `args` before any `--` separator. */
  flags: ParsedFlag[];
  /** Non-flag positional tokens extracted from `args`. */
  positionals: string[];
  /** True when at least one flag appears before `--` in `args`. */
  hasFlags: boolean;
  /** Global OXE options parsed prior to the command token. */
  globalOptions: GlobalCliOptions;
  /** Complete original argv slice passed to the parser. */
  rawArgs: string[];
}

export interface ParsedInternalCommand extends ParsedCommandBase {
  type: 'internal';
  command: InternalCommandName;
}

export interface ParsedNativeCommand extends ParsedCommandBase {
  mode: 'cli';
  type: 'native';
  command: 'native';
  executable: string;
}

export interface ParsedRuntimeCommand extends ParsedCommandBase {
  mode: 'cli';
  type: 'runtime';
  /** True when the user prefixed the command with `--` to bypass internal command matching. */
  escaped: boolean;
}

export type ParsedCommand =
  | ParsedInternalCommand
  | ParsedNativeCommand
  | ParsedRuntimeCommand;

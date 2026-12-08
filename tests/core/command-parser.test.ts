import { describe, expect, it } from 'vitest';
import { OxeError, OxeErrorCode } from '../../src/core/errors/index.js';
import {
  CommandParser,
  formatCommandForDisplay,
  tokenizeCommandLine,
} from '../../src/core/parser/index.js';

describe('tokenizeCommandLine', () => {
  it('splits unquoted, single-quoted, and double-quoted tokens without shell evaluation', () => {
    expect(tokenizeCommandLine('build --release')).toEqual(['build', '--release']);
    expect(tokenizeCommandLine(`echo "hello world" 'a b $(raw)'`)).toEqual([
      'echo',
      'hello world',
      'a b $(raw)',
    ]);
    expect(tokenizeCommandLine('msg "quote: \\"hi\\"" plain\\ space')).toEqual([
      'msg',
      'quote: "hi"',
      'plain space',
    ]);
    expect(tokenizeCommandLine(`empty "" '' done`)).toEqual(['empty', '', '', 'done']);
    expect(tokenizeCommandLine('   ')).toEqual([]);
  });

  it('preserves unrecognized backslash sequences inside double quotes', () => {
    expect(tokenizeCommandLine('"C:\\new\\path"')).toEqual(['C:\\new\\path']);
  });

  it('rejects unterminated quotes, trailing backslashes, and null bytes', () => {
    expect(() => tokenizeCommandLine('build "unterminated')).toThrow(OxeError);
    expect(() => tokenizeCommandLine("build 'unterminated")).toThrow(OxeError);
    expect(() => tokenizeCommandLine('build trailing\\')).toThrow(OxeError);
    expect(() => tokenizeCommandLine('build bad\0arg')).toThrow(OxeError);
  });
});

describe('formatCommandForDisplay', () => {
  it('quotes arguments with spaces or empty strings cleanly', () => {
    expect(formatCommandForDisplay('npm', ['run', 'server', '--', '--port=3000'])).toBe(
      'npm run server -- --port=3000',
    );
    expect(formatCommandForDisplay('node', ['-e', 'console.log("hi")', ''])).toBe(
      'node -e "console.log(\\"hi\\")" ""',
    );
  });
});

describe('CommandParser', () => {
  const parser = new CommandParser();

  it('enters TUI mode when called with no arguments', () => {
    const parsed = parser.parse([]);
    expect(parsed.mode).toBe('tui');
    expect(parsed.type).toBe('internal');
    expect(parsed.command).toBe('tui');
  });

  it('parses global help and version flags before any command', () => {
    expect(parser.parse(['--help'])).toMatchObject({
      mode: 'cli',
      type: 'internal',
      command: 'help',
      args: [],
    });
    expect(parser.parse(['-h', 'config'])).toMatchObject({
      type: 'internal',
      command: 'help',
      args: ['config'],
    });
    expect(parser.parse(['--version'])).toMatchObject({
      type: 'internal',
      command: 'version',
    });
    expect(parser.parse(['-v'])).toMatchObject({
      type: 'internal',
      command: 'version',
    });
  });

  it('parses global options only BEFORE the command and forwards runtime flags verbatim', () => {
    const parsed = parser.parse([
      '--cwd',
      './apps/web',
      '-r=node',
      '--dry-run',
      '--verbose',
      '--yes',
      'server',
      '--port=3000',
      '--help',
      '-v',
      'extra',
      '--watch',
    ]);

    expect(parsed.type).toBe('runtime');
    if (parsed.type === 'runtime') {
      expect(parsed.command).toBe('server');
      expect(parsed.escaped).toBe(false);
      expect(parsed.globalOptions).toEqual({
        help: false,
        version: false,
        cwd: './apps/web',
        runtime: 'node',
        dryRun: true,
        verbose: true,
        quiet: false,
        yes: true,
      });
      // Exact order preserved including --help and -v!
      expect(parsed.args).toEqual(['--port=3000', '--help', '-v', 'extra', '--watch']);
      expect(parsed.hasFlags).toBe(true);
      expect(parsed.positionals).toEqual(['extra']);
      expect(parsed.flags).toMatchObject([
        { name: 'port', value: '3000', isLong: true, index: 0 },
        { name: 'help', isLong: true, index: 1 },
        { name: 'v', isLong: false, index: 2 },
        { name: 'watch', isLong: true, index: 4 },
      ]);
    }
  });

  it('stops interpreting flags after `--` inside runtime args while preserving `--` token', () => {
    const parsed = parser.parse(['test', 'unit', '--', '--bail', '-w']);
    expect(parsed.args).toEqual(['unit', '--', '--bail', '-w']);
    expect(parsed.flags).toEqual([]);
    expect(parsed.positionals).toEqual(['unit', '--bail', '-w']);
    expect(parsed.hasFlags).toBe(false);
  });

  it('distinguishes internal commands and allows escaping them with `--`', () => {
    const internal = parser.parse(['config', '--json']);
    expect(internal.type).toBe('internal');
    expect(internal.command).toBe('config');
    expect(internal.args).toEqual(['--json']);

    const escaped = parser.parse(['--', 'config', '--custom']);
    expect(escaped.type).toBe('runtime');
    if (escaped.type === 'runtime') {
      expect(escaped.command).toBe('config');
      expect(escaped.escaped).toBe(true);
      expect(escaped.args).toEqual(['--custom']);
    }
  });

  it('parses direct native commands with exact argument forwarding', () => {
    const parsed = parser.parse(['native', 'npm', 'install', 'express', '--save-dev']);
    expect(parsed.type).toBe('native');
    if (parsed.type === 'native') {
      expect(parsed.executable).toBe('npm');
      expect(parsed.args).toEqual(['install', 'express', '--save-dev']);
    }

    const withHelp = parser.parse(['native', 'node', '--help']);
    expect(withHelp.type).toBe('native');
    if (withHelp.type === 'native') {
      expect(withHelp.executable).toBe('node');
      expect(withHelp.args).toEqual(['--help']);
    }

    const nativeSubHelp = parser.parse(['native', '--help']);
    expect(nativeSubHelp).toMatchObject({
      type: 'internal',
      command: 'help',
      args: ['native'],
    });

    const nativeEscaped = parser.parse(['native', '--', 'my-bin', '-x']);
    expect(nativeEscaped).toMatchObject({
      type: 'native',
      executable: 'my-bin',
      args: ['-x'],
    });
  });

  it('supports parseLine with optional stripLeadingOxe for TUI input', () => {
    const parsed = parser.parseLine('oxe build --release "target dir"', {
      stripLeadingOxe: true,
    });
    expect(parsed.type).toBe('runtime');
    expect(parsed.command).toBe('build');
    expect(parsed.args).toEqual(['--release', 'target dir']);
  });

  it('throws structured INVALID_ARGUMENTS errors for malformed inputs', () => {
    const invalidInputs: string[][] = [
      ['--unknown'],
      ['--unknown=1'],
      ['--cwd'],
      ['--cwd='],
      ['--runtime', '   '],
      ['--verbose', '--quiet', 'build'],
      ['--'],
      ['native'],
      ['native', '--'],
      ['   '],
      ['build', 'bad\0arg'],
    ];

    for (const argv of invalidInputs) {
      try {
        parser.parse(argv);
        expect.fail(`Expected parser.parse(${JSON.stringify(argv)}) to throw`);
      } catch (err) {
        expect(err).toBeInstanceOf(OxeError);
        expect((err as OxeError).code).toBe(OxeErrorCode.INVALID_ARGUMENTS);
      }
    }
  });
});

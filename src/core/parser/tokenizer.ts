import { OxeError, OxeErrorCode } from '../errors/index.js';

/**
 * Safely tokenizes a command-line string into discrete arguments
 * without invoking a shell or evaluating expressions (PRD Section 11).
 *
 * Supports:
 * - Single-quoted strings ('literal text')
 * - Double-quoted strings ("text with \"escaped\" quotes")
 * - Backslash escapes outside single quotes
 * - Empty quoted tokens ("" or '')
 */
export function tokenizeCommandLine(input: string): string[] {
  if (input.includes('\0')) {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: 'Command input contains invalid null byte characters.',
    });
  }

  const tokens: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: "'" | '"' | null = null;
  let escaping = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;

    if (escaping) {
      if (quote === '"') {
        // Inside double quotes, backslash only escapes ", \, $, and `
        if (ch === '"' || ch === '\\' || ch === '$' || ch === '`') {
          current += ch;
        } else {
          current += `\\${ch}`;
        }
      } else {
        current += ch;
      }
      hasToken = true;
      escaping = false;
      continue;
    }

    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (quote === '"') {
      if (ch === '\\') {
        escaping = true;
      } else if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    // Outside quotes
    if (ch === '\\') {
      escaping = true;
      hasToken = true;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (escaping) {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: 'Invalid command syntax: trailing escape character "\\".',
      hint: 'Escape the backslash as "\\\\" or remove the trailing backslash.',
    });
  }

  if (quote !== null) {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: `Invalid command syntax: unterminated ${quote === '"' ? 'double' : 'single'} quote.`,
      hint: `Close the matching ${quote} quote and try again.`,
    });
  }

  if (hasToken) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Formats an executable and argument list for safe human-readable display.
 * Note: This string is strictly for display/logging — NEVER passed to a shell.
 */
export function formatCommandForDisplay(executable: string, args: readonly string[]): string {
  const quoteIfNeeded = (token: string): string => {
    if (token.length === 0) {
      return '""';
    }
    if (/^[A-Za-z0-9_./:=,@%+-]+$/.test(token)) {
      return token;
    }
    return `"${token.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  };

  return [executable, ...args].map(quoteIfNeeded).join(' ');
}

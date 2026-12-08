import type { LogBlock, LogOutputItem } from '../types.js';
import { hasAnsiSgr, sanitizeTerminalLine, truncateAnsi } from './ansi.js';
import { formatDuration, truncateText } from './format.js';

export type RenderedLogRowTone =
  | 'key'
  | 'brace'
  | 'cmd'
  | 'native'
  | 'stdout'
  | 'stderr'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'muted';

export interface RenderedLogRow {
  rowKey: string;
  blockId: number;
  blockIndex: number;
  isHeader: boolean;
  isSelected: boolean;
  isExpanded: boolean;
  isLocked: boolean;
  isRunning: boolean;
  text: string;
  /** Optional prefix badge (for collapsed / header coloring). */
  statusTone: RenderedLogRowTone;
  statusLabel?: string;
  tone: RenderedLogRowTone;
  /** Structured summary pieces for colorful single-line collapsed `{ ... }` rendering. */
  summaryParts?: {
    arrow: string;
    cmd: string;
    status: string;
    extra: string;
    locked: boolean;
  };
  /** Structured key/value pieces for colorful expanded JSON-like `{}` lines. */
  kvParts?: {
    indent: string;
    key: string;
    value: string;
    valueTone: RenderedLogRowTone;
    trailingComma: boolean;
  };
  /**
   * Preserved raw output row supporting decorated ANSI logs (Laravel Artisan, Vite,
   * Vitest, Cargo, custom box-drawing/colors) without `JSON.stringify` corruption.
   */
  outputParts?: {
    indent: string;
    tag: string;
    tagTone: RenderedLogRowTone;
    /** Sanitized text with original SGR colors intact and trailing `\x1b[0m` reset. */
    content: string;
    /** True when the child app emitted its own ANSI colors/styles. */
    preserveAnsi: boolean;
    fallbackTone: RenderedLogRowTone;
  };
}

function getStatusVisual(block: LogBlock): { label: string; tone: RenderedLogRowTone } {
  switch (block.status) {
    case 'running':
      return { label: 'running', tone: 'cmd' };
    case 'confirming':
      return { label: 'confirm', tone: 'warning' };
    case 'completed':
      return { label: 'ok', tone: 'success' };
    case 'failed':
      return { label: 'failed', tone: 'danger' };
    case 'cancelled':
      return { label: 'cancelled', tone: 'warning' };
    case 'error':
      return { label: 'error', tone: 'danger' };
    case 'ready':
    default:
      return { label: 'info', tone: 'info' };
  }
}

function outputStreamTone(stream: LogOutputItem['stream']): RenderedLogRowTone {
  switch (stream) {
    case 'stderr':
    case 'error':
      return 'danger';
    case 'warn':
      return 'warning';
    case 'info':
      return 'info';
    case 'success':
      return 'success';
    case 'system':
      return 'muted';
    case 'stdout':
    default:
      return 'stdout';
  }
}

/**
 * Escapes quotes cleanly for JSON-style metadata keys inside `{}` log rows.
 */
function quoteJson(value: string): string {
  return JSON.stringify(value);
}

/**
 * Converts structured `LogBlock[]` entries into flat, scrollable rendered row descriptors
 * formatted as collapsible `{ ... }` JSON-like objects.
 *
 * Output lines inside `"output": [ ... ]` are rendered **ANSI-safely verbatim** (preserving
 * Laravel Artisan / Vite / Vitest / Chalk / box-drawing decorations without `JSON.stringify`
 * mangling `\u001b` escape codes or double-escaping quotes).
 */
export function flattenLogBlocks(
  blocks: readonly LogBlock[],
  options: {
    selectedIndex: number;
    expandedIds: ReadonlySet<number>;
    lockedIds?: ReadonlySet<number>;
    isLogFocused: boolean;
    maxLineWidth: number;
  },
): { rows: RenderedLogRow[]; selectedStartRow: number; selectedEndRow: number } {
  const rows: RenderedLogRow[] = [];
  let selectedStartRow = 0;
  let selectedEndRow = 0;
  const maxW = Math.max(24, options.maxLineWidth);
  const lockedIds = options.lockedIds;

  blocks.forEach((block, blockIndex) => {
    const isSelected = blockIndex === options.selectedIndex;
    const isRunning = block.status === 'running' || block.status === 'confirming';
    const isLocked = lockedIds ? lockedIds.has(block.id) : false;
    const isExpanded = options.expandedIds.has(block.id);
    const { label: statusLabel, tone: statusTone } = getStatusVisual(block);
    const cursorMark = isSelected ? (options.isLogFocused ? '▶ ' : '› ') : '  ';
    const lockTag = isLocked ? ' [LOCK]' : '';

    if (isSelected) {
      selectedStartRow = rows.length;
    }

    // Collapsed view (unless expanded by user or actively streaming)
    if (!isExpanded && !isRunning) {
      const extras: string[] = [];
      if (block.exitCode !== undefined) {
        extras.push(`"exit": ${block.exitCode}`);
      }
      if (block.output.length > 0) {
        extras.push(`"lines": ${block.output.length}`);
      }
      if (block.durationMs !== undefined) {
        extras.push(`"time": ${quoteJson(formatDuration(block.durationMs))}`);
      }
      if (block.summary && extras.length === 0) {
        extras.push(`"info": ${quoteJson(truncateText(block.summary, Math.max(12, maxW - 36)))}`);
      }
      const extraText = extras.length > 0 ? `, ${extras.join(', ')}` : '';
      const fullText = `${cursorMark}▸ { "cmd": ${quoteJson(block.cmd)}, "status": ${quoteJson(statusLabel)}${extraText} }${lockTag}`;

      rows.push({
        rowKey: `b-${block.id}-collapsed`,
        blockId: block.id,
        blockIndex,
        isHeader: true,
        isSelected,
        isExpanded: false,
        isLocked,
        isRunning: false,
        text: truncateText(fullText, maxW),
        statusTone,
        statusLabel,
        tone: 'brace',
        summaryParts: {
          arrow: `${cursorMark}▸ `,
          cmd: block.cmd,
          status: statusLabel,
          extra: extraText,
          locked: isLocked,
        },
      });

      if (isSelected) {
        selectedEndRow = rows.length - 1;
      }
      return;
    }

    // Live-streaming preview for currently running block (when user hasn't manually expanded full view)
    if (isRunning && !isExpanded) {
      const liveExtra = `, "lines": ${block.output.length}`;
      rows.push({
        rowKey: `b-${block.id}-live-open`,
        blockId: block.id,
        blockIndex,
        isHeader: true,
        isSelected,
        isExpanded: true,
        isLocked,
        isRunning: true,
        text: `${cursorMark}▾ { "cmd": ${quoteJson(block.cmd)}, "status": ${quoteJson(statusLabel)}${liveExtra}${lockTag}`,
        statusTone,
        statusLabel,
        tone: 'brace',
        summaryParts: {
          arrow: `${cursorMark}▾ `,
          cmd: block.cmd,
          status: statusLabel,
          extra: liveExtra,
          locked: isLocked,
        },
      });

      if (block.nativeCommand) {
        rows.push({
          rowKey: `b-${block.id}-live-native`,
          blockId: block.id,
          blockIndex,
          isHeader: false,
          isSelected,
          isExpanded: true,
          isLocked,
          isRunning: true,
          text: `    "native": ${quoteJson(block.nativeCommand)},`,
          statusTone,
          tone: 'native',
          kvParts: {
            indent: '    ',
            key: '"native"',
            value: quoteJson(truncateText(block.nativeCommand, Math.max(12, maxW - 16))),
            valueTone: 'native',
            trailingComma: block.output.length > 0,
          },
        });
      }

      const tail = block.output.slice(-6);
      if (block.output.length > tail.length) {
        rows.push({
          rowKey: `b-${block.id}-live-more`,
          blockId: block.id,
          blockIndex,
          isHeader: false,
          isSelected,
          isExpanded: true,
          isLocked,
          isRunning: true,
          text: `    // … ${block.output.length - tail.length} earlier line(s) (Enter full log)`,
          statusTone,
          tone: 'muted',
        });
      }

      tail.forEach((item, idx) => {
        const sanitized = sanitizeTerminalLine(item.text);
        const preserveAnsi = hasAnsiSgr(sanitized);
        const tag = item.stream === 'stderr' && !preserveAnsi ? '[stderr] ' : '';
        const indent = '    ';
        const avail = Math.max(8, maxW - indent.length - tag.length);
        const sliced = truncateAnsi(sanitized, avail);
        const fallbackTone = outputStreamTone(item.stream);

        rows.push({
          rowKey: `b-${block.id}-live-out-${idx}`,
          blockId: block.id,
          blockIndex,
          isHeader: false,
          isSelected,
          isExpanded: true,
          isLocked,
          isRunning: true,
          text: `${indent}${tag}${sliced}`,
          statusTone,
          tone: fallbackTone,
          outputParts: {
            indent,
            tag,
            tagTone: item.stream === 'stderr' ? 'danger' : 'muted',
            content: sliced,
            preserveAnsi,
            fallbackTone,
          },
        });
      });

      rows.push({
        rowKey: `b-${block.id}-live-close`,
        blockId: block.id,
        blockIndex,
        isHeader: false,
        isSelected,
        isExpanded: true,
        isLocked,
        isRunning: true,
        text: '  }',
        statusTone,
        tone: 'brace',
      });

      if (isSelected) {
        selectedEndRow = rows.length - 1;
      }
      return;
    }

    // Full expanded `{ ... }` JSON-like detail view
    rows.push({
      rowKey: `b-${block.id}-open`,
      blockId: block.id,
      blockIndex,
      isHeader: true,
      isSelected,
      isExpanded: true,
      isLocked,
      isRunning,
      text: `${cursorMark}▾ {${lockTag}`,
      statusTone,
      statusLabel,
      tone: 'brace',
    });

    const kvFields: Array<{ key: string; value: string; tone: RenderedLogRowTone }> = [
      { key: '"id"', value: String(block.id), tone: 'info' },
      { key: '"time"', value: quoteJson(block.timestamp), tone: 'muted' },
      { key: '"cmd"', value: quoteJson(block.cmd), tone: 'cmd' },
    ];

    if (block.nativeCommand) {
      kvFields.push({
        key: '"native"',
        value: quoteJson(block.nativeCommand),
        tone: 'native',
      });
    }
    if (block.source) {
      kvFields.push({
        key: '"source"',
        value: quoteJson(block.source),
        tone: 'info',
      });
    }
    if (block.cwd) {
      kvFields.push({
        key: '"cwd"',
        value: quoteJson(block.cwd),
        tone: 'muted',
      });
    }

    kvFields.push({
      key: '"status"',
      value: quoteJson(block.status),
      tone: statusTone,
    });

    if (block.exitCode !== undefined) {
      kvFields.push({
        key: '"exitCode"',
        value: String(block.exitCode),
        tone: block.exitCode === 0 ? 'success' : 'danger',
      });
    }
    if (block.durationMs !== undefined) {
      kvFields.push({
        key: '"duration"',
        value: quoteJson(formatDuration(block.durationMs)),
        tone: 'muted',
      });
    }
    if (block.summary) {
      kvFields.push({
        key: '"summary"',
        value: quoteJson(block.summary),
        tone: 'info',
      });
    }

    const hasOutput = block.output.length > 0;

    kvFields.forEach((field, idx) => {
      const trailingComma = idx < kvFields.length - 1 || hasOutput;
      const valMax = Math.max(10, maxW - 8 - field.key.length - 3);
      rows.push({
        rowKey: `b-${block.id}-kv-${field.key}`,
        blockId: block.id,
        blockIndex,
        isHeader: false,
        isSelected,
        isExpanded: true,
        isLocked,
        isRunning,
        text: `    ${field.key}: ${field.value}${trailingComma ? ',' : ''}`,
        statusTone,
        tone: field.tone,
        kvParts: {
          indent: '    ',
          key: field.key,
          value: truncateText(field.value, valMax),
          valueTone: field.tone,
          trailingComma,
        },
      });
    });

    if (hasOutput) {
      rows.push({
        rowKey: `b-${block.id}-out-open`,
        blockId: block.id,
        blockIndex,
        isHeader: false,
        isSelected,
        isExpanded: true,
        isLocked,
        isRunning,
        text: `    "output": [`,
        statusTone,
        tone: 'key',
      });

      block.output.forEach((item, idx) => {
        const sanitized = sanitizeTerminalLine(item.text);
        const preserveAnsi = hasAnsiSgr(sanitized);
        const tag = preserveAnsi
          ? ''
          : item.stream === 'stderr'
            ? '[stderr] '
            : item.stream === 'error'
              ? '[error] '
              : item.stream === 'warn'
                ? '[warn] '
                : '';
        // Use clean 4-space gutter + subtle `│ ` or 6-space indent so decorated Laravel / Vite /
        // ASCII-boxed logs keep their exact alignment and colors without JSON escape mangling!
        const indent = '    │ ';
        const avail = Math.max(8, maxW - indent.length - tag.length);
        const sliced = truncateAnsi(sanitized, avail);
        const fallbackTone = outputStreamTone(item.stream);

        rows.push({
          rowKey: `b-${block.id}-out-${idx}`,
          blockId: block.id,
          blockIndex,
          isHeader: false,
          isSelected,
          isExpanded: true,
          isLocked,
          isRunning,
          text: `${indent}${tag}${sliced}`,
          statusTone,
          tone: fallbackTone,
          outputParts: {
            indent,
            tag,
            tagTone:
              item.stream === 'stderr' || item.stream === 'error'
                ? 'danger'
                : item.stream === 'warn'
                  ? 'warning'
                  : 'muted',
            content: sliced,
            preserveAnsi,
            fallbackTone,
          },
        });
      });

      rows.push({
        rowKey: `b-${block.id}-out-close`,
        blockId: block.id,
        blockIndex,
        isHeader: false,
        isSelected,
        isExpanded: true,
        isLocked,
        isRunning,
        text: '    ]',
        statusTone,
        tone: 'key',
      });
    }

    rows.push({
      rowKey: `b-${block.id}-close`,
      blockId: block.id,
      blockIndex,
      isHeader: false,
      isSelected,
      isExpanded: true,
      isLocked,
      isRunning,
      text: '  }',
      statusTone,
      tone: 'brace',
    });

    if (isSelected) {
      selectedEndRow = rows.length - 1;
    }
  });

  return { rows, selectedStartRow, selectedEndRow };
}

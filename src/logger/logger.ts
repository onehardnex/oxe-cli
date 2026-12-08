export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogCategory = 'app' | 'process' | 'stdout' | 'stderr' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  category: LogCategory;
  message: string;
  meta?: Record<string, unknown>;
}

export type LogSubscriber = (entry: LogEntry) => void;

export interface LoggerOptions {
  level?: LogLevel;
  /** Maximum entries retained in the in-memory ring buffer (useful for TUI). Default: 500. */
  maxEntries?: number;
  /** Optional writer for console output (disabled by default when subscribers handle output). */
  write?: (formatted: string, entry: LogEntry) => void;
  /** Clock provider for deterministic testing. */
  now?: () => Date;
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /^(env|environment|secret|token|password|passwd|pwd|api[_-]?key|auth|authorization|credential|private[_-]?key)$/i;

/**
 * Recursively strips environment variable maps and sensitive keys from log metadata
 * to comply with PRD Section 11 ("Tidak mengekspos environment variables dalam log").
 */
export function sanitizeLogMeta(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogMeta(item, seen));
  }

  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        result[key] = `[REDACTED keys=${Object.keys(val as Record<string, unknown>).length}]`;
      } else {
        result[key] = '[REDACTED]';
      }
    } else {
      result[key] = sanitizeLogMeta(val, seen);
    }
  }
  return result;
}

export function formatLogEntry(entry: LogEntry): string {
  const levelTag = entry.level.toUpperCase().padEnd(5, ' ');
  const categoryTag = entry.category.toUpperCase();
  const base = `[${entry.timestamp}] [${levelTag}] [${categoryTag}] ${entry.message}`;

  if (entry.meta && Object.keys(entry.meta).length > 0) {
    return `${base} ${JSON.stringify(entry.meta)}`;
  }

  return base;
}

/**
 * Lightweight structured logger with subscriber streaming and sensitive data redaction.
 * Shared across CLI, Core Executor, and future TUI Output Panel.
 */
export class Logger {
  private level: LogLevel;
  private readonly maxEntries: number;
  private readonly entries: LogEntry[] = [];
  private readonly subscribers = new Set<LogSubscriber>();
  private readonly writer?: (formatted: string, entry: LogEntry) => void;
  private readonly now: () => Date;

  constructor(options: LoggerOptions = {}) {
    this.level = options.level ?? 'info';
    this.maxEntries = Math.max(0, options.maxEntries ?? 500);
    this.writer = options.write;
    this.now = options.now ?? (() => new Date());
  }

  public setLevel(level: LogLevel): void {
    this.level = level;
  }

  public getLevel(): LogLevel {
    return this.level;
  }

  public subscribe(listener: LogSubscriber): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  public getEntries(): readonly LogEntry[] {
    return [...this.entries];
  }

  public clear(): void {
    this.entries.length = 0;
  }

  public log(
    level: LogLevel,
    message: string,
    options?: { category?: LogCategory; meta?: Record<string, unknown> },
  ): LogEntry | undefined {
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[this.level]) {
      return undefined;
    }

    const sanitizedMeta = options?.meta
      ? (sanitizeLogMeta(options.meta) as Record<string, unknown>)
      : undefined;

    const entry: LogEntry = {
      timestamp: this.now().toISOString(),
      level,
      category: options?.category ?? (level === 'error' ? 'error' : 'app'),
      message,
      ...(sanitizedMeta && Object.keys(sanitizedMeta).length > 0 ? { meta: sanitizedMeta } : {}),
    };

    if (this.maxEntries > 0) {
      if (this.entries.length >= this.maxEntries) {
        this.entries.shift();
      }
      this.entries.push(entry);
    }

    if (this.writer) {
      this.writer(formatLogEntry(entry), entry);
    }

    for (const subscriber of this.subscribers) {
      subscriber(entry);
    }

    return entry;
  }

  public debug(message: string, meta?: Record<string, unknown>): LogEntry | undefined {
    return this.log('debug', message, { category: 'app', meta });
  }

  public info(message: string, meta?: Record<string, unknown>): LogEntry | undefined {
    return this.log('info', message, { category: 'app', meta });
  }

  public warn(message: string, meta?: Record<string, unknown>): LogEntry | undefined {
    return this.log('warn', message, { category: 'app', meta });
  }

  public error(message: string, meta?: Record<string, unknown>): LogEntry | undefined {
    return this.log('error', message, { category: 'error', meta });
  }

  public processEvent(message: string, meta?: Record<string, unknown>): LogEntry | undefined {
    return this.log('info', message, { category: 'process', meta });
  }

  public output(stream: 'stdout' | 'stderr', chunk: string): LogEntry | undefined {
    return this.log(stream === 'stderr' ? 'warn' : 'info', chunk, { category: stream });
  }
}

export function createSilentLogger(level: LogLevel = 'info'): Logger {
  return new Logger({ level });
}

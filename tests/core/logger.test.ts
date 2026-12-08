import { describe, expect, it } from 'vitest';
import { Logger, formatLogEntry, sanitizeLogMeta } from '../../src/logger/index.js';

describe('Logger', () => {
  it('filters messages below configured log level and records deterministic timestamps', () => {
    const fixedDate = new Date('2026-12-08T10:00:00.000Z');
    const written: string[] = [];
    const logger = new Logger({
      level: 'info',
      now: () => fixedDate,
      write: (formatted) => written.push(formatted),
    });

    expect(logger.debug('hidden debug')).toBeUndefined();
    const infoEntry = logger.info('started');
    expect(infoEntry?.timestamp).toBe('2026-12-08T10:00:00.000Z');
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('[2026-12-08T10:00:00.000Z] [INFO ] [APP] started');
  });

  it('enforces maxEntries ring buffer limit and notifies subscribers', () => {
    const logger = new Logger({ maxEntries: 2 });
    const received: string[] = [];
    const unsubscribe = logger.subscribe((entry) => received.push(entry.message));

    logger.info('one');
    logger.warn('two');
    logger.error('three');
    unsubscribe();
    logger.info('four');

    expect(received).toEqual(['one', 'two', 'three']);
    expect(logger.getEntries().map((e) => e.message)).toEqual(['three', 'four']);

    logger.clear();
    expect(logger.getEntries()).toHaveLength(0);
  });

  it('redacts environment variables and secret keys recursively (PRD Section 11)', () => {
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;

    const sanitized = sanitizeLogMeta({
      command: 'npm test',
      env: { DATABASE_URL: 'postgres://secret', API_KEY: 'abc' },
      nested: {
        token: 'ghp_123',
        password: 'hunter2',
        authorization: 'Bearer xyz',
        safe: 'visible',
      },
      items: [{ secret: 'top-secret', label: 'public' }],
      circular,
    }) as Record<string, unknown>;

    expect(sanitized.command).toBe('npm test');
    expect(sanitized.env).toBe('[REDACTED keys=2]');
    expect(sanitized.nested).toEqual({
      token: '[REDACTED]',
      password: '[REDACTED]',
      authorization: '[REDACTED]',
      safe: 'visible',
    });
    expect(sanitized.items).toEqual([{ secret: '[REDACTED]', label: 'public' }]);
    expect((sanitized.circular as Record<string, unknown>).self).toBe('[Circular]');

    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('postgres://secret');
    expect(serialized).not.toContain('ghp_123');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('top-secret');
  });

  it('formats entries with metadata', () => {
    const formatted = formatLogEntry({
      timestamp: '2026-12-08T00:00:00.000Z',
      level: 'warn',
      category: 'process',
      message: 'slow exit',
      meta: { pid: 1234 },
    });
    expect(formatted).toBe(
      '[2026-12-08T00:00:00.000Z] [WARN ] [PROCESS] slow exit {"pid":1234}',
    );
  });
});

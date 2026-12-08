#!/usr/bin/env node

import type { ExecutionHandle } from '../core/executor/index.js';
import { runCli } from './program.js';

async function main(): Promise<void> {
  const abortController = new AbortController();
  let activeHandle: ExecutionHandle | undefined;

  const handleTermination = (signal: NodeJS.Signals): void => {
    if (activeHandle) {
      activeHandle.cancel(signal);
    } else {
      abortController.abort();
      process.exitCode = signal === 'SIGINT' ? 130 : 143;
    }
  };

  const onSigInt = (): void => handleTermination('SIGINT');
  const onSigTerm = (): void => handleTermination('SIGTERM');

  process.on('SIGINT', onSigInt);
  process.on('SIGTERM', onSigTerm);

  try {
    const exitCode = await runCli(process.argv.slice(2), {
      signal: abortController.signal,
      onActiveHandle: (handle) => {
        activeHandle = handle;
      },
    });
    process.exitCode = exitCode;
  } finally {
    process.off('SIGINT', onSigInt);
    process.off('SIGTERM', onSigTerm);
  }
}

void main();

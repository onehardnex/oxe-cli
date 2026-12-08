import { useCallback, useRef, useState } from 'react';

export interface CommandHistoryState {
  entries: string[];
  /** Index inside `entries`, or `-1` when editing the current unsent draft. */
  cursor: number;
  draft: string;
}

export function createHistoryState(initial: readonly string[] = []): CommandHistoryState {
  return {
    entries: [...initial],
    cursor: -1,
    draft: '',
  };
}

export function pushHistoryEntry(
  state: CommandHistoryState,
  rawCommand: string,
  maxEntries = 200,
): CommandHistoryState {
  const command = rawCommand.trim();
  if (command.length === 0) {
    return { ...state, cursor: -1, draft: '' };
  }

  const last = state.entries[state.entries.length - 1];
  const nextEntries =
    last === command ? [...state.entries] : [...state.entries, command].slice(-maxEntries);

  return {
    entries: nextEntries,
    cursor: -1,
    draft: '',
  };
}

export function navigateHistoryUp(
  state: CommandHistoryState,
  currentInput: string,
): { state: CommandHistoryState; value: string } {
  if (state.entries.length === 0) {
    return { state, value: currentInput };
  }

  if (state.cursor === -1) {
    const nextCursor = state.entries.length - 1;
    return {
      state: {
        ...state,
        cursor: nextCursor,
        draft: currentInput,
      },
      value: state.entries[nextCursor]!,
    };
  }

  if (state.cursor === 0) {
    return { state, value: state.entries[0]! };
  }

  const nextCursor = state.cursor - 1;
  return {
    state: {
      ...state,
      cursor: nextCursor,
    },
    value: state.entries[nextCursor]!,
  };
}

export function navigateHistoryDown(
  state: CommandHistoryState,
  currentInput: string,
): { state: CommandHistoryState; value: string } {
  if (state.cursor === -1) {
    return { state, value: currentInput };
  }

  if (state.cursor >= state.entries.length - 1) {
    return {
      state: {
        ...state,
        cursor: -1,
      },
      value: state.draft,
    };
  }

  const nextCursor = state.cursor + 1;
  return {
    state: {
      ...state,
      cursor: nextCursor,
    },
    value: state.entries[nextCursor]!,
  };
}

/**
 * React hook wrapping command history with draft preservation & deduplication (PRD Section 7.2 & 7.3).
 */
export function useCommandHistory(maxEntries = 200) {
  const stateRef = useRef<CommandHistoryState>(createHistoryState());
  const [size, setSize] = useState(0);

  const push = useCallback(
    (command: string) => {
      stateRef.current = pushHistoryEntry(stateRef.current, command, maxEntries);
      setSize(stateRef.current.entries.length);
    },
    [maxEntries],
  );

  const stepUp = useCallback((currentInput: string): string => {
    const res = navigateHistoryUp(stateRef.current, currentInput);
    stateRef.current = res.state;
    return res.value;
  }, []);

  const stepDown = useCallback((currentInput: string): string => {
    const res = navigateHistoryDown(stateRef.current, currentInput);
    stateRef.current = res.state;
    return res.value;
  }, []);

  const resetCursor = useCallback(() => {
    if (stateRef.current.cursor !== -1) {
      stateRef.current = { ...stateRef.current, cursor: -1, draft: '' };
    }
  }, []);

  return {
    size,
    push,
    stepUp,
    stepDown,
    resetCursor,
  };
}

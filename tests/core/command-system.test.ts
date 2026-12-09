import { describe, expect, it } from 'vitest';
import {
  COMMAND_PRIORITY_TABLE,
  detectCommandConflicts,
  formatCommandConflicts,
  isReservedCommandName,
  resolveCommandLayer,
} from '../../src/core/command-system.js';

describe('command-system priority and conflict resolution', () => {
  const layers = {
    projectCommands: ['deploy', 'add', 'runtime'],
    gitCommands: ['add', 'commit', 'status'],
    builtinCommands: ['add', 'build', 'runtime'],
  };

  it('documents deterministic OXE → project → git → adapter priority', () => {
    expect(COMMAND_PRIORITY_TABLE.map((x) => x.layer)).toEqual([
      'native', 'internal', 'project', 'git', 'builtin', 'adapter-default',
    ]);
    expect(resolveCommandLayer({ command: 'add', ...layers }).layer).toBe('project');
    expect(resolveCommandLayer({ command: 'commit', ...layers }).layer).toBe('git');
    expect(resolveCommandLayer({ command: 'build', ...layers }).layer).toBe('builtin');
    expect(resolveCommandLayer({ command: 'whatever', ...layers }).layer).toBe('adapter-default');
  });

  it('supports explicit adapter escape for collisions and native passthrough', () => {
    // `--` skips the Git layer, but project commands still override adapter mappings.
    expect(resolveCommandLayer({ command: 'add', escaped: true, ...layers }).layer).toBe('project');
    expect(resolveCommandLayer({ command: 'add', escaped: true, builtinCommands: ['add'], gitCommands: ['add'] }).layer).toBe('builtin');
    expect(resolveCommandLayer({ command: 'npm', isNativePassthrough: true, ...layers }).layer).toBe('native');
  });

  it('reports shadowed same-name definitions with remediation hints', () => {
    const conflicts = detectCommandConflicts(layers);
    expect(conflicts.map((c) => c.command)).toEqual(['add', 'runtime']);
    expect(conflicts.find((c) => c.command === 'add')).toMatchObject({
      winner: 'project',
      shadowed: ['git', 'builtin'],
    });
    expect(formatCommandConflicts(conflicts).some((s) => s.includes('oxe git add'))).toBe(true);
  });

  it('protects reserved internal names from project shadowing', () => {
    expect(isReservedCommandName('config')).toBe(true);
    const [conflict] = detectCommandConflicts({ projectCommands: ['config'] });
    expect(conflict?.winner).toBe('internal');
    expect(conflict?.hint).toBe('oxe -- config ...');
  });
});

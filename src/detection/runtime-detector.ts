import fs from 'node:fs';
import path from 'node:path';
import type { DetectionResult } from '../core/adapter/index.js';
import type { AdapterRegistry } from '../core/registry/index.js';
import type { Logger } from '../logger/index.js';

export interface DetectedRuntimeCandidate {
  adapterId: string;
  adapterName: string;
  result: DetectionResult;
}

export interface RuntimeDetector {
  detect(cwd: string): Promise<DetectedRuntimeCandidate[]>;
}

export interface ProjectRuntimeDetectorOptions {
  logger?: Logger;
}

/**
 * Inspects a project directory once and runs `adapter.detect()` concurrently across
 * every registered runtime adapter (PRD Section 9 & Section 13 performance).
 *
 * Results are ranked by descending confidence, tie-broken alphabetically by `adapterId`.
 */
export class ProjectRuntimeDetector implements RuntimeDetector {
  private readonly registry: AdapterRegistry;
  private readonly logger?: Logger;

  constructor(registry: AdapterRegistry, options: ProjectRuntimeDetectorOptions = {}) {
    this.registry = registry;
    this.logger = options.logger;
  }

  public async detect(cwd: string): Promise<DetectedRuntimeCandidate[]> {
    const resolvedCwd = path.resolve(cwd);
    let files: string[];

    try {
      files = fs.readdirSync(resolvedCwd);
    } catch (error) {
      this.logger?.debug(`Unable to list directory for runtime detection: ${resolvedCwd}`, {
        reason: error instanceof Error ? error.message : String(error),
      });
      return [];
    }

    const adapters = this.registry.list();
    const outcomes = await Promise.all(
      adapters.map(async (adapter): Promise<DetectedRuntimeCandidate | undefined> => {
        try {
          const result = await adapter.detect({ cwd: resolvedCwd, files });
          if (!result.detected) {
            return undefined;
          }
          return {
            adapterId: adapter.id,
            adapterName: adapter.name,
            result: {
              ...result,
              confidence: Math.max(0, Math.min(1, result.confidence)),
              matchedFiles: [...result.matchedFiles],
            },
          };
        } catch (error) {
          this.logger?.warn(`Adapter "${adapter.id}" failed during runtime detection.`, {
            adapterId: adapter.id,
            reason: error instanceof Error ? error.message : String(error),
          });
          return undefined;
        }
      }),
    );

    return outcomes
      .filter((item): item is DetectedRuntimeCandidate => item !== undefined)
      .sort((a, b) => {
        if (b.result.confidence !== a.result.confidence) {
          return b.result.confidence - a.result.confidence;
        }
        return a.adapterId.localeCompare(b.adapterId);
      });
  }

  public async detectPrimary(cwd: string): Promise<DetectedRuntimeCandidate | undefined> {
    const candidates = await this.detect(cwd);
    return candidates[0];
  }

  public hasMultipleCandidates(candidates: readonly DetectedRuntimeCandidate[]): boolean {
    return candidates.length > 1;
  }
}

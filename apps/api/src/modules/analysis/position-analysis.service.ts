import type { CloudEvaluationPositionAnalysis } from '@chess-trainer/contracts/analysis';
import { Chess } from 'chess.js';
import { normalizeFenForPosition } from 'chess-domain';
import { lichessCloudEvaluationClient } from './lichess-cloud-evaluation.client';
import { StorePositionAnalysisInput, StoredPositionAnalysis } from './analysis.types';
import { normalizeStoredEngineLines } from './position-analysis-normalization';
import {
  findOrCreatePositionByFen,
  getPositionAnalysesByFens,
  getPositionAnalysisByFen,
  upsertPositionAnalysis,
  upsertPositionAnalysesBulk,
} from './analysis.repository.prisma';

function withNormalizedLines<T extends StoredPositionAnalysis>(analysis: T): T {
  return {
    ...analysis,
    lines: normalizeStoredEngineLines(analysis.lines),
  } as T;
}

function withRequestedFen<T extends StoredPositionAnalysis | null>(analysis: T, fen: string): T {
  if (!analysis) return analysis;
  return {
    ...withNormalizedLines(analysis),
    fen,
  } as T;
}

// Only the opt-in opening lookup uses this higher cache quality threshold.
const OPENING_CLOUD_MIN_DEPTH = 20;
const CLOUD_MISS_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_CLOUD_MISSES = 10_000;
const MAX_PENDING_CLOUD_LOOKUPS = 4;
const cloudMisses = new Map<string, number>();
const pendingCloudLookups = new Map<string, Promise<StoredPositionAnalysis | null>>();

function meetsOpeningAnalysisQuality(
  lines: readonly unknown[] | undefined,
  legalMoves: ReadonlySet<string>,
): boolean {
  const requiredLines = Math.min(3, legalMoves.size);
  const normalized = normalizeStoredEngineLines(lines).slice(0, requiredLines);
  const moves = new Set(normalized.map((line) => line.moveUci));
  return normalized.length === requiredLines && moves.size === requiredLines && normalized.every((line) =>
    (line.depth ?? 0) >= OPENING_CLOUD_MIN_DEPTH &&
    !!line.moveUci && legalMoves.has(line.moveUci) &&
    (line.scoreCpWhite !== undefined || line.mateWhite !== undefined),
  );
}

function rememberCloudMiss(normalizedFen: string): void {
  cloudMisses.set(normalizedFen, Date.now() + CLOUD_MISS_TTL_MS);
  if (cloudMisses.size > MAX_CLOUD_MISSES) {
    const oldest = cloudMisses.keys().next().value;
    if (oldest !== undefined) cloudMisses.delete(oldest);
  }
}

function lookupCloudAnalysis(
  normalizedFen: string,
  legalMoves: ReadonlySet<string>,
): Promise<StoredPositionAnalysis | null> | null {
  const pending = pendingCloudLookups.get(normalizedFen);
  if (pending) return pending;
  if ((cloudMisses.get(normalizedFen) ?? 0) > Date.now()) return null;
  cloudMisses.delete(normalizedFen);
  if (pendingCloudLookups.size >= MAX_PENDING_CLOUD_LOOKUPS) return null;

  const lookup = (async () => {
    let candidate: CloudEvaluationPositionAnalysis | null;
    try {
      candidate = (await lichessCloudEvaluationClient.fetchPosition(normalizedFen)).positionAnalysis;
    } catch {
      // Upstream errors and rate limiting remain retryable and preserve local analysis.
      return null;
    }
    if (!candidate || !meetsOpeningAnalysisQuality(candidate.lines, legalMoves)) {
      rememberCloudMiss(normalizedFen);
      return null;
    }

    // Another writer may have populated the cache while the upstream call was pending.
    const stored = await getPositionAnalysisByFen(normalizedFen);
    if (meetsOpeningAnalysisQuality(stored?.lines, legalMoves)) return stored;
    const saved = await PositionAnalysisService.storePositionSearch(candidate);
    if (!meetsOpeningAnalysisQuality(saved.lines, legalMoves)) rememberCloudMiss(normalizedFen);
    return saved;
  })().finally(() => pendingCloudLookups.delete(normalizedFen));
  pendingCloudLookups.set(normalizedFen, lookup);
  return lookup;
}

export const PositionAnalysisService = {
  getPositionAnalysis: async (fen: string, useLichess = false): Promise<StoredPositionAnalysis | null> => {
    const normalizedFen = normalizeFenForPosition(fen);
    const stored = await getPositionAnalysisByFen(fen);
    if (!useLichess) return withRequestedFen(stored, fen);

    const legalMoves = new Set(new Chess(normalizedFen + ' 0 1').moves({ verbose: true })
      .map((move) => move.from + move.to + (move.promotion ?? '')));
    if (!legalMoves.size || meetsOpeningAnalysisQuality(stored?.lines, legalMoves)) {
      return withRequestedFen(stored, fen);
    }

    const upgraded = await lookupCloudAnalysis(normalizedFen, legalMoves);
    return withRequestedFen(upgraded ?? stored, fen);
  },

  getPositionAnalyses: async (fens: string[]): Promise<StoredPositionAnalysis[]> => {
    return (await getPositionAnalysesByFens(fens)).map(withNormalizedLines);
  },

  storePositionSearch: async (input: StorePositionAnalysisInput): Promise<StoredPositionAnalysis> => {
    normalizeFenForPosition(input.fen);
    const position = await findOrCreatePositionByFen(input.fen);
    return withRequestedFen(await upsertPositionAnalysis(position.id, input), input.fen);
  },

  storePositionSearches: async (inputs: StorePositionAnalysisInput[]): Promise<StoredPositionAnalysis[]> => {
    const requestedFenByNormalizedFen = new Map<string, string>();
    for (const input of inputs) {
      requestedFenByNormalizedFen.set(normalizeFenForPosition(input.fen), input.fen);
    }

    const rows = await upsertPositionAnalysesBulk(inputs);
    return rows.map((row) => {
      const normalizedRow = withNormalizedLines(row);
      const requestedFen = requestedFenByNormalizedFen.get(row.normalizedFen);
      return requestedFen ? withRequestedFen(normalizedRow, requestedFen) : normalizedRow;
    });
  },
};

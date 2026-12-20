import type { CloudEvaluationPositionAnalysis } from '@chess-trainer/contracts/analysis';
import { normalizeFenForPosition } from 'chess-domain';
import { lichessCloudEvaluationClient } from './lichess-cloud-evaluation.client';
import { PositionAnalysisWritePolicy, StorePositionAnalysisInput, StoredPositionAnalysis } from './analysis.types';
import { meetsOpeningAnalysisQuality, openingPositionLegalMoves } from './opening-position-analysis-quality';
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

const CLOUD_MISS_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_CLOUD_MISSES = 10_000;
const MAX_PENDING_CLOUD_LOOKUPS = 4;
const cloudMisses = new Map<string, number>();
const pendingCloudLookups = new Map<string, Promise<StoredPositionAnalysis | null>>();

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
      return getPositionAnalysisByFen(normalizedFen);
    }
    if (!candidate || !meetsOpeningAnalysisQuality(candidate.lines, legalMoves)) {
      rememberCloudMiss(normalizedFen);
      return getPositionAnalysisByFen(normalizedFen);
    }

    // The write transaction rechecks quality under the same lock used by local writers.
    return PositionAnalysisService.storePositionSearch(candidate, 'opening-quality');
  })().finally(() => pendingCloudLookups.delete(normalizedFen));
  pendingCloudLookups.set(normalizedFen, lookup);
  return lookup;
}

export const PositionAnalysisService = {
  getPositionAnalysis: async (fen: string, useLichess = false): Promise<StoredPositionAnalysis | null> => {
    const normalizedFen = normalizeFenForPosition(fen);
    const stored = await getPositionAnalysisByFen(fen);
    if (!useLichess) return withRequestedFen(stored, fen);

    const legalMoves = openingPositionLegalMoves(normalizedFen);
    if (!legalMoves.size || meetsOpeningAnalysisQuality(stored?.lines, legalMoves)) {
      return withRequestedFen(stored, fen);
    }

    const lookup = lookupCloudAnalysis(normalizedFen, legalMoves);
    return withRequestedFen(lookup ? await lookup : stored, fen);
  },

  getPositionAnalyses: async (fens: string[]): Promise<StoredPositionAnalysis[]> => {
    return (await getPositionAnalysesByFens(fens)).map(withNormalizedLines);
  },

  storePositionSearch: async (
    input: StorePositionAnalysisInput,
    writePolicy: PositionAnalysisWritePolicy = 'depth',
  ): Promise<StoredPositionAnalysis> => {
    normalizeFenForPosition(input.fen);
    const position = await findOrCreatePositionByFen(input.fen);
    return withRequestedFen(await upsertPositionAnalysis(position.id, input, writePolicy), input.fen);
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

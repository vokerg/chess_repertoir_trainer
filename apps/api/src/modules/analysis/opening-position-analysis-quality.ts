import { getLegalMoves, completeEngineLines } from 'chess-domain';

const OPENING_CLOUD_MIN_DEPTH = 20;

export function openingPositionLegalMoves(fen: string): ReadonlySet<string> {
  return new Set(getLegalMoves(fen).map((move) => move.uci));
}

export function meetsOpeningAnalysisQuality(lines: unknown, legalMoves: ReadonlySet<string>): boolean {
  return completeEngineLines(lines, {
    multipv: 3,
    minimumDepth: OPENING_CLOUD_MIN_DEPTH,
    minimumSecondaryDepth: OPENING_CLOUD_MIN_DEPTH,
    legalMoves,
  }) !== null;
}

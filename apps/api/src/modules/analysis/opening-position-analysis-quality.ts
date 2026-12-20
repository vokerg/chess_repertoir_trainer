import { completeOpeningEngineLines, getLegalMoves } from 'chess-domain';

export function openingPositionLegalMoves(fen: string): ReadonlySet<string> {
  return new Set(getLegalMoves(fen).map((move) => move.uci));
}

export function meetsOpeningAnalysisQuality(lines: unknown, legalMoves: ReadonlySet<string>): boolean {
  return completeOpeningEngineLines(lines, legalMoves) !== null;
}

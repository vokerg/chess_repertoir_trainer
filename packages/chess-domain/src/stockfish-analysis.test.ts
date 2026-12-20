import { describe, expect, it } from 'vitest';
import {
  firstUciMove,
  completeEngineLines,
  normalizeStoredEngineLines,
  parseUciInfoLine,
  scoreFromSideToMoveToWhite,
  shapePositionAnalysisForStorage,
  storedEngineLineFromUciInfo,
} from './stockfish-analysis';

describe('stockfish analysis helpers', () => {
  it('parses UCI info and converts scores to white POV', () => {
    const parsed = parseUciInfoLine('info depth 12 multipv 1 score cp 34 pv e2e4 e7e5');

    expect(parsed).toEqual({
      multipv: 1,
      depth: 12,
      scoreCp: 34,
      moveUci: 'e2e4',
      pvUci: ['e2e4', 'e7e5'],
    });
    expect(storedEngineLineFromUciInfo(parsed!, 'b')).toEqual({
      multipv: 1,
      depth: 12,
      moveUci: 'e2e4',
      scoreCpWhite: -34,
      pvUci: ['e2e4', 'e7e5'],
    });
  });

  it('shapes compact storage without PV lines and rich storage with normalized lines', () => {
    const input = {
      fen: '8/8/8/8/8/8/4K3/6k1 w - - 0 1',
      bestMoveUci: 'E2E3 e7e5',
      lines: [{ multipv: 1, depth: 12, scoreCpWhite: 25, pvUci: ['E2E3', 'bad'] }],
    };

    expect(firstUciMove(input.bestMoveUci)).toBe('e2e3');
    expect(scoreFromSideToMoveToWhite(25, input.fen)).toBe(25);

    expect(shapePositionAnalysisForStorage(input, 'compact')).toEqual({
      fen: input.fen,
      bestMoveUci: 'e2e3',
      bestScoreCpWhite: 25,
      bestMateWhite: null,
      persistenceMode: 'compact',
    });
    expect(shapePositionAnalysisForStorage(input, 'rich')).toEqual({
      fen: input.fen,
      bestMoveUci: 'e2e3',
      bestScoreCpWhite: 25,
      bestMateWhite: null,
      persistenceMode: 'rich',
      lines: [{ multipv: 1, depth: 12, moveUci: 'e2e3', scoreCpWhite: 25, pvUci: ['e2e3'] }],
    });
  });

  it('normalizes historical and malformed persisted engine lines', () => {
    expect(normalizeStoredEngineLines([
      { multipv: 1, depth: 18, moveUci: 'e2e4', scoreCpWhite: 32 },
      { multipv: 99, depth: -4, moveUci: 'd2d4', mateWhite: 'invalid', pvUci: ['bad', 'd2d4'] },
      null,
      { pvUci: ['not-a-move'] },
    ])).toEqual([
      { multipv: 1, depth: 18, moveUci: 'e2e4', scoreCpWhite: 32, pvUci: ['e2e4'] },
      { multipv: 3, depth: 0, moveUci: 'd2d4', pvUci: ['d2d4'] },
    ]);
  });

  it('requires distinct scored legal moves and consecutive MultiPV ranks for a complete profile', () => {
    const legalMoves = new Set(['e2e4', 'd2d4', 'g1f3']);
    const lines = [...legalMoves].map((moveUci, index) => ({
      multipv: index + 1, depth: 25 - index, moveUci, pvUci: [moveUci], scoreCpWhite: 10,
    }));
    const requirement = { multipv: 3, minimumDepth: 20, minimumSecondaryDepth: 20, legalMoves };
    expect(completeEngineLines(lines, requirement)).not.toBeNull();
    expect(completeEngineLines(lines.slice(0, 2), requirement)).toBeNull();
    expect(completeEngineLines([lines[0], lines[1], { ...lines[2], multipv: 2 }], requirement)).toBeNull();
    expect(completeEngineLines([lines[0], { ...lines[0], multipv: 2 }, lines[2]], requirement)).toBeNull();
    expect(completeEngineLines([lines[0], lines[1], { ...lines[2], moveUci: 'a2a3', pvUci: ['a2a3'] }], requirement)).toBeNull();
    expect(completeEngineLines([lines[0], lines[1], { ...lines[2], scoreCpWhite: undefined }], requirement)).toBeNull();
    expect(completeEngineLines([lines[0], lines[1], { ...lines[2], depth: 19 }], requirement)).toBeNull();
    expect(completeEngineLines([lines[0], lines[1], { ...lines[2], depth: 19 }], { ...requirement, minimumSecondaryDepth: undefined })).not.toBeNull();
    expect(completeEngineLines(lines.slice(0, 1), { ...requirement, legalMoves: new Set(['e2e4']) })).not.toBeNull();
    expect(completeEngineLines([], { ...requirement, legalMoves: new Set() })).toBeNull();
  });

  it('rejects stored lines whose explicit root contradicts the PV root', () => {
    expect(normalizeStoredEngineLines([
      { multipv: 1, depth: 18, moveUci: 'e2e4', scoreCpWhite: 500, pvUci: ['d2d4', 'd7d5'] },
      { multipv: 2, depth: 18, moveUci: 'g1f3', scoreCpWhite: 20, pvUci: ['g1f3', 'g8f6'] },
    ])).toEqual([
      { multipv: 2, depth: 18, moveUci: 'g1f3', scoreCpWhite: 20, pvUci: ['g1f3', 'g8f6'] },
    ]);
  });
});

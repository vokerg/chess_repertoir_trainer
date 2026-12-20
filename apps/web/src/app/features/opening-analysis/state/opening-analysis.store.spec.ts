import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { PositionAnalysisCacheService } from '../../../shared/chess/engine/position-analysis-cache.service';
import { EngineAnalysis } from '../../../shared/chess/engine/stockfish-analysis.service';
import { emptyImportedGameFacets } from '../../../shared/games/game.models';
import { PositionGameMovesApiService } from '../../../shared/games/position-moves/position-game-moves-api.service';
import {
  OpeningAnalysisBreakdownsResponse,
  OpeningAnalysisPerformanceResponse,
  OpeningAnalysisResponse,
  OpeningAnalysisTopGamesResponse,
} from '../../../shared/games/position-moves/position-game-moves.models';
import { OpeningAnalysisStore } from './opening-analysis.store';

const EMPTY_ENGINE: EngineAnalysis = {
  fen: '',
  running: false,
  ready: false,
  error: null,
  bestMove: null,
  lines: [],
};

describe('OpeningAnalysisStore', () => {
  let store: OpeningAnalysisStore;
  let api: jasmine.SpyObj<PositionGameMovesApiService>;
  let positionAnalysis: jasmine.SpyObj<PositionAnalysisCacheService>;
  let engineState: BehaviorSubject<EngineAnalysis>;

  beforeEach(() => {
    api = jasmine.createSpyObj<PositionGameMovesApiService>('PositionGameMovesApiService', [
      'getFacets',
      'getAnalysis',
      'getPerformance',
      'getTopGames',
      'getBreakdowns',
    ]);
    engineState = new BehaviorSubject<EngineAnalysis>(EMPTY_ENGINE);
    positionAnalysis = jasmine.createSpyObj<PositionAnalysisCacheService>(
      'PositionAnalysisCacheService',
      ['analyzeInteractiveRichPosition', 'stop'],
      { state$: engineState.asObservable() },
    );

    api.getFacets.and.returnValue(of(emptyImportedGameFacets()));
    api.getAnalysis.and.returnValue(of(coreResponse('startpos', 1)));
    api.getPerformance.and.returnValue(of(performanceResponse('startpos', 1)));
    api.getTopGames.and.returnValue(of(topGamesResponse('startpos', 1)));
    api.getBreakdowns.and.returnValue(of(breakdownsResponse('startpos', 1)));

    TestBed.configureTestingModule({
      providers: [
        OpeningAnalysisStore,
        { provide: PositionGameMovesApiService, useValue: api },
        { provide: PositionAnalysisCacheService, useValue: positionAnalysis },
      ],
    });
    store = TestBed.inject(OpeningAnalysisStore);
  });

  it('defaults to My performance, keeps engine visible, and does not load imported panels for public tabs', () => {
    expect(store.activeEvidenceTab()).toBe('performance');
    expect(store.engineVisible()).toBeTrue();

    store.selectEvidenceTab('masters');
    store.selectEvidenceTab('peers');

    expect(store.activeEvidenceTab()).toBe('peers');
    expect(api.getPerformance).not.toHaveBeenCalled();
    expect(api.getTopGames).not.toHaveBeenCalled();

    store.toggleEngine();

    expect(store.engineVisible()).toBeFalse();
    expect(positionAnalysis.stop).not.toHaveBeenCalled();
    expect(positionAnalysis.analyzeInteractiveRichPosition).not.toHaveBeenCalled();
  });

  it('loads the active evidence tab and requests last games only when selected', async () => {
    await store.refresh();

    expect(api.getAnalysis).toHaveBeenCalledTimes(1);
    expect(api.getPerformance).toHaveBeenCalledTimes(1);
    expect(api.getTopGames).not.toHaveBeenCalled();
    expect(api.getBreakdowns).toHaveBeenCalledTimes(1);
    expect(store.analysis()?.nextMoves[0].moveUci).toBe('e2e4');
    expect(store.performance()?.sample.games).toBe(1);
    expect(store.openingBreakdowns()[0].name).toBe("King's Pawn Game");
    expect(positionAnalysis.analyzeInteractiveRichPosition).toHaveBeenCalledWith(store.currentFen(), { useLichess: true });

    store.selectEvidenceTab('last-games');
    await flushPromises();

    expect(api.getTopGames).toHaveBeenCalledTimes(1);
    expect(store.topGames()[0].id).toBe(1);

    store.toggleTagFilter(104);
    await flushPromises();

    expect(api.getPerformance).toHaveBeenCalledTimes(1);
    expect(api.getTopGames).toHaveBeenCalledTimes(2);

    store.selectEvidenceTab('performance');
    await flushPromises();

    expect(api.getPerformance).toHaveBeenCalledTimes(2);
  });

  it('starts the engine lookup without waiting for the core position response', async () => {
    const pending = deferred<OpeningAnalysisResponse>();
    api.getAnalysis.and.returnValue(pending.observable);
    const refresh = store.refresh();
    expect(store.loading()).toBeTrue();
    expect(positionAnalysis.analyzeInteractiveRichPosition).toHaveBeenCalledOnceWith(store.currentFen(), { useLichess: true });
    expect(api.getPerformance).toHaveBeenCalled();
    pending.next(coreResponse('startpos', 1));
    await refresh;
    expect(positionAnalysis.analyzeInteractiveRichPosition).toHaveBeenCalledTimes(1);
  });

  it('does not request new engine analysis for filter changes on an already resolved position', async () => {
    await store.refresh();
    engineState.next({ ...EMPTY_ENGINE, fen: store.currentFen(), ready: true });
    store.toggleTagFilter(104);
    await flushPromises();
    expect(positionAnalysis.analyzeInteractiveRichPosition).toHaveBeenCalledTimes(1);
  });

  it('defers engine lookup while the widget is hidden and starts it when shown', async () => {
    store.toggleEngine();
    await store.refresh();
    expect(positionAnalysis.analyzeInteractiveRichPosition).not.toHaveBeenCalled();
    store.toggleEngine();
    expect(positionAnalysis.analyzeInteractiveRichPosition).toHaveBeenCalledOnceWith(store.currentFen(), { useLichess: true });
  });

  it('requests all ratings consistently and asks for coverage only on the core request', async () => {
    await store.refresh();

    const coreQuery = new URLSearchParams(api.getAnalysis.calls.mostRecent().args[0]);
    expect(coreQuery.get('userColor')).toBe('WHITE');
    expect(coreQuery.get('speedCategory')).toBe('blitz,rapid');
    expect(coreQuery.get('includeUnrated')).toBe('true');
    expect(coreQuery.has('rated')).toBeFalse();
    expect(coreQuery.get('includeCoverage')).toBe('true');

    const performanceQuery = new URLSearchParams(api.getPerformance.calls.mostRecent().args[0]);
    expect(performanceQuery.get('includeUnrated')).toBe('true');
    expect(performanceQuery.has('includeCoverage')).toBeFalse();

    store.setFilters({ ...store.filters(), rated: 'false' });
    await store.refresh();
    const casualQuery = new URLSearchParams(api.getAnalysis.calls.mostRecent().args[0]);
    expect(casualQuery.get('rated')).toBe('false');
    expect(casualQuery.has('includeUnrated')).toBeFalse();
  });

  it('does not start a duplicate performance request while one is already running', async () => {
    const pendingPerformance = deferred<OpeningAnalysisPerformanceResponse>();
    api.getPerformance.and.returnValue(pendingPerformance.observable);

    void store.refresh();
    store.selectEvidenceTab('masters');
    store.selectEvidenceTab('performance');

    expect(api.getPerformance).toHaveBeenCalledTimes(1);

    pendingPerformance.next(performanceResponse('startpos', 1));
    await flushPromises();
    expect(store.performance()?.sample.games).toBe(1);
  });

  it('invalidates an old performance request when the position refreshes on another tab', async () => {
    const stalePerformance = deferred<OpeningAnalysisPerformanceResponse>();
    api.getPerformance.and.returnValues(
      stalePerformance.observable,
      of(performanceResponse('fresh', 2)),
    );

    await store.refresh();
    store.selectEvidenceTab('masters');
    await store.refresh();

    stalePerformance.next(performanceResponse('stale', 1));
    await flushPromises();
    expect(store.performance()).toBeNull();

    store.selectEvidenceTab('performance');
    await flushPromises();

    expect(api.getPerformance).toHaveBeenCalledTimes(2);
    expect(store.performance()?.sample.games).toBe(2);
  });

  it('does not let stale core or panel responses overwrite newer state', async () => {
    const firstCore = deferred<OpeningAnalysisResponse>();
    const firstPerformance = deferred<OpeningAnalysisPerformanceResponse>();
    const firstBreakdowns = deferred<OpeningAnalysisBreakdownsResponse>();
    const secondCore = deferred<OpeningAnalysisResponse>();
    const secondPerformance = deferred<OpeningAnalysisPerformanceResponse>();
    const secondBreakdowns = deferred<OpeningAnalysisBreakdownsResponse>();

    api.getAnalysis.and.returnValues(firstCore.observable, secondCore.observable);
    api.getPerformance.and.returnValues(firstPerformance.observable, secondPerformance.observable);
    api.getBreakdowns.and.returnValues(firstBreakdowns.observable, secondBreakdowns.observable);

    const firstRefresh = store.refresh();
    const secondRefresh = store.refresh();

    firstCore.next(coreResponse('stale', 1));
    firstPerformance.next(performanceResponse('stale', 1));
    firstBreakdowns.next(breakdownsResponse('stale', 1));
    await Promise.resolve();

    secondCore.next(coreResponse('fresh', 2));
    secondPerformance.next(performanceResponse('fresh', 2));
    secondBreakdowns.next(breakdownsResponse('fresh', 2));
    await Promise.all([firstRefresh, secondRefresh]);

    expect(store.analysis()?.fen).toBe('fresh');
    expect(store.performance()?.sample.games).toBe(2);
    expect(store.topGames()).toEqual([]);
    expect(store.openingBreakdowns()[0].games).toBe(2);
  });

  it('navigates to an earlier ply with one refresh and preserves undo history', async () => {
    store.playBoardMove('e2e4');
    store.playBoardMove('e7e5');
    await flushPromises();
    const firstPosition = store.history()[0].fenAfter;
    api.getAnalysis.calls.reset();

    store.goToPly(1);
    await flushPromises();

    expect(store.history().map((move) => move.uci)).toEqual(['e2e4']);
    expect(store.currentFen()).toBe(firstPosition);
    expect(store.lastMove()).toEqual({ from: 'e2', to: 'e4' });
    expect(api.getAnalysis).toHaveBeenCalledTimes(1);

    store.goBack();
    await flushPromises();

    expect(store.history()).toEqual([]);
    expect(api.getAnalysis).toHaveBeenCalledTimes(2);
  });

  it('applies exact opening-name filters and toggles tag filters', () => {
    const opening = {
      name: 'Sicilian Defense',
      games: 5,
      wdl: { wins: 3, draws: 1, losses: 1 },
    };
    store.selectOpeningFilter(opening);
    expect(store.filters().openingNameExact).toBe('Sicilian Defense');
    expect(store.filters().openingName).toBe('Sicilian Defense');

    store.toggleTagFilter(104);
    store.toggleTagFilter(137);
    expect(store.filters().tagCodes).toEqual([104, 137]);

    store.selectOpeningFilter(opening);
    store.toggleTagFilter(104);
    expect(store.filters().openingNameExact).toBe('');
    expect(store.filters().openingName).toBe('');
    expect(store.filters().tagCodes).toEqual([137]);
  });
});

function coreResponse(fen: string, id: number): OpeningAnalysisResponse {
  return {
    fen,
    normalizedFen: fen,
    bookOpening: null,
    sideToMove: 'WHITE',
    fullMoveNumber: 1,
    ratedOnly: true,
    occurrences: id,
    games: { total: id, wins: id, draws: 0, losses: 0, scorePct: 100 },
    nextMoves: [{
      moveUci: 'e2e4',
      moveSan: 'e4',
      fenAfter: 'after',
      side: 'WHITE',
      moveNumber: 1,
      occurrences: id,
      games: { total: id, wins: id, draws: 0, losses: 0, scorePct: 100 },
      gameCount: id,
      moveSharePercent: 100,
      scoreDeltaVsPositionPercent: 0,
      lastPlayedAt: null,
      personalContext: {
        policyVersion: '2026-08-personal-move-v1',
        familiarity: 'RARE',
        resultContext: 'INSUFFICIENT',
        resultSampleQualified: false,
      },
    }],
    appliedFilters: appliedFilters(fen),
  };
}

function performanceResponse(fen: string, games: number): OpeningAnalysisPerformanceResponse {
  return {
    fen,
    normalizedFen: fen,
    performance: {
      sample: { games, taggedGames: 0 },
      wdl: { total: games, wins: games, draws: 0, losses: 0, scorePct: 100 },
      tags: [],
      buckets: [],
    },
    appliedFilters: appliedFilters(fen),
  };
}

function topGamesResponse(fen: string, id: number): OpeningAnalysisTopGamesResponse {
  return {
    fen,
    normalizedFen: fen,
    topGames: [{
      id,
      provider: 'LICHESS',
      endedAt: null,
      speedCategory: 'rapid',
      white: { username: 'White', rating: 1500 },
      black: { username: 'Black', rating: 1510 },
      resultForUser: 'WIN',
      opening: { eco: 'C20', name: "King's Pawn Game" },
      moveNumber: 1,
      nextMoveUci: 'e2e4',
      nextMoveSan: 'e4',
    }],
    appliedFilters: appliedFilters(fen, 10),
  };
}

function appliedFilters(fen: string, limit = 50): OpeningAnalysisResponse['appliedFilters'] {
  return {
    fen,
    normalizedFen: fen,
    rated: true,
    sort: 'endedAtDesc',
    limit,
  };
}

function breakdownsResponse(fen: string, games: number): OpeningAnalysisBreakdownsResponse {
  return {
    fen,
    normalizedFen: fen,
    openings: [{
      name: "King's Pawn Game",
      games,
      wdl: { wins: games, draws: 0, losses: 0 },
    }],
    appliedFilters: {},
  };
}

function deferred<T>() {
  let observer: { next: (value: T) => void; complete: () => void } | null = null;
  const observable = new Observable<T>((subscriber) => {
    observer = {
      next: (value) => {
        subscriber.next(value);
        subscriber.complete();
      },
      complete: () => subscriber.complete(),
    };
  });
  return {
    observable,
    next(value: T) {
      observer?.next(value);
      observer?.complete();
    },
  };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { encodeNormalizedFenCompact, normalizeFenForPosition } from 'chess-domain';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import prismaModule from '../../dist/prisma.js';
import analysisModule from '../../dist/modules/analysis/analysis.routes.js';
import { PositionAnalysisService } from '../../dist/modules/analysis/position-analysis.service.js';
import { lichessCloudEvaluationClient } from '../../dist/modules/analysis/lichess-cloud-evaluation.client.js';

const prisma = prismaModule.default;
const originalFetch = lichessCloudEvaluationClient.fetchPosition;
const fens = [
  '8/8/8/8/8/8/4K3/7k w - - 0 1',
  '8/8/8/8/8/4K3/8/7k w - - 0 1',
  '8/8/8/8/4K3/8/8/7k w - - 0 1',
  '8/8/8/4K3/8/8/8/7k w - - 0 1',
  '8/8/4K3/8/8/8/8/7k w - - 0 1',
  '8/4K3/8/8/8/8/8/7k w - - 0 1',
  '4K3/8/8/8/8/8/8/7k w - - 0 1',
  '8/8/8/8/8/8/3K4/7k w - - 0 1',
  '8/8/8/8/8/3K4/8/7k w - - 0 1',
  '8/8/8/8/3K4/8/8/7k w - - 0 1',
];
const [upgradeFen, missFen, shallowFen, incompleteFen, retryFen, deepFen, concurrentFen, deepPartialFen, duplicateRankFen, concurrentMissFen] = fens;
const miss = { source: 'LICHESS_CLOUD', depth: null, knodes: null, positionAnalysis: null };
const calls = new Map();
let fetchResult = async (fen) => cloudHit(fen, 25);

function input(fen, depth, lineCount = 3) {
  const lines = new Chess(fen).moves({ verbose: true }).slice(0, lineCount).map((move, index) => {
    const uci = move.from + move.to + (move.promotion ?? '');
    return { multipv: index + 1, depth, moveUci: uci, scoreCpWhite: 10 - index, pvUci: [uci] };
  });
  return { fen, bestMoveUci: lines[0].moveUci, bestScoreCpWhite: 10, bestMateWhite: null, lines, persistenceMode: 'rich' };
}
function cloudHit(fen, depth, count = 3) {
  return { source: 'LICHESS_CLOUD', depth, knodes: 100, positionAnalysis: { ...input(fen, depth, count), normalizedFen: normalizeFenForPosition(fen) } };
}
function callCount(fen) { return calls.get(normalizeFenForPosition(fen)) ?? 0; }
async function cleanup() {
  await prisma.position.deleteMany({ where: { positionDataCompact: { in: fens.map((fen) => encodeNormalizedFenCompact(normalizeFenForPosition(fen))) } } });
}

lichessCloudEvaluationClient.fetchPosition = async (fen) => {
  const key = normalizeFenForPosition(fen);
  calls.set(key, callCount(fen) + 1);
  return fetchResult(fen);
};
const app = Fastify();
app.setValidatorCompiler(validatorCompiler);
app.setSerializerCompiler(serializerCompiler);
app.decorateRequest('auth', null);
app.addHook('onRequest', async (request) => { request.auth = { userId: 1, provider: 'dev', externalSubject: 'cloud-lookup-test' }; });
await app.register(analysisModule);

try {
  await cleanup();
  await PositionAnalysisService.storePositionSearch(input(upgradeFen, 18));
  const url = '/api/position-analysis?fen=' + encodeURIComponent(upgradeFen);
  for (const suffix of ['', '&useLichess=false']) {
    const response = await app.inject(url + suffix);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().positionAnalysis.lines[0].depth, 18);
  }
  assert.equal(callCount(upgradeFen), 0);
  const invalid = await app.inject(url + '&useLichess=yes');
  assert.equal(invalid.statusCode, 400);
  assert.equal(callCount(upgradeFen), 0);
  const upgrade = await app.inject(url + '&useLichess=true');
  assert.equal(upgrade.statusCode, 200, upgrade.body);
  assert.equal(upgrade.headers['cache-control'], 'private, no-store');
  assert.equal(upgrade.json().positionAnalysis.lines[0].depth, 25);
  assert.equal(callCount(upgradeFen), 1);
  assert.equal((await PositionAnalysisService.getPositionAnalysis(upgradeFen)).lines[0].depth, 25);
  const equivalentFen = normalizeFenForPosition(upgradeFen) + ' 4 20';
  assert.equal((await PositionAnalysisService.getPositionAnalysis(equivalentFen, true)).fen, equivalentFen);
  assert.equal(callCount(upgradeFen), 1);

  await PositionAnalysisService.storePositionSearch(input(deepFen, 20));
  assert.equal((await PositionAnalysisService.getPositionAnalysis(deepFen, true)).lines[0].depth, 20);
  assert.equal(callCount(deepFen), 0);

  await PositionAnalysisService.storePositionSearch(input(deepPartialFen, 40, 1));
  const repaired = await PositionAnalysisService.getPositionAnalysis(deepPartialFen, true);
  assert.equal(repaired.lines.length, 3, 'a complete cloud evaluation can repair deeper partial analysis');
  assert.equal(repaired.lines[0].depth, 25);
  assert.equal((await PositionAnalysisService.getPositionAnalysis(deepPartialFen)).lines.length, 3);
  await PositionAnalysisService.getPositionAnalysis(deepPartialFen, true);
  assert.equal(callCount(deepPartialFen), 1);

  const duplicateRanks = input(duplicateRankFen, 30);
  duplicateRanks.lines = duplicateRanks.lines.map((line) => ({ ...line, multipv: 1 }));
  await PositionAnalysisService.storePositionSearch(duplicateRanks);
  assert.deepEqual((await PositionAnalysisService.getPositionAnalysis(duplicateRankFen, true)).lines.map((line) => line.multipv), [1, 2, 3]);
  assert.equal(callCount(duplicateRankFen), 1);

  fetchResult = async () => miss;
  assert.equal(await PositionAnalysisService.getPositionAnalysis(missFen, true), null);
  assert.equal(await PositionAnalysisService.getPositionAnalysis(normalizeFenForPosition(missFen) + ' 3 12', true), null);
  assert.equal(callCount(missFen), 1);
  assert.equal(await prisma.position.findUnique({ where: { positionDataCompact: encodeNormalizedFenCompact(normalizeFenForPosition(missFen)) } }), null);
  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 91 * 24 * 60 * 60 * 1000;
    fetchResult = async (fen) => cloudHit(fen, 25);
    assert.equal((await PositionAnalysisService.getPositionAnalysis(missFen, true)).lines[0].depth, 25);
    assert.equal(callCount(missFen), 2, 'negative cache entries become eligible for gradual enrichment');
  } finally {
    Date.now = originalNow;
  }

  await PositionAnalysisService.storePositionSearch(input(shallowFen, 18));
  fetchResult = async (fen) => cloudHit(fen, 19);
  assert.equal((await PositionAnalysisService.getPositionAnalysis(shallowFen, true)).lines[0].depth, 18);
  assert.equal((await PositionAnalysisService.getPositionAnalysis(shallowFen, true)).lines[0].depth, 18);
  assert.equal(callCount(shallowFen), 1);

  fetchResult = async (fen) => cloudHit(fen, 30, 2);
  assert.equal(await PositionAnalysisService.getPositionAnalysis(incompleteFen, true), null);
  assert.equal(await PositionAnalysisService.getPositionAnalysis(incompleteFen, true), null);
  assert.equal(callCount(incompleteFen), 1);

  fetchResult = async () => { throw new Error('Temporary upstream failure'); };
  assert.equal(await PositionAnalysisService.getPositionAnalysis(retryFen, true), null);
  fetchResult = async (fen) => cloudHit(fen, 25);
  assert.equal((await PositionAnalysisService.getPositionAnalysis(retryFen, true)).lines.length, 3);
  assert.equal(callCount(retryFen), 2);

  let release;
  let started;
  const waiting = new Promise((resolve) => { release = resolve; });
  const lookupStarted = new Promise((resolve) => { started = resolve; });
  fetchResult = async (fen) => { started(); await waiting; return cloudHit(fen, 25); };
  const first = PositionAnalysisService.getPositionAnalysis(concurrentFen, true);
  await lookupStarted;
  const secondFen = normalizeFenForPosition(concurrentFen) + ' 3 10';
  const second = PositionAnalysisService.getPositionAnalysis(secondFen, true);
  // Simulate local analysis finishing while the cloud request is in flight.
  await PositionAnalysisService.storePositionSearch(input(concurrentFen, 30));
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.id, b.id);
  assert.equal(a.lines[0].depth, 30);
  assert.equal(b.fen, secondFen);
  assert.equal(callCount(concurrentFen), 1);

  let releaseMiss;
  let startedMiss;
  const waitingMiss = new Promise((resolve) => { releaseMiss = resolve; });
  const missStarted = new Promise((resolve) => { startedMiss = resolve; });
  fetchResult = async () => { startedMiss(); await waitingMiss; return miss; };
  const pendingMiss = PositionAnalysisService.getPositionAnalysis(concurrentMissFen, true);
  await missStarted;
  await PositionAnalysisService.storePositionSearch(input(concurrentMissFen, 30));
  releaseMiss();
  assert.equal((await pendingMiss).lines[0].depth, 30, 'a concurrent local write must be returned even when Lichess misses');

  // The single and bulk writers must retain the deeper row regardless of lock acquisition order.
  await Promise.all([
    PositionAnalysisService.storePositionSearch(input(concurrentFen, 32)),
    PositionAnalysisService.storePositionSearches([input(concurrentFen, 35)]),
  ]);
  assert.equal((await PositionAnalysisService.getPositionAnalysis(concurrentFen)).lines[0].depth, 35);

  console.log('Position analysis opt-in, quality threshold, persistence, misses, retries and concurrent lookups passed.');
} finally {
  lichessCloudEvaluationClient.fetchPosition = originalFetch;
  await app.close();
  await cleanup();
  await prisma.$disconnect();
}

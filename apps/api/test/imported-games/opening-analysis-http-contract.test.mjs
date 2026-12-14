import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { encodeNormalizedFenCompact, encodeUciMove } from 'chess-domain';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import {
  openingAnalysisCoreResponseSchema,
  openingAnalysisPerformanceResponseSchema,
  openingAnalysisTopGamesResponseSchema,
} from '@chess-trainer/contracts/imported-games';
import prismaModule from '../../dist/prisma.js';
import importedGamesModule from '../../dist/modules/imported-games/imported-games.routes.js';

const prisma = prismaModule.default;
const suffix = randomUUID();
let userId;
let app;

try {
  const user = await prisma.appUser.create({
    data: {
      displayName: 'Opening analysis HTTP contract test',
      authProvider: 'test',
      authSubject: `opening-http-contract-${suffix}`,
      email: `opening-http-contract-${suffix}@example.test`,
    },
  });
  userId = user.id;

  app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (request) => {
    request.auth = {
      userId,
      provider: 'dev',
      externalSubject: `opening-http-contract-${suffix}`,
    };
  });
  await app.register(importedGamesModule);

  const from = '2026-08-01T00:00:00.000Z';
  const query = `fen=startpos&from=${encodeURIComponent(from)}`;

  const coreResponse = await app.inject({ method: 'GET', url: `/api/opening-analysis?${query}` });
  assert.equal(coreResponse.statusCode, 200);
  const core = openingAnalysisCoreResponseSchema.parse(coreResponse.json());
  assert.equal(core.appliedFilters.from, from);
  assert.equal(core.appliedFilters.rated, true);
  assert.equal(core.appliedFilters.sort, 'endedAtDesc');
  assert.equal(core.appliedFilters.limit, 50);

  const performanceResponse = await app.inject({
    method: 'GET',
    url: `/api/opening-analysis/performance?${query}`,
  });
  assert.equal(performanceResponse.statusCode, 200);
  const performance = openingAnalysisPerformanceResponseSchema.parse(performanceResponse.json());
  assert.equal(performance.appliedFilters.from, from);
  assert.equal(performance.appliedFilters.rated, true);
  assert.equal(performance.appliedFilters.limit, 50);

  const topGamesResponse = await app.inject({
    method: 'GET',
    url: `/api/opening-analysis/top-games?${query}&limit=10`,
  });
  assert.equal(topGamesResponse.statusCode, 200);
  const topGames = openingAnalysisTopGamesResponseSchema.parse(topGamesResponse.json());
  assert.equal(topGames.appliedFilters.from, from);
  assert.equal(topGames.appliedFilters.rated, true);
  assert.equal(topGames.appliedFilters.limit, 10);

  assert.equal(core.coverage, undefined);

  const account = await prisma.externalAccount.create({
    data: { userId, provider: 'LICHESS', username: `opening-coverage-${suffix}` },
  });
  const positionDataCompact = encodeNormalizedFenCompact(
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -',
  );
  const position = await prisma.position.upsert({
    where: { positionDataCompact },
    create: { positionDataCompact },
    update: {},
  });
  const gameData = {
    userId,
    accountId: account.id,
    provider: 'LICHESS',
    userColor: 'WHITE',
    speedCategory: 'blitz',
    endedAt: new Date('2026-08-03T00:00:00.000Z'),
  };
  await prisma.importedGame.create({
    data: {
      ...gameData,
      providerGameId: `casual-indexed-${suffix}`,
      rated: false,
      plies: { create: { positionId: position.id, plyNumber: 1, moveCode: encodeUciMove('e2e4') } },
    },
  });
  await prisma.importedGame.createMany({
    data: [
      { ...gameData, providerGameId: `rated-unindexed-${suffix}`, rated: true, resultForUser: 'WIN' },
      { ...gameData, providerGameId: `other-color-${suffix}`, userColor: 'BLACK', rated: true },
    ],
  });

  const coverageUrl = `/api/opening-analysis?${query}&includeCoverage=true&userColor=WHITE&speedCategory=blitz,rapid`;
  const coverageResponse = await app.inject(`${coverageUrl}&includeUnrated=true`);
  assert.equal(coverageResponse.statusCode, 200);
  const allRatings = openingAnalysisCoreResponseSchema.parse(coverageResponse.json());
  assert.equal(allRatings.appliedFilters.rated, undefined);
  assert.equal(allRatings.ratedOnly, false);
  assert.equal(allRatings.games.total, 0);
  assert.equal(allRatings.nextMoves[0].gameCount, 1);
  assert.deepEqual(allRatings.coverage, {
    matchingGames: 2,
    gamesWithoutIndexedMoves: 1,
    gamesInPosition: 1,
  });

  const ratedCoverage = await app.inject(`${coverageUrl}&includeUnrated=true&rated=true`);
  assert.equal(ratedCoverage.statusCode, 200);
  assert.deepEqual(ratedCoverage.json().coverage, {
    matchingGames: 1,
    gamesWithoutIndexedMoves: 1,
    gamesInPosition: 0,
  });

  console.log('Opening analysis HTTP contract tests passed.');
} finally {
  if (app) await app.close();
  if (userId) await prisma.appUser.delete({ where: { id: userId } });
  await prisma.$disconnect();
}

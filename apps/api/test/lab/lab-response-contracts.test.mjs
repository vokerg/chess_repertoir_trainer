import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  topOpponentsResponseSchema,
  tacticalDetectionListResponseSchema,
  tacticalDetectionRunResponseSchema,
  trainingLogResponseSchema,
} from '@chess-trainer/contracts/lab';
import prismaModule from '../../dist/prisma.js';
import { getTopOpponents } from '../../dist/modules/lab/top-opponents/top-opponents.service.js';
import {
  tacticalDetectionListSchema,
  tacticalDetectionRunSchema,
} from '../../dist/modules/lab/tactical-detections/tactical-detection.schema.js';
import {
  getTacticalDetections,
  runTacticalDetection,
} from '../../dist/modules/lab/tactical-detections/tactical-detection.service.js';
import { trainingLogQuerySchema } from '../../dist/modules/lab/training-log/training-log.schema.js';
import { getTrainingLog } from '../../dist/modules/lab/training-log/training-log.service.js';

const prisma = prismaModule.default;
const suffix = randomUUID();
let userId;

try {
  const user = await prisma.appUser.create({
    data: { displayName: `lab-contract-${suffix}` },
  });
  userId = user.id;

  const trainingLog = await getTrainingLog(
    userId,
    trainingLogQuerySchema.parse({ limit: 10 }),
  );
  assert.deepEqual(trainingLog, { items: [] });
  assert.deepEqual(trainingLogResponseSchema.parse(trainingLog), trainingLog);

  const tacticalList = await getTacticalDetections(
    userId,
    tacticalDetectionListSchema.parse({ limit: 10 }),
  );
  assert.deepEqual(tacticalList.items, []);
  assert.equal(typeof tacticalList.from, 'string');
  assert.equal(typeof tacticalList.to, 'string');
  assert.deepEqual(tacticalDetectionListResponseSchema.parse(tacticalList), tacticalList);

  const gameTacticalList = await getTacticalDetections(
    userId,
    tacticalDetectionListSchema.parse({ gameId: 2_147_483_647, limit: 10 }),
  );
  assert.equal(gameTacticalList.from, null);
  assert.equal(gameTacticalList.to, null);
  assert.deepEqual(gameTacticalList.items, []);
  assert.deepEqual(
    tacticalDetectionListResponseSchema.parse(gameTacticalList),
    gameTacticalList,
  );

  const tacticalRun = await runTacticalDetection(
    userId,
    tacticalDetectionRunSchema.parse({ force: false }),
  );
  assert.equal(tacticalRun.scannedGames, 0);
  assert.equal(tacticalRun.skippedAlreadyProcessedGames, 0);
  assert.equal(tacticalRun.processedGames, 0);
  assert.equal(tacticalRun.detectionsInserted, 0);
  assert.equal(tacticalRun.missedShots, 0);
  assert.equal(tacticalRun.punishedOpponentBlunders, 0);
  assert.equal(tacticalRun.userBlunders, 0);
  assert.deepEqual(tacticalDetectionRunResponseSchema.parse(tacticalRun), tacticalRun);

  const [first, second, chessCom] = await Promise.all([
    prisma.externalAccount.create({ data: { userId, provider: 'LICHESS', username: 'first' } }),
    prisma.externalAccount.create({ data: { userId, provider: 'LICHESS', username: 'second' } }),
    prisma.externalAccount.create({ data: { userId, provider: 'CHESS_COM', username: 'third' } }),
  ]);
  const games = [
    [first, 'Peer'], [first, 'peer'], [second, 'Peer'],
    [chessCom, 'Peer'], [chessCom, 'Peer'],
    [first, 'one-off'], [first, null], [first, ''],
    ...Array.from({ length: 205 }, (_, i) => [[first, `repeat-${i}`], [first, `repeat-${i}`]]).flat(),
  ];
  await prisma.importedGame.createMany({
    data: games.map(([account, opponentUsername]) => ({
      userId, accountId: account.id, provider: account.provider,
      providerGameId: randomUUID(), opponentUsername,
    })),
  });

  const opponents = await getTopOpponents(userId);
  assert.equal(opponents.items.length, 207);
  const topOpponent = opponents.items[0];
  assert.ok(['Peer', 'peer'].includes(topOpponent.opponentUsername));
  assert.deepEqual({ ...topOpponent, opponentUsername: topOpponent.opponentUsername.toLowerCase() }, {
    provider: 'LICHESS', opponentUsername: 'peer', games: 3,
    accounts: [
      { accountId: first.id, username: 'first', games: 2 },
      { accountId: second.id, username: 'second', games: 1 },
    ],
  });
  assert.deepEqual(opponents.items.find((item) => item.provider === 'CHESS_COM'), {
    provider: 'CHESS_COM', opponentUsername: 'Peer', games: 2,
    accounts: [{ accountId: chessCom.id, username: 'third', games: 2 }],
  });
  assert.deepEqual(topOpponentsResponseSchema.parse(opponents), opponents);
  assert.deepEqual((await getTopOpponents(userId, 1)).items, opponents.items.slice(0, 1));

  console.log('Lab response service contract tests passed.');
} finally {
  if (userId) await prisma.appUser.delete({ where: { id: userId } });
  await prisma.$disconnect();
}

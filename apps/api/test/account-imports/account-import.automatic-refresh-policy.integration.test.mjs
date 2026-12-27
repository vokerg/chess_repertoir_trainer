import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import prismaModule from '../../dist/prisma.js';
import { canonicalizeAccountImportScope } from '../../dist/modules/account-imports/account-import.scope.js';
import { AccountImportService } from '../../dist/modules/account-imports/account-import.service.js';
import { AccountImportAutomaticRefreshRepository } from '../../dist/modules/account-imports/account-import.automatic-refresh.repository.prisma.js';

const prisma = prismaModule.default;
const suffix = randomUUID();
const scope = { variant: 'STANDARD', speeds: ['BULLET', 'BLITZ', 'RAPID'], rated: 'BOTH' };
const canonical = canonicalizeAccountImportScope(scope);
const HOUR = 60 * 60 * 1_000;
const MINUTE = 60 * 1_000;
const NOW = new Date('2026-08-31T18:00:00.000Z');
let userId;

try {
  const user = await prisma.appUser.create({
    data: {
      displayName: 'ONB-025 automatic policy',
      authProvider: 'test',
      authSubject: `onb-025-policy-${suffix}`,
    },
  });
  userId = user.id;

  const fresh = await createCoveredAccount(user.id, 'fresh', 23 * HOUR);
  const freshDecision = await evaluate(user.id, fresh.account.id);
  assert.equal(freshDecision.kind, 'fresh');
  assert.equal(
    freshDecision.nextEligibleAt.toISOString(),
    new Date(NOW.getTime() + HOUR).toISOString(),
  );

  const boundary = await createCoveredAccount(user.id, 'boundary', 24 * HOUR);
  const boundaryDecision = await evaluate(user.id, boundary.account.id);
  assert.equal(boundaryDecision.kind, 'accepted');
  assert.equal(boundaryDecision.run.mode, 'INCREMENTAL_FORWARD');
  assert.equal(boundaryDecision.run.priority, 10);

  const oldAutomatic = await createCoveredAccount(user.id, 'long-absence-auto', 200 * 24 * HOUR);
  const oldAutomaticDecision = await evaluate(user.id, oldAutomatic.account.id);
  assert.equal(oldAutomaticDecision.kind, 'accepted');
  assert.equal(oldAutomaticDecision.run.mode, 'INCREMENTAL_FORWARD');
  assert.equal(oldAutomaticDecision.run.requestedFrom.toISOString(), oldAutomatic.coverage.coveredThrough.toISOString());
  assert.equal(oldAutomaticDecision.run.requestedTo.toISOString(), NOW.toISOString());

  const oldManual = await createCoveredAccount(user.id, 'long-absence-manual', 200 * 24 * HOUR);
  const manualForward = await AccountImportService.createNormalRefreshForUser(user.id, oldManual.account.id, NOW);
  assert.equal(manualForward.importRun.mode, 'INCREMENTAL_FORWARD');
  assert.equal(manualForward.importRun.requestedFrom, oldManual.coverage.coveredThrough.toISOString());
  assert.equal(manualForward.importRun.requestedTo, NOW.toISOString());

  const cursor = new Date('2026-01-15T00:00:00.000Z');
  const noCoverage = await prisma.externalAccount.create({
    data: {
      userId: user.id,
      provider: 'CHESS_COM',
      username: `onb-025-long-absence-no-coverage-${suffix}`,
      lastSyncAt: new Date('2026-02-01T00:00:00.000Z'),
      syncCursorTime: cursor,
    },
  });
  const manualInitial = await AccountImportService.createNormalRefreshForUser(user.id, noCoverage.id, NOW);
  assert.equal(manualInitial.importRun.mode, 'BOUNDED_INITIAL');
  assert.equal(manualInitial.importRun.requestedFrom, cursor.toISOString());
  assert.equal(manualInitial.importRun.requestedTo, NOW.toISOString());

  const brandNew = await prisma.externalAccount.create({
    data: { userId: user.id, provider: 'LICHESS', username: `onb-025-new-${suffix}` },
  });
  const brandNewInitial = await AccountImportService.createNormalRefreshForUser(user.id, brandNew.id, NOW);
  assert.equal(brandNewInitial.importRun.requestedFrom, '2026-05-31T18:00:00.000Z');

  const throttled = await createCoveredAccount(user.id, 'throttled', 25 * HOUR);
  await createAutomaticFailure(user.id, throttled.account.id, NOW.getTime() - 20 * MINUTE);
  await createAutomaticFailure(user.id, throttled.account.id, NOW.getTime() - 9 * MINUTE);
  const throttledDecision = await evaluate(user.id, throttled.account.id, 5 * MINUTE, 20 * MINUTE);
  assert.equal(throttledDecision.kind, 'retryThrottled');
  assert.equal(
    throttledDecision.retryAt.toISOString(),
    new Date(NOW.getTime() + MINUTE).toISOString(),
  );

  const retryBoundary = await createCoveredAccount(user.id, 'retry-boundary', 25 * HOUR);
  await createAutomaticFailure(user.id, retryBoundary.account.id, NOW.getTime() - 20 * MINUTE);
  const retrySource = await createAutomaticFailure(
    user.id,
    retryBoundary.account.id,
    NOW.getTime() - 10 * MINUTE,
  );
  const retryDecision = await evaluate(
    user.id,
    retryBoundary.account.id,
    5 * MINUTE,
    20 * MINUTE,
  );
  assert.equal(retryDecision.kind, 'accepted');
  assert.equal(retryDecision.run.retryOfImportRunId, retrySource.id);
  assert.equal(retryDecision.run.priority, 10);

  const superseded = await createCoveredAccount(user.id, 'superseded-retry', 25 * HOUR);
  const automaticParent = await createAutomaticFailure(
    user.id,
    superseded.account.id,
    NOW.getTime() - 20 * MINUTE,
  );
  await createManualRetryFailure(user.id, automaticParent, NOW.getTime() - MINUTE);
  const supersededDecision = await evaluate(
    user.id,
    superseded.account.id,
    5 * MINUTE,
    20 * MINUTE,
  );
  assert.equal(supersededDecision.kind, 'accepted');
  assert.equal(
    supersededDecision.run.retryOfImportRunId,
    null,
    'a manual retry child supersedes the older automatic failure as retry authority',
  );
  const staleParentChildren = await prisma.importRun.count({
    where: { retryOfImportRunId: automaticParent.id },
  });
  assert.equal(
    staleParentChildren,
    1,
    'automatic bootstrap must not fork a second retry from a superseded automatic parent',
  );
} finally {
  if (userId !== undefined) await prisma.appUser.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
}

console.log('Automatic account refresh policy integration tests passed.');

async function evaluate(ownerId, accountId, retryBaseMs = 15 * MINUTE, retryMaxMs = 6 * HOUR) {
  return AccountImportAutomaticRefreshRepository.evaluateAndAccept(ownerId, accountId, {
    evaluatedAt: new Date(NOW.getTime()),
    cooldownMs: 24 * HOUR,
    retryBaseMs,
    retryMaxMs,
  });
}

async function createCoveredAccount(ownerId, label, successAgeMs) {
  const account = await prisma.externalAccount.create({
    data: {
      userId: ownerId,
      provider: 'LICHESS',
      username: `onb-025-${label}-${suffix}`,
      isActive: true,
    },
  });
  const completedAt = new Date(NOW.getTime() - successAgeMs);
  const coveredThrough = new Date(completedAt.getTime() - HOUR);
  const coveredFrom = new Date(coveredThrough.getTime() - 24 * HOUR);
  const createdAt = new Date(coveredFrom.getTime() - HOUR);
  const run = await prisma.importRun.create({
    data: {
      userId: ownerId,
      accountId: account.id,
      provider: account.provider,
      mode: 'INCREMENTAL_FORWARD',
      source: 'ACCOUNT_REFRESH',
      status: 'COMPLETED',
      scopeVersion: canonical.scopeVersion,
      scopeHash: canonical.scopeHash,
      scopeJson: canonical.scope,
      requestedFrom: coveredFrom,
      requestedTo: coveredThrough,
      priority: 100,
      completedAt,
      createdAt,
    },
  });
  const coverage = await prisma.accountImportCoverage.create({
    data: {
      accountId: account.id,
      scopeVersion: canonical.scopeVersion,
      scopeHash: canonical.scopeHash,
      scopeJson: canonical.scope,
      coveredFrom,
      coveredThrough,
      lastCompletedImportRunId: run.id,
      createdAt,
    },
  });
  return { account, coverage, run };
}

async function createAutomaticFailure(ownerId, accountId, completedAtMs) {
  const account = await prisma.externalAccount.findUniqueOrThrow({ where: { id: accountId } });
  const completedAt = new Date(completedAtMs);
  return prisma.importRun.create({
    data: {
      userId: ownerId,
      accountId,
      provider: account.provider,
      mode: 'INCREMENTAL_FORWARD',
      source: 'ACCOUNT_REFRESH',
      status: 'FAILED',
      scopeVersion: canonical.scopeVersion,
      scopeHash: canonical.scopeHash,
      scopeJson: canonical.scope,
      requestedFrom: new Date(completedAt.getTime() - HOUR),
      requestedTo: completedAt,
      priority: 10,
      completedAt,
      errorCode: 'PROVIDER_TEMPORARY',
      error: 'Temporary provider failure.',
    },
  });
}

async function createManualRetryFailure(ownerId, source, completedAtMs) {
  const account = await prisma.externalAccount.findUniqueOrThrow({ where: { id: source.accountId } });
  return prisma.importRun.create({
    data: {
      userId: ownerId,
      accountId: source.accountId,
      provider: account.provider,
      mode: source.mode,
      source: 'ACCOUNT_REFRESH',
      status: 'FAILED',
      scopeVersion: source.scopeVersion,
      scopeHash: source.scopeHash,
      scopeJson: source.scopeJson,
      requestedFrom: source.requestedFrom,
      requestedTo: source.requestedTo,
      retryOfImportRunId: source.id,
      priority: 100,
      completedAt: new Date(completedAtMs),
      errorCode: 'PROVIDER_TEMPORARY',
      error: 'Manual retry also failed.',
    },
  });
}

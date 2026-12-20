import { createHash } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  dataLifecycleActionSchema,
  dataLifecycleOperationStatusSchema,
  dataLifecycleTerminalResultSchema,
  type DataLifecycleAction,
  type DataLifecycleOperationStatus,
  type DataLifecycleTerminalResult,
} from '@chess-trainer/contracts/data-lifecycle';
import prisma from '../../prisma';
import {
  LifecycleHmacKeyring,
  hashOpaqueLifecycleToken,
  loadLifecycleIdentityKeyring,
} from './data-lifecycle.hmac';

const DELETED_IDENTITY_LOCK_NAMESPACE = 17_000_260;

class MissingDeletedIdentityKeyError extends Error {}

interface TombstoneRow {
  operationId: number;
}

interface ReceiptRow {
  id: number;
  action: string;
  status: string;
  terminalResult: string | null;
  completedAt: Date | null;
  receiptExpiresAt: Date | null;
}

export interface DataLifecycleReceiptStatus {
  operationId: number;
  action: DataLifecycleAction;
  status: DataLifecycleOperationStatus;
  terminalResult: DataLifecycleTerminalResult | null;
  completedAt: Date | null;
}

export class DeletedIdentityBlockedError extends Error {
  readonly code = 'DATA_LIFECYCLE_IDENTITY_DELETED' as const;

  constructor(readonly operationId: number) {
    super('This authenticated identity belongs to a deleted application account.');
    this.name = 'DeletedIdentityBlockedError';
  }
}

export interface DeletedIdentityGuard {
  assertCanProvision(
    transaction: Prisma.TransactionClient,
    provider: string,
    externalSubject: string,
  ): Promise<void>;
  createTombstone(
    transaction: Prisma.TransactionClient,
    input: { provider: string; externalSubject: string; operationId: number },
  ): Promise<void>;
  findOperationForIdentity(
    provider: string,
    externalSubject: string,
  ): Promise<DataLifecycleReceiptStatus | null>;
  findOperationByReceipt(receiptToken: string): Promise<DataLifecycleReceiptStatus | null>;
}

export function createDeletedIdentityGuard(
  database: PrismaClient = prisma,
  keyring: LifecycleHmacKeyring = loadLifecycleIdentityKeyring(),
): DeletedIdentityGuard {
  return {
    async assertCanProvision(transaction, provider, externalSubject) {
      validateIdentity(provider, externalSubject);
      await lockIdentity(transaction, provider, externalSubject);
      let tombstone: TombstoneRow | null;
      try {
        tombstone = await findTombstone(transaction, keyring, provider, externalSubject);
      } catch (error) {
        if (
          error instanceof MissingDeletedIdentityKeyError
          && await canResolveEstablishedIdentity(transaction, provider, externalSubject)
        ) return;
        throw error;
      }
      if (tombstone) throw new DeletedIdentityBlockedError(tombstone.operationId);
    },

    async createTombstone(transaction, input) {
      validateIdentity(input.provider, input.externalSubject);
      if (!Number.isInteger(input.operationId) || input.operationId <= 0) {
        throw new Error('operationId must be a positive integer.');
      }
      await lockIdentity(transaction, input.provider, input.externalSubject);
      const digest = keyring.current(identityValue(input.provider, input.externalSubject), 'deleted-identity');
      await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "DeletedAuthIdentityTombstone" (
          "provider",
          "identityKeyVersion",
          "identityKeyHash",
          "operationId",
          "createdAt"
        ) VALUES (
          ${input.provider},
          ${digest.keyVersion},
          ${digest.digest},
          ${input.operationId},
          NOW()
        )
        ON CONFLICT ("provider", "identityKeyVersion", "identityKeyHash")
        DO NOTHING
      `);
    },

    async findOperationForIdentity(provider, externalSubject) {
      validateIdentity(provider, externalSubject);
      return database.$transaction(async (transaction) => {
        await lockIdentity(transaction, provider, externalSubject);
        const tombstone = await findTombstone(transaction, keyring, provider, externalSubject);
        if (!tombstone) return null;
        return findReceiptStatusByOperationId(transaction, tombstone.operationId);
      });
    },

    async findOperationByReceipt(receiptToken) {
      const receiptTokenHash = hashOpaqueLifecycleToken(receiptToken);
      const row = await database.dataLifecycleOperation.findFirst({
        where: {
          receiptTokenHash,
          OR: [
            { receiptExpiresAt: null },
            { receiptExpiresAt: { gt: new Date() } },
          ],
        },
        select: {
          id: true,
          action: true,
          status: true,
          terminalResult: true,
          completedAt: true,
          receiptExpiresAt: true,
        },
      });
      return row ? toReceiptStatus(row) : null;
    },
  };
}

export const DeletedIdentityLifecycleGuard = createDeletedIdentityGuard();

async function findTombstone(
  transaction: Prisma.TransactionClient,
  keyring: LifecycleHmacKeyring,
  provider: string,
  externalSubject: string,
): Promise<TombstoneRow | null> {
  const digests = keyring.candidates(identityValue(provider, externalSubject), 'deleted-identity');
  const matchingDigest = digests.length
    ? Prisma.sql`(${Prisma.join(digests.map((digest) => Prisma.sql`
      ("identityKeyVersion" = ${digest.keyVersion} AND "identityKeyHash" = ${digest.digest})
    `), ' OR ')})`
    : Prisma.sql`FALSE`;

  // Both observations use the same snapshot after the identity lock is acquired.
  // Aggregate versions in PostgreSQL and avoid a second database round trip.
  const [lookup] = await transaction.$queryRaw<Array<{ keyVersions: number[]; operationId: number | null }>>(Prisma.sql`
    SELECT
      ARRAY(
        SELECT DISTINCT "identityKeyVersion"
        FROM "DeletedAuthIdentityTombstone"
        WHERE "provider" = ${provider}
      ) AS "keyVersions",
      (
        SELECT "operationId"
        FROM "DeletedAuthIdentityTombstone"
        WHERE "provider" = ${provider} AND ${matchingDigest}
        ORDER BY "id" DESC
        LIMIT 1
      ) AS "operationId"
  `);
  if (lookup.operationId !== null) return { operationId: lookup.operationId };
  const missingVersions = lookup.keyVersions
    .filter((version) => !keyring.hasVersion(version))
    .sort((left, right) => left - right);
  if (missingVersions.length > 0) {
    throw new MissingDeletedIdentityKeyError(
      `Deleted identities exist for provider ${provider} with unconfigured HMAC key version(s): ${missingVersions.join(', ')}.`,
    );
  }
  return null;
}

async function canResolveEstablishedIdentity(
  transaction: Prisma.TransactionClient,
  provider: string,
  externalSubject: string,
): Promise<boolean> {
  // The caller holds the same identity lock as final deletion. Check the existing
  // row, the oldest retained tombstone, and its operation history in one snapshot.
  const [existing] = await transaction.$queryRaw<Array<{
    createdAt: Date;
    oldestTombstoneAt: Date | null;
    deletedOperationId: number | null;
  }>>(Prisma.sql`
    SELECT app_user."createdAt",
      (
        SELECT "createdAt"
        FROM "DeletedAuthIdentityTombstone"
        WHERE "provider" = ${provider}
        ORDER BY "createdAt" ASC
        LIMIT 1
      ) AS "oldestTombstoneAt",
      (
        SELECT tombstone."operationId"
        FROM "DeletedAuthIdentityTombstone" AS tombstone
        JOIN "DataLifecycleOperation" AS operation ON operation."id" = tombstone."operationId"
        WHERE tombstone."provider" = ${provider}
          AND operation."targetUserId" = app_user."id"
        LIMIT 1
      ) AS "deletedOperationId"
    FROM "AppUser" AS app_user
    WHERE app_user."authProvider" = ${provider} AND app_user."authSubject" = ${externalSubject}
  `);
  // Only accounts established before any retained deletion qualify. A row
  // created after a deletion could itself be an incorrectly reprovisioned identity.
  if (!existing || !existing.oldestTombstoneAt || existing.createdAt >= existing.oldestTombstoneAt) return false;
  if (existing.deletedOperationId !== null) throw new DeletedIdentityBlockedError(existing.deletedOperationId);
  return true;
}

async function findReceiptStatusByOperationId(
  transaction: Prisma.TransactionClient,
  operationId: number,
): Promise<DataLifecycleReceiptStatus | null> {
  const row = await transaction.dataLifecycleOperation.findUnique({
    where: { id: operationId },
    select: {
      id: true,
      action: true,
      status: true,
      terminalResult: true,
      completedAt: true,
      receiptExpiresAt: true,
    },
  });
  return row ? toReceiptStatus(row) : null;
}

async function lockIdentity(
  transaction: Prisma.TransactionClient,
  provider: string,
  externalSubject: string,
): Promise<void> {
  const digest = createHash('sha256')
    .update(identityValue(provider, externalSubject), 'utf8')
    .digest();
  const lockKey = digest.readInt32BE(0);
  await transaction.$executeRaw(Prisma.sql`
    SELECT pg_advisory_xact_lock(
      ${DELETED_IDENTITY_LOCK_NAMESPACE}::integer,
      ${lockKey}::integer
    )
  `);
}

function toReceiptStatus(row: ReceiptRow): DataLifecycleReceiptStatus {
  return {
    operationId: row.id,
    action: dataLifecycleActionSchema.parse(row.action),
    status: dataLifecycleOperationStatusSchema.parse(row.status),
    terminalResult: row.terminalResult === null
      ? null
      : dataLifecycleTerminalResultSchema.parse(row.terminalResult),
    completedAt: row.completedAt,
  };
}

function identityValue(provider: string, externalSubject: string): string {
  return `${provider}\0${externalSubject}`;
}

function validateIdentity(provider: string, externalSubject: string): void {
  if (!provider.trim()) throw new Error('Identity provider is required.');
  if (!externalSubject.trim()) throw new Error('External identity subject is required.');
}

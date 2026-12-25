import { Prisma } from '@prisma/client';
import type { TopOpponent } from '@chess-trainer/contracts/lab';
import prisma from '../../../prisma';

export async function findTopOpponents(userId: number, limit?: number): Promise<TopOpponent[]> {
  return prisma.$queryRaw<TopOpponent[]>(Prisma.sql`
    WITH account_counts AS (
      SELECT
        g."provider",
        lower(g."opponentUsername") AS "opponentKey",
        min(g."opponentUsername") AS "opponentUsername",
        a."id" AS "accountId",
        a."username",
        count(*)::int AS "games"
      FROM "ImportedGame" g
      JOIN "ExternalAccount" a ON a."id" = g."accountId" AND a."userId" = g."userId"
      WHERE g."userId" = ${userId}
        AND g."opponentUsername" IS NOT NULL
        AND g."opponentUsername" <> ''
      GROUP BY g."provider", lower(g."opponentUsername"), a."id", a."username"
    )
    SELECT
      "provider",
      min("opponentUsername") AS "opponentUsername",
      sum("games")::int AS "games",
      jsonb_agg(
        jsonb_build_object('accountId', "accountId", 'username', "username", 'games', "games")
        ORDER BY "games" DESC, "username" ASC, "accountId" ASC
      ) AS "accounts"
    FROM account_counts
    GROUP BY "provider", "opponentKey"
    HAVING sum("games") > 1
    ORDER BY "games" DESC, "opponentUsername" ASC, "provider" ASC
    LIMIT ${limit ?? null}
  `);
}

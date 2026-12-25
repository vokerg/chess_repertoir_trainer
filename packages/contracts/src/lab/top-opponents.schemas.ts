import { z } from 'zod';
import { importedGameProviderSchema } from '../imported-games/imported-games.schemas';

export const topOpponentAccountSchema = z.object({
  accountId: z.number().int().positive(),
  username: z.string().min(1),
  games: z.number().int().positive(),
});

export type TopOpponentAccount = z.infer<typeof topOpponentAccountSchema>;

export const topOpponentSchema = z.object({
  opponentUsername: z.string().min(1),
  games: z.number().int().min(2),
  provider: importedGameProviderSchema,
  accounts: z.array(topOpponentAccountSchema).min(1),
});

export const topOpponentsResponseSchema = z.object({
  items: z.array(topOpponentSchema),
});

export type TopOpponent = z.infer<typeof topOpponentSchema>;
export type TopOpponentsResponse = z.infer<typeof topOpponentsResponseSchema>;

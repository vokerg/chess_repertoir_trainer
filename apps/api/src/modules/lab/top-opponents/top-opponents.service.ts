import type { TopOpponentsResponse } from '@chess-trainer/contracts/lab';
import { findTopOpponents } from './top-opponents.repository.prisma';

export async function getTopOpponents(userId: number, limit?: number): Promise<TopOpponentsResponse> {
  return { items: await findTopOpponents(userId, limit) };
}

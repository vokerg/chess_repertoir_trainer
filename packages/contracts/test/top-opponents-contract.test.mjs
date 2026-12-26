import assert from 'node:assert/strict';
import { topOpponentsResponseSchema } from '../dist/lab/index.js';

const response = {
  items: [
    {
      opponentUsername: 'frequent-opponent', provider: 'LICHESS', games: 12,
      accounts: [{ accountId: 1, username: 'first', games: 8 }, { accountId: 2, username: 'second', games: 4 }],
    },
    {
      opponentUsername: 'another-opponent', provider: 'CHESS_COM', games: 3,
      accounts: [{ accountId: 3, username: 'third', games: 3 }],
    },
  ],
};

assert.deepEqual(topOpponentsResponseSchema.parse(response), response);
assert.equal(
  topOpponentsResponseSchema.safeParse({ items: [{ ...response.items[0], opponentUsername: '' }] }).success,
  false,
  'opponent usernames returned by the query must be non-empty',
);
assert.equal(
  topOpponentsResponseSchema.safeParse({ items: [{ ...response.items[0], games: 1 }] }).success,
  false,
  'single-game opponents are excluded',
);

console.log('Top opponents contract tests passed.');

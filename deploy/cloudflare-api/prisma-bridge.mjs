import {AsyncLocalStorage} from 'node:async_hooks';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';

const context = new AsyncLocalStorage();
const prisma = new Proxy({}, {
  get(_target, key) {
    const client = context.getStore();
    if (!client) throw new Error('Database access requires a request scope');
    const value = Reflect.get(client, key);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

export async function withPrisma(connectionString, operation) {
  const adapter = new PrismaPg({connectionString, max: 1, connectionTimeoutMillis: 10000});
  const client = new PrismaClient({adapter});
  try {
    return await context.run(client, operation);
  } finally {
    await client.$disconnect();
  }
}

export default prisma;

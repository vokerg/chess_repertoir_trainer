import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');

function readGeneratedSchema() {
  try {
    const fromClient = createRequire(require.resolve('@prisma/client/package.json'));
    return readFileSync(fromClient.resolve('.prisma/client/schema.prisma'), 'utf8');
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND' || error.code === 'ENOENT') return '';
    throw error;
  }
}

// Prisma formats its copy of the schema. Ignore formatting outside quoted values.
function comparableSchema(source) {
  return source.replace(/"(?:\\.|[^"\\])*"|\s+/g, (part) => part.startsWith('"') ? part : ' ').trim();
}

if (comparableSchema(schema) !== comparableSchema(readGeneratedSchema())) {
  execSync('npm run db:generate', { stdio: 'inherit' });
}

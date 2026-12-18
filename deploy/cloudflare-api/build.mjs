import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const dir = dirname(fileURLToPath(import.meta.url));
const root = resolve(dir, '../..');
const output = resolve(dir, 'dist');
const schema = resolve(root, 'apps/api/prisma/schema.prisma');
const generated = resolve(output, 'generated');
const originalPrisma = resolve(root, 'apps/api/src/prisma');
const lookupSource = resolve(root, 'apps/api/src/services/opening-book/openingLookupService.ts');
mkdirSync(output, {recursive: true});
const originalSchema = readFileSync(schema, 'utf8');
const edgeSchema = originalSchema.replace('provider = "prisma-client-js"',
  'provider = "prisma-client-js"\n  engineType = "client"\n  output = "./generated"');
if (edgeSchema === originalSchema) throw new Error('Prisma generator configuration changed');
writeFileSync(resolve(output, 'schema.prisma'), edgeSchema);
execFileSync(resolve(root, 'node_modules/.bin/prisma'), ['generate', '--schema', resolve(output, 'schema.prisma')], {stdio: 'inherit'});

// Compute the unchanged opening lookup tables in Node at build time. The
// generated Worker maps reference the original entries by index, avoiding
// thousands of chess-board normalizations at isolate startup.
const compiledLookup = resolve(output, 'opening-lookup-build.cjs');
await build({entryPoints:[lookupSource],outfile:compiledLookup,bundle:true,platform:'node',format:'cjs',
  plugins:[{name:'export-opening-indexes',setup(builder){
    builder.onLoad({filter:/openingLookupService\.ts$/}, args => ({
      contents:readFileSync(args.path,'utf8')+'\nexport {OPENING_BOOK, openingsByEco, openingsByEpd};\n',loader:'ts',
    }));
  }}],
});
const require = createRequire(import.meta.url);
const {OPENING_BOOK, openingsByEco, openingsByEpd} = require(compiledLookup);
const entryIndexes = new Map(OPENING_BOOK.map((entry,index)=>[entry,index]));
const encode = table => Array.from(table, ([key,entries]) => [key, entries.map(entry => {
  const index = entryIndexes.get(entry);
  if (index === undefined) throw new Error('Opening lookup table contains an unknown book entry');
  return index;
})]);
const indexesFile = resolve(output,'opening-indexes.mjs');
writeFileSync(indexesFile, `export const ecoIndexes=${JSON.stringify(encode(openingsByEco))};\nexport const epdIndexes=${JSON.stringify(encode(openingsByEpd))};\n`);

const {metafile} = await build({
  entryPoints: [resolve(dir, 'worker.mjs')],
  outfile: resolve(output, 'worker.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'es2022',
  minify: true,
  metafile: true,
  conditions: ['workerd', 'worker'],
  external: ['cloudflare:*'],
  banner: {js: 'import {createRequire} from "node:module"; const require = createRequire(import.meta.url);'},
  plugins: [{
    name: 'edge-prisma',
    setup(builder) {
      builder.onResolve({filter: /^zod$/}, () => ({path: resolve(root, 'node_modules/zod/index.cjs')}));
      builder.onResolve({filter: /^@fastify\/swagger-ui$/}, () => ({path: resolve(dir, 'swagger-ui-disabled.mjs')}));
      builder.onLoad({filter: /[\/]avvio[\/]lib[\/]debug\.js$/}, () => ({contents:'module.exports = {debug: () => {}};',loader:'js'}));
      builder.onLoad({filter: /openingLookupService\.ts$/}, args => {
        const source = readFileSync(args.path,'utf8');
        const marker = /const openingsByEco = buildEcoMap\(\);\s*const openingsByEpd = buildEpdMap\(\);/;
        if (!marker.test(source)) throw new Error('Opening lookup initialization changed');
        const replacement = `import {ecoIndexes, epdIndexes} from ${JSON.stringify(indexesFile)};\nconst fromIndexes = (indexes: [string, number[]][]) => new Map(indexes.map(([key, ids]) => [key, ids.map(id => OPENING_BOOK[id])]));\nconst openingsByEco = fromIndexes(ecoIndexes);\nconst openingsByEpd = fromIndexes(epdIndexes);`;
        return {contents:source.replace(marker,replacement),loader:'ts'};
      });
      builder.onResolve({filter: /^@prisma\/client$/}, () => ({path: resolve(generated, 'wasm.js')}));
      builder.onResolve({filter: /(?:^|\/)prisma$/}, args => {
        if (resolve(args.resolveDir, args.path) === originalPrisma) return {path: resolve(dir, 'prisma-bridge.mjs')};
        return null;
      });
      builder.onResolve({filter: /query_compiler_bg\.wasm$/}, () => ({path: './query_compiler_bg.wasm', external: true}));
    },
  }],
});
copyFileSync(resolve(generated, 'query_compiler_bg.wasm'), resolve(output, 'query_compiler_bg.wasm'));
writeFileSync(resolve(output, 'metafile.json'), JSON.stringify(metafile));

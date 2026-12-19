import {copyFile, mkdir} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadAndParseConfig} from '@cloudflare/config';
import {cleanBuildOutputDir, getWorkerBundleDir, readBuildOutput, writeRootConfig, writeWorkerConfig} from '@cloudflare/build-output-utils';

const root = dirname(fileURLToPath(import.meta.url));
const production = process.argv[2] === 'production';
const buildContext = {isPreview: false, mode: production ? 'production' : 'staging'};
const configFile = production ? 'cloudflare.production.config.ts' : 'cloudflare.config.ts';
const {config} = await loadAndParseConfig(resolve(root, configFile), buildContext);
if (!config.worker) throw new Error('Worker config unavailable');
await cleanBuildOutputDir(root);
const bundle = getWorkerBundleDir(root);
await mkdir(bundle, {recursive: true});
for (const name of ['worker.mjs','query_compiler_bg.wasm']) {
  await copyFile(resolve(root,'dist',name),resolve(bundle,name));
}
await writeRootConfig({root,buildContext,producer:{name:'chess-api-trial',version:'1'}});
await writeWorkerConfig({root,config:config.worker,manifest:{type:'complete',mainModule:'worker.mjs',modules:{
  'worker.mjs':{type:'esm'},'query_compiler_bg.wasm':{type:'wasm'},
}}});
await readBuildOutput(root);

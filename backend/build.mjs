import { build } from 'esbuild';
import { mkdirSync, copyFileSync, appendFileSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
await build({
  entryPoints: ['src/main.ts'], bundle: true, format: 'iife', globalName: 'AEO',
  outfile: 'dist/Code.js', target: 'es2019', legalComments: 'none',
});
appendFileSync('dist/Code.js',
  '\nfunction doPost(e){return AEO.doPost(e);}\nfunction doGet(e){return AEO.doGet(e);}\n' +
  'function setupSheets(){return AEO.setupSheets();}\nfunction compileMaster(){return AEO.compile();}\nfunction installTriggers(){return AEO.installTriggers();}\n');
copyFileSync('appsscript.json', 'dist/appsscript.json');
console.log('built dist/Code.js');

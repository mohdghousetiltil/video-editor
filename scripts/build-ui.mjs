// Builds the shared React + Tailwind components into <out>/ui/vd-ui.js and vd-ui.css.
//   node scripts/build-ui.mjs            -> public/ui
//   node scripts/build-ui.mjs <public>   -> another public folder (the 3400 test copy)
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.resolve(process.argv[2] || path.join(root, 'public'), 'ui');
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [path.join(root, 'ui/index.jsx')], bundle: true, minify: true, format: 'iife', target: 'es2019',
  jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, outfile: path.join(out, 'vd-ui.js'), legalComments: 'none',
});
execFileSync(process.execPath, [path.join(root, 'node_modules/tailwindcss/lib/cli.js'), '-c', path.join(root, 'ui/tailwind.config.js'),
  '-i', path.join(root, 'ui/tailwind.css'), '-o', path.join(out, 'vd-ui.css'), '--minify'], { stdio: 'inherit' });
console.log('built', out);

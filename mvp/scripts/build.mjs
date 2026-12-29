import { mkdir, copyFile } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
await Promise.all([
  build({ entryPoints: ['src/main.jsx'], outfile: 'dist/app.js', bundle: true,
    loader: { '.pdf': 'binary' }, minify: true, format: 'esm', jsx: 'automatic', legalComments: 'eof' }),
  ...['index.html', 'styles.css', 'mark.svg'].map(name => copyFile('public/' + name, 'dist/' + name)),
]);

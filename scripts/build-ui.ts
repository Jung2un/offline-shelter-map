import { buildSync, transformSync } from 'esbuild';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
const views = buildSync({
  entryPoints: ['src/views.tsx'],
  globalName: 'MapViews',
  bundle: true,
  minify: true,
  write: false,
  target: 'es2020',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const controllers = [
  'app-update',
  'offline',
  'map',
  'search',
  'region',
  'drawer',
  'settings',
  'location',
  'pins',
  'guide',
  'app',
];
const code = controllers.map((name) => readFileSync('src/' + name + '.ts', 'utf8')).join('\n;\n');
const app = transformSync(code, { loader: 'ts', minify: true, format: 'iife', target: 'es2020' });
writeFileSync('www/ui.js', views.outputFiles[0].text + '\n' + app.code);

// Keep the public paths stable across worker updates and native builds.
for (const file of ['worker/sw', 'shared/offline-core']) {
  const { code } = transformSync(readFileSync(file + '.ts', 'utf8'), { loader: 'ts', target: 'es2020' });
  writeFileSync('www/' + file.split('/')[1] + '.js', code);
}
copyFileSync(require.resolve('leaflet/dist/leaflet.js'), 'www/vendor/leaflet.js');

// Adds every built game file to ../deploy.json: for each route (polly, penny) the keys
// ROUTE, ROUTE/, ROUTE/index.html and ROUTE/assets/*. Existing entries are updated, nothing else
// in the manifest is touched.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const manifestPath = resolve(root, 'deploy.json');
const cfg = JSON.parse(readFileSync(manifestPath, 'utf8'));
const types = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.webp': 'image/webp' };
const byKey = new Map(cfg.objects.map((o) => [o.key, o]));
for (const route of ['polly', 'penny']) {
  const want = [
    { key: route, file: `${route}/index.html`, content_type: types['.html'], cache_control: 'no-cache' },
    { key: `${route}/`, file: `${route}/index.html`, content_type: types['.html'], cache_control: 'no-cache' },
    { key: `${route}/index.html`, file: `${route}/index.html`, content_type: types['.html'], cache_control: 'no-cache' },
  ];
  for (const f of readdirSync(resolve(root, `site/${route}/assets`)).sort()) {
    const ext = f.slice(f.lastIndexOf('.'));
    if (!types[ext]) throw new Error(`unexpected asset type: ${route}/${f}`);
    want.push({ key: `${route}/assets/${f}`, file: `${route}/assets/${f}`, content_type: types[ext], cache_control: 'no-cache' });
  }
  for (const w of want) byKey.set(w.key, w);
  console.log(`deploy.json: ${want.length} ${route} entries`);
}
cfg.objects = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
writeFileSync(manifestPath, JSON.stringify(cfg, null, 2) + '\n');

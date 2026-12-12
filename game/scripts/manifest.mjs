// Adds every built file under site/polly/ to ../deploy.json (keys polly, polly/, polly/index.html
// and polly/assets/*). Existing entries are updated, nothing else in the manifest is touched.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const manifestPath = resolve(root, 'deploy.json');
const cfg = JSON.parse(readFileSync(manifestPath, 'utf8'));
const types = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.webp': 'image/webp' };
const want = [
  { key: 'polly', file: 'polly/index.html', content_type: types['.html'], cache_control: 'no-cache' },
  { key: 'polly/', file: 'polly/index.html', content_type: types['.html'], cache_control: 'no-cache' },
  { key: 'polly/index.html', file: 'polly/index.html', content_type: types['.html'], cache_control: 'no-cache' },
];
for (const f of readdirSync(resolve(root, 'site/polly/assets')).sort()) {
  const ext = f.slice(f.lastIndexOf('.'));
  if (!types[ext]) throw new Error(`unexpected asset type: ${f}`);
  want.push({ key: `polly/assets/${f}`, file: `polly/assets/${f}`, content_type: types[ext], cache_control: 'no-cache' });
}
const byKey = new Map(cfg.objects.map((o) => [o.key, o]));
for (const w of want) byKey.set(w.key, w);
cfg.objects = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
writeFileSync(manifestPath, JSON.stringify(cfg, null, 2) + '\n');
console.log(`deploy.json: ${want.length} polly entries`);

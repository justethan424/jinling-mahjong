/* 将共享规则与引擎同步到 public/shared，供 PWA 与 Capacitor 原生包内加载 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'shared');
const DST = path.join(ROOT, 'public', 'shared');
fs.mkdirSync(DST, { recursive: true });
for (const name of fs.readdirSync(SRC).filter(f => f.endsWith('.js'))) {
  fs.copyFileSync(path.join(SRC, name), path.join(DST, name));
  console.log('synced', path.relative(ROOT, path.join(DST, name)));
}

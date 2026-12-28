#!/usr/bin/env node
/** 轮询 GitHub Actions 构建，成功后下载并解压 APK 到 dist/jinling-mahjong.apk */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const API = 'https://api.github.com';
const SLUG = 'justethan424/jinling-mahjong';
const RUN_ID = process.argv[2] || '52259052717';
const TOKEN = process.env.GITHUB_TOKEN;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nj-mj-apk-'));
const DEADLINE = Date.now() + 12 * 60 * 1000;

function curl(method, url, outFile) {
  const out = outFile || path.join(TMP, 'resp.json');
  const env = {
    PATH: process.env.PATH,
    HTTP_PROXY: process.env.HTTP_PROXY || '', HTTPS_PROXY: process.env.HTTPS_PROXY || '',
    NO_PROXY: process.env.NO_PROXY || '', SYSTEMROOT: process.env.SYSTEMROOT || '',
    TEMP: process.env.TEMP || TMP, TMP: process.env.TMP || TMP,
  };
  const args = ['-sSL', '-m', '120', '-X', method, '-o', out, '-w', '%{http_code}',
    '-H', 'Authorization: Bearer ' + TOKEN, '-H', 'Accept: application/vnd.github+json', url];
  const r = spawnSync('curl', args, { env, encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (r.error) throw r.error;
  return { code: Number((r.stdout || '').trim()) || 0, out };
}
function json(method, endpoint) {
  const res = curl(method, API + endpoint);
  try { return JSON.parse(fs.readFileSync(res.out, 'utf8')); } catch (e) { return null; }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  if (!TOKEN) throw new Error('缺少 GITHUB_TOKEN');
  let lastStatus = '';
  while (Date.now() < DEADLINE) {
    const run = json('GET', `/repos/${SLUG}/actions/runs/${RUN_ID}`);
    const status = run ? `${run.status}/${run.conclusion || 'running'}` : 'unknown';
    if (status !== lastStatus) {
      console.log(`[${new Date().toLocaleTimeString('zh-CN')}] ${status}`);
      lastStatus = status;
    }
    if (run && run.status === 'completed') {
      if (run.conclusion !== 'success') throw new Error('构建失败: ' + run.conclusion);
      const arts = json('GET', `/repos/${SLUG}/actions/runs/${RUN_ID}/artifacts`);
      const a = (arts && arts.artifacts || []).find(x => x.name === 'jinling-mahjong-apk');
      if (!a) throw new Error('未找到 APK 构建产物');
      console.log('下载构建产物:', a.name, a.size_in_bytes, 'bytes');
      const zipPath = path.join(TMP, 'artifact.zip');
      const dl = curl('GET', API + `/repos/${SLUG}/actions/artifacts/${a.id}/zip`, zipPath);
      if (dl.code !== 200) throw new Error('下载产物失败 HTTP ' + dl.code);
      const distDir = path.join(ROOT, 'dist');
      fs.mkdirSync(distDir, { recursive: true });
      const apkPath = path.join(distDir, 'jinling-mahjong.apk');
      const py = `import zipfile,sys,shutil
z=zipfile.ZipFile(sys.argv[1])
for n in z.namelist():
    if n.endswith('app-debug.apk'):
        with z.open(n) as src, open(sys.argv[2],'wb') as dst: shutil.copyfileobj(src,dst)
        print('extracted',n)
        break
else:
    raise SystemExit('apk not found in zip')`;
      const r = spawnSync('python', ['-c', py, zipPath, apkPath], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error('解压失败: ' + r.stderr);
      console.log('APK 就绪:', apkPath, fs.statSync(apkPath).size, 'bytes');
      fs.rmSync(TMP, { recursive: true, force: true });
      return;
    }
    await sleep(20000);
  }
  throw new Error('等待超时，构建仍在进行，请稍后查看 Actions 页面');
}
main().catch(e => { console.error('失败:', e.message); process.exit(1); });

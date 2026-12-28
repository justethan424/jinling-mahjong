#!/usr/bin/env node
/**
 * 通过 GitHub REST API（api.github.com）创建仓库并推送当前已提交的文件。
 * 用于 github.com:443 被网络代理阻断、但 api.github.com 可达的环境。
 *
 * 用法：
 *   GITHUB_TOKEN=ghp_xxx node tools/push-to-github.js [--repo jinling-mahjong] [--private] [--dry-run]
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const API = 'https://api.github.com';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nj-mj-gh-'));

const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};
const REPO_NAME = opt('repo', 'jinling-mahjong');
const PRIVATE = argv.includes('--private');
const DRY_RUN = argv.includes('--dry-run');
const TOKEN = process.env.GITHUB_TOKEN || (argv.find(a => a.startsWith('--token=')) || '').slice(8);

function curl(method, endpoint, body) {
  const out = path.join(TMP, 'resp.json');
  const env = {
    PATH: process.env.PATH,
    HTTP_PROXY: process.env.HTTP_PROXY || '',
    HTTPS_PROXY: process.env.HTTPS_PROXY || '',
    http_proxy: process.env.http_proxy || '',
    https_proxy: process.env.https_proxy || '',
    NO_PROXY: process.env.NO_PROXY || '',
    SYSTEMROOT: process.env.SYSTEMROOT || '',
    TEMP: process.env.TEMP || TMP,
    TMP: process.env.TMP || TMP,
  };
  const args = ['-sS', '-m', '60', '-X', method, '-o', out, '-w', '%{http_code}',
    '-H', 'Accept: application/vnd.github+json',
    '-H', 'X-GitHub-Api-Version: 2022-11-28',
    '-H', 'Authorization: Bearer ' + TOKEN];
  if (body !== undefined) {
    args.push('-H', 'Content-Type: application/json', '--data-binary', '@' + writeBody(body));
  }
  args.push(API + endpoint);
  const r = spawnSync('curl', args, { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  if (r.error) throw r.error;
  const code = Number((r.stdout || '').trim()) || 0;
  let data = null;
  try { data = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) {}
  return { code, data, stderr: r.stderr || '' };
}

function writeBody(obj) {
  const f = path.join(TMP, 'body.json');
  fs.writeFileSync(f, JSON.stringify(obj));
  return f;
}

function must(res, label, allowed = [200, 201, 202, 204, 409, 422]) {
  if (!allowed.includes(res.code)) {
    throw new Error(`${label} 失败 HTTP ${res.code}: ${res.data && res.data.message ? res.data.message : res.stderr}`);
  }
  return res.data;
}

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败: ${r.stderr}`);
  return r.stdout.trim();
}

function collectFiles() {
  const lines = git(['ls-files', '-s']).split(/\r?\n/).filter(Boolean);
  return lines.map(line => {
    const m = line.match(/^(\d{6}) ([0-9a-f]{40}) (\d+)\t(.+)$/);
    if (!m) throw new Error('无法解析 git ls-files 行: ' + line);
    return { mode: m[1] === '100755' ? '100755' : '100644', path: m[4] };
  });
}

async function main() {
  if (!TOKEN) {
    console.error('缺少 GITHUB_TOKEN（需 repo + workflow 权限）');
    process.exit(1);
  }
  const files = collectFiles();
  const totalBytes = files.reduce((s, f) => s + fs.statSync(path.join(ROOT, f.path)).size, 0);
  console.log(`待提交 ${files.length} 个文件，共 ${(totalBytes / 1024).toFixed(1)} KB`);
  if (DRY_RUN) { console.log('dry-run: 跳过网络请求'); return; }

  const me = must(curl('GET', '/user'), '验证 Token');
  const owner = me.login;
  console.log('GitHub 账号:', owner);

  const created = must(curl('POST', '/user/repos', {
    name: REPO_NAME,
    private: PRIVATE,
    description: '金陵麻将 · 南京麻将横屏手机 APP（Android APK 自动构建）',
    auto_init: false,
  }), '创建仓库', [201, 422]);
  const repoExists = !created || !created.full_name;
  const slug = created && created.full_name ? created.full_name : `${owner}/${REPO_NAME}`;
  console.log(repoExists ? '仓库已存在，使用:' : '仓库已创建:', slug);

  let baseSha = null;
  const headRef = curl('GET', `/repos/${slug}/git/refs/heads/main`);
  if (headRef.code === 200 && headRef.data && headRef.data.object) baseSha = headRef.data.object.sha;
  if (!baseSha) {
    // 空仓库无法直接调用 Trees API，先用 Contents API 建立首个提交与 main 分支
    const readmePath = path.join(ROOT, 'README.md');
    const initContent = fs.existsSync(readmePath) ? fs.readFileSync(readmePath) : Buffer.from('# jinling-mahjong\n');
    console.log('初始化空仓库（创建首个提交）…');
    const init = must(curl('PUT', `/repos/${slug}/contents/README.md`, {
      message: 'chore: 初始化仓库',
      content: initContent.toString('base64'),
      branch: 'main',
    }), '初始化 README', [200, 201]);
    baseSha = init.commit.sha;
  }
  const baseCommit = must(curl('GET', `/repos/${slug}/git/commits/${baseSha}`), '读取基础提交', [200]);

  const tree = [];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(ROOT, f.path));
    if (Buffer.from(buf.toString('utf8'), 'utf8').equals(buf)) {
      tree.push({ path: f.path, mode: f.mode, type: 'blob', content: buf.toString('utf8') });
    } else {
      const blob = must(curl('POST', `/repos/${slug}/git/blobs`, {
        content: buf.toString('base64'),
        encoding: 'base64',
      }), '上传二进制 ' + f.path, [201]);
      tree.push({ path: f.path, mode: f.mode, type: 'blob', sha: blob.sha });
    }
  }
  console.log('创建 Git Tree…');
  const treeRes = must(curl('POST', `/repos/${slug}/git/trees`, {
    base_tree: baseCommit.tree.sha,
    tree,
  }), '创建 Tree', [201]);
  const commit = must(curl('POST', `/repos/${slug}/git/commits`, {
    message: 'feat: 金陵麻将横屏手机 APP + Android APK 构建工作流',
    tree: treeRes.sha,
    parents: [baseSha],
  }), '创建 Commit', [201]);

  const refRes = curl('PATCH', `/repos/${slug}/git/refs/heads/main`, { sha: commit.sha, force: true });
  if (refRes.code === 404) {
    must(curl('POST', `/repos/${slug}/git/refs`, { ref: 'refs/heads/main', sha: commit.sha }), '创建 main 分支', [201]);
  } else {
    must(refRes, '更新 main 分支', [200]);
  }
  console.log('推送完成，commit:', commit.sha.slice(0, 7));

  const runs = must(curl('GET', `/repos/${slug}/actions/runs?per_page=3`), '查询 Actions');
  const list = (runs && runs.workflow_runs) || [];
  console.log('Actions 触发情况:');
  for (const run of list) {
    console.log(`  #${run.run_number} ${run.name} — ${run.status} / ${run.conclusion || '进行中'} — ${run.html_url}`);
  }
  if (!list.length) console.log('  暂无运行记录，可在 Actions 页面手动运行 Build Android APK');
  console.log('仓库地址:', `https://github.com/${slug}`);
  fs.rmSync(TMP, { recursive: true, force: true });
}

main().catch(e => { console.error('失败:', e.message); process.exit(1); });

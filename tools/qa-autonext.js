/* 自动化验收：出牌语音播报 + 结算停留不自动跳局、手动点下一局（CDP 驱动无头 Edge） */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;
const URL_APP = process.env.APP_URL || 'http://127.0.0.1:3000/index.html?autostart=1';
const OUT = path.join(__dirname, '..', 'test');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const profile = path.join(OUT, '..', '..', '.eprof_cdp_' + Date.now());
  const { execFileSync } = require('child_process');
  const edge = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
    '--window-size=844,390', '--force-device-scale-factor=2', '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch (e) {}
    await sleep(250);
  }
  if (!target) throw new Error('无法连接调试端口');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const j = JSON.parse(m.data);
    if (j.id && pending.has(j.id)) { const { res, rej } = pending.get(j.id); pending.delete(j.id); j.error ? rej(new Error(j.error.message)) : res(j.result); }
    else events.push(j);
  };
  const send = (method, params) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails));
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  // 注入语音探针（替代真实 TTS，记录播报文本）
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__spoken = [];
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: function (text) { this.text = text; } });
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak(u) { window.__spoken.push(u.text); }, cancel() {}, getVoices() { return []; } } });
      window.__errors = [];
      window.addEventListener('error', e => window.__errors.push(String(e.message || e.error)));
      window.addEventListener('unhandledrejection', e => window.__errors.push('rejection: ' + e.reason));`,
  });
  await send('Page.navigate', { url: URL_APP });
  await sleep(2500);

  const driver = `(function () {
    const modal = document.getElementById('settlement-modal');
    const btns = Array.from(document.querySelectorAll('#action-buttons .act-btn'));
    if (modal && modal.classList.contains('open')) {
      return { modal: true, title: document.getElementById('settle-title').textContent,
        round: document.getElementById('hud-round').textContent };
    }
    const bang = btns.find(b => b.textContent.indexOf('胡') >= 0);
    if (bang) { bang.click(); return { clicked: bang.textContent }; }
    const pass = btns.find(b => b.textContent.trim() === '过');
    if (pass) { pass.click(); return { clicked: '过' }; }
    const isPlay = btns.some(b => b.textContent.indexOf('打出') === 0);
    if (isPlay) {
      const c = document.getElementById('table'), r = c.getBoundingClientRect();
      const base = { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
      const x = r.left + r.width * 0.47, y = r.top + r.height - 22;
      c.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ clientX: x, clientY: y }, base)));
      c.dispatchEvent(new PointerEvent('pointerup', Object.assign({ clientX: x, clientY: y - 70 }, base)));
      return { swiped: true };
    }
    return { idle: true, status: (document.getElementById('action-status') || {}).textContent || '' };
  })()`;

  let settlement = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const r = await evaluate(driver);
    if (r.modal) { settlement = r; break; }
    await sleep(350);
  }
  if (!settlement) { await shot('qa-timeout.png'); throw new Error('240s 内未进入结算'); }
  await sleep(300);
  await shot('qa-settlement.png');
  const spoken = await evaluate('window.__spoken.slice()');
  const errs = await evaluate('window.__errors.slice()');
  console.log('[结算]', JSON.stringify(settlement));
  console.log('[结算前语音]', JSON.stringify(spoken.slice(0, 14)), '总数', spoken.length);
  console.log('[页面错误]', JSON.stringify(errs));

  // 等待 8 秒确认结算界面停留，不自动跳局
  await sleep(8000);
  const stayed = await evaluate(`({
    open: document.getElementById('settlement-modal').classList.contains('open'),
    round: document.getElementById('hud-round').textContent,
    title: document.getElementById('settle-title').textContent,
    errors: window.__errors.slice()
  })`);
  console.log('[等待8秒后仍停留结算]', JSON.stringify(stayed));
  // 手动点「下一局」
  await evaluate("document.getElementById('btn-next-round').click()");
  await sleep(1600);
  const after = await evaluate(`({
    open: document.getElementById('settlement-modal').classList.contains('open'),
    round: document.getElementById('hud-round').textContent,
    status: document.getElementById('action-status').textContent,
    spokenCount: window.__spoken.length,
    errors: window.__errors.slice()
  })`);
  await shot('qa-next-round.png');
  console.log('[手动点下一局后]', JSON.stringify(after));
  const ok = stayed.open && stayed.round === settlement.round &&
    !after.open && after.round.indexOf('第 2 局') >= 0 && spoken.length >= 2 && errs.length === 0;
  console.log(ok ? 'QA_PASS' : 'QA_FAIL');
  ws.close();
  try { execFileSync('taskkill', ['/pid', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('QA_ERROR', e.message); process.exit(2); });

const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = 'http://127.0.0.1:' + (process.env.PORT || 3000);
async function post(p, data) {
  const res = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data || {}) });
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(body.error || p + ' HTTP ' + res.status);
  return body;
}
async function get(p) {
  const res = await fetch(BASE + p);
  return { status: res.status, body: await res.json().catch(() => null) };
}

test('HTTP 服务与静态资源可用', async () => {
  const h = await get('/api/health');
  assert.equal(h.body.ok, true);
  for (const p of ['/', '/styles.css', '/shared/rules.js', '/shared/engine.js', '/tiles.js', '/table.js', '/app.js', '/manifest.webmanifest', '/icon.svg', '/sw.js']) {
    const res = await fetch(BASE + p);
    assert.equal(res.status, 200, p);
  }
});

test('房间创建/加入/座位隔离', async () => {
  const a = await post('/api/room/create', { name: '南京玩家', rules: { pointsPerFlower: 3 }, aiCount: 0 });
  const b = await post('/api/room/join', { roomId: a.roomId, name: '好友', token: a.token });
  assert.equal(b.seat, 0); // 已存在 token 视为重连
  const c = await post('/api/room/join', { roomId: a.roomId, name: '好友' });
  assert.equal(c.seat, 1);
  const st = await get(`/api/state?roomId=${a.roomId}&token=${a.token}`);
  assert.equal(st.status, 200);
  assert.equal(st.body.state.players[1].hand.every(x => x === -1), true);
});

test('人机完整对局与结算明细（含 SSE）', { timeout: 220000 }, async () => {
  const created = await post('/api/room/quick', { name: '测试牌友', rules: { aiThinkMs: 1000, pointsPerFlower: 2 } });
  assert.equal(created.state.phase, 'playing');
  assert.equal(created.state.players.length, 4);
  assert.ok(created.state.rules.aiThinkMs >= 1000, '出牌间隔不得低于 1 秒');

  // SSE 订阅校验
  const ctrl = new AbortController();
  const ssePromise = fetch(`${BASE}/api/events?roomId=${created.roomId}&token=${created.token}`, { signal: ctrl.signal });
  const sseRes = await ssePromise;
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const first = await reader.read();
  assert.ok(new TextDecoder().decode(first.value).includes('event: state'));
  ctrl.abort();

  let state = created.state;
  const deadline = Date.now() + 200000;
  let guard = 0;
  while (state.phase !== 'ended' && Date.now() < deadline && guard++ < 4000) {
    const a = state.myActions || {};
    if (a.canPlay) {
      if (a.canHuSelf) await post('/api/game/action', { roomId: created.roomId, token: created.token, action: 'hu', claimType: 'zimo' });
      else if (a.canKong && a.canKong.length) await post('/api/game/action', { roomId: created.roomId, token: created.token, action: 'kong', claimType: a.canKong[0].type, tile: a.canKong[0].tile });
      else await post('/api/game/action', { roomId: created.roomId, token: created.token, action: 'play', tile: a.playableTiles[0] });
    } else if (a.canPass) {
      if (a.canHu) await post('/api/game/action', { roomId: created.roomId, token: created.token, action: 'hu', claimType: 'hu' });
      else await post('/api/game/action', { roomId: created.roomId, token: created.token, action: 'pass' });
    } else {
      await new Promise(r => setTimeout(r, 60));
    }
    const res = await get(`/api/state?roomId=${created.roomId}&token=${created.token}`);
    assert.equal(res.status, 200);
    state = res.body.state;
  }
  assert.equal(state.phase, 'ended', '对局应在超时前结束');
  const s = state.settlement;
  assert.ok(s);
  if (s.type === 'hu') {
    assert.ok(s.winTileName);
    assert.ok(s.totalFlowers >= 1);
    assert.ok(s.patterns.length >= 1);
    assert.equal(s.winPoints, s.totalFlowers * s.pointsPerFlower);
    assert.ok(Array.isArray(s.transfers));
    console.log(`  [HTTP 结算] ${s.winnerName} ${s.winType === 'zimo' ? '自摸' : '点炮胡'} ${s.winTileName} · ${s.totalFlowers} 花 · ${s.winPoints} 分 · ${s.patterns.map(p => p.name).join('+')}`);
  }
  const next = await post('/api/room/next', { roomId: created.roomId, token: created.token });
  assert.equal(next.state.roundNo, 2);
  assert.equal(next.state.phase, 'playing');
});

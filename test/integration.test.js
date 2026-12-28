const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../server/game');
const AI = require('../server/ai');

function cardCount(room) {
  let n = room.wall.length + room.deadWall.length;
  for (const p of room.players) {
    n += p.hand.length + p.flowers.length + p.discards.length;
    n += p.melds.reduce((s, m) => s + m.tiles.length, 0);
  }
  return n;
}

function decide(room, seat) {
  const p = room.players[seat];
  if (room.state === 'claim') {
    const opt = room.pending.options.find(o => o.seat === seat);
    return opt ? AI.aiChooseClaim(p, room.pending, room) : null;
  }
  if (room.state === 'discard' && room.turn === seat) {
    return AI.aiChooseSelfAction(p, room) || { action: 'play', tile: AI.aiChooseDiscard(p, room) };
  }
  return null;
}

function runOneRound(room) {
  G.startGame(room);
  let steps = 0;
  while (room.phase === 'playing' && steps < 1200) {
    clearTimeout(room.aiTimer);
    room.aiTimer = null;
    let acted = false;
    for (let s = 0; s < 4; s++) {
      const payload = decide(room, s);
      if (!payload) continue;
      G.applyAction(room, s, payload);
      acted = true;
      break;
    }
    if (!acted) throw new Error('状态机卡死：' + room.state + ' turn=' + room.turn);
    steps++;
  }
  clearTimeout(room.aiTimer);
  return steps;
}

test('房间创建、加入与身份隔离', () => {
  const r = G.createRoom('测试房', { pointsPerFlower: 3 }, 3);
  assert.equal(r.room.players.length, 4);
  assert.equal(r.room.players.filter(p => p.isAI).length, 3);
  const j = G.joinRoom(r.roomId, '二号玩家');
  assert.equal(j.seat, 1);
  assert.equal(r.room.players[1].isAI, false);
  assert.throws(() => G.joinRoom(r.roomId, 'x', 'bad-token'), /身份校验失败/);
  G.startGame(r.room);
  const state = G.getVisibleState(r.room, j.seat);
  assert.equal(state.players[0].hand.every(t => t === -1), true);
  assert.equal(state.players[1].hand.length > 0, true);
  G.destroyRoom(r.roomId);
});

test('多次开局洗牌结果不同且每步牌数守恒', () => {
  const r = G.createRoom('随机性测试', { aiThinkMs: 100000 }, 3);
  const firstHands = new Set();
  for (let i = 0; i < 5; i++) {
    r.room.phase = 'waiting';
    G.startGame(r.room);
    clearTimeout(r.room.aiTimer);
    assert.equal(cardCount(r.room), 144, '开局总牌数应为 144');
    firstHands.add(r.room.players[0].hand.join(','));
    assert.equal(r.room.players[r.room.dealer].hand.length, 14);
    assert.equal(r.room.players[(r.room.dealer + 1) % 4].hand.length, 13);
  }
  assert.ok(firstHands.size >= 4, '洗牌应具备随机性');
  G.destroyRoom(r.roomId);
});

test('完整对局可正常结束并生成结算明细', () => {
  const r = G.createRoom('完整对局', { aiThinkMs: 100000 }, 3);
  const steps = runOneRound(r.room);
  assert.ok(steps > 10, '应完成多轮出牌');
  assert.equal(r.room.phase, 'ended');
  assert.equal(cardCount(r.room), 144, '结束时总牌数应守恒');
  const s = r.room.settlement;
  assert.ok(s);
  assert.ok(s.type === 'hu' || s.type === 'draw');
  for (const p of r.room.players) {
    assert.ok(p.hand.every(t => t < 31), '中发白与四季花梅兰竹菊不得进入手牌');
    assert.ok(p.flowers.every(t => t >= 31 && t <= 41), '亮出的花必须是 20 张硬花之一');
  }
  if (s.type === 'hu') {
    assert.ok(s.winTile >= 0 && s.winTile < 31);
    assert.ok(s.winTileName && s.winTileName.length > 0);
    assert.ok(Array.isArray(s.patterns) && s.patterns.length > 0);
    assert.ok(Array.isArray(s.groups) && s.groups.length > 0, '结算应含胡牌拆解');
    assert.ok(s.groupText && s.groupText.length > 0, '结算应含可读拆解文本');
    assert.ok(s.rulesSnapshot && s.rulesSnapshot.pointsPerFlower === s.pointsPerFlower, '结算应含本局生效规则');
    assert.ok(Array.isArray(s.hardItems) && Array.isArray(s.softItems), '结算应含硬花与软花明细');
    assert.ok(s.hardFormula && s.totalFormula, '结算应含花数计算公式');
    assert.equal(s.totalFlowers, s.doubledFlowers + s.patternTotal + s.runTotal);
    assert.ok(s.totalFlowers >= 1);
    assert.equal(s.winPoints, s.totalFlowers * s.pointsPerFlower);
    assert.ok(Array.isArray(s.transfers));
    assert.equal(s.scores.reduce((a, b) => a + b, 0), 0, '总分和应为 0');
    console.log(`  [对局样例] ${steps} 步，${s.winnerName} ${s.winType === 'zimo' ? '自摸' : '点炮胡'} ${s.winTileName}，${s.totalFlowers} 花，硬花 ${s.hardCount} 张，软花 ${s.softTotal} 花，番型：${s.patternItems.map(p => p.name).join('+')}`);
  }
  G.destroyRoom(r.roomId);
});

test('多规则组合连续 6 局无卡死', () => {
  const configs = [
    {},
    { missingSuit: true, pair258: true },
    { allowSevenPairs: true, pair258: true, pointsPerFlower: 4 },
    { allowKong: false, flowerSetBonus: false },
  ];
  for (const cfg of configs) {
    const r = G.createRoom('规则组合', Object.assign({ aiThinkMs: 100000 }, cfg), 3);
    for (let i = 0; i < 2; i++) {
      runOneRound(r.room);
      assert.equal(r.room.phase, 'ended');
      assert.equal(cardCount(r.room), 144, JSON.stringify(cfg) + ' 牌数守恒');
    }
    G.destroyRoom(r.roomId);
  }
});

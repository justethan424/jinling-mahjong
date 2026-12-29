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

test('自动理牌：新摸的牌按万筒条风顺序插入手牌', () => {
  // 单位：6万(5) 插入 [6万(5), 7万(6), 9万(8)] 时应排在原有 6万 之后、7万 之前；6万 在 7万 前
  const ins = (arr, tile) => { const a = arr.slice(); G.insertSorted(a, tile); return a; };
  assert.deepEqual(ins([5, 6, 8], 5), [5, 5, 6, 8]);
  assert.deepEqual(ins([6, 6, 8, 18], 5), [5, 6, 6, 8, 18], '摸到六万应插到七万前面');
  assert.deepEqual(ins([5, 6, 8], 9), [5, 6, 8, 9]);
  assert.deepEqual(ins([9, 10, 11], 9), [9, 9, 10, 11], '同牌放在同牌最右侧');
  assert.deepEqual(ins([], 30), [30]);

  // 整局过程中任何时刻四家手牌都必须有序，且新摸牌始终是新牌最后一张
  const r = G.createRoom('理牌全程', { aiThinkMs: 100000 }, 3);
  G.startGame(r.room);
  clearTimeout(r.room.aiTimer);
  const isSorted = (a) => a.every((v, i) => i === 0 || a[i - 1] <= v);
  r.room.players.forEach(p => assert.ok(isSorted(p.hand), '开局手牌应有序'));
  let steps = 0, drawChecks = 0;
  while (r.room.phase === 'playing' && steps < 500) {
    clearTimeout(r.room.aiTimer); r.room.aiTimer = null;
    let acted = false;
    for (let s = 0; s < 4; s++) {
      const payload = decide(r.room, s);
      if (!payload) continue;
      G.applyAction(r.room, s, payload);
      acted = true;
      break;
    }
    if (!acted) break;
    steps++;
    for (const p of r.room.players) {
      assert.ok(isSorted(p.hand), '摸牌后手牌必须按序排列');
      if (p.drawnTile !== null && p.drawnTile !== undefined) {
        const li = p.hand.lastIndexOf(p.drawnTile);
        assert.ok(li >= 0, '新摸的牌应仍在手牌中');
        assert.ok(li === p.hand.length - 1 || p.hand[li + 1] > p.drawnTile, '同牌应排在已有同牌右侧');
        drawChecks++;
      }
    }
  }
  assert.ok(drawChecks > 0, '应实际校验到摸牌');
  G.destroyRoom(r.roomId);
});

test('定庄与庄家轮转：首局随机定庄，胡牌/荒庄连庄，未胡则下家坐庄', () => {
  // 首局：多次开局庄家应分布在多个座位，而不是固定玩家（座位 0）
  const dealers = new Set();
  for (let i = 0; i < 40; i++) {
    const r = G.createRoom('定庄随机', { aiThinkMs: 100000 }, 3);
    G.startGame(r.room);
    clearTimeout(r.room.aiTimer);
    dealers.add(r.room.dealer);
    G.destroyRoom(r.roomId);
  }
  assert.ok(dealers.size >= 3, '首局庄家应随机分布，实际只覆盖 ' + dealers.size + ' 个座位');

  // 多局连打：逐局核对庄家轮转规则
  const r = G.createRoom('庄家轮转', { aiThinkMs: 100000 }, 3);
  let rotated = 0, kept = 0, nonPlayerDealer = 0;
  for (let round = 0; round < 9; round++) {
    const prevDealer = r.room.dealer;
    const prevSettlement = r.room.settlement;
    runOneRound(r.room);
    const s = r.room.settlement;
    const dealer = r.room.dealer;
    assert.equal(s.dealer, dealer, '结算应记录本局庄家');
    if (round > 0) {
      if (prevSettlement.type === 'hu' && prevSettlement.winner !== prevDealer) {
        assert.equal(dealer, (prevDealer + 1) % 4, '上局庄家未胡，应由下家坐庄');
        rotated++;
      } else {
        assert.equal(dealer, prevDealer, prevSettlement.type === 'draw' ? '荒庄应连庄' : '庄家胡牌应连庄');
        kept++;
      }
    }
    if (dealer !== 0) nonPlayerDealer++;
  }
  assert.ok(kept + rotated === 8, '应完成 8 次庄家轮转判定');
  G.destroyRoom(r.roomId);
  console.log(`  [庄家轮转] 连庄 ${kept} 次，下家坐庄 ${rotated} 次，非玩家坐庄 ${nonPlayerDealer}/9 局`);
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

test('出牌节奏约 1 秒，且每次出牌都有可播报的事件记录', () => {
  const R = require('../shared/rules');
  assert.ok(R.DEFAULT_RULES.aiThinkMs >= 1000, '默认每步间隔应不低于 1 秒');
  const r = G.createRoom('节奏测试', {}, 3);
  assert.ok(r.room.rules.aiThinkMs >= 1000, '新房间应使用不低于 1 秒的节奏');
  assert.ok(G.sanitizeRules({ aiThinkMs: 50 }).aiThinkMs >= 1000, '节奏下限保护（最低 1 秒）');
  const fast = G.createRoom('事件测试', { aiThinkMs: 100000 }, 3);
  runOneRound(fast.room);
  const plays = fast.room.events.filter(e => e.type === 'play');
  assert.ok(plays.length > 5, '整局应记录多次出牌事件');
  for (const ev of plays) {
    assert.ok(ev.seat >= 0 && ev.seat < 4, '出牌事件应含座位');
    assert.ok(ev.tile >= 0 && ev.tile < 31, '出牌事件应含牌号（硬花不可打出）');
    assert.ok(ev.seq > 0, '事件应带递增序号供语音/动画去重');
    assert.ok(/打出/.test(ev.text), '出牌事件应带可读文本');
  }
  for (let i = 1; i < fast.room.events.length; i++) {
    assert.ok(fast.room.events[i].seq > fast.room.events[i - 1].seq, '事件序号应严格递增');
  }
  G.destroyRoom(r.roomId);
  G.destroyRoom(fast.roomId);
});

test('宗师级 AI 决策与发牌随机性公平', () => {
  const G = require('../shared/engine');
  const dealers = new Set();
  const hands = new Set();
  for (let i = 0; i < 24; i++) {
    const r = G.createRoom('随机公平' + i, { aiThinkMs: 100000 }, 3);
    G.startGame(r.room);
    dealers.add(r.room.dealer);
    hands.add(r.room.players[0].hand.slice(0, 5).join(','));
    assert.equal(cardCount(r.room), 144, '随机发牌全程牌数守恒');
    G.destroyRoom(r.roomId);
  }
  assert.ok(dealers.size >= 3, '首局庄家应随机分布（不固定玩家坐东）');
  assert.ok(hands.size >= 20, '起手牌应随机不同');

  // 牌效：三组顺子 + 东风对 + 南风对 + 孤张北风，应打孤张字牌
  const a = G.createRoom('AI牌效', { aiThinkMs: 100000 }, 3);
  const ai = a.room.players[1];
  ai.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 28, 28, 30];
  ai.melds = []; ai.flowers = [];
  assert.equal(G.aiChooseDiscard(ai, a.room), 30, '孤张字牌应优先打出');
  G.destroyRoom(a.roomId);

  // 门清保护：硬花不足且不显著推进时不乱碰，保留门清胡牌资格
  const b = G.createRoom('AI门清', { aiThinkMs: 100000, minHardFlowers: 4 }, 3);
  const ai2 = b.room.players[1];
  ai2.hand = [5, 5, 6, 12, 13, 20, 21, 27, 28, 29, 30, 1, 9];
  ai2.melds = []; ai2.flowers = [];
  const claim = G.aiChooseClaim(ai2, {
    tile: 5, from: 0, seats: [1],
    options: [{ seat: 1, actions: ['pong', 'pass'] }],
  }, b.room);
  assert.equal(claim.action, 'pass', '硬花不足时不应盲目碰牌破坏门清');
  G.destroyRoom(b.roomId);
});

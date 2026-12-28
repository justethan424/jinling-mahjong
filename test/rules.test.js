const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const R = require('../shared/rules');

test('牌库 144 张：124 张基础牌 + 20 张硬花（中发白 12 + 花牌 8）', () => {
  const deck = R.createDeck();
  assert.equal(deck.length, 144);
  for (let t = 0; t <= 33; t++) assert.equal(deck.filter(d => d.tile === t).length, 4, 'tile ' + t);
  for (let t = 34; t < 42; t++) assert.equal(deck.filter(d => d.tile === t).length, 1, 'tile ' + t);
  assert.equal(deck.filter(d => R.isFlower(d.tile)).length, 20);
  assert.equal(R.tileName(31), '红中');
  assert.equal(R.tileName(32), '发财');
  assert.equal(R.tileName(33), '白板');
  assert.equal(R.tileName(34), '春花');
});

test('洗牌保持牌张完整且依赖随机源', () => {
  const deck = R.createDeck();
  const s1 = R.shuffle(deck, (n) => crypto.randomInt(n)).map(d => d.tile).join(',');
  const s2 = R.shuffle(deck, (n) => crypto.randomInt(n)).map(d => d.tile).join(',');
  assert.notEqual(s1, s2);
  assert.equal(R.shuffle(deck, (n) => n - 1).length, 144);
  assert.deepEqual(
    R.shuffle(deck, () => 0).map(d => d.tile).sort((a, b) => a - b),
    deck.map(d => d.tile).sort((a, b) => a - b)
  );
});

test('基本胡牌：4 面子 + 1 将', () => {
  const hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27];
  assert.equal(R.canHu(hand, []), true);
  assert.equal(R.canHu(hand.slice(0, 13), []), false);
});

test('七对胡牌与开关', () => {
  const hand = [0, 0, 2, 2, 9, 9, 11, 11, 18, 18, 27, 27, 30, 30];
  assert.equal(R.canHu(hand, [], { allowSevenPairs: true }), true);
  assert.equal(R.canHu(hand, [], { allowSevenPairs: false }), false);
});

test('缺一门与 258 将开关生效', () => {
  const hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 30, 30, 30];
  assert.equal(R.canHu(hand, []), true);
  assert.equal(R.canHu(hand, [], { missingSuit: true }), false);

  // 258 将：二万（索引1）作将通过，四万（索引3）作将不通过
  const good258 = [1, 1, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27, 27];
  assert.equal(R.canHu(good258, [], { pair258: true }), true);
  const bad258 = [3, 3, 1, 2, 3, 9, 10, 11, 18, 19, 20, 27, 27, 27];
  assert.equal(R.canHu(bad258, [], { pair258: true }), false);
});

test('硬花不参与胡牌拆解，中发白不能做刻子或将牌', () => {
  const fakeHu = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 31, 31];
  assert.equal(R.canHu(fakeHu, []), false, '红中不可作为将牌');
  const fakePung = [31, 31, 31, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27];
  assert.equal(R.canHu(fakePung, []), false, '红中不可作为刻子');
  assert.equal(R.countsFrom(fakeHu).length, 31);
});

test('起胡条件：非门清小胡需满 4 张硬花；门清或大胡免', () => {
  const hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27];
  const pong = [{ type: 'pong', tiles: [6, 6, 6], from: 1 }];
  const openHand10 = [9, 10, 11, 18, 19, 20, 3, 4, 5, 27]; // 胡 27 东作将
  assert.equal(R.evaluateWin(hand, [], [], R.DEFAULT_RULES, { winType: 'zimo' }) !== null, true, '门清可胡');
  assert.equal(R.evaluateWin(hand, [], [31, 32, 33, 34], R.DEFAULT_RULES, { winType: 'zimo' }) !== null, true, '门清带硬花可胡');
  assert.equal(R.evaluateWin(openHand10.concat([27]), pong, [31], R.DEFAULT_RULES, { winType: 'fangpao' }), null, '开门且硬花不足不可胡');
  assert.ok(R.evaluateWin(openHand10.concat([27]), pong, [31, 32, 33, 34], R.DEFAULT_RULES, { winType: 'fangpao' }), '开门满 4 硬花可胡');
});

test('南京花数口径：硬花 + 软花 砸2 + 番型 + 跑20', () => {
  const hand = [0, 0, 0, 2, 2, 2, 4, 4, 4, 6, 6, 6, 8, 8];
  const detail = R.evaluateWin(hand, [], [31, 32, 34], R.DEFAULT_RULES, { winType: 'zimo', winTile: 8 });
  assert.ok(detail);
  assert.equal(detail.hardCount, 3);
  assert.deepEqual(detail.hardItems, ['红中', '发财', '春花']);
  const names = detail.patterns.map(p => p.name);
  assert.ok(names.includes('清一色'));
  assert.ok(names.includes('对对胡'));
  assert.ok(names.includes('门清'));
  assert.ok(names.includes('跑花'));
  // 硬花3 + 软花1(缺一门不计，清一色为混/清一色；独占0) ; 番型: 清一色60 + 对对胡40 + 门清20 = 120; 跑花20
  assert.equal(detail.runTotal, 20);
  assert.equal(detail.doubleFactor, 2);
  assert.equal(detail.totalFlowers, detail.doubledFlowers + detail.patternTotal + detail.runTotal);
  assert.equal(detail.totalPoints, detail.totalFlowers * detail.pointsPerFlower);
  assert.ok(detail.groups.length > 0);
});

test('软花：风对、风碰、缺一门、压档', () => {
  // 13 张听 4 万（3/5 万嵌张）：万+筒缺条，东刻、西对
  const hand = [3, 5, 9, 10, 11, 12, 13, 14, 27, 27, 27, 29, 29];
  const detail = R.evaluateWin(hand.concat([4]), [], [31, 32, 33, 34], R.DEFAULT_RULES, { winType: 'fangpao', winTile: 4 });
  assert.ok(detail);
  const softNames = detail.softItems.map(p => p.name);
  assert.ok(softNames.includes('风对·西'), softNames.join(','));
  assert.ok(softNames.includes('缺一门'), softNames.join(','));
  assert.ok(softNames.includes('压档'), softNames.join(','));
});

test('副露导致门清不成立', () => {
  const melds = [{ type: 'pong', tiles: [0, 0, 0], from: 1 }];
  const strictHand10 = [9, 10, 11, 18, 19, 20, 27, 27, 29, 29]; // 胡 27 东刻，29 西作将
  const ok = R.evaluateWin(strictHand10.concat([27]), melds, [31, 32, 33, 34], R.DEFAULT_RULES, { winType: 'fangpao', winTile: 27 });
  assert.ok(ok);
  assert.equal(ok.patterns.some(p => p.name === '门清'), false);
});

test('听牌计算', () => {
  const hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27];
  assert.deepEqual(R.getWaits(hand, []), [27]);
});

test('向听数：胡牌为 -1，听牌为 0', () => {
  const complete = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27];
  assert.equal(R.shanten(complete, []), -1);
  const tenpai = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27];
  assert.equal(R.shanten(tenpai, []), 0);
});

test('牌名映射', () => {
  assert.equal(R.tileName(0), '一万');
  assert.equal(R.tileName(27), '东');
  assert.equal(R.tileName(31), '红中');
  assert.equal(R.tileName(34), '春花');
});

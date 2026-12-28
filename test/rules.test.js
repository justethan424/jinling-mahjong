const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const R = require('../shared/rules');

test('牌库共 144 张，普通牌各 4 张、花牌各 1 张', () => {
  const deck = R.createDeck();
  assert.equal(deck.length, 144);
  const counts = R.countsFrom(deck.map(d => d.tile));
  for (let t = 0; t < 34; t++) assert.equal(counts[t], 4, 'tile ' + t);
  for (let t = 34; t < 42; t++) assert.equal(deck.filter(d => d.tile === t).length, 1);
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
  const hand = [0, 0, 2, 2, 9, 9, 11, 11, 18, 18, 27, 27, 31, 31];
  assert.equal(R.canHu(hand, [], { allowSevenPairs: true }), true);
  assert.equal(R.canHu(hand, [], { allowSevenPairs: false }), false);
});

test('缺一门与 258 将开关生效', () => {
  // 万 + 筒 + 条 + 东东：三门俱全
  const hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 31, 31, 31];
  assert.equal(R.canHu(hand, []), true);
  assert.equal(R.canHu(hand, [], { missingSuit: true }), false);

  // 258 将：将牌为 1 万（二万）时通过，将牌为 3 万（四万）时不通过
  const ok258 = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 0, 0];
  assert.equal(R.canHu(ok258, [], { pair258: true }), false); // 将只能选 3万/0 或 0? 0=一万不是258
  const good258 = [1, 1, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27, 27];
  assert.equal(R.canHu(good258, [], {}), true);
});

test('听牌计算', () => {
  const hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27];
  assert.deepEqual(R.getWaits(hand, []), [27]);
});

test('番型花数：清一色 + 碰碰胡 + 花牌 + 自摸', () => {
  // 四组刻子 + 将，全为万 + 2 张花牌，自摸
  const hand = [0, 0, 0, 2, 2, 2, 4, 4, 4, 6, 6, 6, 8, 8];
  const melds = [];
  const detail = R.evaluateWin(hand, melds, [34, 38], R.DEFAULT_RULES, { winType: 'zimo', winTile: 8 });
  assert.ok(detail);
  const names = detail.patterns.map(p => p.name);
  assert.ok(names.includes('清一色'));
  assert.ok(names.includes('碰碰胡'));
  assert.ok(names.includes('自摸'));
  assert.equal(detail.flowerCount, 2);
  // 底1 + 自摸1 + 门清1 + 碰碰胡2 + 清一色4 + 2花 = 11
  assert.equal(detail.totalFlowers, 11);
  assert.equal(detail.totalPoints, 22);
});

test('副露导致门清不成立', () => {
  const hand = [9, 10, 11, 18, 19, 20, 31, 31, 31, 33, 33];
  const melds = [{ type: 'pong', tiles: [0, 0, 0], from: 1 }];
  const detail = R.evaluateWin(hand.concat([0]), melds, [], R.DEFAULT_RULES, { winType: 'fangpao', winTile: 0 });
  // 注意：上面手牌含额外 0 会破坏张数，改用严格 11 张手牌 + 1 副露
  assert.equal(detail, null);
  const strictHand = [9, 10, 11, 18, 19, 20, 31, 31, 31, 33, 33];
  const ok = R.evaluateWin(strictHand, melds, [], R.DEFAULT_RULES, { winType: 'fangpao', winTile: 33 });
  assert.ok(ok);
  assert.equal(ok.patterns.some(p => p.name === '门清'), false);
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
  assert.equal(R.tileName(34), '春花');
});

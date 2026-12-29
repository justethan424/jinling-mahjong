/* 南京麻将（金陵麻将）规则引擎 — Node / 浏览器通用
 * 牌号：0-8 万、9-17 筒、18-26 条、27-30 东南西北（普通牌 124 张）
 *       31-33 中发白（各 4 张）、34-41 春夏秋冬梅兰竹菊（各 1 张）
 *       31-41 共 20 张为「硬花」，摸到即亮出补牌，不进手牌、不可碰杠打
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MahjongRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SUIT_NAMES = ['万', '筒', '条'];
  const NUM_CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const WIND_NAMES = ['东', '南', '西', '北'];
  const DRAGON_NAMES = ['红中', '发财', '白板'];
  const FLOWER_NAMES = ['春花', '夏花', '秋花', '冬花', '梅花', '兰花', '竹花', '菊花'];

  const BASIC_TILE_COUNT = 31;   // 0..30 可组成面子的牌
  const FIRST_FLOWER = 31;       // 31..41 硬花

  const DEFAULT_RULES = {
    missingSuit: false,        // 额外约束：胡牌必须缺一门
    pair258: false,           // 额外约束：将牌必须为 2/5/8
    allowSevenPairs: true,    // 允许七对
    fourAsTwoPairs: true,     // 七对中四张相同算两对
    allowKong: true,          // 允许杠
    flowerSetBonus: true,     // 春夏秋冬 / 梅兰竹菊 集齐各 +2 花
    flowerDouble: true,       // 砸2：(硬花+软花)×2
    runFlowers: 20,           // 跑花：成牌加 20 花
    minHardFlowers: 4,        // 非门清小胡至少 4 张硬花（门清或大胡免）
    minFlowers: 1,            // 总花数下限
    pointsPerFlower: 1,       // 每花折算分值
    deadWallCount: 8,         // 王牌张数
    aiThinkMs: 950,           // 每步出牌间隔（约 1 秒，节奏接近真人）
  };

  // 南京麻将花数（单位：花）
  const PATTERN_FLOWERS = {
    run: 20,            // 跑20
    menqing: 20,        // 门清
    mixedSuit: 40,      // 混一色
    pureSuit: 60,       // 清一色
    allPungs: 40,       // 对对胡
    sevenPairs: 60,     // 七对
    noFlower: 40,       // 无花果（0 硬花且门清）
    kongDraw: 40,       // 大杠开（杠后补牌胡）
    flowerDraw: 20,     // 小杠开（摸硬花补牌胡）
    lastTile: 10,       // 海底捞月
    flowerSet: 2,       // 春夏秋冬 / 梅兰竹菊
    windPair: 1,        // 风对 / 风碰
    missingOne: 1,      // 缺一门
    edgeWait: 1,        // 压档 / 边枝 / 独占
  };

  const BIG_HAND_NAMES = new Set(['混一色', '清一色', '对对胡', '七对', '无花果', '大杠开']);

  function isFlower(tile) { return tile >= FIRST_FLOWER && tile <= 41; }
  function isWind(tile) { return tile >= 27 && tile <= 30; }
  function isHonor(tile) { return tile >= 27 && tile <= 30; }
  function suitOf(tile) { return tile < 27 ? Math.floor(tile / 9) : -1; }

  function tileName(tile) {
    if (tile < 27) return NUM_CN[tile % 9] + SUIT_NAMES[Math.floor(tile / 9)];
    if (tile <= 30) return WIND_NAMES[tile - 27];
    if (tile <= 33) return DRAGON_NAMES[tile - 31];
    if (tile <= 41) return FLOWER_NAMES[tile - 34];
    return '?';
  }

  function tilesToText(tiles) {
    return tiles.map(tileName).join(' ');
  }

  function createDeck() {
    const deck = [];
    let id = 0;
    for (let tile = 0; tile < 42; tile++) {
      const copies = tile >= 34 ? 1 : 4;   // 31-33 中发白各 4 张，34-41 花牌各 1 张
      for (let n = 0; n < copies; n++) deck.push({ id: id++, tile: tile });
    }
    return deck;
  }

  function shuffle(deck, rng) {
    const arr = deck.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = rng(i + 1);
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  function sortTiles(tiles) {
    return tiles.slice().sort((a, b) => a - b);
  }

  function countsFrom(tiles) {
    const counts = new Array(BASIC_TILE_COUNT).fill(0);
    for (const t of tiles) {
      if (t >= 0 && t < BASIC_TILE_COUNT) counts[t]++;
    }
    return counts;
  }

  function allZeroFrom(counts, idx) {
    for (let i = idx; i < BASIC_TILE_COUNT; i++) if (counts[i] > 0) return false;
    return true;
  }

  function extractMelds(counts, idx, need, acc, out) {
    if (need === 0) {
      if (allZeroFrom(counts, idx)) out.push(acc.slice());
      return;
    }
    while (idx < BASIC_TILE_COUNT && counts[idx] === 0) idx++;
    if (idx >= BASIC_TILE_COUNT) return;

    if (counts[idx] >= 3) {
      counts[idx] -= 3;
      acc.push([idx, idx, idx]);
      extractMelds(counts, idx, need - 1, acc, out);
      acc.pop();
      counts[idx] += 3;
    }
    if (idx < 27 && (idx % 9) <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {
      counts[idx]--; counts[idx + 1]--; counts[idx + 2]--;
      acc.push([idx, idx + 1, idx + 2]);
      extractMelds(counts, idx, need - 1, acc, out);
      acc.pop();
      counts[idx]++; counts[idx + 1]++; counts[idx + 2]++;
    }
  }

  function checkSuitConstraint(allTiles, rules) {
    if (rules.missingSuit) {
      const suits = [0, 0, 0];
      for (const t of allTiles) {
        if (t < 27) suits[Math.floor(t / 9)]++;
      }
      if (suits[0] > 0 && suits[1] > 0 && suits[2] > 0) return false;
    }
    return true;
  }

  function isSevenPairs(handTiles, melds, rules) {
    if (!rules.allowSevenPairs || melds.length > 0 || handTiles.length !== 14) return false;
    const counts = countsFrom(handTiles);
    for (let i = 0; i < BASIC_TILE_COUNT; i++) {
      const c = counts[i];
      if (c === 0 || c === 2) continue;
      if (c === 4 && rules.fourAsTwoPairs) continue;
      return false;
    }
    return true;
  }

  function findWinDecompositions(handTiles, melds, rules) {
    const rulesMerged = Object.assign({}, DEFAULT_RULES, rules || {});
    const allTiles = handTiles.concat();
    for (const m of melds) {
      for (const t of m.tiles) allTiles.push(t);
    }
    if (!checkSuitConstraint(allTiles, rulesMerged)) return [];

    const results = [];
    const meldCount = melds.length;
    const handCounts = countsFrom(handTiles);

    if (meldCount === 0 && isSevenPairs(handTiles, melds, rulesMerged)) {
      results.push({ pair: -1, melds: [], sevenPairs: true });
    }

    const needMelds = 4 - meldCount;
    if (needMelds >= 0 && handTiles.length === 14 - meldCount * 3) {
      for (let pair = 0; pair < BASIC_TILE_COUNT; pair++) {
        if (handCounts[pair] < 2) continue;
        if (rulesMerged.pair258 && !(pair < 27 && (pair % 9 === 1 || pair % 9 === 4 || pair % 9 === 7))) continue;
        const counts = handCounts.slice();
        counts[pair] -= 2;
        const out = [];
        extractMelds(counts, 0, needMelds, [], out);
        for (const m of out) results.push({ pair: pair, melds: m, sevenPairs: false });
      }
    }
    return results;
  }

  // 软花：风对/风碰、缺一门、压档/边枝/独占
  function softFlowersFor(decomp, melds, rules, context) {
    const items = [];
    const ctx = context || {};
    const handCounts = countsFrom(ctx.handTiles || []);
    const allTiles = (ctx.handTiles || []).concat();
    for (const m of melds || []) allTiles.push(...m.tiles);

    for (let w = 27; w <= 30; w++) {
      if (handCounts[w] >= 2) items.push({ name: `风对·${WIND_NAMES[w - 27]}`, flowers: PATTERN_FLOWERS.windPair, category: 'soft' });
      const windPong = (melds || []).some(m => m.type === 'pong' && m.tiles[0] === w);
      if (windPong) items.push({ name: `风碰·${WIND_NAMES[w - 27]}`, flowers: PATTERN_FLOWERS.windPair, category: 'soft' });
    }

    const suits = new Set();
    for (const t of allTiles) if (t < 27) suits.add(Math.floor(t / 9));
    const hasWindOrDragon = allTiles.some(t => t >= 27);
    const isPure = suits.size === 1 && !hasWindOrDragon;
    const isMixed = suits.size === 1 && hasWindOrDragon;
    if (suits.size <= 2 && !isPure && !isMixed) {
      items.push({ name: '缺一门', flowers: PATTERN_FLOWERS.missingOne, category: 'soft' });
    }

    // 胡牌张听型：压档（嵌张）/边枝（边张）/独占（单钓将）
    const winTile = ctx.winTile;
    if (winTile !== null && winTile !== undefined && winTile >= 0 && !decomp.sevenPairs) {
      let waitType = null;
      if (decomp.pair === winTile) {
        waitType = '独占';
      } else {
        for (const m of decomp.melds) {
          if (m[0] === m[1] && m[1] === m[2]) continue;
          const pos = m.indexOf(winTile);
          if (pos < 0) continue;
          if (pos === 1) waitType = '压档';
          else if ((m[0] === 0 && m[1] === 1 && m[2] === 2 && winTile === 2) ||
                   (m[0] === 6 && m[1] === 7 && m[2] === 8 && winTile === 6)) {
            waitType = '边枝';
          }
          break;
        }
      }
      if (waitType) items.push({ name: waitType, flowers: PATTERN_FLOWERS.edgeWait, category: 'soft' });
    }
    return items;
  }

  function patternsFor(decomp, melds, flowers, rules, context) {
    const ctx = context || {};
    const allTiles = decomp.melds.reduce((a, m) => a.concat(m), []);
    if (decomp.pair >= 0) allTiles.push(decomp.pair, decomp.pair);
    for (const m of melds || []) allTiles.push(...m.tiles);

    const items = [];
    const open = (melds || []).some(m => m.type === 'pong' || m.type === 'kong');
    const isMenqing = !open && !decomp.sevenPairs;

    const suits = new Set();
    let hasWind = false;
    for (const t of allTiles) {
      if (t < 27) suits.add(Math.floor(t / 9));
      else hasWind = true;
    }
    const isPure = suits.size === 1 && !hasWind;
    const isMixed = suits.size === 1 && hasWind;

    if (isPure) items.push({ name: '清一色', flowers: PATTERN_FLOWERS.pureSuit, category: 'pattern' });
    else if (isMixed) items.push({ name: '混一色', flowers: PATTERN_FLOWERS.mixedSuit, category: 'pattern' });

    if (decomp.sevenPairs) {
      items.push({ name: '七对', flowers: PATTERN_FLOWERS.sevenPairs, category: 'pattern' });
    } else {
      const allPungs = decomp.melds.every(m => m[0] === m[1] && m[1] === m[2]) &&
        (melds || []).every(m => m.type === 'pong' || m.type === 'kong');
      if (allPungs) items.push({ name: '对对胡', flowers: PATTERN_FLOWERS.allPungs, category: 'pattern' });
    }

    if ((flowers || []).length === 0 && isMenqing) {
      items.push({ name: '无花果', flowers: PATTERN_FLOWERS.noFlower, category: 'pattern' });
    }
    if (isMenqing) items.push({ name: '门清', flowers: PATTERN_FLOWERS.menqing, category: 'pattern' });

    if (ctx.kongDraw) items.push({ name: '大杠开', flowers: PATTERN_FLOWERS.kongDraw, category: 'pattern' });
    else if (ctx.flowerDraw) items.push({ name: '小杠开', flowers: PATTERN_FLOWERS.flowerDraw, category: 'pattern' });
    if (ctx.lastTile) items.push({ name: '海底捞月', flowers: PATTERN_FLOWERS.lastTile, category: 'pattern' });

    const flowerList = (flowers || []).slice();
    if (rules.flowerSetBonus) {
      const have = new Set(flowerList);
      if ([34, 35, 36, 37].every(f => have.has(f))) items.push({ name: '春夏秋冬', flowers: PATTERN_FLOWERS.flowerSet, category: 'hard' });
      if ([38, 39, 40, 41].every(f => have.has(f))) items.push({ name: '梅兰竹菊', flowers: PATTERN_FLOWERS.flowerSet, category: 'hard' });
    }
    items.push({ name: '跑花', flowers: rules.runFlowers, category: 'run' });
    return items;
  }

  function describeGroups(decomp, melds, handTiles) {
    const groups = [];
    if (decomp.sevenPairs) {
      const c = countsFrom(handTiles);
      for (let t = 0; t < BASIC_TILE_COUNT; t++) {
        for (let k = 0; k < Math.floor(c[t] / 2); k++) {
          groups.push({ type: '对子', text: `${tileName(t)} ${tileName(t)}` });
        }
      }
    } else {
      for (const m of decomp.melds) {
        const isPung = m[0] === m[1] && m[1] === m[2];
        groups.push({ type: isPung ? '刻子' : '顺子', text: tilesToText(m) });
      }
      if (decomp.pair >= 0) {
        groups.push({ type: '将牌', text: `${tileName(decomp.pair)} ${tileName(decomp.pair)}` });
      }
    }
    for (const m of melds || []) {
      const label = m.type === 'pong' ? '碰' : (m.concealed ? '暗杠' : '明杠');
      groups.push({ type: label, text: tilesToText(m.tiles), open: true });
    }
    return groups;
  }

  // 评估胡牌并选出花数最高的拆解；同时生成完整结算明细
  function evaluateWin(handTiles, melds, flowers, rules, context) {
    const rulesMerged = Object.assign({}, DEFAULT_RULES, rules || {});
    const decomps = findWinDecompositions(handTiles, melds, rulesMerged);
    if (decomps.length === 0) return null;

    const flowerList = sortTiles(flowers || []);
    const hardTotalBase = flowerList.length;
    const ctx = context || {};

    let best = null;
    for (const decomp of decomps) {
      const patterns = patternsFor(decomp, melds, flowerList, rulesMerged, ctx);
      const soft = softFlowersFor(decomp, melds, rulesMerged, Object.assign({}, ctx, { handTiles }));
      const softSum = soft.reduce((s, p) => s + p.flowers, 0);
      const hardBonus = patterns.filter(p => p.category === 'hard').reduce((s, p) => s + p.flowers, 0);
      const patternSum = patterns.filter(p => p.category === 'pattern').reduce((s, p) => s + p.flowers, 0);
      const runSum = patterns.filter(p => p.category === 'run').reduce((s, p) => s + p.flowers, 0);
      const doubleFactor = rulesMerged.flowerDouble ? 2 : 1;
      const doubled = (hardTotalBase + hardBonus + softSum) * doubleFactor;
      const totalFlowers = doubled + patternSum + runSum;
      const isBig = patterns.some(p => BIG_HAND_NAMES.has(p.name));
      const isMenqing = patterns.some(p => p.name === '门清');
      if (!isMenqing && !isBig && hardTotalBase < rulesMerged.minHardFlowers) continue;
      if (totalFlowers < rulesMerged.minFlowers) continue;
      if (!best || totalFlowers > best.totalFlowers) {
        best = { decomp, patterns, soft, softSum, patternSum, runSum, hardBonus, doubleFactor, doubled, totalFlowers };
      }
    }
    if (!best) return null;

    const groups = describeGroups(best.decomp, melds, handTiles);
    return {
      hand: sortTiles(handTiles),
      melds: (melds || []).map(m => ({ type: m.type, tiles: m.tiles.slice(), from: m.from })),
      winTile: ctx.winTile !== undefined ? ctx.winTile : null,
      winType: ctx.winType ? ctx.winType : 'fangpao',
      patterns: best.patterns,
      softItems: best.soft,
      hardItems: flowerList.map(tileName),
      hardCount: flowerList.length,
      hardBonus: best.hardBonus,
      softTotal: best.softSum,
      patternTotal: best.patternSum,
      runTotal: best.runSum,
      doubleFactor: best.doubleFactor,
      doubledFlowers: best.doubled,
      flowerTiles: flowerList,
      flowerCount: flowerList.length,
      totalFlowers: best.totalFlowers,
      pointsPerFlower: rulesMerged.pointsPerFlower,
      totalPoints: best.totalFlowers * rulesMerged.pointsPerFlower,
      sevenPairs: best.decomp.sevenPairs,
      pair: best.decomp.pair,
      handText: tilesToText(sortTiles(handTiles)),
      groups,
      groupText: groups.map(g => `${g.type} ${g.text}`).join(' + '),
    };
  }

  function canHu(handTiles, melds, rules, flowers, context) {
    return !!evaluateWin(handTiles, melds, flowers || [], rules, context);
  }

  function getWaits(handTiles, melds, rules, flowers, context) {
    const waits = [];
    for (let t = 0; t < BASIC_TILE_COUNT; t++) {
      const c = handTiles.filter(x => x === t).length;
      if (c >= 4) continue;
      if (canHu(handTiles.concat([t]), melds, rules, flowers, Object.assign({}, context, { winTile: t }))) waits.push(t);
    }
    return waits;
  }

  // 向听数（仅 0..30 基础牌），数值越小越好，-1 表示已胡
  function shanten(handTiles, melds, rules) {
    const rulesMerged = Object.assign({}, DEFAULT_RULES, rules || {});
    const counts = countsFrom(handTiles);
    const fixedMelds = (melds || []).length;
    let best = 8;

    if (rulesMerged.allowSevenPairs && fixedMelds === 0 && handTiles.length <= 14) {
      let pairs = 0, singles = 0;
      for (let i = 0; i < BASIC_TILE_COUNT; i++) {
        if (counts[i] >= 4 && rulesMerged.fourAsTwoPairs) pairs += 2;
        else if (counts[i] >= 2) pairs++;
        else if (counts[i] === 1) singles++;
      }
      const sevenShanten = 6 - pairs + Math.max(0, singles - Math.max(0, 7 - pairs));
      if (sevenShanten < best) best = sevenShanten;
    }

    function search(countsArr, idx, meldsDone, hasPair, taatsu) {
      while (idx < BASIC_TILE_COUNT && countsArr[idx] === 0) idx++;
      if (idx >= BASIC_TILE_COUNT) {
        const M = meldsDone + fixedMelds;
        const pairBonus = hasPair ? 1 : 0;
        const effectiveTaatsu = Math.min(taatsu, Math.max(0, 4 - M - pairBonus));
        let sh = 8 - 2 * M - pairBonus - effectiveTaatsu;
        if (!hasPair && taatsu > 0) {
          const t2 = Math.min(taatsu - 1, Math.max(0, 4 - M - 1));
          sh = Math.min(sh, 8 - 2 * M - 1 - t2);
        }
        if (sh < best) best = sh;
        return;
      }
      const maxTaatsu = 4 - meldsDone - fixedMelds;
      if (countsArr[idx] >= 3) {
        countsArr[idx] -= 3;
        search(countsArr, idx, meldsDone + 1, hasPair, taatsu);
        countsArr[idx] += 3;
      }
      if (idx < 27 && idx % 9 <= 6 && countsArr[idx + 1] > 0 && countsArr[idx + 2] > 0) {
        countsArr[idx]--; countsArr[idx + 1]--; countsArr[idx + 2]--;
        search(countsArr, idx, meldsDone + 1, hasPair, taatsu);
        countsArr[idx]++; countsArr[idx + 1]++; countsArr[idx + 2]++;
      }
      if (!hasPair && countsArr[idx] >= 2) {
        countsArr[idx] -= 2;
        search(countsArr, idx, meldsDone, true, taatsu);
        countsArr[idx] += 2;
      }
      if (taatsu < maxTaatsu && idx < 27 && idx % 9 <= 7 && countsArr[idx + 1] > 0) {
        countsArr[idx]--; countsArr[idx + 1]--;
        search(countsArr, idx, meldsDone, hasPair, taatsu + 1);
        countsArr[idx]++; countsArr[idx + 1]++;
      }
      if (taatsu < maxTaatsu && idx < 27 && idx % 9 <= 6 && countsArr[idx + 2] > 0) {
        countsArr[idx]--; countsArr[idx + 2]--;
        search(countsArr, idx, meldsDone, hasPair, taatsu + 1);
        countsArr[idx]++; countsArr[idx + 2]++;
      }
      countsArr[idx]--;
      search(countsArr, idx, meldsDone, hasPair, taatsu);
      countsArr[idx]++;
    }

    search(counts, 0, 0, false, 0);
    return Math.max(-1, Math.min(best, 8 - 2 * fixedMelds));
  }

  return {
    DEFAULT_RULES, PATTERN_FLOWERS,
    SUIT_NAMES, NUM_CN, WIND_NAMES, DRAGON_NAMES, FLOWER_NAMES,
    BASIC_TILE_COUNT, FIRST_FLOWER, BIG_HAND_NAMES,
    isFlower, isWind, isHonor, suitOf,
    tileName, tilesToText, createDeck, shuffle, sortTiles, countsFrom,
    findWinDecompositions, canHu, getWaits, evaluateWin, shanten,
  };
});

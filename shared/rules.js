/* 南京麻将共享规则引擎（Node / 浏览器通用） */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MahjongRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SUIT_NAMES = ['万', '筒', '条'];
  const NUM_CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR_NAMES = ['东', '南', '西', '北', '中', '发', '白'];
  const FLOWER_NAMES = ['春', '夏', '秋', '冬', '梅', '兰', '竹', '菊'];

  const DEFAULT_RULES = {
    missingSuit: false,        // 必须缺一门（万/筒/条至少缺一门）
    pair258: false,           // 将牌必须为 2/5/8
    allowSevenPairs: true,    // 允许七对
    fourAsTwoPairs: true,     // 七对中四张相同算两对
    allowKong: true,          // 允许杠
    flowerSetBonus: true,     // 春夏秋冬 / 梅兰竹菊 集齐额外加花
    minFlowers: 1,            // 起胡花数（底花计入）
    pointsPerFlower: 2,       // 每花折算分值
    deadWallCount: 14,        // 王牌张数
    aiThinkMs: 700,           // AI 出牌间隔
  };

  const PATTERN_FLOWERS = {
    base: 1,
    selfDraw: 1,
    concealed: 1,
    allPungs: 2,
    pureSuit: 4,
    mixedSuit: 2,
    sevenPairs: 2,
    kongDraw: 1,
    lastTile: 1,
    flower: 1,
    flowerSet: 2,
  };

  function isFlower(tile) { return tile >= 34 && tile <= 41; }
  function isHonor(tile) { return tile >= 27 && tile <= 33; }
  function suitOf(tile) { return tile < 27 ? Math.floor(tile / 9) : -1; }

  function tileName(tile) {
    if (tile < 27) return NUM_CN[tile % 9] + SUIT_NAMES[Math.floor(tile / 9)];
    if (tile <= 33) return HONOR_NAMES[tile - 27];
    if (tile <= 41) return FLOWER_NAMES[tile - 34] + '花';
    return '?';
  }

  function tilesToText(tiles) {
    return tiles.map(tileName).join(' ');
  }

  function createDeck() {
    const deck = [];
    let id = 0;
    for (let tile = 0; tile < 42; tile++) {
      const copies = isFlower(tile) ? 1 : 4;
      for (let n = 0; n < copies; n++) deck.push({ id: id++, tile: tile });
    }
    return deck;
  }

  // Fisher-Yates；rng(max) 返回 [0, max) 的均匀随机整数（服务端使用 crypto.randomInt）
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
    const counts = new Array(34).fill(0);
    for (const t of tiles) {
      if (t < 34 && t >= 0) counts[t]++;
    }
    return counts;
  }

  function allZeroFrom(counts, idx) {
    for (let i = idx; i < 34; i++) if (counts[i] > 0) return false;
    return true;
  }

  // 递归拆面子（刻子 / 顺子），返回所有可行组合
  function extractMelds(counts, idx, need, acc, out) {
    if (need === 0) {
      if (allZeroFrom(counts, idx)) out.push(acc.slice());
      return;
    }
    while (idx < 34 && counts[idx] === 0) idx++;
    if (idx >= 34) return;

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
    if (rules.pair258) {
      // 在胡牌拆解阶段校验将牌
    }
    return true;
  }

  function isSevenPairs(handTiles, melds, rules) {
    if (!rules.allowSevenPairs || melds.length > 0 || handTiles.length !== 14) return false;
    const counts = countsFrom(handTiles);
    for (let i = 0; i < 34; i++) {
      const c = counts[i];
      if (c === 0) continue;
      if (c === 2) continue;
      if (c === 4 && rules.fourAsTwoPairs) continue;
      return false;
    }
    return true;
  }

  // 返回胡牌拆解列表；每项 { pair, melds, sevenPairs }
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
      for (let pair = 0; pair < 34; pair++) {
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

  function canHu(handTiles, melds, rules) {
    return findWinDecompositions(handTiles, melds, rules).length > 0;
  }

  function getWaits(handTiles, melds, rules) {
    const waits = [];
    for (let t = 0; t < 34; t++) {
      const c = handTiles.filter(x => x === t).length;
      if (c >= 4) continue;
      if (canHu(handTiles.concat([t]), melds, rules)) waits.push(t);
    }
    return waits;
  }

  function patternsFor(decomp, melds, flowers, rules, context) {
    const allTiles = decomp.melds.reduce((a, m) => a.concat(m), []);
    if (decomp.pair >= 0) allTiles.push(decomp.pair, decomp.pair);
    for (const m of melds || []) allTiles.push(...m.tiles);

    const patterns = [{ name: '底花', flowers: PATTERN_FLOWERS.base }];
    const ctx = context || {};

    if (ctx.winType === 'zimo') patterns.push({ name: '自摸', flowers: PATTERN_FLOWERS.selfDraw });
    if (!(melds || []).some(m => m.type === 'pong' || m.type === 'kong')) {
      patterns.push({ name: '门清', flowers: PATTERN_FLOWERS.concealed });
    }

    if (decomp.sevenPairs) {
      patterns.push({ name: '七对', flowers: PATTERN_FLOWERS.sevenPairs });
    } else {
      const allPungs = decomp.melds.every(m => m[0] === m[1] && m[1] === m[2]) &&
        (melds || []).every(m => m.type === 'pong' || m.type === 'kong');
      if (allPungs) patterns.push({ name: '碰碰胡', flowers: PATTERN_FLOWERS.allPungs });
    }

    const suits = new Set();
    let hasHonor = false;
    for (const t of allTiles) {
      if (t < 27) suits.add(Math.floor(t / 9));
      else hasHonor = true;
    }
    if (suits.size === 1 && !hasHonor) {
      patterns.push({ name: '清一色', flowers: PATTERN_FLOWERS.pureSuit });
    } else if (suits.size === 1 && hasHonor) {
      patterns.push({ name: '混一色', flowers: PATTERN_FLOWERS.mixedSuit });
    }

    if (ctx.kongDraw) patterns.push({ name: '杠上开花', flowers: PATTERN_FLOWERS.kongDraw });
    if (ctx.lastTile) patterns.push({ name: '海底捞月', flowers: PATTERN_FLOWERS.lastTile });

    const flowerList = (flowers || []).slice();
    for (const f of flowerList) patterns.push({ name: tileName(f), flowers: PATTERN_FLOWERS.flower, isFlower: true });
    if (rules.flowerSetBonus) {
      const have = new Set(flowerList);
      if ([34, 35, 36, 37].every(f => have.has(f))) patterns.push({ name: '春夏秋冬', flowers: PATTERN_FLOWERS.flowerSet });
      if ([38, 39, 40, 41].every(f => have.has(f))) patterns.push({ name: '梅兰竹菊', flowers: PATTERN_FLOWERS.flowerSet });
    }
    return patterns;
  }

  // 将最佳拆解描述为可读的牌组列表，供结算明细逐项展示
  function describeGroups(decomp, melds, handTiles) {
    const groups = [];
    if (decomp.sevenPairs) {
      const c = countsFrom(handTiles);
      for (let t = 0; t < 34; t++) {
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

  // 评估胡牌并选出花数最高的拆解
  function evaluateWin(handTiles, melds, flowers, rules, context) {
    const rulesMerged = Object.assign({}, DEFAULT_RULES, rules || {});
    const decomps = findWinDecompositions(handTiles, melds, rulesMerged);
    if (decomps.length === 0) return null;

    let best = null;
    for (const decomp of decomps) {
      const patterns = patternsFor(decomp, melds, flowers, rulesMerged, context);
      const totalFlowers = patterns.reduce((sum, p) => sum + p.flowers, 0);
      if (!best || totalFlowers > best.totalFlowers) {
        best = { decomp, patterns, totalFlowers };
      }
    }
    if (best.totalFlowers < rulesMerged.minFlowers) return null;

    const groups = describeGroups(best.decomp, melds, handTiles);
    return {
      hand: sortTiles(handTiles),
      melds: (melds || []).map(m => ({ type: m.type, tiles: m.tiles.slice(), from: m.from })),
      winTile: context && context.winTile !== undefined ? context.winTile : null,
      winType: context && context.winType ? context.winType : 'fangpao',
      patterns: best.patterns,
      flowerTiles: sortTiles(flowers || []),
      flowerCount: (flowers || []).length,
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

  // 向听数评估（含副露），仅用于 AI 与听牌提示；数值越小越好，-1 表示已胡
  function shanten(handTiles, melds, rules) {
    const rulesMerged = Object.assign({}, DEFAULT_RULES, rules || {});
    const counts = countsFrom(handTiles);
    const fixedMelds = (melds || []).length;
    let best = 8;

    if (rulesMerged.allowSevenPairs && fixedMelds === 0 && handTiles.length <= 14) {
      let pairs = 0, singles = 0;
      for (let i = 0; i < 34; i++) {
        if (counts[i] >= 4 && rulesMerged.fourAsTwoPairs) pairs += 2;
        else if (counts[i] >= 2) pairs++;
        else if (counts[i] === 1) singles++;
      }
      const sevenShanten = 6 - pairs + Math.max(0, singles - Math.max(0, 7 - pairs));
      if (sevenShanten < best) best = sevenShanten;
    }

    function search(countsArr, idx, meldsDone, hasPair, taatsu) {
      while (idx < 34 && countsArr[idx] === 0) idx++;
      if (idx >= 34) {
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
      // 刻子
      if (countsArr[idx] >= 3) {
        countsArr[idx] -= 3;
        search(countsArr, idx, meldsDone + 1, hasPair, taatsu);
        countsArr[idx] += 3;
      }
      // 顺子
      if (idx < 27 && idx % 9 <= 6 && countsArr[idx + 1] > 0 && countsArr[idx + 2] > 0) {
        countsArr[idx]--; countsArr[idx + 1]--; countsArr[idx + 2]--;
        search(countsArr, idx, meldsDone + 1, hasPair, taatsu);
        countsArr[idx]++; countsArr[idx + 1]++; countsArr[idx + 2]++;
      }
      // 将牌
      if (!hasPair && countsArr[idx] >= 2) {
        countsArr[idx] -= 2;
        search(countsArr, idx, meldsDone, true, taatsu);
        countsArr[idx] += 2;
      }
      // 两面/边张搭子
      if (taatsu < maxTaatsu && idx < 27 && idx % 9 <= 7 && countsArr[idx + 1] > 0) {
        countsArr[idx]--; countsArr[idx + 1]--;
        search(countsArr, idx, meldsDone, hasPair, taatsu + 1);
        countsArr[idx]++; countsArr[idx + 1]++;
      }
      // 嵌张搭子
      if (taatsu < maxTaatsu && idx < 27 && idx % 9 <= 6 && countsArr[idx + 2] > 0) {
        countsArr[idx]--; countsArr[idx + 2]--;
        search(countsArr, idx, meldsDone, hasPair, taatsu + 1);
        countsArr[idx]++; countsArr[idx + 2]++;
      }
      // 单张弃置
      countsArr[idx]--;
      search(countsArr, idx, meldsDone, hasPair, taatsu);
      countsArr[idx]++;
    }

    search(counts, 0, 0, false, 0);
    return Math.max(-1, Math.min(best, 8 - 2 * fixedMelds));
  }

  return {
    DEFAULT_RULES,
    PATTERN_FLOWERS,
    SUIT_NAMES,
    NUM_CN,
    HONOR_NAMES,
    FLOWER_NAMES,
    isFlower,
    isHonor,
    suitOf,
    tileName,
    tilesToText,
    createDeck,
    shuffle,
    sortTiles,
    countsFrom,
    findWinDecompositions,
    canHu,
    getWaits,
    evaluateWin,
    shanten,
  };
});

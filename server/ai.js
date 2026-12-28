const R = require('../shared/rules');

const shantenCache = new Map();
function cachedShanten(hand, melds, rules) {
  const key = hand.join(',') + '|' + melds.length + '|' + (rules.pair258 ? 1 : 0) +
    (rules.missingSuit ? 1 : 0) + (rules.allowSevenPairs ? 1 : 0);
  let v = shantenCache.get(key);
  if (v === undefined) {
    v = R.shanten(hand, melds, rules);
    if (shantenCache.size > 40000) shantenCache.clear();
    shantenCache.set(key, v);
  }
  return v;
}

function aiChooseDiscard(player, room) {
  const hand = player.hand;
  const melds = player.melds;
  const rules = room.rules;
  if (hand.length === 1) return hand[0];

  let bestTile = hand[0];
  let bestScore = -Infinity;
  const seen = new Set();

  for (const tile of hand) {
    if (seen.has(tile)) continue;
    seen.add(tile);
    const rest = hand.slice();
    rest.splice(rest.indexOf(tile), 1);
    const sh = cachedShanten(rest, melds, rules);
    const counts = R.countsFrom(rest);
    let useful = 0;
    for (let t = 0; t < 34; t++) {
      if (counts[t] >= 4) continue;
      const sh2 = cachedShanten(rest.concat([t]), melds, rules);
      if (sh2 < sh) useful += sh2 === -1 ? 14 : 4;
      else if (sh2 === sh) useful += 0.4;
    }
    const centerBonus = tile < 27 ? 0.7 - Math.abs((tile % 9) - 4) * 0.09 : -0.2;
    const score = -sh * 24 + useful + centerBonus;
    if (score > bestScore) {
      bestScore = score;
      bestTile = tile;
    }
  }
  return bestTile;
}

function aiChooseClaim(player, pending, room) {
  const option = pending.options.find(o => o.seat === player.seat);
  if (!option) return { action: 'pass' };
  const actions = option.actions;
  if (actions.includes('hu')) return { action: 'hu', claimType: 'hu' };
  if (actions.includes('kong')) {
    return { action: 'kong', claimType: 'kong', tile: pending.tile };
  }
  if (actions.includes('pong')) {
    const rest = player.hand.filter(t => t !== pending.tile);
    const before = cachedShanten(player.hand.concat([pending.tile]), player.melds, room.rules);
    const after = cachedShanten(rest, player.melds.concat([{ type: 'pong', tiles: [pending.tile, pending.tile, pending.tile] }]), room.rules);
    if (after <= before) return { action: 'pong', claimType: 'pong', tile: pending.tile };
  }
  return { action: 'pass' };
}

function aiChooseSelfAction(player, room) {
  // 摸牌后自摸优先
  if (player.canHuSelf && R.evaluateWin(player.hand, player.melds, player.flowers, room.rules,
    { winType: 'zimo', winTile: player.drawnTile, kongDraw: player.kongDraw, lastTile: room.wall.length === 0 })) {
    return { action: 'hu', claimType: 'zimo' };
  }
  const concealedKong = player.selfActions && player.selfActions.find(a => a.type === 'concealedKong');
  if (concealedKong) {
    return { action: 'kong', claimType: 'concealedKong', tile: concealedKong.tile };
  }
  const addedKong = player.selfActions && player.selfActions.find(a => a.type === 'addedKong');
  if (addedKong) {
    return { action: 'kong', claimType: 'addedKong', tile: addedKong.tile };
  }
  return null;
}

module.exports = { aiChooseDiscard, aiChooseClaim, aiChooseSelfAction };

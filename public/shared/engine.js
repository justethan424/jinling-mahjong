/* 南京麻将对局引擎（Node / 浏览器通用，纯本地离线可运行）
 * 包含权威发牌、状态机、AI 决策与结算明细；随机数优先使用加密随机源
 */
(function (root, factory) {
  const api = factory(root.MahjongRules || (typeof require === 'function' ? require('./rules') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MahjongEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (R) {
  'use strict';

  const rooms = new Map();
  const AI_NAMES = ['AI·秦淮', 'AI·玄武', 'AI·钟山', 'AI·夫子庙'];
  let onUpdate = () => {};

  function randomInt(max) {
    if (max <= 1) return 0;
    try {
      if (typeof require === 'function') {
        return require('node:crypto').randomInt(max);
      }
    } catch (e) {}
    const g = globalThis.crypto || globalThis.msCrypto;
    if (g && typeof g.getRandomValues === 'function') {
      const limit = Math.floor(0x100000000 / max) * max;
      const buf = new Uint32Array(1);
      let v;
      do { g.getRandomValues(buf); v = buf[0]; } while (v >= limit);
      return v % max;
    }
    return Math.floor(Math.random() * max);
  }

  function randomHex(bytes) {
    try {
      if (typeof require === 'function') return require('node:crypto').randomBytes(bytes).toString('hex');
    } catch (e) {}
    const g = globalThis.crypto || globalThis.msCrypto;
    if (g && typeof g.getRandomValues === 'function') {
      const arr = new Uint8Array(bytes);
      g.getRandomValues(arr);
      return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    }
    return String(Date.now()) + String(randomInt(1e9));
  }

  function setUpdateHook(fn) { onUpdate = typeof fn === 'function' ? fn : () => {}; }
  function getRoom(id) { return rooms.get(String(id || '').trim()); }

  function notify(room) {
    scheduleAI(room);
    try { onUpdate(room); } catch (e) { console.error('[notify]', e.message); }
  }

  function sanitizeRules(input) {
    const out = Object.assign({}, R.DEFAULT_RULES);
    if (!input || typeof input !== 'object') return out;
    for (const key of ['missingSuit', 'pair258', 'allowSevenPairs', 'fourAsTwoPairs', 'allowKong', 'flowerSetBonus', 'flowerDouble']) {
      if (typeof input[key] === 'boolean') out[key] = input[key];
    }
    for (const key of ['pointsPerFlower', 'minFlowers', 'deadWallCount', 'aiThinkMs', 'runFlowers', 'minHardFlowers']) {
      if (Number.isFinite(Number(input[key]))) out[key] = Number(input[key]);
    }
    out.pointsPerFlower = Math.max(1, Math.min(100, Math.round(out.pointsPerFlower)));
    out.minFlowers = Math.max(1, Math.min(200, Math.round(out.minFlowers)));
    out.runFlowers = Math.max(0, Math.min(60, Math.round(out.runFlowers)));
    out.minHardFlowers = Math.max(0, Math.min(20, Math.round(out.minHardFlowers)));
    out.deadWallCount = Math.max(0, Math.min(28, Math.round(out.deadWallCount)));
    out.aiThinkMs = Math.max(1000, Math.min(5000, Math.round(out.aiThinkMs)));
    return out;
  }

  function newRoomId() {
    let id;
    do { id = String(randomInt(900000) + 100000); } while (rooms.has(id));
    return id;
  }

  function makePlayer(seat, name, token, isAI) {
    return {
      seat, name: String(name || ('玩家' + (seat + 1))).slice(0, 12), token, isAI: !!isAI,
      connected: !isAI, score: 0, hand: [], flowers: [], melds: [], discards: [],
      drawnTile: null, canHuSelf: false, selfActions: [], kongDraw: false, flowerDraw: false,
    };
  }

  function addEvent(room, text, extra) {
    room.events.push(Object.assign({ seq: ++room.eventSeq, text, at: Date.now() }, extra || {}));
    if (room.events.length > 60) room.events.shift();
  }

  function createRoom(name, rules, aiCount) {
    const id = newRoomId();
    const room = {
      id, name: String(name || '金陵麻将桌').slice(0, 16),
      rules: sanitizeRules(rules),
      players: [], phase: 'waiting', state: 'waiting', turn: 0, dealer: -1, dealerStreak: 0, dealerDice: null, roundNo: 0,
      wall: [], deadWall: [], dice: [1, 1], pending: null, lastDiscard: null,
      lastAction: null, events: [], eventSeq: 0, settlement: null, history: [],
      kanRecords: [], aiTimer: null, createdAt: Date.now(), updatedAt: Date.now(),
      startTokens: 0, scoreBefore: [0, 0, 0, 0],
    };
    rooms.set(id, room);
    const hostToken = randomHex(16);
    room.players.push(makePlayer(0, name || '房主', hostToken, false));
    const aiToAdd = Math.max(0, Math.min(3, Number(aiCount) || 0));
    for (let i = 0; i < aiToAdd; i++) room.players.push(makePlayer(i + 1, AI_NAMES[i], null, true));
    addEvent(room, `${room.players[0].name} 创建了房间 ${id}`);
    return { roomId: id, seat: 0, token: hostToken, room };
  }

  function findOpenRoom() {
    for (const room of rooms.values()) {
      if (room.phase !== 'waiting' || room.startTokens !== 0) continue;
      if (room.players.length < 4 && room.players.every(p => !p.isAI)) return room;
    }
    return null;
  }

  function joinRoom(roomId, name, token) {
    const room = getRoom(roomId);
    if (!room) throw new Error('房间不存在或已解散');
    if (token) {
      const existing = room.players.find(p => p.token && p.token === token);
      if (existing) { existing.connected = true; return { roomId: room.id, seat: existing.seat, token, room }; }
      throw new Error('身份校验失败，请重新进入房间');
    }
    if (room.phase !== 'waiting') throw new Error('该房间已开局，无法加入');
    const seat = room.players.findIndex(p => p.isAI);
    const newToken = randomHex(16);
    if (seat < 0) {
      if (room.players.length >= 4) throw new Error('房间已满');
      room.players.push(makePlayer(room.players.length, name, newToken, false));
      addEvent(room, `${name || '玩家'} 加入房间`);
    } else {
      room.players[seat] = makePlayer(seat, name || ('玩家' + (seat + 1)), newToken, false);
      addEvent(room, `${room.players[seat].name} 加入房间`);
    }
    notify(room);
    return { roomId: room.id, seat: seat < 0 ? room.players.length - 1 : seat, token: newToken, room };
  }

  function authPlayer(room, token) {
    const player = room.players.find(p => p.token && p.token === token);
    if (!player) throw new Error('身份校验失败，请重新进入房间');
    return player;
  }

  function setConnected(roomId, token, connected) {
    const room = getRoom(roomId);
    if (!room) return;
    const player = room.players.find(p => p.token && p.token === token);
    if (player) { player.connected = !!connected; notify(room); }
  }

  // 自动理牌：把摸到的牌插到同花色顺序位置；与手牌相同时放在同牌最右侧
  function insertSorted(hand, tile) {
    let i = hand.length;
    while (i > 0 && hand[i - 1] > tile) i--;
    hand.splice(i, 0, tile);
    return i;
  }

  // 摸一张牌；摸到 31-41 硬花立即亮出并继续补牌
  function drawOne(room, player, isReplacement) {
    let tile = null;
    let flowerReplaced = 0;
    while (room.wall.length > 0) {
      const card = room.wall.pop();
      if (R.isFlower(card.tile)) {
        player.flowers.push(card.tile);
        addEvent(room, `${player.name} 亮硬花 ${R.tileName(card.tile)}`, { type: 'flower', seat: player.seat, tile: card.tile });
        flowerReplaced++;
        continue;
      }
      tile = card.tile;
      insertSorted(player.hand, tile);
      break;
    }
    player.drawnTile = tile;
    player.flowerDraw = flowerReplaced > 0;
    return { tile, flowerReplaced, isReplacement: !!isReplacement };
  }

  function winContext(room, player, winType, winTile, kongDraw) {
    return {
      winType, winTile,
      kongDraw: !!kongDraw,
      flowerDraw: !!player.flowerDraw && !kongDraw,
      lastTile: room.wall.length === 0,
    };
  }

  function refreshSelfActions(room, player) {
    player.selfActions = [];
    player.canHuSelf = false;
    if (room.state !== 'discard' || room.turn !== player.seat) return;
    const detail = R.evaluateWin(player.hand, player.melds, player.flowers, room.rules,
      winContext(room, player, 'zimo', player.drawnTile, player.kongDraw));
    if (detail) player.canHuSelf = true;
    if (room.rules.allowKong) {
      const counts = R.countsFrom(player.hand);
      for (let t = 0; t < R.BASIC_TILE_COUNT; t++) {
        if (counts[t] === 4) player.selfActions.push({ type: 'concealedKong', tile: t, name: '暗杠 ' + R.tileName(t) });
      }
      for (const m of player.melds) {
        if (m.type === 'pong' && player.hand.includes(m.tiles[0])) {
          player.selfActions.push({ type: 'addedKong', tile: m.tiles[0], name: '加杠 ' + R.tileName(m.tiles[0]) });
        }
      }
    }
  }

  function startGame(room) {
    if (room.phase === 'playing') throw new Error('对局进行中');
    if (room.players.length < 4) throw new Error('至少需要 4 名玩家（含 AI）');
    if (room.aiTimer) { clearTimeout(room.aiTimer); room.aiTimer = null; }

    const deck = R.shuffle(R.createDeck(), randomInt);
    const d1 = randomInt(6) + 1;
    const d2 = randomInt(6) + 1;
    room.dice = [d1, d2];
    room.deadWall = deck.splice(0, room.rules.deadWallCount);
    const cut = (d1 + d2) * 2;
    room.wall = deck.slice(cut).concat(deck.slice(0, cut));
    room.kanRecords = [];

    // 定庄（真实麻将规则）：首局掷骰定庄；此后庄家胡牌 / 荒庄连庄，否则下家坐庄
    const prevSettlement = room.settlement;
    const prevDealer = room.dealer;
    let dealerDice = null;
    let dealerNote = '';
    if (room.roundNo === 0) {
      const base = randomInt(4);
      const dd1 = randomInt(6) + 1;
      const dd2 = randomInt(6) + 1;
      dealerDice = [dd1, dd2];
      room.dealer = (base + dd1 + dd2 - 2) % 4;
      room.dealerStreak = 0;
      dealerNote = `掷骰定庄 ${dd1}+${dd2}=${dd1 + dd2}`;
    } else if (prevSettlement && prevSettlement.type === 'hu' && prevSettlement.winner !== prevDealer) {
      room.dealer = (prevDealer + 1) % 4;
      room.dealerStreak = 0;
      dealerNote = '上局庄家未胡，下家坐庄';
    } else {
      room.dealer = prevDealer;
      room.dealerStreak = (room.dealerStreak || 0) + 1;
      dealerNote = prevSettlement && prevSettlement.type === 'draw' ? '荒庄连庄' : '庄家胡牌连庄';
    }
    room.dealerDice = dealerDice;

    room.pending = null;
    room.lastDiscard = null;
    room.settlement = null;
    room.roundNo = room.roundNo + 1;
    room.phase = 'playing';
    room.state = 'discard';
    room.turn = room.dealer;
    room.events = [];
    room.eventSeq = 0;

    for (const p of room.players) {
      p.hand = []; p.flowers = []; p.melds = []; p.discards = [];
      p.drawnTile = null; p.canHuSelf = false; p.selfActions = [];
      p.kongDraw = false; p.flowerDraw = false; p.roundScore = 0;
    }
    const scoreBefore = room.players.map(p => p.score);

    for (let r = 0; r < 13; r++) {
      for (let s = 0; s < 4; s++) drawOne(room, room.players[(room.dealer + s) % 4], false);
    }
    drawOne(room, room.players[room.dealer], false);
    for (const p of room.players) p.hand.sort((a, b) => a - b);

    addEvent(room, `第 ${room.roundNo} 局开始：${dealerNote}，${room.players[room.dealer].name} 坐庄`, { type: 'deal', dice: [d1, d2], dealer: room.dealer });
    room.lastAction = { type: 'deal', dice: [d1, d2], dealer: room.dealer, dealerDice, note: dealerNote };
    room.scoreBefore = scoreBefore;
    refreshSelfActions(room, room.players[room.dealer]);
    notify(room);
  }

  function addKanRecord(room, from, to, amount, type, tile) {
    room.players[to].score += amount;
    room.players[from].score -= amount;
    const rec = { from, to, amount, type, tile: tile ?? null };
    room.kanRecords.push(rec);
    return rec;
  }

  function rulesSnapshot(r) {
    return {
      pointsPerFlower: r.pointsPerFlower,
      minFlowers: r.minFlowers,
      minHardFlowers: r.minHardFlowers,
      runFlowers: r.runFlowers,
      flowerDouble: r.flowerDouble,
      flowerSetBonus: r.flowerSetBonus,
      missingSuit: r.missingSuit,
      pair258: r.pair258,
      allowSevenPairs: r.allowSevenPairs,
      allowKong: r.allowKong,
    };
  }

  function concludeHu(room, params) {
    const { winner, winTile, winType, loser, detail } = params;
    const transfers = [];
    const points = detail.totalPoints;
    if (winType === 'zimo') {
      for (let s = 0; s < 4; s++) {
        if (s === winner) continue;
        room.players[s].score -= points;
        room.players[winner].score += points;
        transfers.push({ from: s, to: winner, amount: points, reason: '自摸' });
      }
    } else {
      room.players[loser].score -= points;
      room.players[winner].score += points;
      transfers.push({ from: loser, to: winner, amount: points, reason: '点炮' });
    }
    const patternItems = detail.patterns.filter(p => p.category === 'pattern' || p.category === 'run');
    const hardBonusItems = detail.patterns.filter(p => p.category === 'hard');
    const hardFormula = `(${detail.hardCount} 张硬花 + ${detail.softTotal} 花软花)` +
      (detail.doubleFactor > 1 ? ` × 砸${detail.doubleFactor}` : '') +
      ` = ${detail.doubledFlowers} 花`;
    const totalFormula = `${hardFormula} + 番型 ${detail.patternTotal} 花 + 跑花 ${detail.runTotal} 花` +
      ` = ${detail.totalFlowers} 花 × ${detail.pointsPerFlower} 分/花 = ${points} 分`;

    const settlement = {
      type: 'hu',
      roundNo: room.roundNo,
      winner, winnerName: room.players[winner].name,
      winTile, winTileName: R.tileName(winTile),
      winType,
      loser: winType === 'fangpao' ? loser : null,
      loserName: winType === 'fangpao' ? room.players[loser].name : null,
      hand: detail.hand,
      handText: detail.handText,
      groups: detail.groups || [],
      groupText: detail.groupText || '',
      melds: detail.melds,
      flowerTiles: detail.flowerTiles,
      flowerItems: detail.hardItems,
      hardItems: detail.hardItems,
      flowerCount: detail.flowerCount,
      hardCount: detail.hardCount,
      hardBonusItems,
      hardBonus: detail.hardBonus,
      softItems: detail.softItems,
      softTotal: detail.softTotal,
      patternItems,
      patternTotal: detail.patternTotal,
      runTotal: detail.runTotal,
      doubleFactor: detail.doubleFactor,
      doubledFlowers: detail.doubledFlowers,
      patterns: detail.patterns,
      totalFlowers: detail.totalFlowers,
      pointsPerFlower: detail.pointsPerFlower,
      winPoints: points,
      hardFormula,
      totalFormula,
      transfers,
      kanRecords: room.kanRecords.slice(),
      rulesSnapshot: rulesSnapshot(room.rules),
      scores: room.players.map(p => p.score),
      roundScores: room.players.map((p, i) => p.score - (room.scoreBefore ? room.scoreBefore[i] : 0)),
      dealer: room.dealer,
      timestamp: Date.now(),
    };
    room.settlement = settlement;
    room.history.push(settlement);
    room.phase = 'ended';
    room.state = 'ended';
    room.pending = null;
    if (room.aiTimer) { clearTimeout(room.aiTimer); room.aiTimer = null; }
    addEvent(room, `${room.players[winner].name} ${winType === 'zimo' ? '自摸' : '胡 ' + room.players[loser].name + ' 的'} ${R.tileName(winTile)}，共 ${detail.totalFlowers} 花（${points} 分）`, { type: 'hu', seat: winner });
    room.lastAction = { type: 'hu', seat: winner };
    notify(room);
  }

  function concludeDraw(room) {
    const settlement = {
      type: 'draw', roundNo: room.roundNo, reason: '牌墙摸尽，荒庄',
      kanRecords: room.kanRecords.slice(),
      rulesSnapshot: rulesSnapshot(room.rules),
      scores: room.players.map(p => p.score),
      roundScores: room.players.map((p, i) => p.score - (room.scoreBefore ? room.scoreBefore[i] : 0)),
      dealer: room.dealer,
      timestamp: Date.now(),
    };
    room.settlement = settlement;
    room.history.push(settlement);
    room.phase = 'ended';
    room.state = 'ended';
    room.pending = null;
    if (room.aiTimer) { clearTimeout(room.aiTimer); room.aiTimer = null; }
    addEvent(room, '牌墙摸尽，本局荒庄', { type: 'draw' });
    room.lastAction = { type: 'draw' };
    notify(room);
  }

  function drawForTurn(room, seat) {
    room.pending = null;
    room.turn = seat;
    room.state = 'discard';
    const player = room.players[seat];
    player.drawnTile = null;
    player.canHuSelf = false;
    player.selfActions = [];
    player.kongDraw = false;
    player.flowerDraw = false;
    const res = drawOne(room, player, false);
    if (res.tile === null) { concludeDraw(room); return; }
    addEvent(room, `${player.name} 摸牌`, { type: 'draw', seat });
    refreshSelfActions(room, player);
    room.lastAction = { type: 'draw', seat };
  }

  function replaceAfterKong(room, player) {
    const res = drawOne(room, player, true);
    player.kongDraw = true;
    refreshSelfActions(room, player);
    return res;
  }

  function consumeDiscard(room, from, tile) {
    const discards = room.players[from].discards;
    for (let i = discards.length - 1; i >= 0; i--) {
      if (discards[i] === tile) { discards.splice(i, 1); return; }
    }
  }

  function advanceAfterDiscard(room, from, tile) {
    if (R.isFlower(tile)) { drawForTurn(room, (from + 1) % 4); return; }
    const claims = [];
    for (let s = 1; s < 4; s++) {
      const seat = (from + s) % 4;
      const p = room.players[seat];
      const actions = [];
      const winDetail = R.evaluateWin(p.hand.concat([tile]), p.melds, p.flowers, room.rules,
        Object.assign(winContext(room, p, 'fangpao', tile, false), { winTile: tile }));
      if (winDetail) actions.push('hu');
      const counts = R.countsFrom(p.hand);
      if (room.rules.allowKong && counts[tile] === 3) actions.push('kong');
      if (counts[tile] >= 2) actions.push('pong');
      if (actions.length) claims.push({ seat, actions });
    }
    const huClaim = claims.find(c => c.actions.includes('hu'));
    if (huClaim) {
      room.state = 'claim';
      room.pending = { tile, from, options: [{ seat: huClaim.seat, actions: ['hu', 'pass'] }] };
      return;
    }
    if (claims.length) {
      room.state = 'claim';
      room.pending = { tile, from, options: claims.map(c => ({ seat: c.seat, actions: c.actions })) };
      return;
    }
    drawForTurn(room, (from + 1) % 4);
  }

  function handleDiscardAction(room, player, payload) {
    const action = payload.action;
    if (action === 'play') {
      const tile = Number(payload.tile);
      const idx = player.hand.indexOf(tile);
      if (idx < 0) throw new Error('手牌中没有这张牌');
      player.hand.splice(idx, 1);
      player.drawnTile = null;
      player.canHuSelf = false;
      player.selfActions = [];
      player.kongDraw = false;
      player.flowerDraw = false;
      player.discards.push(tile);
      room.lastDiscard = { seat: player.seat, tile };
      room.lastAction = { type: 'play', seat: player.seat, tile };
      addEvent(room, `${player.name} 打出 ${R.tileName(tile)}`, { type: 'play', seat: player.seat, tile });
      advanceAfterDiscard(room, player.seat, tile);
      return;
    }
    if (action === 'hu' && payload.claimType === 'zimo') {
      if (!player.canHuSelf) throw new Error('当前不能自摸胡牌');
      const detail = R.evaluateWin(player.hand, player.melds, player.flowers, room.rules,
        winContext(room, player, 'zimo', player.drawnTile, player.kongDraw));
      if (!detail) throw new Error('牌型不满足胡牌条件');
      concludeHu(room, { winner: player.seat, winTile: player.drawnTile, winType: 'zimo', detail });
      return;
    }
    if (action === 'kong') {
      const type = payload.claimType;
      const sa = player.selfActions.find(a => a.type === type && a.tile === Number(payload.tile));
      if (!sa) throw new Error('当前不能杠这张牌');
      const tile = sa.tile;
      const amountPer = (type === 'concealedKong' ? 2 : 1) * room.rules.pointsPerFlower;
      if (type === 'concealedKong') {
        for (let i = 0; i < 4; i++) {
          const idx = player.hand.indexOf(tile);
          if (idx < 0) throw new Error('暗杠牌数不足');
          player.hand.splice(idx, 1);
        }
        player.melds.push({ type: 'kong', tiles: [tile, tile, tile, tile], from: player.seat, concealed: true });
        for (let s = 0; s < 4; s++) if (s !== player.seat) addKanRecord(room, s, player.seat, amountPer, '暗杠', tile);
        addEvent(room, `${player.name} 暗杠 ${R.tileName(tile)}`, { type: 'kong', seat: player.seat, tile });
      } else if (type === 'addedKong') {
        const idx = player.hand.indexOf(tile);
        if (idx < 0) throw new Error('加杠牌数不足');
        player.hand.splice(idx, 1);
        const meld = player.melds.find(m => m.type === 'pong' && m.tiles[0] === tile);
        if (!meld) throw new Error('没有对应的碰牌');
        meld.type = 'kong';
        meld.tiles = [tile, tile, tile, tile];
        meld.added = true;
        for (let s = 0; s < 4; s++) if (s !== player.seat) addKanRecord(room, s, player.seat, amountPer, '加杠', tile);
        addEvent(room, `${player.name} 加杠 ${R.tileName(tile)}`, { type: 'kong', seat: player.seat, tile });
      }
      player.hand.sort((a, b) => a - b);
      room.lastAction = { type: 'kong', seat: player.seat, tile };
      replaceAfterKong(room, player);
      return;
    }
    throw new Error('无效的出牌阶段操作');
  }

  function handleClaimAction(room, player, payload) {
    const pending = room.pending;
    const option = pending.options.find(o => o.seat === player.seat);
    if (!option) throw new Error('当前不是你的响应回合');
    const action = payload.action;
    if (action === 'pass') {
      pending.options = pending.options.filter(o => o.seat !== player.seat);
      addEvent(room, `${player.name} 过`);
      if (pending.options.length === 0) {
        room.pending = null;
        drawForTurn(room, (pending.from + 1) % 4);
      }
      return;
    }
    const tile = pending.tile;
    if (action === 'hu') {
      if (!option.actions.includes('hu')) throw new Error('不能胡这张牌');
      const detail = R.evaluateWin(player.hand.concat([tile]), player.melds, player.flowers, room.rules,
        Object.assign(winContext(room, player, 'fangpao', tile, false), { winTile: tile }));
      if (!detail) throw new Error('牌型不满足胡牌条件');
      concludeHu(room, { winner: player.seat, winTile: tile, winType: 'fangpao', loser: pending.from, detail });
      return;
    }
    if (action === 'pong') {
      if (!option.actions.includes('pong')) throw new Error('不能碰这张牌');
      for (let i = 0; i < 2; i++) {
        const idx = player.hand.indexOf(tile);
        if (idx < 0) throw new Error('手牌不足');
        player.hand.splice(idx, 1);
      }
      player.melds.push({ type: 'pong', tiles: [tile, tile, tile], from: pending.from });
      consumeDiscard(room, pending.from, tile);
      room.pending = null;
      room.state = 'discard';
      room.turn = player.seat;
      player.drawnTile = null;
      player.kongDraw = false;
      player.flowerDraw = false;
      addEvent(room, `${player.name} 碰 ${R.tileName(tile)}`, { type: 'pong', seat: player.seat, tile });
      room.lastAction = { type: 'pong', seat: player.seat, tile };
      refreshSelfActions(room, player);
      return;
    }
    if (action === 'kong') {
      if (!option.actions.includes('kong')) throw new Error('不能杠这张牌');
      for (let i = 0; i < 3; i++) {
        const idx = player.hand.indexOf(tile);
        if (idx < 0) throw new Error('手牌不足');
        player.hand.splice(idx, 1);
      }
      player.melds.push({ type: 'kong', tiles: [tile, tile, tile, tile], from: pending.from, concealed: false });
      consumeDiscard(room, pending.from, tile);
      addKanRecord(room, pending.from, player.seat, room.rules.pointsPerFlower, '明杠', tile);
      room.pending = null;
      room.state = 'discard';
      room.turn = player.seat;
      player.drawnTile = null;
      addEvent(room, `${player.name} 明杠 ${R.tileName(tile)}`, { type: 'kong', seat: player.seat, tile });
      room.lastAction = { type: 'kong', seat: player.seat, tile };
      replaceAfterKong(room, player);
      return;
    }
    throw new Error('无效的响应操作');
  }

  function applyAction(room, seat, payload) {
    if (room.phase !== 'playing') throw new Error('当前没有进行中的对局');
    const player = room.players[seat];
    if (!player) throw new Error('座位无效');
    if (room.state === 'claim' && room.pending) handleClaimAction(room, player, payload);
    else if (room.state === 'discard' && room.turn === seat) handleDiscardAction(room, player, payload);
    else throw new Error('当前不是你的操作回合');
    notify(room);
  }

  /* ---------- 宗师级 AI 决策（牌效 + 进张 + 门清/花数 + 攻防） ---------- */
  const shantenCache = new Map();
  function cachedShanten(hand, melds, rules) {
    const key = hand.join(',') + '|' + melds.length + '|' + (rules.pair258 ? 1 : 0) +
      (rules.missingSuit ? 1 : 0) + (rules.allowSevenPairs ? 1 : 0);
    let v = shantenCache.get(key);
    if (v === undefined) {
      v = R.shanten(hand, melds, rules);
      if (shantenCache.size > 60000) shantenCache.clear();
      shantenCache.set(key, v);
    }
    return v;
  }

  // 仅基于公开信息（自己手牌 + 四家弃牌 + 明副露）估算剩余张数与现物安全度
  function visibleInfo(player, room) {
    const n = R.BASIC_TILE_COUNT;
    const remain = new Array(n).fill(4);
    const riverSeen = new Array(n).fill(0);
    const myRiver = new Array(n).fill(0);
    const dec = (t) => { if (t >= 0 && t < n) remain[t] = Math.max(0, remain[t] - 1); };
    for (const t of player.hand) dec(t);
    for (const p of room.players) {
      for (const m of (p.melds || [])) for (const t of m.tiles) dec(t);
      for (const t of (p.discards || [])) {
        dec(t);
        riverSeen[t]++;
        if (p.seat === player.seat) myRiver[t]++;
      }
    }
    return { remain, riverSeen, myRiver };
  }

  function aiChooseDiscard(player, room) {
    const hand = player.hand;
    const melds = player.melds;
    const rules = room.rules;
    if (hand.length <= 1) return hand.length ? hand[0] : 0;

    const info = visibleInfo(player, room);
    const hardNeed = melds.length > 0 && player.flowers.length < rules.minHardFlowers;
    const wallLeft = room.wall.length;
    const opponents = room.players.filter(p => p.seat !== player.seat);
    const threat = opponents.filter(p => p.discards.length >= 7 || p.melds.length >= 2).length;
    let defenseW = (threat > 0 || wallLeft <= 45)
      ? (0.55 + threat * 0.45 + (wallLeft <= 45 ? 0.55 : 0)) : 0.12;

    let bestTile = hand[0], bestScore = -Infinity;
    const seen = new Set();
    for (const tile of hand) {
      if (seen.has(tile)) continue;
      seen.add(tile);
      const rest = hand.slice();
      rest.splice(rest.indexOf(tile), 1);
      const sh = cachedShanten(rest, melds, rules);

      // 有效进张按场上剩余张数加权，听牌张权重最高
      let ukeire = 0, tenpaiWaits = 0, shapeUp = 0;
      for (let t = 0; t < R.BASIC_TILE_COUNT; t++) {
        const avail = info.remain[t];
        if (avail <= 0) continue;
        const sh2 = cachedShanten(rest.concat([t]), melds, rules);
        if (sh2 < sh) {
          ukeire += avail * (sh2 === -1 ? 5 : 1);
          if (sh2 === -1) tenpaiWaits += avail;
        } else if (sh2 === sh && sh <= 1) {
          shapeUp += avail * 0.22;
        }
      }
      // 自己听牌 / 一向听时以进攻为主，否则按对手威胁防守
      const atk = sh === 0 ? 0.18 : (sh === 1 ? 0.5 : 1);
      const defW = defenseW * atk;

      // 花色集中度：混一色 / 清一色是大胡，硬花不足时更有价值
      const suits = [0, 0, 0];
      for (const t of rest) if (t < 27) suits[Math.floor(t / 9)]++;
      const suitMax = Math.max(suits[0], suits[1], suits[2]);
      const suitBonus = (suitMax >= 9 ? 7 : suitMax >= 7 ? 2.5 : 0) + (hardNeed ? suitMax * 0.4 : 0);

      // 孤张字牌早打；中张留牌潜力高；现物绝对安全
      const restCount = rest.filter(x => x === tile).length;
      const loneHonor = tile >= 27 && restCount === 0 ? 3.2 : 0;
      const center = tile < 27 ? 0.8 - Math.abs((tile % 9) - 4) * 0.1 : 0.35;
      const danger = info.myRiver[tile] > 0 ? 0
        : (tile < 27
          ? (1 - info.riverSeen[tile] / 4) * (1.4 - Math.abs((tile % 9) - 4) * 0.15)
          : (info.riverSeen[tile] > 0 ? 0.22 : 0.65));
      const windKeep = R.isWind(tile) && restCount >= 1 ? 0.8 : 0; // 风对软花

      const score = -sh * 42 + ukeire * 1.35 + tenpaiWaits * 2.4 + shapeUp + suitBonus
        + loneHonor + center + windKeep - danger * 28 * defW;
      if (score > bestScore) { bestScore = score; bestTile = tile; }
    }
    return bestTile;
  }

  function aiChooseClaim(player, pending, room) {
    const option = pending.options.find(o => o.seat === player.seat);
    if (!option) return { action: 'pass' };
    const actions = option.actions;
    if (actions.includes('hu')) return { action: 'hu', claimType: 'hu' };

    const rules = room.rules;
    const t = pending.tile;
    const info = visibleInfo(player, room);
    const hardEnough = player.flowers.length >= rules.minHardFlowers;

    if (actions.includes('kong')) {
      // 明杠破门清：仅在已可胡或该牌已被打尽（抢张断牌）时杠
      if ((hardEnough && player.melds.length > 0) || info.remain[t] === 0) {
        return { action: 'kong', claimType: 'kong', tile: t };
      }
    }
    if (actions.includes('pong')) {
      const rest = player.hand.filter(x => x !== t);
      const afterMelds = player.melds.concat([{ type: 'pong', tiles: [t, t, t] }]);
      const before = cachedShanten(player.hand.concat([t]), player.melds, rules);
      const after = cachedShanten(rest, afterMelds, rules);
      const wind = R.isWind(t);
      // 硬花不足时碰牌会失去门清胡资格，除非碰后能直接听牌或凑出风碰软花补足门槛
      const openOK = hardEnough || (wind && player.flowers.length + 1 >= rules.minHardFlowers) ||
        (player.melds.length > 0 && after <= 0);
      const gain = after === 0 || after < before - 1 || (after === before - 1 && (wind || room.wall.length > 40));
      if (openOK && gain) return { action: 'pong', claimType: 'pong', tile: t };
    }
    return { action: 'pass' };
  }

  function aiChooseSelfAction(player, room) {
    if (player.canHuSelf && R.evaluateWin(player.hand, player.melds, player.flowers, room.rules,
      winContext(room, player, 'zimo', player.drawnTile, player.kongDraw))) {
      return { action: 'hu', claimType: 'zimo' };
    }
    const rules = room.rules;
    const info = visibleInfo(player, room);
    const before = cachedShanten(player.hand, player.melds, rules);
    for (const sa of (player.selfActions || [])) {
      const nextHand = player.hand.slice();
      let removed = 0;
      for (let i = nextHand.length - 1; i >= 0 && removed < 4; i--) {
        if (nextHand[i] === sa.tile) { nextHand.splice(i, 1); removed++; }
      }
      if (removed < 4) continue;
      const after = cachedShanten(nextHand, player.melds, rules);
      // 暗杠不破门清；只有不破坏牌型（向听不恶化超过 1）才杠
      if (sa.type === 'concealedKong' && after <= before + 1) {
        return { action: 'kong', claimType: sa.type, tile: sa.tile };
      }
      // 加杠需该牌已基本绝张，避免被抢杠
      if (sa.type === 'addedKong' && info.remain[sa.tile] <= 0 && after <= before + 1) {
        return { action: 'kong', claimType: sa.type, tile: sa.tile };
      }
    }
    return null;
  }

  function scheduleAI(room) {
    if (room.aiTimer) { clearTimeout(room.aiTimer); room.aiTimer = null; }
    if (room.phase !== 'playing') return;
    let actor = null, payload = null;
    if (room.state === 'claim' && room.pending) {
      for (const opt of room.pending.options) {
        const p = room.players[opt.seat];
        if (p.isAI) { actor = p; payload = aiChooseClaim(p, room.pending, room); break; }
      }
    } else if (room.state === 'discard' && room.players[room.turn].isAI) {
      actor = room.players[room.turn];
      payload = aiChooseSelfAction(actor, room) || { action: 'play', tile: aiChooseDiscard(actor, room) };
    }
    if (!actor) return;
    room.aiTimer = setTimeout(() => {
      if (rooms.get(room.id) !== room) return;
      room.aiTimer = null;
      try {
        applyAction(room, actor.seat, payload);
      } catch (e) {
        console.error('[AI action error]', room.id, e.message);
        try {
          if (room.state === 'discard' && room.turn === actor.seat && actor.hand.length) {
            applyAction(room, actor.seat, { action: 'play', tile: actor.hand[0] });
          } else if (room.state === 'claim' && room.pending && room.pending.options.some(o => o.seat === actor.seat)) {
            applyAction(room, actor.seat, { action: 'pass' });
          }
        } catch (e2) { console.error('[AI fallback error]', e2.message); }
      }
    }, room.rules.aiThinkMs);
  }

  function computeMyActions(room, seat) {
    const p = room.players[seat];
    if (!p) return {};
    if (room.state === 'discard' && room.turn === seat) {
      return {
        canPlay: true,
        playableTiles: Array.from(new Set(p.hand)).sort((a, b) => a - b),
        canHuSelf: p.canHuSelf,
        canKong: p.selfActions.slice(),
      };
    }
    if (room.state === 'claim' && room.pending) {
      const opt = room.pending.options.find(o => o.seat === seat);
      if (opt) return {
        canPass: true, canHu: opt.actions.includes('hu'),
        canPong: opt.actions.includes('pong'), canKong: opt.actions.includes('kong'),
        tile: room.pending.tile, from: room.pending.from,
      };
    }
    return {};
  }

  function getVisibleState(room, seat) {
    return {
      roomId: room.id, roomName: room.name,
      phase: room.phase, state: room.state, turn: room.turn, dealer: room.dealer,
      dealerStreak: room.dealerStreak || 0, dealerDice: room.dealerDice || null,
      roundNo: room.roundNo, dice: room.dice, rules: room.rules, wallLeft: room.wall.length,
      pending: room.pending ? {
        tile: room.pending.tile, from: room.pending.from,
        seats: room.pending.options.map(o => o.seat),
      } : null,
      lastDiscard: room.lastDiscard, lastAction: room.lastAction,
      players: room.players.map((p, i) => ({
        seat: i, name: p.name, isAI: p.isAI, connected: p.connected, score: p.score,
        hand: i === seat ? p.hand.slice() : new Array(p.hand.length).fill(-1),
        drawnTile: i === seat ? p.drawnTile : null,
        melds: p.melds.map(m => ({ type: m.type, tiles: m.tiles.slice(), from: m.from, concealed: m.concealed })),
        flowers: p.flowers.slice(), discards: p.discards.slice(),
        waiting: room.state === 'discard' && room.turn === i,
      })),
      mySeat: seat,
      myActions: computeMyActions(room, seat),
      settlement: room.settlement,
      history: room.history.slice(-20),
      events: room.events.slice(-12),
      serverTime: Date.now(),
    };
  }

  function destroyRoom(roomId) {
    const room = getRoom(roomId);
    if (room && room.aiTimer) clearTimeout(room.aiTimer);
    rooms.delete(String(roomId));
  }

  return {
    rooms, randomInt, setUpdateHook, getRoom, createRoom, joinRoom, findOpenRoom,
    authPlayer, setConnected, startGame, applyAction, getVisibleState, destroyRoom, sanitizeRules,
    aiChooseDiscard, aiChooseClaim, aiChooseSelfAction, insertSorted,
  };
});

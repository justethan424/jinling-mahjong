/* 横屏拟真麻将桌渲染与触控交互 v3
 * 布局参照实体牌桌：中央方形信息台，四家弃牌河围在信息台四周（每家独立 2×6 区域，互不混杂），
 * 副露与摸到的硬花摆在各家自己的侧边展区；四角头像卡置顶显示分数 / 硬花 / 门风 / 庄。
 */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const T = root.MahjongTiles;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  const FONT_UI = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
  const FONT_KAI = '"KaiTi","STKaiti","Kaiti SC","Noto Serif CJK SC",serif';

  function paintTile(ctx, tile, x, y, w, h, opts) {
    T.drawTile(ctx, tile, x, y, w, h, opts || {});
  }

  /* ---------- 头像卡尺寸 ---------- */
  function cardMetrics(cw) {
    const pad = Math.max(4, cw * 0.075);
    const r = cw * 0.26;
    const nameH = clamp(cw * 0.21, 11, 18);
    const pillH = clamp(cw * 0.225, 13, 21);
    const gap = 3;
    const CH = Math.ceil(pad + 2 * r + 2 + nameH + 4 + pillH * 2 + gap + pad);
    return { cw, pad, r, nameH, pillH, gap, CH };
  }

  /* ---------- 整桌布局（纯函数，便于回归测试无重叠） ---------- */
  function computeLayout(W, H, ui) {
    ui = ui || {};
    // 头像卡四角（最顶层）
    const cw = clamp(W * 0.066, 50, 82);
    const cm = cardMetrics(cw);
    const CH = cm.CH;
    const leftCardX = Math.round(W * 0.012);
    const leftColRight = leftCardX + cw;
    const rightEdge = ui.toolsLeft
      ? Math.min(W - W * 0.012, ui.toolsLeft - 5)
      : W - clamp(W * 0.06, 40, 72);
    const rightCardX = rightEdge - cw;
    const cx = (leftColRight + rightCardX) / 2;

    const bottomCardY = H - CH - Math.round(H * 0.018);
    const topRightCardY = Math.round(H * 0.018);
    const topLeftCardY = Math.max(topRightCardY + CH * 0.5, (ui.topInset || 0) + 4);

    const avatars = {
      0: { x: leftCardX, y: bottomCardY },
      3: { x: leftCardX, y: topLeftCardY },
      2: { x: rightCardX, y: topRightCardY },
      1: { x: rightCardX, y: bottomCardY },
    };

    // 手牌区：占满底部两张头像卡之间
    const HAND_GAP_K = 1.02;
    const handLeft = leftColRight + 8;
    const handRightLimit = rightCardX - 8;
    const tw = clamp((handRightLimit - handLeft) / (13 * HAND_GAP_K + 1), 30, 84);
    const th = tw * 1.42;
    const handWidth = 13 * HAND_GAP_K * tw + tw;
    const handCenterX = cx;
    const handX = handCenterX - handWidth / 2;
    const handRight = handX + handWidth;
    const handTop = H - th - Math.max(6, Math.round(H * 0.018));

    // 中央环：信息台 + 上/下/左/右四家弃牌河（各 2×6 格）
    const ringTop = Math.max(Math.round(H * 0.05), 18);
    const ringBottom = handTop - 6;
    const availH = Math.max(90, ringBottom - ringTop);
    let dw = clamp((availH - 10) / 12.3, 13, 28);
    let gap, dh, ringGap, ringH;
    for (let it = 0; it < 4; it++) {
      gap = Math.max(1.5, dw * 0.1);
      dh = dw * 1.36;
      ringGap = Math.max(4, Math.round(dw * 0.22));
      ringH = 2 * (2 * dh + gap) + 2 * ringGap + (6 * dw + 5 * gap);
      if (ringH > availH) dw *= availH / ringH; else break;
    }
    dw = Math.max(11, dw * 0.88); // 弃牌略缩小，牌河更舒展
    gap = Math.max(1.5, dw * 0.1);
    dh = dw * 1.36;
    ringGap = Math.max(4, Math.round(dw * 0.22));
    const riverW_H = 6 * dw + 5 * gap;
    const riverH_H = 2 * dh + gap;
    // 左右两家弃牌横放：一头朝自己、一头朝对家（与上下家朝向一致）
    const riverW_V = 2 * dh + gap;
    const riverH_V = 6 * dw + 5 * gap;
    const cs = riverW_H;
    const ringCy = (ringTop + ringBottom) / 2;
    const consoleRect = { x: cx - cs / 2, y: ringCy - cs / 2, w: cs, h: cs, cx, cy: ringCy };
    const rivers = {
      0: { x0: cx - riverW_H / 2, y0: consoleRect.y + cs + ringGap, w: riverW_H, h: riverH_H, cols: 6, rows: 2, mode: 'h' },
      2: { x0: cx - riverW_H / 2, y0: consoleRect.y - ringGap - riverH_H, w: riverW_H, h: riverH_H, cols: 6, rows: 2, mode: 'h' },
      3: { x0: consoleRect.x - ringGap - riverW_V, y0: ringCy - riverH_V / 2, w: riverW_V, h: riverH_V, cols: 2, rows: 6, mode: 'v' },
      1: { x0: consoleRect.x + cs + ringGap, y0: ringCy - riverH_V / 2, w: riverW_V, h: riverH_V, cols: 2, rows: 6, mode: 'v' },
    };

    // 牌墙：信息台正上方的窄条（剩余牌数仍以信息台数字为准）
    const wallTopY = Math.max(2, Math.round((rivers[2].y0 - 4) / 2) - 7);
    const wallH = Math.max(10, Math.min(18, rivers[2].y0 - 5 - wallTopY));

    // 副露 / 硬花展区：左右两列，各分上下两段
    let sw = clamp(dw * 0.95, 13, 28);
    const sideTop = Math.max((ui.topInset || 0) + 2, Math.round(H * 0.10));
    const sideBottom = handTop - 4;
    const leftZone = { x0: leftColRight + 6, x1: Math.max(leftColRight + 66, rivers[3].x0 - 8) };
    const rightZone = { x0: Math.min(rightCardX - 66, rivers[1].x0 + rivers[1].w + 8), x1: rightCardX - 8 };
    const strips = {
      0: { x0: leftZone.x0, x1: leftZone.x1, bottom: sideBottom, dir: 'up', align: 'left' },
      3: { x0: leftZone.x0, x1: leftZone.x1, top: sideTop, dir: 'down', align: 'left' },
      2: { x0: rightZone.x0, x1: rightZone.x1, top: sideTop, dir: 'down', align: 'right' },
      1: { x0: rightZone.x0, x1: rightZone.x1, bottom: sideBottom, dir: 'up', align: 'right' },
    };

    const sh = sw * 1.38;
    const stripAnchor = {};
    for (const k of [0, 1, 2, 3]) {
      const z = strips[k];
      stripAnchor[k] = { x: (z.x0 + z.x1) / 2, y: z.dir === 'up' ? z.bottom - sh : z.top + sh };
    }
    const riverCenter = {};
    for (const k of [0, 1, 2, 3]) riverCenter[k] = { x: rivers[k].x0 + rivers[k].w / 2, y: rivers[k].y0 + rivers[k].h / 2 };
    const avatarCenter = {};
    for (const k of [0, 1, 2, 3]) avatarCenter[k] = { x: avatars[k].x + cw / 2, y: avatars[k].y + CH / 2 };
    const badgeX = Math.max(W * 0.20, (ui.hudRight || 0) + 8);

    return {
      W, H, cx, tw, th, dw, dh, sw, sh, cw, CH, cm, badgeX,
      discGap: gap, riverGap: ringGap, ringTop, ringBottom,
      handX, handRight, handTop, handWidth, handCenterX, handGapK: HAND_GAP_K,
      wallTopY, wallH,
      console: consoleRect, rivers, strips, avatars,
      stripAnchor, riverCenter, discardCenter: Object.assign({}, riverCenter), avatarCenter,
      handCenter: { x: handCenterX, y: handTop + th * 0.5 },
      wallCenter: { 2: { x: cx, y: wallTopY + wallH / 2 } },
      handRects: [],
    };
  }

  /* ---------- 小牌排布（副露 / 花牌） ---------- */
  function packStrip(items, sw, gap, maxWidth) {
    const rows = [];
    let cur = [], w = 0;
    for (const it of items) {
      const g0 = cur.length ? gap + (it.gapBefore ? gap : 0) : 0;
      if (cur.length && w + g0 + sw > maxWidth) { rows.push(cur); cur = []; w = 0; }
      const g = cur.length ? gap + (it.gapBefore ? gap : 0) : 0;
      cur.push({ tile: it.tile, faceDown: !!it.faceDown, g, x: w + g });
      w += g + sw;
    }
    if (cur.length) rows.push(cur);
    return rows;
  }

  function layoutStrip(items, zone, baseSw, maxRows) {
    if (!items.length) return null;
    let sw = baseSw;
    const maxWidth = Math.max(zone.x1 - zone.x0, 50);
    let rows = [];
    for (let k = 0; k < 10; k++) {
      const gap = Math.max(1.5, sw * 0.12);
      rows = packStrip(items, sw, gap, maxWidth);
      if (rows.length <= maxRows) break;
      sw *= 0.86;
    }
    const gap = Math.max(1.5, sw * 0.12);
    const sh = sw * 1.38;
    const rowH = sh + 3;
    const totalH = rows.length * rowH - 3;
    const top = zone.dir === 'up' ? zone.bottom - totalH : zone.top;
    let x0 = Infinity, x1 = -Infinity;
    const outRows = rows.map((row, ri) => {
      const rowW = row.reduce((s, it) => s + it.g + sw, 0);
      const startX = zone.align === 'right' ? zone.x1 - rowW : zone.x0;
      const y = top + ri * rowH;
      x0 = Math.min(x0, startX); x1 = Math.max(x1, startX + rowW);
      return {
        y, tiles: row.map(it => ({ tile: it.tile, faceDown: it.faceDown, x: startX + it.x, y, w: sw, h: sh })),
      };
    });
    return { rows: outRows, sw, sh, top, bottom: top + totalH, x0, x1, gap };
  }

  function meldItems(melds) {
    const items = [];
    (melds || []).forEach((m, mi) => {
      m.tiles.forEach((t, ti) => {
        const hidden = m.concealed && (ti === 0 || ti === 3);
        items.push({ tile: t, faceDown: hidden, gapBefore: ti === 0 && mi > 0 });
      });
    });
    return items;
  }

  /* ---------- 弃牌排布：每家独立 2×6 弃牌河 ---------- */
  // 上下两家竖放、左右两家横放，使每张弃牌的一头朝打出者、一头朝其对家
  function layoutDiscards(tiles, river, dw, dh, gap) {
    const list = (tiles || []).slice(-(river.cols * river.rows));
    const out = [];
    const land = river.mode === 'v';
    const cellW = land ? dh : dw;
    const cellH = land ? dw : dh;
    for (let i = 0; i < list.length; i++) {
      let col, row;
      if (river.mode === 'h') { row = Math.floor(i / river.cols); col = i % river.cols; }
      else { col = Math.floor(i / river.rows); row = i % river.rows; }
      const cellX = river.x0 + col * (cellW + gap);
      const cellY = river.y0 + row * (cellH + gap);
      // 横放时绕格子中心旋转 90°，牌面恰好落在 cellW × cellH 内
      const x = land ? cellX + (dh - dw) / 2 : cellX;
      const y = land ? cellY - (dh - dw) / 2 : cellY;
      out.push({
        tile: list[i], x, y, w: dw, h: dh,
        cellX, cellY, cellW, cellH, rot: land ? Math.PI / 2 : 0,
      });
    }
    return out;
  }

  class MahjongTable {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.opts = opts || {};
      this.state = null;
      this.selectedTile = null;
      this.selectedIndex = -1;
      this.flying = [];
      this.layout = { handRects: [], discardCenter: {}, stripAnchor: {}, avatarCenter: {}, riverCenter: {} };
      this.dpr = 1;
      this.W = 844; this.H = 390;
      this.time = 0;
      this.banner = null;
      this._gesture = null;
      this._lastSeq = 0;
      this._roundKey = '';
      this._resize = this.resize.bind(this);
      this._loop = this.loop.bind(this);
      if (typeof ResizeObserver !== 'undefined') {
        this.ro = new ResizeObserver(this._resize);
        this.ro.observe(canvas.parentElement || canvas);
      }
      window.addEventListener('resize', this._resize);
      this.bindTouch();
      this.resize();
      requestAnimationFrame(this._loop);
    }

    bindTouch() {
      const pos = (e) => {
        const r = this.canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      this.canvas.addEventListener('pointerdown', (e) => {
        const p = pos(e);
        const hit = this.hitTest(p.x, p.y);
        this._gesture = { x: p.x, y: p.y, hit, moved: false };
        if (hit) {
          try { this.canvas.setPointerCapture(e.pointerId); } catch (err) {}
        }
      });
      this.canvas.addEventListener('pointermove', (e) => {
        const g = this._gesture;
        if (!g || !g.hit) return;
        const p = pos(e);
        const dx = p.x - g.x, dy = p.y - g.y;
        if (Math.abs(dx) > 22 || Math.abs(dy) > 22) g.moved = true;
        if (Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          const rects = this.layout.handRects || [];
          const step = dx > 0 ? 1 : -1;
          const idx = clamp(this.selectedIndex >= 0 ? this.selectedIndex + step : g.hit.index + step, 0, rects.length - 1);
          if (idx !== this.selectedIndex && rects[idx]) {
            this.selectedIndex = idx;
            this.selectedTile = rects[idx].tile;
            vibrate(8);
            this.render();
            if (this.opts.onSelectTile) this.opts.onSelectTile(this.selectedTile, idx);
          }
          g.x = p.x; g.y = p.y;
        }
      });
      this.canvas.addEventListener('pointerup', (e) => {
        const g = this._gesture;
        this._gesture = null;
        if (!g || !g.hit) return;
        const p = pos(e);
        const dy = p.y - g.y;
        if (dy < -34 && Math.abs(dy) > Math.abs(p.x - g.x)) {
          const tile = this.selectedIndex >= 0 ? this.selectedTile : g.hit.tile;
          if (tile !== null && tile !== undefined) {
            vibrate(16);
            this.render();
            if (this.opts.onPlayTile) this.opts.onPlayTile(tile);
          }
          return;
        }
        this.handleClick(g.hit);
      });
      this.canvas.addEventListener('pointercancel', () => { this._gesture = null; });
    }

    resize() {
      const parent = this.canvas.parentElement || document.body;
      const rect = parent.getBoundingClientRect();
      this.dpr = Math.min(3.5, Math.max(1, window.devicePixelRatio || 1));
      this.W = Math.max(560, Math.round(rect.width));
      this.H = Math.max(300, Math.round(rect.height));
      this.canvas.width = Math.round(this.W * this.dpr);
      this.canvas.height = Math.round(this.H * this.dpr);
      this.canvas.style.width = this.W + 'px';
      this.canvas.style.height = this.H + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.render();
    }

    setState(state) {
      const prev = this.state;
      this.state = state;
      if (!state || !state.players) { this.render(); return; }
      this.processEvents(prev, state);
      const la = state.lastAction;
      if (la) {
        if (la.type === 'deal') {
          const d = state.players[state.dealer];
          const nm = d ? String(d.name).replace(/^AI[·.]?/, '') : '';
          this.showBanner(`${nm} 坐庄 · ${la.note || ''}`, 1900);
        } else if (la.type === 'hu') {
          const win = state.settlement;
          if (win && win.type === 'hu') {
            this.showBanner(`${win.winnerName} ${win.winType === 'zimo' ? '自摸' : '胡牌'} · ${win.winTileName} · ${win.totalFlowers} 花`, 2200);
            vibrate([30, 60, 30, 60, 80]);
          }
        } else if (la.type === 'pong' || la.type === 'kong') {
          const p = state.players[la.seat];
          this.showBanner(`${p ? p.name : ''} ${la.type === 'pong' ? '碰' : '杠'} ${R.tileName(la.tile)}`, 1200);
          vibrate(25);
        }
      }
      const me = state.players[state.mySeat];
      if (this.selectedIndex >= 0 && me && this.selectedIndex >= me.hand.length) {
        this.selectedIndex = -1; this.selectedTile = null;
      }
      this.render();
    }

    // 由事件流驱动动画：一次操作里可能同时有 打牌 + 摸牌/亮花
    processEvents(prev, state) {
      const evs = state.events || [];
      const roundKey = state.roomId + '|' + state.roundNo;
      if (this._roundKey !== roundKey) {
        this._roundKey = roundKey;
        this._lastSeq = 0;
        this.flying = [];
      }
      if (!prev) {
        this._lastSeq = evs.length ? evs[evs.length - 1].seq : 0;
        return;
      }
      if (!evs.length) return;
      const L = computeLayout(this.W, this.H, this.measureUI());
      const wallPt = { x: L.cx, y: L.wallTopY + L.wallH * 0.5 };
      for (const ev of evs) {
        if (ev.seq <= this._lastSeq) continue;
        this._lastSeq = ev.seq;
        if (ev.type === 'play') {
          const rel = (ev.seat - state.mySeat + 4) % 4;
          const from = rel === 0
            ? (this.layout.handCenter || { x: L.cx, y: L.handTop + L.th * 0.5 })
            : (L.avatarCenter[rel] || { x: L.cx, y: L.H * 0.5 });
          this.addFlying(ev.tile, false, from, L.riverCenter[rel], 240);
        } else if (ev.type === 'flower') {
          const rel = (ev.seat - state.mySeat + 4) % 4;
          this.addFlying(ev.tile, false, wallPt, L.stripAnchor[rel], 320);
        } else if (ev.type === 'draw' && ev.seat === state.mySeat) {
          this.addFlying(null, true, wallPt, { x: L.handCenterX, y: L.handTop + L.th * 0.5 }, 220);
        }
      }
    }

    addFlying(tile, faceDown, from, to, duration) {
      if (!from || !to) return;
      this.flying.push({ tile, faceDown, from, to, start: performance.now(), duration: duration || 220 });
    }

    showBanner(text, ms) {
      this.banner = { text, until: performance.now() + (ms || 1600) };
    }

    loop(now) {
      this.time = now;
      if (this.flying.length) {
        this.flying = this.flying.filter(f => now - f.start < f.duration);
        this.render();
      } else if (this.banner && now < this.banner.until) {
        this.render();
      } else if (this.banner) {
        this.banner = null;
        this.render();
      }
      requestAnimationFrame(this._loop);
    }

    hitTest(px, py) {
      const rects = this.layout.handRects || [];
      for (let i = rects.length - 1; i >= 0; i--) {
        const r = rects[i];
        if (px >= r.x - 2 && px <= r.x + r.w + 2 && py >= r.baseY - 24 && py <= r.baseY + r.h + 12) return r;
      }
      return null;
    }

    handleClick(hit) {
      if (!hit) return;
      if (this.selectedIndex === hit.index) {
        this.selectedIndex = -1;
        this.selectedTile = null;
        this.render();
        vibrate(16);
        if (this.opts.onPlayTile) this.opts.onPlayTile(hit.tile);
        return;
      }
      this.selectedIndex = hit.index;
      this.selectedTile = hit.tile;
      vibrate(10);
      this.render();
      if (this.opts.onSelectTile) this.opts.onSelectTile(hit.tile, hit.index);
    }

    clearSelection() { this.selectedIndex = -1; this.selectedTile = null; this.render(); }

    measureUI() {
      const ui = { topInset: 0, toolsLeft: null, bar: null, hudRight: 0 };
      try {
        const cr = this.canvas.getBoundingClientRect();
        const tb = document.querySelector('.topbar');
        if (tb) {
          const b = tb.getBoundingClientRect();
          if (b.height > 0 && b.bottom > cr.top) ui.topInset = b.bottom - cr.top;
        }
        const tl = document.querySelector('.topbar-left');
        if (tl) {
          const b = tl.getBoundingClientRect();
          if (b.width > 0) ui.hudRight = b.right - cr.left;
        }
        const tools = document.getElementById('side-tools');
        if (tools) {
          const b = tools.getBoundingClientRect();
          if (b.width > 0) ui.toolsLeft = b.left - cr.left;
        }
      } catch (e) {}
      return ui;
    }

    render() {
      const ctx = this.ctx, W = this.W, H = this.H;
      ctx.clearRect(0, 0, W, H);
      this.drawBackground(ctx, W, H);

      const s = this.state;
      if (!s || !s.players || !s.players.length) {
        ctx.fillStyle = 'rgba(240,225,180,0.82)';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `600 ${Math.round(Math.min(W, H) * 0.055)}px ${FONT_UI}`;
        ctx.fillText('金陵麻将 · 准备开局', W / 2, H / 2);
        return;
      }

      const mySeat = s.mySeat;
      const L = computeLayout(W, H, this.measureUI());
      this.layout = L;

      this.drawHardFlowerBadge(ctx, L, s);
      this.drawWalls(ctx, L, s);
      this.drawConsole(ctx, L, s);

      // 1) 各家独立弃牌河 + 副露/花牌展区
      for (let rel = 0; rel < 4; rel++) {
        const seat = (mySeat + rel) % 4;
        const p = s.players[seat];
        if (!p) continue;
        this.drawPlayerZones(ctx, p, rel, L);
      }
      // 2) 自己的手牌
      const me = s.players[mySeat];
      if (me) this.drawHand(ctx, me, L);

      // 3) 飞行动画
      for (const f of this.flying) {
        const t = clamp((this.time - f.start) / f.duration, 0, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        const x = f.from.x + (f.to.x - f.from.x) * ease;
        const y = f.from.y + (f.to.y - f.from.y) * ease - Math.sin(t * Math.PI) * 14;
        paintTile(ctx, f.tile === null || f.tile === undefined ? 0 : f.tile, x - L.dw / 2, y - L.dh / 2, L.dw, L.dh, { faceDown: f.faceDown });
      }

      // 4) 中央提示条（短暂覆盖信息台）
      if (this.banner && this.time < this.banner.until) this.drawBanner(ctx, L);

      // 5) 头像卡最顶层，分数与硬花永不被牌遮挡
      for (let rel = 0; rel < 4; rel++) {
        const seat = (mySeat + rel) % 4;
        const p = s.players[seat];
        if (!p) continue;
        this.drawAvatarCard(ctx, p, rel, L, s);
      }
    }

    drawBanner(ctx, L) {
      const { W, H, cx } = L;
      const alpha = Math.min(1, (this.banner.until - this.time) / 280);
      ctx.save();
      ctx.globalAlpha = alpha;
      const bw = Math.min(W * 0.44, 420), bh = clamp(H * 0.095, 28, 44);
      const bx = cx - bw / 2, by = L.console.cy - bh / 2;
      T.roundRect(ctx, bx, by, bw, bh, 10);
      ctx.fillStyle = 'rgba(8,28,26,0.95)'; ctx.fill();
      ctx.strokeStyle = '#e2b968'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#f9e5b5';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      let fs = Math.round(clamp(H * 0.046, 13, 20));
      ctx.font = `700 ${fs}px ${FONT_UI}`;
      while (fs > 10 && ctx.measureText(this.banner.text).width > bw - 18) {
        fs--; ctx.font = `700 ${fs}px ${FONT_UI}`;
      }
      ctx.fillText(this.banner.text, cx, by + bh / 2);
      ctx.restore();
    }

    drawBackground(ctx, W, H) {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#132228');
      g.addColorStop(0.5, '#0e1b21');
      g.addColorStop(1, '#09141a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.022)';
      ctx.lineWidth = 1;
      for (let i = -H; i < W + H; i += 22) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke();
      }
      ctx.restore();

      const m = Math.min(W * 0.05, H * 0.08);
      T.roundRect(ctx, m, m * 0.55, W - m * 2, H - m * 1.1, m * 0.42);
      const felt = ctx.createRadialGradient(W / 2, H * 0.48, 20, W / 2, H / 2, Math.max(W, H) * 0.62);
      felt.addColorStop(0, '#237c69');
      felt.addColorStop(0.55, '#196253');
      felt.addColorStop(1, '#0f4338');
      ctx.fillStyle = felt;
      ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.42)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 2;
      T.roundRect(ctx, m + 8, m * 0.55 + 8, W - m * 2 - 16, H - m * 1.1 - 16, m * 0.34);
      ctx.stroke();
      const cx = W / 2, cy = H / 2;
      ctx.strokeStyle = 'rgba(215,236,220,0.09)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - H * 0.38); ctx.lineTo(cx + W * 0.24, cy);
      ctx.lineTo(cx, cy + H * 0.38); ctx.lineTo(cx - W * 0.24, cy);
      ctx.closePath(); ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = 'rgba(226,185,104,0.5)';
      ctx.lineWidth = 2;
      [[m * 0.4, m * 0.3, 1, 1], [W - m * 0.4, m * 0.3, -1, 1], [m * 0.4, H - m * 0.3, 1, -1], [W - m * 0.4, H - m * 0.3, -1, -1]].forEach(([x, y, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(x, y + sy * 24);
        ctx.quadraticCurveTo(x, y, x + sx * 24, y);
        ctx.stroke();
      });
      ctx.restore();
    }

    drawHardFlowerBadge(ctx, L, s) {
      const totalFlowers = (s.players || []).reduce((n, p) => n + (p.flowers ? p.flowers.length : 0), 0);
      const remain = Math.max(0, 20 - totalFlowers);
      const txt = `剩余硬花：${remain}`;
      ctx.save();
      ctx.font = `600 ${Math.round(clamp(L.H * 0.034, 11, 15))}px ${FONT_UI}`;
      const w = ctx.measureText(txt).width + 20, h = clamp(L.H * 0.062, 21, 30);
      const x = L.badgeX, y = Math.round(L.H * 0.026);
      T.roundRect(ctx, x, y, w, h, 6);
      ctx.fillStyle = 'rgba(8,28,26,0.86)'; ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#f4dda7';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, x + 10, y + h / 2 + 0.5);
      ctx.restore();
    }

    // 顶部牌墙：一排绿色牌背（视觉装饰，余量以信息台数字为准）
    drawWalls(ctx, L, s) {
      const left = Math.max(0, s.wallLeft || 0);
      if (!left) return;
      const n = Math.min(12, Math.max(2, Math.ceil(left / 2)));
      const h = L.wallH;
      const w = Math.min(h * 0.74, (L.console.w - (n - 1) * 2) / n);
      const total = n * w + (n - 1) * 2;
      let x = L.cx - total / 2;
      const y = L.wallTopY;
      ctx.save();
      for (let i = 0; i < n; i++) {
        T.roundRect(ctx, x, y, w, h, 2.5);
        const g = ctx.createLinearGradient(x, y, x, y + h);
        g.addColorStop(0, '#35ad80');
        g.addColorStop(0.55, '#1e8a62');
        g.addColorStop(1, '#0f5c41');
        ctx.fillStyle = g; ctx.fill();
        // 底部象牙边
        ctx.fillStyle = '#f2ecda';
        T.roundRect(ctx, x, y + h - Math.max(2, h * 0.2), w, Math.max(2, h * 0.2), 1.5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(6,42,30,0.55)'; ctx.lineWidth = 0.7;
        T.roundRect(ctx, x, y, w, h, 2.5); ctx.stroke();
        x += w + 2;
      }
      ctx.restore();
    }

    drawConsole(ctx, L, s) {
      const c = L.console;
      const { x, y, w, h } = c;
      const cs = w;
      ctx.save();
      // 外框
      T.roundRect(ctx, x, y, cs, cs, cs * 0.09);
      const bg = ctx.createLinearGradient(x, y, x, y + cs);
      bg.addColorStop(0, '#243f4a'); bg.addColorStop(0.5, '#162c35'); bg.addColorStop(1, '#0d1f27');
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.9)'; ctx.lineWidth = Math.max(1.6, cs * 0.018); ctx.stroke();
      // 内凹斜面
      const inner = cs * 0.205;
      T.roundRect(ctx, x + inner, y + inner, cs - inner * 2, cs - inner * 2, cs * 0.06);
      const ig = ctx.createLinearGradient(x + inner, y + inner, x + inner, y + cs - inner);
      ig.addColorStop(0, '#0b1a22'); ig.addColorStop(1, '#12262f');
      ctx.fillStyle = ig; ctx.fill();
      ctx.strokeStyle = 'rgba(120,220,205,0.25)'; ctx.lineWidth = 1; ctx.stroke();
      // 四角斜线
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
      [[x, y, x + inner, y + inner], [x + cs, y, x + cs - inner, y + inner], [x, y + cs, x + inner, y + cs - inner], [x + cs, y + cs, x + cs - inner, y + cs - inner]].forEach(([x1, y1, x2, y2]) => {
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      });

      // 四面门风（按座位相对庄家排东→南→西→北）
      const winds = ['东', '南', '西', '北'];
      const windOf = (rel) => winds[(((s.mySeat + rel) % 4 - s.dealer) % 4 + 4) % 4];
      const wf = Math.round(clamp(cs * 0.115, 11, 19));
      ctx.font = `700 ${wf}px ${FONT_KAI}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const lbl = [[cs / 2, cs * 0.105, windOf(2)], [cs / 2, cs * 0.895, windOf(0)], [cs * 0.105, cs / 2, windOf(3)], [cs * 0.895, cs / 2, windOf(1)]];
      for (const [lx, ly, ch] of lbl) {
        ctx.fillStyle = ch === '东' ? '#f4c96b' : '#8fb7b0';
        ctx.fillText(ch, x + lx, y + ly + 0.5);
      }

      // 中央信息
      const dealer = s.players && s.players[s.dealer];
      const dName = dealer ? String(dealer.name || '').replace(/^AI[·.]?/, '') : '';
      const ix = x + cs / 2;
      const tag = dName ? `庄·${dName}` : '庄';
      let tfs = Math.round(clamp(cs * 0.095, 10, 15));
      ctx.font = `700 ${tfs}px ${FONT_UI}`;
      while (tfs > 8 && ctx.measureText(tag).width > cs * 0.56) { tfs--; ctx.font = `700 ${tfs}px ${FONT_UI}`; }
      ctx.fillStyle = '#f6c85f';
      ctx.fillText(tag, ix, y + cs * 0.33);

      const num = String(Math.max(0, s.wallLeft || 0)).padStart(2, '0');
      ctx.fillStyle = '#7ff2dc';
      ctx.font = `700 ${Math.round(clamp(cs * 0.23, 20, 38))}px "DIN Alternate","Consolas",monospace`;
      ctx.fillText(num, ix, y + cs * 0.505);

      const dice = (s.dice || [1, 1]).reduce((a, b) => a + b, 0);
      ctx.fillStyle = '#a9c9c1';
      ctx.font = `600 ${Math.round(clamp(cs * 0.082, 9, 13))}px ${FONT_UI}`;
      ctx.fillText(`余牌 · 骰 ${dice}`, ix, y + cs * 0.665);

      ctx.restore();
    }

    drawStrip(ctx, items, zone, L, opts) {
      if (!items || !items.length) return null;
      const res = layoutStrip(items, zone, L.sw, opts && opts.maxRows ? opts.maxRows : 3);
      if (!res) return null;
      // 展区底板
      T.roundRect(ctx, res.x0 - 4, res.top - 4, res.x1 - res.x0 + 8, res.bottom - res.top + 8, 6);
      ctx.fillStyle = 'rgba(6,26,22,0.34)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
      for (const row of res.rows) {
        for (const t of row.tiles) paintTile(ctx, t.tile, t.x, t.y, t.w, t.h, { faceDown: t.faceDown });
      }
      return res;
    }

    drawPlayerZones(ctx, p, rel, L) {
      // 弃牌河底板 + 牌
      const river = L.rivers[rel];
      T.roundRect(ctx, river.x0 - 3, river.y0 - 3, river.w + 6, river.h + 6, 6);
      ctx.fillStyle = 'rgba(4,22,20,0.20)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const dz = layoutDiscards(p.discards, river, L.dw, L.dh, L.discGap);
      const sel = this.selectedTile;
      for (let i = 0; i < dz.length; i++) {
        const d = dz[i];
        const match = sel !== null && sel !== undefined && d.tile === sel;
        paintTile(ctx, d.tile, d.x, d.y, d.w, d.h, { rotation: d.rot, highlight: match });
        if (match) {
          // 选中手牌时，桌面上所有相同弃牌用亮青绿外框 + 柔光凸显
          ctx.save();
          ctx.shadowColor = '#5cf2c2';
          ctx.shadowBlur = 9;
          T.roundRect(ctx, d.cellX - 2, d.cellY - 2, d.cellW + 4, d.cellH + 4, Math.max(3, d.cellW * 0.16));
          ctx.strokeStyle = '#5cf2c2';
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.restore();
        }
        if (i === dz.length - 1) {
          T.roundRect(ctx, d.cellX - 1.5, d.cellY - 1.5, d.cellW + 3, d.cellH + 3, Math.max(3, d.cellW * 0.16));
          ctx.strokeStyle = 'rgba(255,214,106,0.95)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
      if (dz.length) {
        const last = dz[dz.length - 1];
        L.discardCenter[rel] = { x: last.cellX + last.cellW / 2, y: last.cellY + last.cellH / 2 };
      }

      // 副露 + 硬花牌
      const melds = meldItems(p.melds);
      const flowers = (p.flowers || []).map((t, i) => ({ tile: t, faceDown: false, gapBefore: i === 0 && melds.length > 0 }));
      const all = melds.concat(flowers);
      const z = L.strips[rel];
      const res = this.drawStrip(ctx, all, z, L, { maxRows: 3 });
      if (res) {
        L.stripAnchor[rel] = { x: (res.x0 + res.x1) / 2, y: (res.top + res.bottom) / 2 };
      } else {
        L.stripAnchor[rel] = { x: (z.x0 + z.x1) / 2, y: z.dir === 'up' ? z.bottom - L.sh / 2 : z.top + L.sh / 2 };
      }
    }

    drawHand(ctx, p, L) {
      const hand = p.hand || [];
      const n = hand.length;
      if (!n) { L.handRects = []; return; }
      const { tw, th } = L;
      const gap = tw * (L.handGapK || 1.02);
      const total = (n - 1) * gap + tw;
      const startX = L.handCenterX - total / 2;
      const baseY = L.handTop;
      const lift = Math.min(16, L.H * 0.042);
      let drawnIdx = -1;
      if (p.drawnTile !== null && p.drawnTile !== undefined) {
        for (let i = n - 1; i >= 0; i--) {
          if (hand[i] === p.drawnTile) { drawnIdx = i; break; }
        }
      }
      const rects = new Array(n);
      const drawOne = (i) => {
        const t = hand[i];
        const x = startX + i * gap;
        const isSel = this.selectedIndex === i;
        const y = baseY - (isSel ? lift : 0);
        paintTile(ctx, t, x, y, tw, th, { selected: isSel, highlight: i === drawnIdx && !isSel });
      };
      for (let i = 0; i < n; i++) {
        rects[i] = { x: startX + i * gap, y: baseY, baseY, w: tw, h: th, tile: hand[i], index: i };
        if (i !== this.selectedIndex) drawOne(i);
      }
      if (this.selectedIndex >= 0 && this.selectedIndex < n) drawOne(this.selectedIndex);
      L.handRects = rects;
      L.handCenter = { x: startX + total / 2, y: baseY + th / 2 };
    }

    drawAvatarCard(ctx, p, rel, L, s) {
      const m = L.cm;
      const cw = L.cw, CH = L.CH;
      const { x, y } = L.avatars[rel];
      const active = s.turn === p.seat && s.state === 'discard';
      const waiting = s.pending && s.pending.seats && s.pending.seats.includes(p.seat);
      ctx.save();
      T.roundRect(ctx, x, y, cw, CH, 10);
      const bg = ctx.createLinearGradient(x, y, x, y + CH);
      bg.addColorStop(0, 'rgba(12,34,32,0.95)');
      bg.addColorStop(1, 'rgba(6,18,18,0.95)');
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = active || waiting ? '#f6c85f' : (rel === 0 ? 'rgba(230,180,90,0.75)' : 'rgba(215,200,155,0.35)');
      ctx.lineWidth = active || waiting ? 2.2 : 1.2;
      ctx.stroke();

      const r = m.r;
      const avX = x + cw / 2, avY = y + m.pad + r;
      ctx.beginPath(); ctx.arc(avX, avY, r, 0, Math.PI * 2);
      const av = ctx.createLinearGradient(avX - r, avY - r, avX + r, avY + r);
      av.addColorStop(0, rel === 0 ? '#3fa58a' : '#3c6078');
      av.addColorStop(1, rel === 0 ? '#1c6b58' : '#1d3345');
      ctx.fillStyle = av; ctx.fill();
      ctx.strokeStyle = 'rgba(240,210,140,0.65)'; ctx.lineWidth = 1.3; ctx.stroke();
      const shown = String(p.name || '牌').replace(/^AI[·.]?/, '');
      const initial = shown.slice(0, 1) || '牌';
      ctx.fillStyle = '#f4ecd2';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(r * 1.05)}px ${FONT_KAI}`;
      ctx.fillText(initial, avX, avY + 0.5);

      ctx.fillStyle = '#f3e5bf';
      const nm = String(p.name || '').slice(0, 6);
      ctx.font = `600 ${Math.round(m.nameH)}px ${FONT_UI}`;
      const nmW = ctx.measureText(nm).width;
      if (nmW > cw - 6) {
        ctx.font = `600 ${Math.max(8, Math.floor(m.nameH * (cw - 6) / nmW))}px ${FONT_UI}`;
      }
      ctx.fillText(nm, x + cw / 2, y + m.pad + 2 * r + 2 + m.nameH / 2 + 0.5);

      const pillX = x + 3, pillW = cw - 6;
      const scoreY = y + m.pad + 2 * r + 2 + m.nameH + 4;
      T.roundRect(ctx, pillX, scoreY, pillW, m.pillH, 5);
      ctx.fillStyle = 'rgba(4,14,14,0.92)'; ctx.fill();
      ctx.fillStyle = p.score > 0 ? '#f2b955' : (p.score < 0 ? '#9fe0c0' : '#f0b955');
      ctx.font = `700 ${Math.round(clamp(m.pillH * 0.66, 9, 15))}px ${FONT_UI}`;
      ctx.fillText(`分 ${p.score >= 0 ? '+' : ''}${p.score}`, x + cw / 2, scoreY + m.pillH / 2 + 0.5);

      const fc = (p.flowers || []).length;
      const tagY = scoreY + m.pillH + m.gap;
      T.roundRect(ctx, pillX, tagY, pillW, m.pillH, 5);
      ctx.fillStyle = fc ? 'rgba(120,82,22,0.5)' : 'rgba(4,14,14,0.92)'; ctx.fill();
      if (fc) { ctx.strokeStyle = 'rgba(246,200,95,0.55)'; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.fillStyle = fc ? '#ffd98a' : '#9cb4a8';
      ctx.font = `600 ${Math.round(clamp(m.pillH * 0.62, 9, 14))}px ${FONT_UI}`;
      ctx.fillText(`硬花×${fc}`, x + cw / 2, tagY + m.pillH / 2 + 0.5);

      // 门风标记
      const br = clamp(cw * 0.15, 8, 12);
      const wx = x + br * 0.55, wy = y + br * 0.55;
      ctx.beginPath(); ctx.arc(wx, wy, br, 0, Math.PI * 2);
      ctx.fillStyle = '#123a5c'; ctx.fill();
      ctx.strokeStyle = '#e2b968'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#eaf3ff';
      ctx.font = `700 ${Math.round(br * 1.15)}px ${FONT_KAI}`;
      ctx.fillText(['东', '南', '西', '北'][(((p.seat - s.dealer) % 4) + 4) % 4] || '东', wx, wy + 0.5);

      // 庄家标记
      if (s.dealer === p.seat) {
        const bx = x + cw - br * 0.55, by = y + br * 0.55;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = '#b4231d'; ctx.fill();
        ctx.strokeStyle = '#f0cf86'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.fillStyle = '#fff3d6';
        ctx.font = `700 ${Math.round(br * 1.15)}px ${FONT_KAI}`;
        ctx.fillText('庄', bx, by + 0.5);
      }
      ctx.restore();
    }
  }

  MahjongTable.computeLayout = computeLayout;
  MahjongTable.layoutDiscards = layoutDiscards;
  MahjongTable.layoutStrip = layoutStrip;
  MahjongTable.meldItems = meldItems;
  root.MahjongTable = MahjongTable;
})(window);

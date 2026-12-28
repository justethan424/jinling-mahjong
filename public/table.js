/* 横屏拟真麻将桌渲染与触控交互 v2
 * 布局原则：四角头像卡（最顶层，永不被遮挡） + 各侧独立「弃牌 / 副露 / 硬花」展区，
 * 牌墙、手牌、花牌互不重叠；摸到的硬花以真实牌面摆在牌桌对应位置。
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

  /* ---------- 整桌布局（纯函数，便于验证无重叠） ---------- */
  function computeLayout(W, H, ui) {
    ui = ui || {};
    const cx = W / 2;

    // 头像卡（先算：手牌区要避开底部两张头像卡，头像卡始终在最顶层）
    const cw = clamp(W * 0.07, 52, 88);
    const cm = cardMetrics(cw);
    const CH = cm.CH;
    const rightEdge = ui.toolsLeft
      ? Math.min(W - W * 0.02, ui.toolsLeft - 6)
      : W - clamp(W * 0.075, 50, 82);
    const rightCardX = rightEdge - cw;
    const bottomCardY = H - CH - H * 0.03;
    const topLeftCardY = Math.max(H * 0.15, (ui.topInset || 0) + 6);
    const avatars = {
      0: { x: W * 0.016, y: bottomCardY },
      3: { x: W * 0.016, y: topLeftCardY },
      2: { x: rightCardX, y: H * 0.07 },
      1: { x: rightCardX, y: bottomCardY },
    };

    // 手牌区：占满底部两张头像卡之间的宽度，按 14 张反推最大牌宽
    const HAND_GAP_K = 1.02;
    const handLeft = avatars[0].x + cw + 8;
    const handRightLimit = avatars[1].x - 8;
    const tw = clamp((handRightLimit - handLeft) / (13 * HAND_GAP_K + 1), 32, 84);
    const th = tw * 1.42;
    const handWidth = 13 * HAND_GAP_K * tw + tw;
    const handCenterX = (handLeft + handRightLimit) / 2;
    const handX = handCenterX - handWidth / 2;
    const handRight = handX + handWidth;
    const handTop = H - th - H * 0.03;

    // 小牌基准尺寸（弃牌 / 副露 / 花牌），极端矮屏时再整体收缩
    const gapV = 5;
    const topY = Math.max(H * 0.135, 48);
    const bottomLimit = handTop - 8;
    let dw = clamp(tw * 0.46, 17, 30);
    let dh = dw * 1.36;
    let discGap = Math.max(2, dw * 0.1);
    let sw = clamp(dw * 0.95, 16, 29);
    let sh = sw * 1.38;
    let stripH = 2 * sh + 3;
    let discH = 2 * dh + discGap;
    const needRight = 2 * (stripH + gapV + discH);
    const availRight = bottomLimit - topY;
    if (needRight > availRight && availRight > 40) {
      const k = clamp(availRight / needRight, 0.6, 1);
      dw *= k; dh *= k; discGap = Math.max(2, dw * 0.1);
      sw *= k; sh = sw * 1.38; stripH = 2 * sh + 3; discH = 2 * dh + discGap;
    }
    const discW = 4 * dw + 3 * discGap;

    // 牌墙
    const wallW = clamp(H * 0.05, 14, 24);
    const wallH = wallW * 1.42;
    const wallTopY = H * 0.045;
    const wallLX = W * 0.195;
    const wallRX = W * 0.805 - wallW;

    const consoleW = clamp(W * 0.115, 86, 140);
    const consoleH = clamp(H * 0.225, 76, 130);
    const consoleCy = H * 0.46;

    // 左右走廊：牌墙与中央信息台之间
    const corridorL = { x0: wallLX + wallW + 6, x1: Math.min(W * 0.43, cx - consoleW / 2 - 8) };
    const corridorR = { x0: Math.max(W * 0.57, cx + consoleW / 2 + 8), x1: wallRX - 6 };

    // 各家「门前」分区：弃牌独立成块，不与副露/花牌缠绕
    //  自己（下）：弃牌居中摆在手牌正上方；副露与花牌并排放在左下（把右下通道让给右家，互不交错）
    //  钟山（左）：左走廊 副露 → 弃牌
    //  玄武（上/右上）：右走廊上段 副露 → 弃牌
    //  秦淮（右/右下）：右走廊下段 弃牌 → 副露（副露贴手牌上沿）
    const selfStripBottom = handTop - 6;
    const selfDiscX0 = handCenterX - discW / 2;
    const selfZoneL = handX;
    const selfZoneR = selfDiscX0 - 8;
    const selfSplit = selfZoneL + (selfZoneR - selfZoneL) * 0.55;
    const strips = {
      0: {
        melds: { x0: selfZoneL, x1: selfSplit, bottom: selfStripBottom, dir: 'up', align: 'left' },
        flowers: { x0: selfSplit + 6, x1: selfZoneR, bottom: selfStripBottom, dir: 'up', align: 'right' },
      },
      3: { x0: corridorL.x0, x1: corridorL.x1, top: topY, dir: 'down', align: 'left' },
      2: { x0: corridorR.x0, x1: corridorR.x1, top: topY, dir: 'down', align: 'right' },
      1: { x0: corridorR.x0, x1: corridorR.x1, top: bottomLimit - stripH, dir: 'down', align: 'right' },
    };

    const discards = {
      0: { x0: selfDiscX0, top: handTop - 8 - discH, cols: 4, align: 'left' },
      3: { x0: corridorL.x0, top: topY + stripH + gapV, cols: 4, align: 'left' },
      2: { x1: corridorR.x1, top: topY + stripH + gapV, cols: 4, align: 'right' },
      1: { x1: corridorR.x1, top: bottomLimit - stripH - gapV - discH, cols: 4, align: 'right' },
    };

    const stripAnchor = {};
    for (const k of [1, 2, 3]) {
      stripAnchor[k] = { x: (strips[k].x0 + strips[k].x1) / 2, y: strips[k].top + sh };
    }
    stripAnchor[0] = {
      x: (strips[0].flowers.x0 + strips[0].flowers.x1) / 2,
      y: selfStripBottom - sh * 0.5,
    };

    const discardCenter = {};
    for (const k of [0, 1, 2, 3]) {
      const z = discards[k];
      const x = z.align === 'right' ? z.x1 - dw * 2 : z.x0 + dw * 2;
      discardCenter[k] = { x, y: z.top + dh };
    }

    // 左上角「剩余硬花」徽标避开顶部 HUD 文字
    const badgeX = Math.max(W * 0.20, (ui.hudRight || 0) + 8);
    const avatarCenter = {};
    for (const k of [0, 1, 2, 3]) avatarCenter[k] = { x: avatars[k].x + cw / 2, y: avatars[k].y + CH / 2 };

    return {
      W, H, cx, tw, th, dw, dh, sw, sh, cw, CH, cm, badgeX,
      handX, handRight, handTop, handWidth, handCenterX, handGapK: HAND_GAP_K,
      wallW, wallH, wallTopY, wallLX, wallRX,
      console: { x: cx - consoleW / 2, y: consoleCy - consoleH / 2, w: consoleW, h: consoleH, cx, cy: consoleCy },
      strips, discards, avatars,
      stripAnchor, discardCenter, avatarCenter,
      handCenter: { x: handCenterX, y: handTop + th * 0.5 },
      wallCenter: { 2: { x: cx, y: wallTopY + wallH } },
      handRects: [],
    };
  }

  /* ---------- 小牌排布（副露 / 花牌） ---------- */
  function packStrip(items, sw, gap, maxWidth) {
    const rows = [];
    let cur = [], w = 0;
    for (const it of items) {
      const extra = cur.length ? gap + (it.gapBefore ? gap : 0) : 0;
      if (cur.length && w + extra + sw > maxWidth) {
        rows.push(cur); cur = []; w = 0;
      }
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
    const maxWidth = zone.x1 - zone.x0;
    let rows = [];
    for (let k = 0; k < 9; k++) {
      const gap = Math.max(2, sw * 0.12);
      rows = packStrip(items, sw, gap, maxWidth);
      if (rows.length <= maxRows) break;
      sw *= 0.86;
    }
    const gap = Math.max(2, sw * 0.12);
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

  /* ---------- 弃牌排布 ---------- */
  function layoutDiscards(tiles, zone, dw, dh) {
    const gap = Math.max(2, dw * 0.1);
    const cols = zone.cols || 4;
    const n = tiles.length;
    const rows = Math.ceil(n / cols);
    const gridW = cols * dw + (cols - 1) * gap;
    const x0 = zone.align === 'right' ? zone.x1 - gridW : zone.x0;
    return tiles.map((t, i) => {
      const r = Math.floor(i / cols), c = i % cols;
      return { tile: t, x: x0 + c * (dw + gap), y: zone.top + r * (dh + gap), w: dw, h: dh };
    });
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
      this.layout = { handRects: [], discardCenter: {}, stripAnchor: {}, avatarCenter: {} };
      this.dpr = 1;
      this.W = 844; this.H = 390;
      this.time = 0;
      this.banner = null;
      this._gesture = null;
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
      this.dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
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
      if (prev && prev.roomId === state.roomId && prev.roundNo === state.roundNo && state.lastAction) {
        this.detectAnimation(prev, state);
      }
      if (state.lastAction && state.lastAction.type === 'deal') {
        const d = state.players[state.dealer];
        const nm = d ? String(d.name).replace(/^AI[·.]?/, '') : '';
        this.showBanner(`${nm} 坐庄 · ${state.lastAction.note || ''}`, 1900);
      } else if (state.lastAction && state.lastAction.type === 'hu') {
        const win = state.settlement;
        if (win && win.type === 'hu') {
          this.showBanner(`${win.winnerName} ${win.winType === 'zimo' ? '自摸' : '胡牌'} · ${win.winTileName} · ${win.totalFlowers} 花`, 2600);
          vibrate([30, 60, 30, 60, 80]);
        }
      } else if (state.lastAction && ['pong', 'kong'].includes(state.lastAction.type)) {
        const p = state.players[state.lastAction.seat];
        this.showBanner(`${p ? p.name : ''} ${state.lastAction.type === 'pong' ? '碰' : '杠'} ${R.tileName(state.lastAction.tile)}`, 1400);
        vibrate(25);
      }
      const me = state.players[state.mySeat];
      if (this.selectedIndex >= 0 && me && this.selectedIndex >= me.hand.length) {
        this.selectedIndex = -1; this.selectedTile = null;
      }
      this.render();
    }

    detectAnimation(prev, state) {
      const la = state.lastAction;
      if (!la) return;
      const L = this.layout;
      if (la.type === 'play') {
        const rel = (la.seat - state.mySeat + 4) % 4;
        const from = rel === 0
          ? (L.handCenter || { x: this.W / 2, y: this.H * 0.88 })
          : (L.avatarCenter[rel] || { x: this.W / 2, y: this.H / 2 });
        const to = L.discardCenter[rel];
        if (to) this.addFlying(la.tile, false, from, to, 220);
      } else if (la.type === 'draw' && la.seat === state.mySeat) {
        const wall = (L.wallCenter && L.wallCenter[2]) || { x: this.W / 2, y: this.H * 0.1 };
        if (L.handCenter) this.addFlying(null, true, wall, L.handCenter, 200);
      }
      // 摸到硬花：从牌墙飞向该玩家的花牌展区
      for (let rel = 0; rel < 4; rel++) {
        const seat = (state.mySeat + rel) % 4;
        const pp = prev.players && prev.players[seat];
        const np = state.players && state.players[seat];
        if (!pp || !np) continue;
        const before = (pp.flowers || []).length;
        const after = (np.flowers || []).length;
        if (after > before) {
          const wall = (L.wallCenter && L.wallCenter[2]) || { x: this.W / 2, y: this.H * 0.1 };
          const target = L.stripAnchor[rel] || L.avatarCenter[rel];
          for (let i = before; i < after; i++) {
            this.addFlying(np.flowers[i], false, wall, target, 300 + (i - before) * 70);
          }
        }
      }
    }

    addFlying(tile, faceDown, from, to, duration) {
      if (!from || !to) return;
      this.flying.push({ tile, faceDown, from, to, start: performance.now(), duration: duration || 220 });
    }

    showBanner(text, ms) {
      this.banner = { text, until: performance.now() + (ms || 1800) };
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
        const bar = document.getElementById('action-bar');
        if (bar) {
          const b = bar.getBoundingClientRect();
          if (b.width > 0) ui.bar = { left: b.left - cr.left, right: b.right - cr.left, top: b.top - cr.top, bottom: b.bottom - cr.top };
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

      // 1) 各家的「副露 / 花牌」展区与弃牌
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

      // 4) 中央提示条
      if (this.banner && this.time < this.banner.until) this.drawBanner(ctx, L, s);

      // 5) 头像卡最顶层，信息永不被牌遮挡
      for (let rel = 0; rel < 4; rel++) {
        const seat = (mySeat + rel) % 4;
        const p = s.players[seat];
        if (!p) continue;
        this.drawAvatarCard(ctx, p, rel, L, s);
      }
    }

    drawBanner(ctx, L, s) {
      const { W, H, cx } = L;
      const alpha = Math.min(1, (this.banner.until - this.time) / 300);
      ctx.save();
      ctx.globalAlpha = alpha;
      const bw = Math.min(W * 0.42, 420), bh = clamp(H * 0.105, 32, 48);
      const bx = cx - bw / 2, by = H * 0.46 - bh * 2.25;
      T.roundRect(ctx, bx, by, bw, bh, 10);
      ctx.fillStyle = 'rgba(10,34,27,0.95)'; ctx.fill();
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
      // 纹理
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
      // 中央菱形纹
      const cx = W / 2, cy = H / 2;
      ctx.strokeStyle = 'rgba(215,236,220,0.09)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - H * 0.38); ctx.lineTo(cx + W * 0.24, cy);
      ctx.lineTo(cx, cy + H * 0.38); ctx.lineTo(cx - W * 0.24, cy);
      ctx.closePath(); ctx.stroke();
      ctx.restore();

      // 金色角饰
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
      ctx.font = `600 ${Math.round(clamp(L.H * 0.036, 11, 16))}px ${FONT_UI}`;
      const w = ctx.measureText(txt).width + 22, h = clamp(L.H * 0.064, 22, 32);
      const x = L.badgeX !== undefined ? L.badgeX : L.W * 0.20, y = L.H * 0.048;
      T.roundRect(ctx, x, y, w, h, 6);
      ctx.fillStyle = 'rgba(8,28,26,0.86)'; ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#f4dda7';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, x + 11, y + h / 2 + 0.5);
      ctx.restore();
    }

    drawWallTile(ctx, x, y, w, h, vertical) {
      ctx.save();
      if (vertical) {
        T.roundRect(ctx, x, y, w * 0.34, h, 2);
        ctx.fillStyle = '#f3eedd'; ctx.fill();
        ctx.strokeStyle = 'rgba(120,115,95,0.5)'; ctx.lineWidth = 0.7; ctx.stroke();
        const g = ctx.createLinearGradient(x + w * 0.28, y, x + w, y);
        g.addColorStop(0, '#43c693'); g.addColorStop(0.45, '#24a26f'); g.addColorStop(1, '#0f6b49');
        T.roundRect(ctx, x + w * 0.28, y, w * 0.72, h, 2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(6,48,34,0.85)'; ctx.lineWidth = 0.9; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x + w * 0.32, y + 1, w * 0.14, h - 2);
      } else {
        T.roundRect(ctx, x, y, w, h * 0.35, 2);
        ctx.fillStyle = '#f4efe0'; ctx.fill();
        const g = ctx.createLinearGradient(x, y + h * 0.3, x, y + h);
        g.addColorStop(0, '#2fa476'); g.addColorStop(0.6, '#1e875f'); g.addColorStop(1, '#126b4a');
        T.roundRect(ctx, x, y + h * 0.28, w, h * 0.72, 2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(8,60,42,0.6)'; ctx.lineWidth = 0.7; ctx.stroke();
      }
      ctx.restore();
    }

    drawWalls(ctx, L, s) {
      const { W, H, cx, wallW: w, wallH: h } = L;
      const perWall = Math.ceil((s.wallLeft || 0) / 4);
      if (perWall <= 0) return;
      // 上墙
      const topCount = Math.min(14, perWall);
      const topStep = w * 0.88;
      const topStart = cx - (topCount * topStep) / 2;
      for (let i = 0; i < topCount; i++) this.drawWallTile(ctx, topStart + i * topStep, L.wallTopY, w, h, false);
      // 左右墙（只占中段，给花牌展区与手牌留出空间）
      const sideCount = Math.min(8, perWall);
      const sideStep = h * 0.86;
      const sideStart = H * 0.15;
      for (let i = 0; i < sideCount; i++) {
        this.drawWallTile(ctx, L.wallLX, sideStart + i * sideStep, w, h, true);
        this.drawWallTile(ctx, L.wallRX, sideStart + i * sideStep, w, h, true);
      }
      L.wallCenter[1] = { x: L.wallRX + w / 2, y: sideStart + sideCount * sideStep / 2 };
      L.wallCenter[3] = { x: L.wallLX + w / 2, y: sideStart + sideCount * sideStep / 2 };
    }

    drawConsole(ctx, L, s) {
      const c = L.console;
      const { x, y, w: cw, h: ch } = c;
      ctx.save();
      T.roundRect(ctx, x, y, cw, ch, 14);
      const bg = ctx.createLinearGradient(x, y, x, y + ch);
      bg.addColorStop(0, '#233b39'); bg.addColorStop(1, '#102422');
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.85)'; ctx.lineWidth = 2; ctx.stroke();

      // 庄家标签（庄家按真实规则轮转，不再固定显示东南西北）
      const dealer = s.players && s.players[s.dealer];
      const dName = dealer ? String(dealer.name || '').replace(/^AI[·.]?/, '') : '';
      T.roundRect(ctx, x + cw * 0.1, y + ch * 0.065, cw * 0.8, ch * 0.185, 5);
      ctx.fillStyle = 'rgba(0,0,0,0.34)'; ctx.fill();
      ctx.fillStyle = '#f6c85f';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const tag = `庄·${dName}`;
      let tfs = Math.round(clamp(ch * 0.115, 11, 18));
      ctx.font = `700 ${tfs}px ${FONT_UI}`;
      while (tfs > 8 && ctx.measureText(tag).width > cw * 0.74) {
        tfs--; ctx.font = `700 ${tfs}px ${FONT_UI}`;
      }
      ctx.fillText(tag, x + cw / 2, y + ch * 0.158);

      T.roundRect(ctx, x + cw * 0.21, y + ch * 0.27, cw * 0.58, ch * 0.27, 5);
      ctx.fillStyle = '#0a1b1a'; ctx.fill();
      ctx.strokeStyle = 'rgba(120,220,205,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      const dice = (s.dice || [1, 1]).reduce((a, b) => a + b, 2);
      ctx.fillStyle = '#7ff2dc';
      ctx.font = `700 ${Math.round(clamp(ch * 0.22, 20, 38))}px "DIN Alternate",monospace`;
      ctx.fillText(String(dice).padStart(2, '0'), x + cw / 2, y + ch * 0.405);
      ctx.fillStyle = '#b7d5cb';
      ctx.font = `600 ${Math.round(clamp(ch * 0.092, 10, 15))}px ${FONT_UI}`;
      ctx.fillText(`余 ${s.wallLeft} 张`, x + cw / 2, y + ch * 0.625);

      ctx.beginPath();
      ctx.moveTo(x + cw * 0.1, y + ch * 0.84);
      ctx.lineTo(x + cw * 0.9, y + ch * 0.84);
      ctx.lineTo(x + cw * 0.78, y + ch * 0.96);
      ctx.lineTo(x + cw * 0.22, y + ch * 0.96);
      ctx.closePath();
      ctx.fillStyle = '#a45b42'; ctx.fill();
      ctx.fillStyle = '#f3d8c0';
      ctx.font = `600 ${Math.round(clamp(ch * 0.082, 9, 13))}px ${FONT_UI}`;
      ctx.fillText('不封顶', x + cw / 2, y + ch * 0.9);
      ctx.restore();
    }

    drawStrip(ctx, items, zone, L, opts) {
      if (!items || !items.length) return null;
      const res = layoutStrip(items, zone, L.sw, opts && opts.maxRows ? opts.maxRows : 2);
      if (!res) return null;
      // 展区底板
      T.roundRect(ctx, res.x0 - 4, res.top - 4, res.x1 - res.x0 + 8, res.bottom - res.top + 8, 6);
      ctx.fillStyle = opts && opts.flowerPlate ? 'rgba(226,185,104,0.13)' : 'rgba(6,26,22,0.36)';
      ctx.fill();
      ctx.strokeStyle = opts && opts.flowerPlate ? 'rgba(226,185,104,0.45)' : 'rgba(226,185,104,0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();
      for (const row of res.rows) {
        for (const t of row.tiles) {
          paintTile(ctx, t.tile, t.x, t.y, t.w, t.h, { faceDown: t.faceDown });
        }
      }
      return res;
    }

    drawPlayerZones(ctx, p, rel, L) {
      const discards = (p.discards || []).slice(-8);
      const dz = layoutDiscards(discards, L.discards[rel], L.dw, L.dh);
      for (const d of dz) paintTile(ctx, d.tile, d.x, d.y, d.w, d.h, {});
      // 最新一张弃牌略微强调
      L.discardCenter[rel] = dz.length ? { x: dz[dz.length - 1].x + L.dw / 2, y: dz[dz.length - 1].y + L.dh / 2 } : L.discardCenter[rel];

      const melds = meldItems(p.melds);
      const flowers = (p.flowers || []).map((t, i) => ({ tile: t, faceDown: false, gapBefore: i === 0 && melds.length > 0 }));
      if (rel === 0) {
        this.drawStrip(ctx, melds, L.strips[0].melds, L, { maxRows: 2 });
        this.drawStrip(ctx, flowers, L.strips[0].flowers, L, { maxRows: 2, flowerPlate: true });
        if (flowers.length && L.strips[0].flowers) {
          L.stripAnchor[0] = {
            x: (L.strips[0].flowers.x0 + L.strips[0].flowers.x1) / 2,
            y: L.strips[0].flowers.bottom - L.sh * 0.5,
          };
        }
      } else {
        const all = melds.concat(flowers);
        const res = this.drawStrip(ctx, all, L.strips[rel], L, { maxRows: 2 });
        if (res) {
          L.stripAnchor[rel] = { x: (res.x0 + res.x1) / 2, y: (res.top + res.bottom) / 2 };
        }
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
      // 自动理牌后，新摸的牌是手牌中该牌值的最后一张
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
        paintTile(ctx, t, x, y, tw, th, {
          selected: isSel,
          highlight: i === drawnIdx && !isSel,
        });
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
      bg.addColorStop(0, 'rgba(12,34,32,0.94)');
      bg.addColorStop(1, 'rgba(6,18,18,0.94)');
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = active || waiting ? '#f6c85f' : (rel === 0 ? 'rgba(230,180,90,0.75)' : 'rgba(215,200,155,0.35)');
      ctx.lineWidth = active || waiting ? 2.2 : 1.2;
      ctx.stroke();

      // 圆形头像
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

      // 名字（过长自动缩小字号）
      ctx.fillStyle = '#f3e5bf';
      const nm = String(p.name || '').slice(0, 6);
      ctx.font = `600 ${Math.round(m.nameH)}px ${FONT_UI}`;
      const nmW = ctx.measureText(nm).width;
      if (nmW > cw - 6) {
        ctx.font = `600 ${Math.max(8, Math.floor(m.nameH * (cw - 6) / nmW))}px ${FONT_UI}`;
      }
      ctx.fillText(nm, x + cw / 2, y + m.pad + 2 * r + 2 + m.nameH / 2 + 0.5);

      // 分数条
      const pillX = x + 3, pillW = cw - 6;
      const scoreY = y + m.pad + 2 * r + 2 + m.nameH + 4;
      T.roundRect(ctx, pillX, scoreY, pillW, m.pillH, 5);
      ctx.fillStyle = 'rgba(4,14,14,0.92)'; ctx.fill();
      ctx.fillStyle = p.score > 0 ? '#f2b955' : (p.score < 0 ? '#9fe0c0' : '#f0b955');
      ctx.font = `700 ${Math.round(clamp(m.pillH * 0.66, 9, 15))}px ${FONT_UI}`;
      ctx.fillText(`分 ${p.score >= 0 ? '+' : ''}${p.score}`, x + cw / 2, scoreY + m.pillH / 2 + 0.5);

      // 硬花条
      const fc = (p.flowers || []).length;
      const tagY = scoreY + m.pillH + m.gap;
      T.roundRect(ctx, pillX, tagY, pillW, m.pillH, 5);
      ctx.fillStyle = fc ? 'rgba(120,82,22,0.5)' : 'rgba(4,14,14,0.92)'; ctx.fill();
      if (fc) { ctx.strokeStyle = 'rgba(246,200,95,0.55)'; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.fillStyle = fc ? '#ffd98a' : '#9cb4a8';
      ctx.font = `600 ${Math.round(clamp(m.pillH * 0.62, 9, 14))}px ${FONT_UI}`;
      ctx.fillText(`硬花×${fc}`, x + cw / 2, tagY + m.pillH / 2 + 0.5);

      // 门风标记（庄家为东，按出牌顺序依次南西北）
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
  root.MahjongTable = MahjongTable;
})(window);

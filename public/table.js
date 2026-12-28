/* 横屏拟真麻将桌渲染与触控交互（南京麻将风格） */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const T = root.MahjongTiles;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  function paintTile(ctx, tile, x, y, w, h, opts) {
    opts = opts || {};
    if (!opts.faceDown) {
      const baseH = Math.max(3, h * 0.09);
      T.roundRect(ctx, x + 1, y + h - baseH * 0.35, w - 2, baseH + 3, Math.max(3, w * 0.12));
      ctx.fillStyle = opts.selected ? '#f0c15c' : '#1d7a5f';
      ctx.fill();
      ctx.strokeStyle = 'rgba(8,45,34,0.55)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    T.drawTile(ctx, tile, x, y, w, h, opts);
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
      this.layout = { handRects: [] };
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
        // 横向滑动切换选牌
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
        // 上滑直接打出已选或当前牌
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
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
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
      if (state.lastAction && state.lastAction.type === 'hu') {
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
        const from = L.handCenter || { x: this.W / 2, y: this.H * 0.88 };
        const to = L.discardCenter ? L.discardCenter[(la.seat - state.mySeat + 4) % 4] : { x: this.W / 2, y: this.H / 2 };
        if (to) this.addFlying(la.tile, false, from, to, 220);
      } else if (la.type === 'draw' && la.seat === state.mySeat) {
        const wall = L.wallCenter && L.wallCenter[2] ? L.wallCenter[2] : { x: this.W / 2, y: this.H * 0.1 };
        const to = L.handCenter || { x: this.W / 2, y: this.H * 0.88 };
        this.addFlying(null, true, wall, to, 200);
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
        if (px >= r.x - 2 && px <= r.x + r.w + 2 && py >= r.y - 22 && py <= r.y + r.h + 12) return r;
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

    render() {
      const ctx = this.ctx, W = this.W, H = this.H;
      ctx.clearRect(0, 0, W, H);
      this.drawBackground(ctx, W, H);

      const s = this.state;
      if (!s || !s.players || !s.players.length) {
        ctx.fillStyle = 'rgba(240,225,180,0.82)';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `600 ${Math.round(Math.min(W, H) * 0.055)}px "Microsoft YaHei",sans-serif`;
        ctx.fillText('金陵麻将 · 准备开局', W / 2, H / 2);
        return;
      }

      const mySeat = s.mySeat;
      const cx = W / 2, cy = H / 2;
      const tw = clamp((W * 0.775 - 12) / 14.2, 32, 92);
      const th = Math.min(tw * 1.42, H * 0.215);
      const dw = clamp(tw * 0.46, 16, 40);
      const dh = dw * 1.38;
      const wallW = clamp(H * 0.052, 15, 26);
      const wallH = wallW * 1.42;

      const layout = {
        handRects: [],
        handCenter: { x: cx, y: H - th * 0.65 },
        discardCenter: {},
        wallCenter: {},
      };
      this.layout = layout;

      // 顶部剩余硬花提示
      this.drawHardFlowerBadge(ctx, W, H, s);
      // 牌墙
      this.drawWalls(ctx, W, H, s, wallW, wallH, layout);
      // 房间号与风向
      this.drawRoomBanner(ctx, W, H, s);
      // 中央控制台
      this.drawCenterConsole(ctx, W, H, s);
      // 四家弃牌与手牌/副露/头像
      for (let rel = 0; rel < 4; rel++) {
        const seat = (mySeat + rel) % 4;
        const p = s.players[seat];
        if (!p) continue;
        this.drawPlayer(ctx, p, rel, { W, H, cx, cy, tw, th, dw, dh, wallW, layout, s });
      }

      // 飞行动画
      for (const f of this.flying) {
        const t = clamp((this.time - f.start) / f.duration, 0, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        const x = f.from.x + (f.to.x - f.from.x) * ease;
        const y = f.from.y + (f.to.y - f.from.y) * ease - Math.sin(t * Math.PI) * 14;
        paintTile(ctx, f.tile === null ? 0 : f.tile, x - dw / 2, y - dh / 2, dw, dh, { faceDown: f.faceDown });
      }

      if (this.banner && this.time < this.banner.until) {
        const alpha = Math.min(1, (this.banner.until - this.time) / 300);
        ctx.save();
        ctx.globalAlpha = alpha;
        const bw = Math.min(W * 0.46, 460), bh = clamp(H * 0.11, 34, 52);
        const bx = cx - bw / 2, by = cy - bh * 2.3;
        T.roundRect(ctx, bx, by, bw, bh, 10);
        ctx.fillStyle = 'rgba(10,34,27,0.94)'; ctx.fill();
        ctx.strokeStyle = '#e2b968'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#f9e5b5';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.round(clamp(H * 0.048, 13, 21))}px "Microsoft YaHei",sans-serif`;
        ctx.fillText(this.banner.text, cx, by + bh / 2);
        ctx.restore();
      }
    }

    drawBackground(ctx, W, H) {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#15252b');
      g.addColorStop(0.5, '#101d23');
      g.addColorStop(1, '#0a151a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // 斜纹边框
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.025)';
      ctx.lineWidth = 1;
      for (let i = -H; i < W + H; i += 22) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke();
      }
      ctx.restore();

      const m = Math.min(W * 0.055, H * 0.09);
      T.roundRect(ctx, m, m * 0.6, W - m * 2, H - m * 1.2, m * 0.45);
      const felt = ctx.createRadialGradient(W / 2, H * 0.48, 20, W / 2, H / 2, Math.max(W, H) * 0.62);
      felt.addColorStop(0, '#257e6c');
      felt.addColorStop(0.55, '#1a6556');
      felt.addColorStop(1, '#10453a');
      ctx.fillStyle = felt;
      ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.42)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 2;
      T.roundRect(ctx, m + 8, m * 0.6 + 8, W - m * 2 - 16, H - m * 1.2 - 16, m * 0.35);
      ctx.stroke();
      // 中央菱形纹
      const cx = W / 2, cy = H / 2;
      ctx.strokeStyle = 'rgba(215,236,220,0.10)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - H * 0.38); ctx.lineTo(cx + W * 0.24, cy);
      ctx.lineTo(cx, cy + H * 0.38); ctx.lineTo(cx - W * 0.24, cy);
      ctx.closePath(); ctx.stroke();
      ctx.strokeStyle = 'rgba(215,236,220,0.06)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - H * 0.3); ctx.lineTo(cx + W * 0.18, cy);
      ctx.lineTo(cx, cy + H * 0.3); ctx.lineTo(cx - W * 0.18, cy);
      ctx.closePath(); ctx.stroke();
      ctx.restore();

      // 金色角饰
      ctx.save();
      ctx.strokeStyle = 'rgba(226,185,104,0.55)';
      ctx.lineWidth = 2;
      [[m * 0.4, m * 0.3, 1, 1], [W - m * 0.4, m * 0.3, -1, 1], [m * 0.4, H - m * 0.3, 1, -1], [W - m * 0.4, H - m * 0.3, -1, -1]].forEach(([x, y, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(x, y + sy * 26);
        ctx.quadraticCurveTo(x, y, x + sx * 26, y);
        ctx.stroke();
      });
      ctx.restore();
    }

    drawHardFlowerBadge(ctx, W, H, s) {
      const totalFlowers = (s.players || []).reduce((n, p) => n + (p.flowers ? p.flowers.length : 0), 0);
      const remain = Math.max(0, 20 - totalFlowers);
      const txt = `剩余硬花：${remain}`;
      ctx.save();
      ctx.font = `600 ${Math.round(clamp(H * 0.038, 11, 16))}px "Microsoft YaHei",sans-serif`;
      const w = ctx.measureText(txt).width + 22, h = clamp(H * 0.068, 22, 32);
      const x = W * 0.20, y = H * 0.055;
      T.roundRect(ctx, x, y, w, h, 5);
      ctx.fillStyle = 'rgba(8,28,26,0.82)'; ctx.fill();
      ctx.fillStyle = '#f4dda7';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, x + 11, y + h / 2);
      ctx.restore();
    }

    drawWallTile(ctx, x, y, w, h, vertical) {
      ctx.save();
      if (vertical) {
        // 左侧象牙白厚度 + 右侧绿色牌背
        T.roundRect(ctx, x, y, w * 0.34, h, 2);
        ctx.fillStyle = '#f3eedd'; ctx.fill();
        ctx.strokeStyle = 'rgba(120,115,95,0.5)'; ctx.lineWidth = 0.7; ctx.stroke();
        const g = ctx.createLinearGradient(x + w * 0.28, y, x + w, y);
        g.addColorStop(0, '#3cc48c'); g.addColorStop(0.45, '#24a26f'); g.addColorStop(1, '#0f6b49');
        T.roundRect(ctx, x + w * 0.28, y, w * 0.72, h, 2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(6,48,34,0.85)'; ctx.lineWidth = 0.9; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x + w * 0.32, y + 1, w * 0.14, h - 2);
      } else {
        T.roundRect(ctx, x, y, w, h * 0.35, 2);
        ctx.fillStyle = '#f4efe0'; ctx.fill();
        const g = ctx.createLinearGradient(x, y + h * 0.3, x, y + h);
        g.addColorStop(0, '#2a9c6e'); g.addColorStop(0.6, '#1e875f'); g.addColorStop(1, '#126b4a');
        T.roundRect(ctx, x, y + h * 0.28, w, h * 0.72, 2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(8,60,42,0.6)'; ctx.lineWidth = 0.7; ctx.stroke();
      }
      ctx.restore();
    }

    drawWalls(ctx, W, H, s, w, h, layout) {
      const perWall = Math.ceil((s.wallLeft || 0) / 4);
      const count = Math.min(14, Math.max(0, perWall));
      if (!count) return;
      const cx = W / 2, cy = H / 2;
      // 上墙
      const topStep = w * 0.88;
      const topStart = cx - (count * topStep) / 2;
      for (let i = 0; i < count; i++) this.drawWallTile(ctx, topStart + i * topStep, H * 0.055, w, h, false);
      // 左右墙
      const sideCount = Math.min(12, Math.max(0, perWall));
      const sideStep = h * 0.86;
      const sideStart = cy - (sideCount * sideStep) / 2;
      for (let i = 0; i < sideCount; i++) {
        this.drawWallTile(ctx, W * 0.195, sideStart + i * sideStep, w, h, true);
        this.drawWallTile(ctx, W * 0.805 - w, sideStart + i * sideStep, w, h, true);
      }
      layout.wallCenter[0] = { x: cx, y: H * 0.055 + h };
      layout.wallCenter[2] = { x: cx, y: H * 0.055 + h };
      layout.wallCenter[1] = { x: W * 0.805 - w, y: cy };
      layout.wallCenter[3] = { x: W * 0.195, y: cy };
    }

    drawRoomBanner(ctx, W, H, s) {
      const txt = `南京麻将 · 单机对局 · 第 ${s.roundNo} 局`;
      ctx.save();
      ctx.font = `600 ${Math.round(clamp(H * 0.04, 11, 17))}px "Microsoft YaHei",sans-serif`;
      ctx.fillStyle = 'rgba(18,54,46,0.72)';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, W / 2, H * 0.275);
      ctx.restore();
    }

    drawCenterConsole(ctx, W, H, s) {
      const cx = W / 2, cy = H * 0.45;
      const cw = clamp(W * 0.125, 88, 156), ch = clamp(H * 0.235, 76, 140);
      const x = cx - cw / 2, y = cy - ch / 2;
      ctx.save();
      T.roundRect(ctx, x, y, cw, ch, 14);
      const bg = ctx.createLinearGradient(x, y, x, y + ch);
      bg.addColorStop(0, '#233b39'); bg.addColorStop(1, '#102422');
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = 'rgba(226,185,104,0.85)'; ctx.lineWidth = 2; ctx.stroke();
      // 顶部暗格
      T.roundRect(ctx, x + cw * 0.13, y + ch * 0.07, cw * 0.74, ch * 0.16, 5);
      ctx.fillStyle = 'rgba(0,0,0,0.32)'; ctx.fill();
      const winds = ['东', '南', '西', '北'];
      const wind = winds[(s.roundNo - 1 + 3) % 4] || '东';
      ctx.fillStyle = '#d6c8a2'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(clamp(ch * 0.12, 12, 20))}px "KaiTi","STKaiti",serif`;
      ctx.fillText('东', x + cw * 0.24, y + ch * 0.15);
      ctx.fillText('南', x + cw * 0.76, y + ch * 0.15);
      ctx.fillText('西', x + cw * 0.24, y + ch * 0.66);
      ctx.fillText(wind, x + cw * 0.76, y + ch * 0.66);
      // 中央数字屏
      T.roundRect(ctx, x + cw * 0.21, y + ch * 0.26, cw * 0.58, ch * 0.28, 5);
      ctx.fillStyle = '#0a1b1a'; ctx.fill();
      ctx.strokeStyle = 'rgba(120,220,205,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      const dice = (s.dice || [1, 1]).reduce((a, b) => a + b, 2);
      ctx.fillStyle = '#7ff2dc';
      ctx.font = `700 ${Math.round(clamp(ch * 0.23, 22, 40))}px "DIN Alternate",monospace`;
      ctx.fillText(String(dice).padStart(2, '0'), cx, y + ch * 0.4);
      ctx.fillStyle = '#b7d5cb';
      ctx.font = `600 ${Math.round(clamp(ch * 0.095, 10, 16))}px "Microsoft YaHei",sans-serif`;
      ctx.fillText(`余 ${s.wallLeft} 张`, cx, y + ch * 0.63);
      // 底部红铜色区
      ctx.beginPath();
      ctx.moveTo(x + cw * 0.1, y + ch * 0.85);
      ctx.lineTo(x + cw * 0.9, y + ch * 0.85);
      ctx.lineTo(x + cw * 0.78, y + ch * 0.97);
      ctx.lineTo(x + cw * 0.22, y + ch * 0.97);
      ctx.closePath();
      ctx.fillStyle = '#a45b42'; ctx.fill();
      ctx.fillStyle = '#f3d8c0';
      ctx.font = `600 ${Math.round(clamp(ch * 0.085, 9, 14))}px "Microsoft YaHei",sans-serif`;
      ctx.fillText('不封顶', cx, y + ch * 0.91);
      ctx.restore();
    }

    drawPlayer(ctx, p, rel, cfg) {
      const { W, H, cx, cy, tw, th, dw, dh, layout, s } = cfg;
      const active = s.turn === p.seat && s.state === 'discard';
      const waiting = s.pending && s.pending.seats && s.pending.seats.includes(p.seat);
      const hand = p.hand || [];

      // 手牌（仅自己显示正面）
      if (rel === 0) {
        const n = hand.length;
        const gap = Math.min(tw * 1.02, (W * 0.78 - tw) / Math.max(1, n - 1 || 1));
        const total = (n - 1) * gap + tw;
        const startX = cx - total / 2 - W * 0.025;
        const startY = H - th - H * 0.028;
        const rects = [];
        hand.forEach((t, i) => {
          const x = startX + i * gap;
          const isSel = this.selectedIndex === i;
          const y = startY - (isSel ? Math.min(18, H * 0.045) : 0);
          paintTile(ctx, t, x, y, tw, th, {
            selected: isSel,
            highlight: p.drawnTile !== null && p.drawnTile !== undefined && i === n - 1 && !isSel,
          });
          rects.push({ x, y, w: tw, h: th, tile: t, index: i });
        });
        layout.handRects = rects;
        layout.handCenter = { x: startX + total / 2, y: startY + th / 2 };
      }
      // 对手手牌以牌墙与头像呈现，与参考图一致，不额外铺暗牌

      // 弃牌展示（每家面前最近 6 张）
      const discards = (p.discards || []).slice(-6);
      const dx0 = rel === 0 ? [W * 0.62, H * 0.70]
        : rel === 2 ? [cx - W * 0.11, H * 0.16]
          : rel === 1 ? [W * 0.685, H * 0.31]
            : [W * 0.245, H * 0.52];
      let dcx = dx0[0], dcy = dx0[1];
      layout.discardCenter[rel] = { x: dcx, y: dcy };
      discards.forEach((t, i) => {
        const vertical = rel === 1 || rel === 3;
        const x = vertical ? dcx : dcx + i * dw * 1.04;
        const y = vertical ? dcy + i * dh * 0.72 : dcy;
        if (vertical) {
          ctx.save();
          ctx.translate(x + dw / 2, y + dh / 2);
          ctx.rotate(Math.PI / 2);
          paintTile(ctx, t, -dw / 2, -dh / 2, dw, dh, {});
          ctx.restore();
        } else {
          paintTile(ctx, t, x, y, dw, dh, {});
        }
      });

      // 副露
      const melds = p.melds || [];
      const mw = dw * 0.78, mh = dh * 0.78;
      melds.forEach((m, mi) => {
        m.tiles.forEach((t, ti) => {
          const hidden = m.concealed && (ti === 0 || ti === 3);
          const x = rel === 0 ? W * 0.09 + mi * mw * 4.2 + ti * mw : (rel === 2 ? W * 0.62 + mi * mw * 4.2 + ti * mw : W * 0.88);
          const y = rel === 0 || rel === 2 ? H * 0.75 : H * 0.28 + mi * mh * 4 + ti * mh;
          if (rel === 1 || rel === 3) {
            ctx.save();
            ctx.translate(x + mw / 2, y + mh / 2);
            ctx.rotate(Math.PI / 2);
            paintTile(ctx, t, -mw / 2, -mh / 2, mw, mh, { faceDown: hidden });
            ctx.restore();
          } else {
            paintTile(ctx, t, x, y, mw, mh, { faceDown: hidden });
          }
        });
      });

      // 头像卡（左右两侧）
      this.drawAvatarCard(ctx, p, rel, { W, H, active, waiting, s });
    }

    drawAvatarCard(ctx, p, rel, cfg) {
      const { W, H, active, waiting, s } = cfg;
      const cw = clamp(W * 0.075, 56, 96);
      const ch = clamp(H * 0.155, 52, 96);
      const x = rel === 0 || rel === 3 ? W * 0.048 : W - cw - W * 0.072;
      const y = rel === 0 || rel === 1 ? H * 0.585 : H * 0.115;
      ctx.save();
      T.roundRect(ctx, x, y, cw, ch + H * 0.065, 9);
      ctx.fillStyle = 'rgba(8,22,22,0.86)'; ctx.fill();
      ctx.strokeStyle = active || waiting ? '#f6c85f' : (rel === 0 ? 'rgba(230,180,90,0.75)' : 'rgba(215,200,155,0.28)');
      ctx.lineWidth = active || waiting ? 2 : 1;
      ctx.stroke();

      // 圆形头像
      const avR = Math.min(cw * 0.36, ch * 0.32);
      const avX = x + cw / 2, avY = y + avR + 7;
      ctx.beginPath(); ctx.arc(avX, avY, avR, 0, Math.PI * 2);
      const av = ctx.createLinearGradient(avX - avR, avY - avR, avX + avR, avY + avR);
      av.addColorStop(0, rel === 0 ? '#3fa58a' : '#365a72');
      av.addColorStop(1, rel === 0 ? '#1c6b58' : '#1d3345');
      ctx.fillStyle = av; ctx.fill();
      ctx.strokeStyle = 'rgba(240,210,140,0.6)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#f4ecd2';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(avR * 0.9)}px "KaiTi","STKaiti",serif`;
      ctx.fillText(p.name.slice(0, 1) || '牌', avX, avY);

      // 名字
      ctx.fillStyle = '#f3e5bf';
      ctx.font = `600 ${Math.round(clamp(cw * 0.16, 10, 14))}px "Microsoft YaHei",sans-serif`;
      ctx.fillText(p.name.slice(0, 5), x + cw / 2, y + avR * 2 + 12);

      // 分数条
      const scoreY = y + ch + H * 0.008;
      T.roundRect(ctx, x, scoreY, cw, H * 0.052, 5);
      ctx.fillStyle = 'rgba(6,18,18,0.9)'; ctx.fill();
      ctx.fillStyle = '#f0b955';
      ctx.font = `700 ${Math.round(clamp(cw * 0.18, 11, 16))}px "Microsoft YaHei",sans-serif`;
      ctx.fillText(`分 ${p.score >= 0 ? '+' : ''}${p.score}`, x + cw / 2, scoreY + H * 0.026);

      // 硬花标签
      const fc = (p.flowers || []).length;
      const tagY = rel === 0 || rel === 1 ? y - H * 0.06 : y + ch + H * 0.068;
      T.roundRect(ctx, x, tagY, cw, H * 0.052, 5);
      ctx.fillStyle = 'rgba(8,22,22,0.9)'; ctx.fill();
      ctx.fillStyle = fc ? '#f0b955' : '#9cb4a8';
      ctx.font = `600 ${Math.round(clamp(cw * 0.16, 10, 14))}px "Microsoft YaHei",sans-serif`;
      ctx.fillText(`硬花×${fc}`, x + cw / 2, tagY + H * 0.026);

      // 庄家标记
      if (s.dealer === p.seat) {
        ctx.fillStyle = '#e2b968';
        ctx.font = `700 ${Math.round(clamp(cw * 0.2, 11, 16))}px "KaiTi","STKaiti",serif`;
        ctx.fillText('庄', x + cw - 10, y + 12);
      }
      ctx.restore();
    }
  }

  root.MahjongTable = MahjongTable;
})(window);

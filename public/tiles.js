/* 拟真麻将牌 Canvas 渲染器 v3（高对比粗笔画牌面 + 象牙骨牌质感，小尺寸下也能一眼辨认） */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const cache = new Map();
  const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR = ['東', '南', '西', '北', '中', '發', '白'];
  const FLOWERS = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

  // 手机端 KaiTi 多半不存在，回退到细衬线会发虚；统一改用粗黑体，保证笔画厚实
  const FONT_HEI = '"PingFang SC","HarmonyOS Sans SC","Source Han Sans SC","Noto Sans CJK SC","Noto Sans SC","Microsoft YaHei","Heiti SC",sans-serif';

  const PAL = {
    blue: { light: '#3f86e0', base: '#1256ad', dark: '#0a2f66' },
    green: { light: '#2fae6e', base: '#0c7a40', dark: '#064424' },
    red: { light: '#ec5a4b', base: '#c81b1b', dark: '#750c0c' },
    gold: { light: '#f2cf7a', base: '#c08c22', dark: '#6e4c0c' },
  };

  const COLORS = {
    red: '#c8171d',
    green: '#0a7a3e',
    blue: '#0e4ea3',
    indigo: '#0f2a66',
    gold: '#9a6a12',
    white: '#fffdf4',
  };

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // 粗笔画刻字：圆角描边加厚笔画，再填主色，小牌面也不糊
  function glyph(ctx, text, cx, cy, size, color, weight) {
    if (size < 5) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.font = `${weight || 900} ${Math.round(size)}px ${FONT_HEI}`;
    ctx.lineWidth = Math.max(0.8, size * 0.07);
    ctx.strokeStyle = color;
    ctx.strokeText(text, cx, cy);
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  /* ---------------- 筒子 ---------------- */
  const DOT_LAYOUTS = {
    1: [[0.5, 0.5, 0.40]],
    2: [[0.5, 0.26, 0.205], [0.5, 0.74, 0.205]],
    3: [[0.25, 0.22, 0.185], [0.5, 0.5, 0.185], [0.75, 0.78, 0.185]],
    4: [[0.28, 0.27, 0.19], [0.72, 0.27, 0.19], [0.28, 0.73, 0.19], [0.72, 0.73, 0.19]],
    5: [[0.26, 0.23, 0.17], [0.74, 0.23, 0.17], [0.5, 0.5, 0.17], [0.26, 0.77, 0.17], [0.74, 0.77, 0.17]],
    6: [[0.28, 0.19, 0.175], [0.72, 0.19, 0.175], [0.28, 0.5, 0.175], [0.72, 0.5, 0.175], [0.28, 0.81, 0.175], [0.72, 0.81, 0.175]],
    7: [[0.27, 0.15, 0.15], [0.5, 0.27, 0.15], [0.73, 0.39, 0.15], [0.27, 0.62, 0.15], [0.73, 0.62, 0.15], [0.27, 0.85, 0.15], [0.73, 0.85, 0.15]],
    8: [[0.28, 0.145, 0.145], [0.72, 0.145, 0.145], [0.28, 0.38, 0.145], [0.72, 0.38, 0.145], [0.28, 0.62, 0.145], [0.72, 0.62, 0.145], [0.28, 0.855, 0.145], [0.72, 0.855, 0.145]],
    9: [[0.21, 0.195, 0.128], [0.5, 0.195, 0.128], [0.79, 0.195, 0.128], [0.21, 0.5, 0.128], [0.5, 0.5, 0.128], [0.79, 0.5, 0.128], [0.21, 0.805, 0.128], [0.5, 0.805, 0.128], [0.79, 0.805, 0.128]],
  };

  function paletteFor(dx) {
    if (dx < 0.4) return PAL.blue;
    if (dx > 0.6) return PAL.green;
    return PAL.red;
  }

  // 高对比「铜钱」纹：粗色环 + 白环 + 色心，缩到 10px 也一眼是筒
  function drawDot(ctx, cx, cy, r, pal) {
    if (r <= 0.5) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = pal.base; ctx.fill();
    ctx.lineWidth = Math.max(0.7, r * 0.12);
    ctx.strokeStyle = pal.dark; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.65, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.white; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = pal.base; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.white; ctx.fill();
    ctx.restore();
  }

  // 一筒：大花环
  function drawOneDot(ctx, cx, cy, R0) {
    ctx.save();
    const rings = [
      [1.0, PAL.green], [0.84, null], [0.72, PAL.blue], [0.57, null], [0.46, PAL.red], [0.30, null], [0.21, PAL.gold],
    ];
    for (const [k, pal] of rings) {
      const r = R0 * k;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      if (!pal) {
        ctx.fillStyle = COLORS.white;
      } else {
        ctx.fillStyle = pal.base;
      }
      ctx.fill();
    }
    // 放射花瓣
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * R0 * 0.645, cy + Math.sin(a) * R0 * 0.645, R0 * 0.105, R0 * 0.048, a, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 ? PAL.red.base : PAL.gold.base;
      ctx.fill();
    }
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.1, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.white; ctx.fill();
    ctx.restore();
  }

  /* ---------------- 条子 ---------------- */
  const BAMBOO_LAYOUTS = {
    2: [[0.5, 0.27], [0.5, 0.73]],
    3: [[0.5, 0.22], [0.30, 0.69], [0.70, 0.69]],
    4: [[0.30, 0.27], [0.70, 0.27], [0.30, 0.73], [0.70, 0.73]],
    5: [[0.28, 0.23], [0.72, 0.23], [0.5, 0.5], [0.28, 0.77], [0.72, 0.77]],
    6: [[0.30, 0.20], [0.70, 0.20], [0.30, 0.5], [0.70, 0.5], [0.30, 0.80], [0.70, 0.80]],
    7: [[0.5, 0.145], [0.29, 0.40], [0.71, 0.40], [0.29, 0.615], [0.71, 0.615], [0.29, 0.83], [0.71, 0.83]],
    8: [[0.30, 0.145], [0.70, 0.145], [0.30, 0.38], [0.70, 0.38], [0.30, 0.62], [0.70, 0.62], [0.30, 0.855], [0.70, 0.855]],
    9: [[0.21, 0.195], [0.5, 0.195], [0.79, 0.195], [0.21, 0.5], [0.5, 0.5], [0.79, 0.5], [0.21, 0.805], [0.5, 0.805], [0.79, 0.805]],
  };
  const BAMBOO_SIZES = {
    2: [0.23, 0.37], 3: [0.22, 0.33], 4: [0.23, 0.34], 5: [0.205, 0.30],
    6: [0.225, 0.265], 7: [0.20, 0.20], 8: [0.225, 0.215], 9: [0.17, 0.245],
  };

  // 竹节：粗描边 + 中断节，小尺寸不碎
  function drawBamboo(ctx, cx, cy, rw, rh, pal) {
    if (rw < 1.5 || rh < 3) return;
    ctx.save();
    const x = cx - rw / 2, y = cy - rh / 2;
    const g = ctx.createLinearGradient(x, 0, x + rw, 0);
    g.addColorStop(0, pal.dark);
    g.addColorStop(0.32, pal.light);
    g.addColorStop(0.68, pal.base);
    g.addColorStop(1, pal.dark);
    roundRect(ctx, x, y, rw, rh, rw * 0.42);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = Math.max(0.9, rw * 0.12);
    ctx.strokeStyle = 'rgba(5,30,18,0.88)';
    ctx.stroke();
    // 中间竹节
    const bandH = Math.max(1.4, rh * 0.1);
    ctx.fillStyle = 'rgba(255,252,236,0.95)';
    ctx.fillRect(x + rw * 0.05, cy - bandH / 2, rw * 0.9, bandH);
    ctx.fillStyle = 'rgba(6,34,22,0.72)';
    const lineH = Math.max(0.7, rh * 0.03);
    ctx.fillRect(x + rw * 0.05, cy - bandH / 2 - lineH, rw * 0.9, lineH);
    ctx.fillRect(x + rw * 0.05, cy + bandH / 2, rw * 0.9, lineH);
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    roundRect(ctx, x + rw * 0.2, y + rh * 0.1, rw * 0.16, rh * 0.8, rw * 0.08);
    ctx.fill();
    ctx.restore();
  }

  function bambooPalette(n, i) {
    if (n === 5 && i === 2) return PAL.red;
    if (n === 9 && (i === 1 || i === 4 || i === 7)) return PAL.red;
    if (n === 7 && i === 0) return PAL.red;
    return PAL.green;
  }

  // 一索：红冠翠鸟（加粗轮廓）
  function drawBird(ctx, fx, fy, fw, fh) {
    const cx = fx + fw * 0.54, cy = fy + fh * 0.56;
    ctx.save();
    // 尾羽
    const tails = [
      { ang: -0.66, len: 0.42, pal: PAL.green },
      { ang: -0.30, len: 0.48, pal: PAL.blue },
      { ang: 0.04, len: 0.42, pal: PAL.green },
    ];
    for (const t of tails) {
      const ox = cx + fw * 0.04, oy = cy + fh * 0.04;
      const ex = ox + Math.cos(t.ang) * fh * t.len;
      const ey = oy - Math.sin(t.ang) * fh * t.len - fh * 0.06;
      ctx.strokeStyle = t.pal.base;
      ctx.lineWidth = Math.max(2.4, fw * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.quadraticCurveTo((ox + ex) / 2 + fw * 0.04, (oy + ey) / 2 - fh * 0.06, ex, ey);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(ex, ey, Math.max(1.8, fw * 0.075), 0, Math.PI * 2);
      ctx.fillStyle = PAL.gold.base; ctx.fill();
    }
    // 身体
    let g = ctx.createRadialGradient(cx - fw * 0.08, cy - fh * 0.05, 1, cx, cy, fw * 0.4);
    g.addColorStop(0, '#5fd39a'); g.addColorStop(1, '#0f6b44');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx - fw * 0.02, cy + fh * 0.08, fw * 0.29, fh * 0.235, -0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, fw * 0.04);
    ctx.strokeStyle = 'rgba(6,46,30,0.85)';
    ctx.stroke();
    // 翅膀
    ctx.fillStyle = '#1b8a92';
    ctx.beginPath();
    ctx.ellipse(cx + fw * 0.04, cy + fh * 0.09, fw * 0.19, fh * 0.13, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,210,130,0.9)';
    ctx.lineWidth = Math.max(0.9, fw * 0.03);
    ctx.beginPath();
    ctx.ellipse(cx + fw * 0.04, cy + fh * 0.09, fw * 0.15, fh * 0.1, -0.5, 0, Math.PI * 2);
    ctx.stroke();
    // 头
    const hx = cx - fw * 0.18, hy = cy - fh * 0.26;
    g = ctx.createRadialGradient(hx - fw * 0.04, hy - fh * 0.04, 1, hx, hy, fw * 0.18);
    g.addColorStop(0, '#f47a6c'); g.addColorStop(1, '#b01d18');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(hx, hy, fw * 0.165, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1, fw * 0.035);
    ctx.strokeStyle = 'rgba(70,10,8,0.8)'; ctx.stroke();
    // 冠羽
    ctx.strokeStyle = '#cf2b24';
    ctx.lineWidth = Math.max(1.5, fw * 0.055);
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(hx + i * fw * 0.05, hy - fh * 0.14);
      ctx.quadraticCurveTo(hx + i * fw * 0.07, hy - fh * 0.25, hx + i * fw * 0.16, hy - fh * 0.23);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(hx + fw * 0.125, hy - fh * 0.235, Math.max(1.4, fw * 0.055), 0, Math.PI * 2);
    ctx.fillStyle = PAL.gold.base; ctx.fill();
    // 喙
    ctx.fillStyle = '#e6a52b';
    ctx.beginPath();
    ctx.moveTo(hx - fw * 0.13, hy - fh * 0.03);
    ctx.lineTo(hx - fw * 0.35, hy + fh * 0.02);
    ctx.lineTo(hx - fw * 0.13, hy + fh * 0.08);
    ctx.closePath(); ctx.fill();
    ctx.lineWidth = Math.max(0.8, fw * 0.025);
    ctx.strokeStyle = 'rgba(90,55,5,0.75)'; ctx.stroke();
    // 眼
    ctx.beginPath(); ctx.arc(hx - fw * 0.03, hy - fh * 0.02, fw * 0.045, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.beginPath(); ctx.arc(hx - fw * 0.04, hy - fh * 0.02, fw * 0.022, 0, Math.PI * 2);
    ctx.fillStyle = '#111'; ctx.fill();
    ctx.restore();
  }

  /* ---------------- 花牌 ---------------- */
  const FLOWER_STYLE = [
    { color: '#c8171d', motif: 'flower' },
    { color: '#0c7a40', motif: 'leaf' },
    { color: '#b86e0e', motif: 'maple' },
    { color: '#1256ad', motif: 'snow' },
    { color: '#c22a6a', motif: 'plum' },
    { color: '#0e7c6b', motif: 'orchid' },
    { color: '#15803d', motif: 'bamboo' },
    { color: '#a86a10', motif: 'chrys' },
  ];

  function drawBlossom(ctx, cx, cy, r, color, petals) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.82;
    const n = petals || 5;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 2 / n;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.48, r * 0.3, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.26, 0, Math.PI * 2);
    ctx.fillStyle = '#f3c552';
    ctx.fill();
    ctx.restore();
  }

  function drawFlowerTile(ctx, idx, fx, fy, fw, fh) {
    const st = FLOWER_STYLE[idx] || FLOWER_STYLE[0];
    ctx.save();
    // 花框
    ctx.strokeStyle = st.color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, fw * 0.04);
    roundRect(ctx, fx + fw * 0.02, fy + fh * 0.02, fw * 0.96, fh * 0.96, fw * 0.12);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // 角花
    drawBlossom(ctx, fx + fw * 0.2, fy + fh * 0.13, fw * 0.15, st.color, 5);
    drawBlossom(ctx, fx + fw * 0.8, fy + fh * 0.87, fw * 0.13, st.color, 5);
    // 主字 + 花
    glyph(ctx, FLOWERS[idx], fx + fw * 0.5, fy + fh * 0.43, fw * 0.68, st.color, 900);
    glyph(ctx, '花', fx + fw * 0.5, fy + fh * 0.81, fw * 0.22, st.color, 800);
    ctx.restore();
  }

  function paintFace(ctx, tile, x, y, w, h) {
    const pad = w * 0.045;
    const fx = x + pad, fy = y + pad, fw = w - pad * 2, fh = h - pad * 2;

    if (tile < 9) {
      // 万：上方粗体数字 + 下方大红「萬」
      glyph(ctx, CN_NUM[tile], x + w / 2, y + h * 0.295, fw * 0.56, COLORS.indigo, 900);
      glyph(ctx, '萬', x + w / 2, y + h * 0.70, fw * 0.66, COLORS.red, 900);
    } else if (tile < 18) {
      const n = tile - 8;
      if (n === 1) {
        drawOneDot(ctx, x + w / 2, y + h / 2, Math.min(fw, fh) * 0.45);
      } else {
        const dots = DOT_LAYOUTS[n];
        for (const [dx, dy, rr] of dots) {
          drawDot(ctx, fx + dx * fw, fy + dy * fh, rr * fw, paletteFor(dx));
        }
      }
    } else if (tile < 27) {
      const n = tile - 17;
      if (n === 1) {
        drawBird(ctx, fx, fy, fw, fh);
      } else {
        const pts = BAMBOO_LAYOUTS[n];
        const sz = BAMBOO_SIZES[n];
        const rw = sz[0] * fw, rh = sz[1] * fh;
        pts.forEach(([dx, dy], i) => {
          drawBamboo(ctx, fx + dx * fw, fy + dy * fh, rw, rh, bambooPalette(n, i));
        });
      }
    } else if (tile < 34) {
      const idx = tile - 27;
      if (idx <= 3) {
        glyph(ctx, HONOR[idx], x + w / 2, y + h * 0.52, fw * 0.86, COLORS.indigo, 900);
      } else if (idx === 4) {
        glyph(ctx, '中', x + w / 2, y + h * 0.52, fw * 0.86, COLORS.red, 900);
      } else if (idx === 5) {
        glyph(ctx, '發', x + w / 2, y + h * 0.52, fw * 0.86, COLORS.green, 900);
      } else {
        // 白板：粗蓝回纹框
        ctx.save();
        ctx.strokeStyle = COLORS.blue;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2, fw * 0.095);
        roundRect(ctx, fx + fw * 0.07, fy + fh * 0.07, fw * 0.86, fh * 0.86, fw * 0.13);
        ctx.stroke();
        ctx.fillStyle = 'rgba(14,78,163,0.10)';
        ctx.fill();
        ctx.lineWidth = Math.max(1.2, fw * 0.045);
        roundRect(ctx, fx + fw * 0.23, fy + fh * 0.23, fw * 0.54, fh * 0.54, fw * 0.07);
        ctx.stroke();
        ctx.restore();
      }
    } else if (tile < 42) {
      drawFlowerTile(ctx, tile - 34, fx, fy, fw, fh);
    }
  }

  /* ---------------- 牌体精灵 ---------------- */
  function spriteScale() {
    const d = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    // 手机常见 DPR 3，按 0.5 步进向上取整缓存，避免 2x 拉伸发虚
    return Math.max(1, Math.min(3, Math.ceil(d * 2) / 2));
  }

  function getTileSprite(tile, w, h, faceDown) {
    const scale = spriteScale();
    const key = (faceDown ? 'B' : 'F') + tile + '_' + Math.round(w) + '_' + Math.round(h) + '_' + scale;
    const hit = cache.get(key);
    if (hit) return hit;
    if (cache.size > 600) cache.clear();
    const pad = 5;
    const cvs = document.createElement('canvas');
    const lw = w + pad * 3, lh = h + pad * 3;
    cvs.width = Math.ceil(lw * scale);
    cvs.height = Math.ceil(lh * scale);
    const ctx = cvs.getContext('2d');
    ctx.scale(scale, scale);
    const x = pad, y = pad;
    const depth = Math.max(3, h * 0.09);
    const rad = Math.max(3, w * 0.13);

    // 桌面投影
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = pad * 1.5;
    ctx.shadowOffsetY = depth + 1.5;
    roundRect(ctx, x, y + depth, w, h, rad);
    ctx.fillStyle = '#b9ad8d';
    ctx.fill();
    ctx.restore();

    // 牌体厚度（象牙色侧面）
    const side = ctx.createLinearGradient(x, y + depth, x, y + h + depth);
    side.addColorStop(0, '#f3ecd8');
    side.addColorStop(0.55, '#d6cbae');
    side.addColorStop(1, '#a39572');
    roundRect(ctx, x, y + depth * 0.45, w, h, rad);
    ctx.fillStyle = side;
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,58,36,0.55)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 牌面
    roundRect(ctx, x, y, w, h, rad);
    if (faceDown) {
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#2f9a76');
      bg.addColorStop(0.5, '#1d7a5d');
      bg.addColorStop(1, '#0e4a38');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,235,180,0.10)';
      ctx.lineWidth = 1;
      for (let i = -h; i < w + h; i += Math.max(5, w * 0.17)) {
        ctx.beginPath(); ctx.moveTo(x + i, y); ctx.lineTo(x + i + h, y + h); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(240,205,130,0.42)';
      ctx.lineWidth = 1.2;
      roundRect(ctx, x + w * 0.1, y + h * 0.09, w * 0.8, h * 0.82, rad * 0.6);
      ctx.stroke();
      ctx.fillStyle = 'rgba(240,205,130,0.26)';
      ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, w * 0.17, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else {
      // 象牙白牌面（减少反光遮盖花纹）
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#fffefa');
      bg.addColorStop(0.5, '#fbf6e8');
      bg.addColorStop(1, '#efe6cf');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.save();
      ctx.clip();
      // 顶部釉面高光
      const gloss = ctx.createLinearGradient(x, y, x, y + h * 0.24);
      gloss.addColorStop(0, 'rgba(255,255,255,0.55)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x, y, w, h * 0.24);
      // 底部暖影
      const shade = ctx.createLinearGradient(x, y + h * 0.84, x, y + h);
      shade.addColorStop(0, 'rgba(120,95,50,0)');
      shade.addColorStop(1, 'rgba(120,95,50,0.14)');
      ctx.fillStyle = shade;
      ctx.fillRect(x, y + h * 0.84, w, h * 0.16);
      ctx.restore();
      // 牌面外框（深色描边让象牙牌从绿绒布上跳出来）
      roundRect(ctx, x, y, w, h, rad);
      ctx.strokeStyle = 'rgba(92,78,48,0.9)';
      ctx.lineWidth = Math.max(1, w * 0.022);
      ctx.stroke();
      paintFace(ctx, tile, x, y, w, h);
    }
    cache.set(key, cvs);
    return cvs;
  }

  function drawTile(ctx, tile, x, y, w, h, opts) {
    opts = opts || {};
    const sprite = getTileSprite(tile, w, h, !!opts.faceDown);
    const dw = w + 15, dh = h + 15; // 5px pad * 3
    ctx.save();
    if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
    if (opts.rotation) {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate(opts.rotation);
      ctx.translate(-w / 2, -h / 2);
      x = 0; y = 0;
    }
    if (opts.highlight) {
      ctx.shadowColor = '#ffd76a';
      ctx.shadowBlur = 16;
    }
    ctx.drawImage(sprite, x - 5, y - 5, dw, dh);
    ctx.shadowBlur = 0;
    if (opts.selected) {
      roundRect(ctx, x - 1.5, y - 1.5, w + 3, h + 3, Math.max(3, w * 0.14));
      ctx.fillStyle = 'rgba(246,200,95,0.16)';
      ctx.fill();
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else if (opts.highlight) {
      // 新摸的牌：金色细框标记
      roundRect(ctx, x - 1, y - 1, w + 2, h + 2, Math.max(3, w * 0.14));
      ctx.strokeStyle = 'rgba(255,215,106,0.95)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (opts.dim) {
      roundRect(ctx, x, y, w, h, Math.max(3, w * 0.14));
      ctx.fillStyle = 'rgba(10,35,28,0.35)';
      ctx.fill();
    }
    ctx.restore();
  }

  root.MahjongTiles = { drawTile, roundRect, getTileSprite, tileName: R ? R.tileName : null };
})(typeof window !== 'undefined' ? window : globalThis);

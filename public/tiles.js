/* 拟真麻将牌 Canvas 渲染器（传统骨牌质感 + 高辨识度牌面） */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const cache = new Map();
  const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR = ['東', '南', '西', '北', '中', '發', '白'];
  const FLOWERS = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

  const FONT_SERIF = '"KaiTi","STKaiti","Kaiti SC","Songti SC","Noto Serif CJK SC","Noto Serif SC","SimSun",serif';

  const PAL = {
    blue: { light: '#4d86d2', base: '#1c56a4', dark: '#0d3470' },
    green: { light: '#49ab7d', base: '#1a7a52', dark: '#0c4930' },
    red: { light: '#e26457', base: '#c0312a', dark: '#7c1a16' },
    gold: { light: '#f0cf86', base: '#c08c22', dark: '#7d5a10' },
  };

  const COLORS = {
    red: '#b81f1f',
    green: '#15784a',
    blue: '#1b4f9c',
    indigo: '#182f60',
    gold: '#a9761a',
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

  // 刻字效果：高光 + 暗边 + 主色
  function glyph(ctx, text, cx, cy, size, color, weight) {
    if (size < 4) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${weight || 700} ${Math.round(size)}px ${FONT_SERIF}`;
    ctx.fillStyle = 'rgba(255,252,240,0.82)';
    ctx.fillText(text, cx + size * 0.032, cy + size * 0.045);
    ctx.fillStyle = 'rgba(40,25,8,0.16)';
    ctx.fillText(text, cx - size * 0.028, cy - size * 0.036);
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  /* ---------------- 筒子 ---------------- */
  const DOT_LAYOUTS = {
    1: [[0.5, 0.5, 0.36]],
    2: [[0.5, 0.26, 0.185], [0.5, 0.74, 0.185]],
    3: [[0.27, 0.21, 0.165], [0.5, 0.5, 0.165], [0.73, 0.79, 0.165]],
    4: [[0.30, 0.27, 0.175], [0.70, 0.27, 0.175], [0.30, 0.73, 0.175], [0.70, 0.73, 0.175]],
    5: [[0.27, 0.23, 0.155], [0.73, 0.23, 0.155], [0.5, 0.5, 0.155], [0.27, 0.77, 0.155], [0.73, 0.77, 0.155]],
    6: [[0.30, 0.20, 0.158], [0.70, 0.20, 0.158], [0.30, 0.5, 0.158], [0.70, 0.5, 0.158], [0.30, 0.80, 0.158], [0.70, 0.80, 0.158]],
    7: [[0.28, 0.15, 0.132], [0.5, 0.27, 0.132], [0.72, 0.39, 0.132], [0.28, 0.62, 0.132], [0.72, 0.62, 0.132], [0.28, 0.85, 0.132], [0.72, 0.85, 0.132]],
    8: [[0.30, 0.145, 0.132], [0.70, 0.145, 0.132], [0.30, 0.38, 0.132], [0.70, 0.38, 0.132], [0.30, 0.62, 0.132], [0.70, 0.62, 0.132], [0.30, 0.855, 0.132], [0.70, 0.855, 0.132]],
    9: [[0.24, 0.20, 0.122], [0.5, 0.20, 0.122], [0.76, 0.20, 0.122], [0.24, 0.5, 0.122], [0.5, 0.5, 0.122], [0.76, 0.5, 0.122], [0.24, 0.80, 0.122], [0.5, 0.80, 0.122], [0.76, 0.80, 0.122]],
  };

  function paletteFor(dx) {
    if (dx < 0.4) return PAL.blue;
    if (dx > 0.6) return PAL.green;
    return PAL.red;
  }

  function drawDot(ctx, cx, cy, r, pal) {
    if (r <= 0.4) return;
    ctx.save();
    // 外圈色环
    let g = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.34, r * 0.08, cx, cy, r);
    g.addColorStop(0, pal.light);
    g.addColorStop(0.55, pal.base);
    g.addColorStop(1, pal.dark);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    // 白环
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.76, 0, Math.PI * 2);
    ctx.fillStyle = '#fbf6e6'; ctx.fill();
    // 内圈色环
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.58, 0, Math.PI * 2);
    ctx.fillStyle = pal.base; ctx.fill();
    // 花心
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = '#fbf6e6'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = pal.light; ctx.fill();
    ctx.restore();
  }

  // 一筒：大同心花环
  function drawOneDot(ctx, cx, cy, R0) {
    ctx.save();
    const rings = [
      [1.0, PAL.green], [0.82, null], [0.72, PAL.blue], [0.56, null], [0.47, PAL.red], [0.30, null], [0.22, PAL.gold],
    ];
    for (const [k, pal] of rings) {
      const r = R0 * k;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      if (!pal) {
        ctx.fillStyle = '#fbf6e6';
      } else {
        const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.34, r * 0.08, cx, cy, r);
        g.addColorStop(0, pal.light); g.addColorStop(0.6, pal.base); g.addColorStop(1, pal.dark);
        ctx.fillStyle = g;
      }
      ctx.fill();
    }
    // 放射花瓣
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * R0 * 0.645, cy + Math.sin(a) * R0 * 0.645, R0 * 0.11, R0 * 0.05, a, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 ? PAL.red.base : PAL.gold.base;
      ctx.fill();
    }
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.085, 0, Math.PI * 2);
    ctx.fillStyle = '#fbf6e6'; ctx.fill();
    ctx.restore();
  }

  /* ---------------- 条子 ---------------- */
  const BAMBOO_LAYOUTS = {
    2: [[0.5, 0.27], [0.5, 0.73]],
    3: [[0.5, 0.23], [0.32, 0.69], [0.68, 0.69]],
    4: [[0.32, 0.27], [0.68, 0.27], [0.32, 0.73], [0.68, 0.73]],
    5: [[0.30, 0.24], [0.70, 0.24], [0.5, 0.5], [0.30, 0.76], [0.70, 0.76]],
    6: [[0.32, 0.21], [0.68, 0.21], [0.32, 0.5], [0.68, 0.5], [0.32, 0.79], [0.68, 0.79]],
    7: [[0.5, 0.14], [0.30, 0.41], [0.70, 0.41], [0.30, 0.62], [0.70, 0.62], [0.30, 0.83], [0.70, 0.83]],
    8: [[0.32, 0.14], [0.68, 0.14], [0.32, 0.38], [0.68, 0.38], [0.32, 0.62], [0.68, 0.62], [0.32, 0.86], [0.68, 0.86]],
    9: [[0.24, 0.20], [0.5, 0.20], [0.76, 0.20], [0.24, 0.5], [0.5, 0.5], [0.76, 0.5], [0.24, 0.80], [0.5, 0.80], [0.76, 0.80]],
  };
  const BAMBOO_SIZES = {
    2: [0.20, 0.36], 3: [0.20, 0.32], 4: [0.20, 0.32], 5: [0.18, 0.29],
    6: [0.195, 0.245], 7: [0.18, 0.185], 8: [0.195, 0.21], 9: [0.155, 0.225],
  };

  function drawBamboo(ctx, cx, cy, rw, rh, pal) {
    if (rw < 1 || rh < 2) return;
    ctx.save();
    const x = cx - rw / 2, y = cy - rh / 2;
    const g = ctx.createLinearGradient(x, 0, x + rw, 0);
    g.addColorStop(0, pal.dark);
    g.addColorStop(0.28, pal.light);
    g.addColorStop(0.55, pal.base);
    g.addColorStop(1, pal.dark);
    roundRect(ctx, x, y, rw, rh, rw * 0.46);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(10,40,26,0.55)';
    ctx.lineWidth = Math.max(0.5, rw * 0.08);
    ctx.stroke();
    // 竹节
    const nodeH = Math.max(0.8, rh * 0.055);
    for (const k of [-0.22, 0.22]) {
      const ny = cy + k * rh;
      ctx.fillStyle = 'rgba(250,246,228,0.92)';
      ctx.fillRect(x + rw * 0.1, ny - rh * 0.045, rw * 0.8, rh * 0.09);
      ctx.fillStyle = 'rgba(10,45,28,0.55)';
      ctx.fillRect(x + rw * 0.1, ny - rh * 0.045 - nodeH * 0.5, rw * 0.8, Math.max(0.6, nodeH * 0.55));
      ctx.fillRect(x + rw * 0.1, ny + rh * 0.045 - nodeH * 0.2, rw * 0.8, Math.max(0.6, nodeH * 0.55));
    }
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    roundRect(ctx, x + rw * 0.2, y + rh * 0.08, rw * 0.18, rh * 0.84, rw * 0.09);
    ctx.fill();
    ctx.restore();
  }

  function bambooPalette(n, i) {
    if (n === 5 && i === 2) return PAL.red;
    if (n === 9 && (i === 1 || i === 4 || i === 7)) return PAL.red;
    if (n === 7 && i === 0) return PAL.red;
    return PAL.green;
  }

  function drawBird(ctx, fx, fy, fw, fh) {
    const cx = fx + fw * 0.5, cy = fy + fh * 0.52;
    ctx.save();
    // 尾羽（向右上方展开）
    const tails = [
      { ang: -0.62, len: 0.40, pal: PAL.green },
      { ang: -0.28, len: 0.46, pal: PAL.blue },
      { ang: 0.04, len: 0.40, pal: PAL.green },
    ];
    for (const t of tails) {
      const ox = cx + fw * 0.04, oy = cy + fh * 0.06;
      const ex = ox + Math.cos(t.ang) * fh * t.len;
      const ey = oy - Math.sin(t.ang) * fh * t.len - fh * 0.06;
      ctx.strokeStyle = t.pal.base;
      ctx.lineWidth = Math.max(1.6, fw * 0.085);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.quadraticCurveTo((ox + ex) / 2 + fw * 0.04, (oy + ey) / 2 - fh * 0.06, ex, ey);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(ex, ey, Math.max(1.2, fw * 0.06), 0, Math.PI * 2);
      ctx.fillStyle = PAL.gold.base; ctx.fill();
    }
    // 身体
    let g = ctx.createRadialGradient(cx - fw * 0.08, cy - fh * 0.05, 1, cx, cy, fw * 0.36);
    g.addColorStop(0, '#54bd8c'); g.addColorStop(1, '#12603f');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx - fw * 0.02, cy + fh * 0.07, fw * 0.25, fh * 0.21, -0.28, 0, Math.PI * 2);
    ctx.fill();
    // 翅膀
    ctx.fillStyle = '#1b7f86';
    ctx.beginPath();
    ctx.ellipse(cx + fw * 0.04, cy + fh * 0.08, fw * 0.17, fh * 0.12, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,210,130,0.85)';
    ctx.lineWidth = Math.max(0.7, fw * 0.025);
    ctx.beginPath();
    ctx.ellipse(cx + fw * 0.04, cy + fh * 0.08, fw * 0.14, fh * 0.095, -0.5, 0, Math.PI * 2);
    ctx.stroke();
    // 头
    const hx = cx - fw * 0.15, hy = cy - fh * 0.24;
    g = ctx.createRadialGradient(hx - fw * 0.04, hy - fh * 0.04, 1, hx, hy, fw * 0.16);
    g.addColorStop(0, '#f0675a'); g.addColorStop(1, '#b3221c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(hx, hy, fw * 0.135, 0, Math.PI * 2); ctx.fill();
    // 冠羽
    ctx.strokeStyle = '#c9302a';
    ctx.lineWidth = Math.max(1.1, fw * 0.045);
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(hx + i * fw * 0.04, hy - fh * 0.12);
      ctx.quadraticCurveTo(hx + i * fw * 0.06, hy - fh * 0.22, hx + i * fw * 0.13, hy - fh * 0.20);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(hx + fw * 0.10, hy - fh * 0.205, Math.max(1, fw * 0.04), 0, Math.PI * 2);
    ctx.fillStyle = PAL.gold.base; ctx.fill();
    // 喙
    ctx.fillStyle = '#e6a52b';
    ctx.beginPath();
    ctx.moveTo(hx - fw * 0.11, hy - fh * 0.02);
    ctx.lineTo(hx - fw * 0.28, hy + fh * 0.02);
    ctx.lineTo(hx - fw * 0.11, hy + fh * 0.06);
    ctx.closePath(); ctx.fill();
    // 眼
    ctx.beginPath(); ctx.arc(hx - fw * 0.02, hy - fh * 0.02, fw * 0.032, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.beginPath(); ctx.arc(hx - fw * 0.028, hy - fh * 0.02, fw * 0.016, 0, Math.PI * 2);
    ctx.fillStyle = '#111'; ctx.fill();
    ctx.restore();
  }

  /* ---------------- 字牌与花牌 ---------------- */
  const FLOWER_STYLE = [
    { color: '#c9322b', motif: 'flower' },
    { color: '#1d8656', motif: 'leaf' },
    { color: '#c8861c', motif: 'maple' },
    { color: '#2262a8', motif: 'snow' },
    { color: '#c2457a', motif: 'plum' },
    { color: '#1b7c6b', motif: 'orchid' },
    { color: '#2b8a45', motif: 'bamboo' },
    { color: '#b8861e', motif: 'chrys' },
  ];

  // 小花装饰（占位小，仅作点缀）
  function drawBlossom(ctx, cx, cy, r, color, petals) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.55;
    const n = petals || 5;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 2 / n;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.46, r * 0.28, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = '#e8b84a';
    ctx.fill();
    ctx.restore();
  }

  function drawFlowerTile(ctx, idx, fx, fy, fw, fh) {
    const st = FLOWER_STYLE[idx] || FLOWER_STYLE[0];
    ctx.save();
    // 内框
    ctx.strokeStyle = st.color;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = Math.max(0.8, fw * 0.03);
    roundRect(ctx, fx + fw * 0.02, fy + fh * 0.02, fw * 0.96, fh * 0.96, fw * 0.1);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // 角花
    drawBlossom(ctx, fx + fw * 0.2, fy + fh * 0.14, fw * 0.14, st.color, 5);
    drawBlossom(ctx, fx + fw * 0.8, fy + fh * 0.86, fw * 0.12, st.color, 5);
    // 主字
    glyph(ctx, FLOWERS[idx], fx + fw * 0.5, fy + fh * 0.45, fw * 0.56, st.color, 700);
    glyph(ctx, '花', fx + fw * 0.5, fy + fh * 0.815, fw * 0.19, st.color, 600);
    ctx.restore();
  }

  function paintFace(ctx, tile, x, y, w, h) {
    const pad = w * 0.055;
    const fx = x + pad, fy = y + pad, fw = w - pad * 2, fh = h - pad * 2;

    if (tile < 9) {
      // 万：数字深蓝 + 红「萬」字
      glyph(ctx, CN_NUM[tile], x + w / 2, y + h * 0.315, fw * 0.44, COLORS.indigo, 700);
      glyph(ctx, '萬', x + w / 2, y + h * 0.705, fw * 0.55, COLORS.red, 700);
    } else if (tile < 18) {
      const n = tile - 8;
      if (n === 1) {
        drawOneDot(ctx, x + w / 2, y + h / 2, Math.min(fw, fh) * 0.43);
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
        glyph(ctx, HONOR[idx], x + w / 2, y + h * 0.52, fw * 0.70, COLORS.indigo, 700);
      } else if (idx === 4) {
        glyph(ctx, '中', x + w / 2, y + h * 0.52, fw * 0.72, COLORS.red, 700);
      } else if (idx === 5) {
        glyph(ctx, '發', x + w / 2, y + h * 0.52, fw * 0.72, COLORS.green, 700);
      } else {
        // 白板：蓝色回纹框
        ctx.save();
        ctx.strokeStyle = COLORS.blue;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1.6, fw * 0.075);
        roundRect(ctx, fx + fw * 0.09, fy + fh * 0.09, fw * 0.82, fh * 0.82, fw * 0.12);
        ctx.stroke();
        ctx.lineWidth = Math.max(0.9, fw * 0.032);
        roundRect(ctx, fx + fw * 0.20, fy + fh * 0.20, fw * 0.60, fh * 0.60, fw * 0.06);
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
    return Math.max(1, Math.min(2, Math.round(d * 2) / 2));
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
    const depth = Math.max(2.5, h * 0.085);
    const rad = Math.max(3, w * 0.14);

    // 桌面投影
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = pad * 1.6;
    ctx.shadowOffsetY = depth + 1.5;
    roundRect(ctx, x, y + depth, w, h, rad);
    ctx.fillStyle = '#b9ad8d';
    ctx.fill();
    ctx.restore();

    // 牌体厚度（象牙色侧面）
    const side = ctx.createLinearGradient(x, y + depth, x, y + h + depth);
    side.addColorStop(0, '#f1e9d3');
    side.addColorStop(0.55, '#d6cbae');
    side.addColorStop(1, '#a99c7c');
    roundRect(ctx, x, y + depth * 0.45, w, h, rad);
    ctx.fillStyle = side;
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,78,52,0.45)';
    ctx.lineWidth = 0.7;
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
      // 象牙白牌面
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#fffef8');
      bg.addColorStop(0.5, '#f9f3e2');
      bg.addColorStop(1, '#ebe1c8');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.save();
      ctx.clip();
      // 顶部釉面高光
      const gloss = ctx.createLinearGradient(x, y, x, y + h * 0.34);
      gloss.addColorStop(0, 'rgba(255,255,255,0.85)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x, y, w, h * 0.34);
      // 底部暖影
      const shade = ctx.createLinearGradient(x, y + h * 0.82, x, y + h);
      shade.addColorStop(0, 'rgba(120,95,50,0)');
      shade.addColorStop(1, 'rgba(120,95,50,0.14)');
      ctx.fillStyle = shade;
      ctx.fillRect(x, y + h * 0.82, w, h * 0.18);
      ctx.restore();
      // 牌面边框
      roundRect(ctx, x, y, w, h, rad);
      ctx.strokeStyle = 'rgba(150,132,96,0.75)';
      ctx.lineWidth = Math.max(0.8, w * 0.016);
      ctx.stroke();
      roundRect(ctx, x + w * 0.035, y + w * 0.035, w * 0.93, h - w * 0.07, rad * 0.7);
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = Math.max(0.6, w * 0.012);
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
      ctx.shadowColor = '#f6c85f';
      ctx.shadowBlur = 14;
    }
    ctx.drawImage(sprite, x - 5, y - 5, dw, dh);
    ctx.shadowBlur = 0;
    if (opts.selected) {
      roundRect(ctx, x - 1, y - 1, w + 2, h + 2, Math.max(3, w * 0.14));
      ctx.fillStyle = 'rgba(246,200,95,0.18)';
      ctx.fill();
      ctx.strokeStyle = '#f6c85f';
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

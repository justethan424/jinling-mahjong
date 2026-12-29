/* 玉牌麻将 Canvas 渲染器 v5
 * 羊脂青白玉牌面 + 翡翠青玉牌背，传统衬线刻字；
 * 筒/条按每个点数单独配色（6筒蓝红绿三层、8筒绿蓝红绿四层），一眼可辨。
 */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const cache = new Map();
  const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR = ['東', '南', '西', '北'];
  const FLOWERS = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

  // 玉牌刻字：衬线宋/楷体优先，回退系统黑体，笔画清楚不发虚
  const FONT = '"Noto Serif CJK SC","Source Han Serif SC","Songti SC","STSong","SimSun","KaiTi","STKaiti","PingFang SC","Microsoft YaHei",serif';

  // 真实麻将传统配色（在青白玉底上对比鲜明）
  const C = {
    ink: '#163a86',      // 万子数字 / 风牌：靛蓝
    red: '#c81c22',      // 萬 / 中 / 红筒红条
    green: '#0b7b47',    // 發 / 绿条绿筒
    blue: '#1154a8',     // 蓝筒 / 白板框
    teal: '#0a7f72',
    amber: '#c08916',    // 一筒金心 / 鸟喙
    purple: '#8a2d78',
  };

  /* 筒子：每个点数独立的点位与配色，避免 6筒/8筒 这类同形牌撞色 */
  const DOT_LAYOUTS = {
    1: [[0.5, 0.5, 0.40]],
    2: [[0.5, 0.26, 0.20], [0.5, 0.74, 0.20]],
    3: [[0.26, 0.22, 0.175], [0.5, 0.5, 0.175], [0.74, 0.78, 0.175]],
    4: [[0.29, 0.27, 0.18], [0.71, 0.27, 0.18], [0.29, 0.73, 0.18], [0.71, 0.73, 0.18]],
    5: [[0.27, 0.23, 0.16], [0.73, 0.23, 0.16], [0.5, 0.5, 0.16], [0.27, 0.77, 0.16], [0.73, 0.77, 0.16]],
    6: [[0.29, 0.20, 0.16], [0.71, 0.20, 0.16], [0.29, 0.5, 0.16], [0.71, 0.5, 0.16], [0.29, 0.80, 0.16], [0.71, 0.80, 0.16]],
    7: [[0.27, 0.16, 0.145], [0.5, 0.28, 0.145], [0.73, 0.40, 0.145], [0.27, 0.62, 0.145], [0.73, 0.62, 0.145], [0.27, 0.84, 0.145], [0.73, 0.84, 0.145]],
    8: [[0.29, 0.16, 0.14], [0.71, 0.16, 0.14], [0.29, 0.38, 0.14], [0.71, 0.38, 0.14], [0.29, 0.62, 0.14], [0.71, 0.62, 0.14], [0.29, 0.84, 0.14], [0.71, 0.84, 0.14]],
    9: [[0.21, 0.20, 0.125], [0.5, 0.20, 0.125], [0.79, 0.20, 0.125], [0.21, 0.5, 0.125], [0.5, 0.5, 0.125], [0.79, 0.5, 0.125], [0.21, 0.80, 0.125], [0.5, 0.80, 0.125], [0.79, 0.80, 0.125]],
  };
  const DOT_COLORS = {
    2: [C.green, C.blue],
    3: [C.blue, C.red, C.green],
    4: [C.blue, C.green, C.green, C.blue],
    5: [C.blue, C.green, C.red, C.green, C.blue],
    6: [C.blue, C.blue, C.red, C.red, C.green, C.green],        // 上蓝 · 中红 · 下绿
    7: [C.blue, C.red, C.green, C.green, C.blue, C.red, C.green],
    8: [C.green, C.green, C.blue, C.blue, C.red, C.red, C.green, C.green], // 绿·蓝·红·绿 四层
    9: [C.blue, C.red, C.green, C.blue, C.red, C.green, C.blue, C.red, C.green],
  };

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function glyph(ctx, text, cx, cy, size, color, weight) {
    if (size < 4) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${weight || 700} ${size.toFixed(2)}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  /* ---------------- 筒子 ---------------- */
  // 玉牌上的筒：色环 + 玉白内环 + 色心 + 白点，保留传统钱纹层次
  function drawDot(ctx, cx, cy, r, color) {
    if (r <= 0.6) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.65, 0, Math.PI * 2);
    ctx.fillStyle = '#fbfdf8'; ctx.fill();
    if (r >= 2.1) {
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.15, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill();
    }
    ctx.restore();
  }

  function drawOneDot(ctx, cx, cy, R0) {
    ctx.save();
    const layers = [
      [1.0, C.green], [0.82, '#fbfdf8'], [0.70, C.red],
      [0.49, '#fbfdf8'], [0.35, C.blue], [0.20, '#fbfdf8'],
    ];
    for (const [k, col] of layers) {
      ctx.beginPath(); ctx.arc(cx, cy, R0 * k, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    }
    if (R0 >= 10) {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + Math.PI / 8;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * R0 * 0.59, cy + Math.sin(a) * R0 * 0.59, R0 * 0.085, R0 * 0.04, a, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff'; ctx.fill();
      }
    }
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = C.amber; ctx.fill();
    ctx.restore();
  }

  /* ---------------- 条子 ---------------- */
  const BAMBOO_LAYOUTS = {
    2: [[0.5, 0.27], [0.5, 0.73]],
    3: [[0.5, 0.22], [0.29, 0.70], [0.71, 0.70]],
    4: [[0.29, 0.27], [0.71, 0.27], [0.29, 0.73], [0.71, 0.73]],
    5: [[0.27, 0.23], [0.73, 0.23], [0.5, 0.5], [0.27, 0.77], [0.73, 0.77]],
    6: [[0.29, 0.20], [0.71, 0.20], [0.29, 0.5], [0.71, 0.5], [0.29, 0.80], [0.71, 0.80]],
    7: [[0.5, 0.15], [0.28, 0.40], [0.72, 0.40], [0.28, 0.62], [0.72, 0.62], [0.28, 0.84], [0.72, 0.84]],
    8: [[0.29, 0.15], [0.71, 0.15], [0.29, 0.38], [0.71, 0.38], [0.29, 0.62], [0.71, 0.62], [0.29, 0.85], [0.71, 0.85]],
    9: [[0.20, 0.19], [0.5, 0.19], [0.80, 0.19], [0.20, 0.5], [0.5, 0.5], [0.80, 0.5], [0.20, 0.81], [0.5, 0.81], [0.80, 0.81]],
  };
  const BAMBOO_SIZES = {
    2: [0.17, 0.34], 3: [0.165, 0.29], 4: [0.165, 0.30], 5: [0.15, 0.255],
    6: [0.16, 0.235], 7: [0.145, 0.19], 8: [0.155, 0.195], 9: [0.125, 0.22],
  };
  // 条子传统配色：绿竹为主，红/蓝点缀区分点数（5中红、7顶红、9中列红）
  const BAMBOO_COLORS = {
    2: [C.green, C.blue],
    3: [C.red, C.green, C.green],
    4: [C.green, C.blue, C.blue, C.green],
    5: [C.green, C.green, C.red, C.green, C.green],
    6: [C.green, C.green, C.blue, C.blue, C.green, C.green],
    7: [C.red, C.green, C.green, C.green, C.green, C.green, C.green],
    8: [C.green, C.green, C.blue, C.blue, C.green, C.green, C.blue, C.blue],
    9: [C.green, C.green, C.green, C.green, C.red, C.green, C.green, C.green, C.green],
  };

  function drawBamboo(ctx, cx, cy, rw, rh, color) {
    if (rw < 1 || rh < 2) return;
    ctx.save();
    const x = cx - rw / 2, y = cy - rh / 2;
    roundRect(ctx, x, y, rw, rh, rw * 0.42);
    ctx.fillStyle = color;
    ctx.fill();
    // 竹节：中段一道玉白细线
    if (rh >= 6) {
      const lw = Math.max(0.8, rw * 0.16);
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.fillRect(x + rw * 0.12, cy - lw / 2, rw * 0.76, lw);
    }
    ctx.restore();
  }

  // 一索：红冠翠鸟（绿身、蓝翅、金喙、三色尾羽）
  function drawBird(ctx, fx, fy, fw, fh) {
    const cx = fx + fw * 0.50, cy = fy + fh * 0.58;
    ctx.save();
    ctx.lineCap = 'round';
    const tails = [
      { ang: -0.52, len: 0.34, color: C.green },
      { ang: -0.18, len: 0.40, color: C.red },
      { ang: 0.16, len: 0.34, color: C.blue },
    ];
    for (const t of tails) {
      const ox = cx + fw * 0.16, oy = cy - fh * 0.02;
      const ex = ox + Math.cos(t.ang) * fw * t.len;
      const ey = oy - Math.sin(t.ang) * fh * t.len * 0.62;
      ctx.strokeStyle = t.color;
      ctx.lineWidth = Math.max(1.6, fw * 0.075);
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke();
    }
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.ellipse(cx - fw * 0.02, cy + fh * 0.06, fw * 0.25, fh * 0.21, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.teal;
    ctx.beginPath();
    ctx.ellipse(cx + fw * 0.03, cy + fh * 0.07, fw * 0.155, fh * 0.105, -0.55, 0, Math.PI * 2);
    ctx.fill();
    if (fw >= 26) {
      ctx.strokeStyle = 'rgba(255,232,160,0.95)';
      ctx.lineWidth = Math.max(1, fw * 0.022);
      ctx.beginPath();
      ctx.ellipse(cx + fw * 0.03, cy + fh * 0.07, fw * 0.115, fh * 0.075, -0.55, 0, Math.PI * 2);
      ctx.stroke();
    }
    const hx = cx - fw * 0.20, hy = cy - fh * 0.26;
    ctx.fillStyle = C.red;
    ctx.beginPath(); ctx.arc(hx, hy, fw * 0.145, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.red;
    ctx.lineWidth = Math.max(1.2, fw * 0.04);
    ctx.beginPath();
    ctx.moveTo(hx + fw * 0.02, hy - fh * 0.11);
    ctx.quadraticCurveTo(hx + fw * 0.06, hy - fh * 0.20, hx + fw * 0.15, hy - fh * 0.17);
    ctx.stroke();
    ctx.fillStyle = C.amber;
    ctx.beginPath();
    ctx.moveTo(hx - fw * 0.11, hy - fh * 0.015);
    ctx.lineTo(hx - fw * 0.30, hy + fh * 0.015);
    ctx.lineTo(hx - fw * 0.11, hy + fh * 0.065);
    ctx.closePath(); ctx.fill();
    if (fw >= 22) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hx - fw * 0.03, hy - fh * 0.015, fw * 0.045, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#101010';
      ctx.beginPath(); ctx.arc(hx - fw * 0.04, hy - fh * 0.015, fw * 0.022, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  const FLOWER_COLOR = ['#c8202a', '#0b8a4d', '#c0701a', '#1a5cb8', '#c02a72', '#0d8070', '#16853f', '#a86a10'];

  function paintFace(ctx, tile, x, y, w, h) {
    const padX = w * 0.055, padY = h * 0.05;
    const fx = x + padX, fy = y + padY, fw = w - padX * 2, fh = h - padY * 2;
    const mx = x + w / 2;

    if (tile < 9) {
      // 万：靛蓝数字 + 大红「萬」，衬线刻字
      glyph(ctx, CN_NUM[tile], mx, y + h * 0.29, fw * 0.52, C.ink, 700);
      glyph(ctx, '萬', mx, y + h * 0.70, fw * 0.68, C.red, 700);
      return;
    }
    if (tile < 18) {
      const n = tile - 8;
      if (n === 1) {
        drawOneDot(ctx, mx, y + h / 2, Math.min(fw, fh) * 0.44);
      } else {
        const cols = DOT_COLORS[n] || [];
        DOT_LAYOUTS[n].forEach(([dx, dy, rr], i) => {
          drawDot(ctx, fx + dx * fw, fy + dy * fh, rr * fw, cols[i] || C.blue);
        });
      }
      return;
    }
    if (tile < 27) {
      const n = tile - 17;
      if (n === 1) {
        drawBird(ctx, fx, fy, fw, fh);
      } else {
        const sz = BAMBOO_SIZES[n];
        const rw = sz[0] * fw, rh = sz[1] * fh;
        const cols = BAMBOO_COLORS[n] || [];
        BAMBOO_LAYOUTS[n].forEach(([dx, dy], i) => {
          drawBamboo(ctx, fx + dx * fw, fy + dy * fh, rw, rh, cols[i] || C.green);
        });
      }
      return;
    }
    if (tile < 34) {
      const idx = tile - 27;
      if (idx <= 3) {
        glyph(ctx, HONOR[idx], mx, y + h * 0.515, fw * 0.86, C.ink, 700);
      } else if (idx === 4) {
        glyph(ctx, '中', mx, y + h * 0.515, fw * 0.86, C.red, 700);
      } else if (idx === 5) {
        glyph(ctx, '發', mx, y + h * 0.515, fw * 0.84, C.green, 700);
      } else {
        ctx.save();
        ctx.strokeStyle = C.blue;
        ctx.lineJoin = 'round';
        const lw1 = Math.max(1.4, fw * 0.085);
        roundRect(ctx, fx + fw * 0.07, fy + fh * 0.06, fw * 0.86, fh * 0.88, fw * 0.10);
        ctx.lineWidth = lw1; ctx.stroke();
        roundRect(ctx, fx + fw * 0.20, fy + fh * 0.18, fw * 0.60, fh * 0.64, fw * 0.05);
        ctx.lineWidth = Math.max(0.9, fw * 0.038); ctx.stroke();
        ctx.restore();
      }
      return;
    }
    if (tile < 42) {
      const idx = tile - 34;
      const col = FLOWER_COLOR[idx] || C.red;
      glyph(ctx, FLOWERS[idx], mx, y + h * 0.47, fw * 0.82, col, 700);
      const pr = fw * 0.085;
      for (const [px, py] of [[fx + fw * 0.10, fy + fh * 0.10], [fx + fw * 0.90, fy + fh * 0.90]]) {
        ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill();
      }
    }
  }

  /* ---------------- 玉牌体精灵 ---------------- */
  function spriteScale() {
    const d = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    return Math.max(1, Math.min(3.5, d));
  }

  function getTileSprite(tile, w, h, faceDown) {
    const scale = spriteScale();
    const key = (faceDown ? 'B' : 'F') + tile + '_' + Math.round(w * 2) + '_' + Math.round(h * 2) + '_' + scale.toFixed(2);
    const hit = cache.get(key);
    if (hit) return hit;
    if (cache.size > 720) cache.clear();
    const pad = 5;
    const cvs = document.createElement('canvas');
    const lw = w + pad * 3, lh = h + pad * 3;
    cvs.width = Math.ceil(lw * scale);
    cvs.height = Math.ceil(lh * scale);
    const ctx = cvs.getContext('2d');
    ctx.scale(scale, scale);
    const x = pad, y = pad;
    const depth = Math.max(2.5, h * 0.075);
    const rad = Math.max(2.5, w * 0.12);

    // 桌面投影
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = pad * 1.2;
    ctx.shadowOffsetY = depth + 1;
    roundRect(ctx, x, y + depth, w, h, rad);
    ctx.fillStyle = '#8f9a8c';
    ctx.fill();
    ctx.restore();

    // 翡翠青玉厚度层
    const side = ctx.createLinearGradient(x, y + depth, x, y + h + depth);
    side.addColorStop(0, '#5fbf9f');
    side.addColorStop(0.5, '#2b8a6e');
    side.addColorStop(1, '#125443');
    roundRect(ctx, x + depth * 0.16, y + depth * 0.72, w, h, rad);
    ctx.fillStyle = side;
    ctx.fill();
    ctx.strokeStyle = 'rgba(9,55,44,0.72)';
    ctx.lineWidth = 0.8; ctx.stroke();

    // 牌面主体
    roundRect(ctx, x, y, w, h, rad);
    if (faceDown) {
      const bg = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
      bg.addColorStop(0, '#3ea88a');
      bg.addColorStop(0.45, '#1e7d64');
      bg.addColorStop(1, '#0d4a3d');
      ctx.fillStyle = bg; ctx.fill();
      ctx.save();
      ctx.clip();
      // 青玉絮纹
      ctx.strokeStyle = 'rgba(215,255,238,0.13)';
      ctx.lineWidth = Math.max(1, w * 0.035);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(x - w * 0.2 + i * w * 0.35, y + h * (0.15 + i * 0.2));
        ctx.bezierCurveTo(x + w * 0.35, y + h * (0.05 + i * 0.15), x + w * 0.7, y + h * (0.85 - i * 0.1), x + w * 1.2, y + h * (0.55 + i * 0.1));
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(240,220,160,0.42)';
      ctx.lineWidth = 1.1;
      roundRect(ctx, x + w * 0.11, y + h * 0.10, w * 0.78, h * 0.80, rad * 0.6);
      ctx.stroke();
      ctx.restore();
    } else {
      // 羊脂青白玉：奶白到淡青绿的温润渐变
      const bg = ctx.createLinearGradient(x, y, x + w * 0.35, y + h);
      bg.addColorStop(0, '#fdfff9');
      bg.addColorStop(0.35, '#f2f8ef');
      bg.addColorStop(0.72, '#e4f0e6');
      bg.addColorStop(1, '#d1e5d8');
      ctx.fillStyle = bg; ctx.fill();

      ctx.save();
      ctx.clip();
      // 玉质云絮（极淡，不干扰牌面）
      const mist = ctx.createRadialGradient(x + w * 0.28, y + h * 0.22, 1, x + w * 0.28, y + h * 0.22, Math.max(w, h) * 0.75);
      mist.addColorStop(0, 'rgba(255,255,255,0.85)');
      mist.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = mist;
      ctx.fillRect(x, y, w, h);
      const vein = ctx.createRadialGradient(x + w * 0.85, y + h * 0.82, 1, x + w * 0.85, y + h * 0.82, Math.max(w, h) * 0.55);
      vein.addColorStop(0, 'rgba(155,205,178,0.22)');
      vein.addColorStop(1, 'rgba(155,205,178,0)');
      ctx.fillStyle = vein;
      ctx.fillRect(x, y, w, h);
      // 顶部釉光
      const gloss = ctx.createLinearGradient(x, y, x, y + h * 0.22);
      gloss.addColorStop(0, 'rgba(255,255,255,0.92)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x, y, w, h * 0.22);
      ctx.restore();

      // 玉牌倒角：外青玉细边 + 内乳白高光
      roundRect(ctx, x, y, w, h, rad);
      ctx.strokeStyle = 'rgba(74,132,108,0.62)';
      ctx.lineWidth = Math.max(0.8, w * 0.02);
      ctx.stroke();
      paintFace(ctx, tile, x, y, w, h);
      roundRect(ctx, x + 0.9, y + 0.9, w - 1.8, h - 1.8, Math.max(1, rad - 0.9));
      ctx.strokeStyle = 'rgba(255,255,255,0.82)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    cache.set(key, cvs);
    return cvs;
  }

  function drawTile(ctx, tile, x, y, w, h, opts) {
    opts = opts || {};
    const sprite = getTileSprite(tile, w, h, !!opts.faceDown);
    const dw = w + 15, dh = h + 15;
    const dpr = spriteScale();
    const snap = (v) => Math.round(v * dpr) / dpr;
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
      ctx.shadowBlur = 14;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sprite, snap(x - 5), snap(y - 5), dw, dh);
    ctx.shadowBlur = 0;
    if (opts.selected) {
      roundRect(ctx, x - 1.5, y - 1.5, w + 3, h + 3, Math.max(3, w * 0.14));
      ctx.fillStyle = 'rgba(246,200,95,0.16)'; ctx.fill();
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 2.4; ctx.stroke();
    } else if (opts.highlight) {
      roundRect(ctx, x - 1, y - 1, w + 2, h + 2, Math.max(3, w * 0.14));
      ctx.strokeStyle = 'rgba(255,215,106,0.95)';
      ctx.lineWidth = 2; ctx.stroke();
    }
    if (opts.dim) {
      roundRect(ctx, x, y, w, h, Math.max(3, w * 0.14));
      ctx.fillStyle = 'rgba(10,35,28,0.35)'; ctx.fill();
    }
    ctx.restore();
  }

  root.MahjongTiles = { drawTile, roundRect, getTileSprite, tileName: R ? R.tileName : null };
})(typeof window !== 'undefined' ? window : globalThis);

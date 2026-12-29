/* 拟真麻将牌 Canvas 渲染器 v4
 * 参照真实牌张：纯白牌面 + 翠绿牌背厚度，字牌用干净无描边的标准黑体，
 * 花纹（筒/条/鸟）线条利落、留白充足，小尺寸下也能一眼辨认。
 */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const cache = new Map();
  const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  // 牌面用传统繁体（東南西北、萬、發），与实体麻将一致
  const HONOR = ['東', '南', '西', '北'];
  const FLOWERS = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

  // 手机上无楷体，统一用系统无衬线中文字体，笔画干净不发虚
  const FONT = '"Noto Sans CJK SC","Noto Sans SC","Source Han Sans SC","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Droid Sans Fallback",sans-serif';

  const C = {
    ink: '#14357e',      // 万子数字 / 风牌：深靛蓝
    red: '#c51b20',      // 萬 / 中 / 红条
    green: '#0c7a45',    // 發 / 绿条 / 绿筒
    blue: '#12509e',     // 蓝筒 / 白板框
    teal: '#0c7f6e',
    amber: '#b9770e',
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

  // 干净的文字牌面：只填充、不加粗描边（描边是此前糊成一团的根因）
  function glyph(ctx, text, cx, cy, size, color, weight) {
    if (size < 4) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${weight || 600} ${size.toFixed(2)}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  /* ---------------- 筒子 ---------------- */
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

  function dotColor(dx) {
    if (dx < 0.4) return C.blue;
    if (dx > 0.6) return C.green;
    return C.red;
  }

  // 筒：实心色圈 + 白环 + 色心 + 白点（小尺寸省略最细的白点，避免糊）
  function drawDot(ctx, cx, cy, r, color) {
    if (r <= 0.6) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.66, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    if (r >= 2.1) {
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill();
    }
    ctx.restore();
  }

  function drawOneDot(ctx, cx, cy, R0) {
    ctx.save();
    // 外环绿 → 白 → 红 → 白 → 金心，简洁同心圆
    const layers = [
      [1.0, C.green], [0.82, '#ffffff'], [0.70, C.red], [0.48, '#ffffff'], [0.34, C.green],
    ];
    for (const [k, col] of layers) {
      ctx.beginPath(); ctx.arc(cx, cy, R0 * k, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    }
    // 花瓣点缀（仅大尺寸时画，避免小牌糊）
    if (R0 >= 10) {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + Math.PI / 8;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * R0 * 0.59, cy + Math.sin(a) * R0 * 0.59, R0 * 0.085, R0 * 0.04, a, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff'; ctx.fill();
      }
    }
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.13, 0, Math.PI * 2);
    ctx.fillStyle = C.amber; ctx.fill();
    ctx.restore();
  }

  /* ---------------- 条子 ---------------- */
  // 细长竹节，2 列/3 列整齐排布；7 条顶红、5 条中红、9 条中列红（传统配色）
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

  function drawBamboo(ctx, cx, cy, rw, rh, color) {
    if (rw < 1 || rh < 2) return;
    ctx.save();
    const x = cx - rw / 2, y = cy - rh / 2;
    roundRect(ctx, x, y, rw, rh, rw * 0.42);
    ctx.fillStyle = color;
    ctx.fill();
    // 竹节：中段一道细白线（小尺寸时只画一道，不糊）
    if (rh >= 6) {
      const lw = Math.max(0.8, rw * 0.16);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(x + rw * 0.12, cy - lw / 2, rw * 0.76, lw);
    }
    ctx.restore();
  }

  function bambooColor(n, i) {
    if (n === 5 && i === 2) return C.red;
    if (n === 7 && i === 0) return C.red;
    if (n === 9 && (i === 1 || i === 4 || i === 7)) return C.red;
    return C.green;
  }

  // 一索：简洁的翠鸟（绿身、红冠、金喙、三根尾羽）
  function drawBird(ctx, fx, fy, fw, fh) {
    const cx = fx + fw * 0.50, cy = fy + fh * 0.58;
    ctx.save();
    ctx.lineCap = 'round';
    // 尾羽
    const tails = [
      { ang: -0.52, len: 0.34, color: C.green },
      { ang: -0.18, len: 0.40, color: C.red },
      { ang: 0.16, len: 0.34, color: C.green },
    ];
    for (const t of tails) {
      const ox = cx + fw * 0.16, oy = cy - fh * 0.02;
      const ex = ox + Math.cos(t.ang) * fw * t.len;
      const ey = oy - Math.sin(t.ang) * fh * t.len * 0.62;
      ctx.strokeStyle = t.color;
      ctx.lineWidth = Math.max(1.6, fw * 0.075);
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    // 身体
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.ellipse(cx - fw * 0.02, cy + fh * 0.06, fw * 0.25, fh * 0.21, -0.35, 0, Math.PI * 2);
    ctx.fill();
    // 翅膀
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
    // 头
    const hx = cx - fw * 0.20, hy = cy - fh * 0.26;
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.arc(hx, hy, fw * 0.145, 0, Math.PI * 2);
    ctx.fill();
    // 冠羽
    ctx.strokeStyle = C.red;
    ctx.lineWidth = Math.max(1.2, fw * 0.04);
    ctx.beginPath();
    ctx.moveTo(hx + fw * 0.02, hy - fh * 0.11);
    ctx.quadraticCurveTo(hx + fw * 0.06, hy - fh * 0.20, hx + fw * 0.15, hy - fh * 0.17);
    ctx.stroke();
    // 喙
    ctx.fillStyle = '#e8a51f';
    ctx.beginPath();
    ctx.moveTo(hx - fw * 0.11, hy - fh * 0.015);
    ctx.lineTo(hx - fw * 0.30, hy + fh * 0.015);
    ctx.lineTo(hx - fw * 0.11, hy + fh * 0.065);
    ctx.closePath();
    ctx.fill();
    // 眼
    if (fw >= 22) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hx - fw * 0.03, hy - fh * 0.015, fw * 0.045, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#101010';
      ctx.beginPath(); ctx.arc(hx - fw * 0.04, hy - fh * 0.015, fw * 0.022, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- 花牌 ---------------- */
  const FLOWER_COLOR = ['#c8202a', '#0b8a4d', '#c0701a', '#1a5cb8', '#c02a72', '#0d8070', '#16853f', '#a86a10'];

  function paintFace(ctx, tile, x, y, w, h) {
    const padX = w * 0.055, padY = h * 0.05;
    const fx = x + padX, fy = y + padY, fw = w - padX * 2, fh = h - padY * 2;
    const mx = x + w / 2;

    if (tile < 9) {
      // 万：上数字（靛蓝）+ 下「萬」（大红），字大而清晰
      glyph(ctx, CN_NUM[tile], mx, y + h * 0.295, fw * 0.50, C.ink, 700);
      glyph(ctx, '萬', mx, y + h * 0.695, fw * 0.66, C.red, 600);
      return;
    }
    if (tile < 18) {
      const n = tile - 8;
      if (n === 1) {
        drawOneDot(ctx, mx, y + h / 2, Math.min(fw, fh) * 0.44);
      } else {
        for (const [dx, dy, rr] of DOT_LAYOUTS[n]) {
          drawDot(ctx, fx + dx * fw, fy + dy * fh, rr * fw, dotColor(dx));
        }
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
        BAMBOO_LAYOUTS[n].forEach(([dx, dy], i) => {
          drawBamboo(ctx, fx + dx * fw, fy + dy * fh, rw, rh, bambooColor(n, i));
        });
      }
      return;
    }
    if (tile < 34) {
      const idx = tile - 27;
      if (idx <= 3) {
        // 风牌：单字放大
        glyph(ctx, HONOR[idx], mx, y + h * 0.515, fw * 0.84, C.ink, 600);
      } else if (idx === 4) {
        glyph(ctx, '中', mx, y + h * 0.515, fw * 0.84, C.red, 600);
      } else if (idx === 5) {
        glyph(ctx, '發', mx, y + h * 0.515, fw * 0.82, C.green, 600);
      } else {
        // 白板：蓝色双线方框（传统白板样式）
        ctx.save();
        ctx.strokeStyle = C.blue;
        ctx.lineJoin = 'round';
        const lw1 = Math.max(1.4, fw * 0.085);
        roundRect(ctx, fx + fw * 0.07, fy + fh * 0.06, fw * 0.86, fh * 0.88, fw * 0.10);
        ctx.lineWidth = lw1;
        ctx.stroke();
        roundRect(ctx, fx + fw * 0.20, fy + fh * 0.18, fw * 0.60, fh * 0.64, fw * 0.05);
        ctx.lineWidth = Math.max(0.9, fw * 0.038);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }
    if (tile < 42) {
      // 花牌：单字大而醒目 + 两角小花点
      const idx = tile - 34;
      const col = FLOWER_COLOR[idx] || C.red;
      glyph(ctx, FLOWERS[idx], mx, y + h * 0.47, fw * 0.80, col, 600);
      const pr = fw * 0.085;
      for (const [px, py] of [[fx + fw * 0.10, fy + fh * 0.10], [fx + fw * 0.90, fy + fh * 0.90]]) {
        ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill();
      }
    }
  }

  /* ---------------- 牌体精灵 ---------------- */
  function spriteScale() {
    const d = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    // 与设备 DPR 完全一致，避免 3x 精灵回缩到 2.75x 造成的模糊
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
    ctx.fillStyle = '#9d947a';
    ctx.fill();
    ctx.restore();

    // 牌背（翠绿厚度层）：向右下露边，像实体麻将的白面绿背
    const side = ctx.createLinearGradient(x, y + depth, x, y + h + depth);
    side.addColorStop(0, '#37b07f');
    side.addColorStop(0.5, '#1f8a60');
    side.addColorStop(1, '#0e5a3f');
    roundRect(ctx, x + depth * 0.16, y + depth * 0.72, w, h, rad);
    ctx.fillStyle = side;
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,42,30,0.75)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 牌面
    roundRect(ctx, x, y, w, h, rad);
    if (faceDown) {
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#2f9f76');
      bg.addColorStop(0.5, '#1d7f5c');
      bg.addColorStop(1, '#0d4e39');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,235,180,0.10)';
      ctx.lineWidth = 1;
      for (let i = -h; i < w + h; i += Math.max(4, w * 0.17)) {
        ctx.beginPath(); ctx.moveTo(x + i, y); ctx.lineTo(x + i + h, y + h); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(240,205,130,0.40)';
      ctx.lineWidth = 1.1;
      roundRect(ctx, x + w * 0.11, y + h * 0.1, w * 0.78, h * 0.8, rad * 0.6);
      ctx.stroke();
      ctx.restore();
    } else {
      // 纯白瓷面（微微暖色渐变），让彩色字样对比最强
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.55, '#fdfcf7');
      bg.addColorStop(1, '#f0ebdc');
      ctx.fillStyle = bg;
      ctx.fill();
      // 顶部柔和高光
      ctx.save();
      ctx.clip();
      const gloss = ctx.createLinearGradient(x, y, x, y + h * 0.2);
      gloss.addColorStop(0, 'rgba(255,255,255,0.85)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x, y, w, h * 0.2);
      ctx.restore();
      // 牌面细边
      roundRect(ctx, x, y, w, h, rad);
      ctx.strokeStyle = 'rgba(110,96,66,0.62)';
      ctx.lineWidth = Math.max(0.8, w * 0.02);
      ctx.stroke();
      paintFace(ctx, tile, x, y, w, h);
      // 压一层极淡的内描边，让牌面有倒角感
      roundRect(ctx, x + 0.8, y + 0.8, w - 1.6, h - 1.6, Math.max(1, rad - 0.8));
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    cache.set(key, cvs);
    return cvs;
  }

  function drawTile(ctx, tile, x, y, w, h, opts) {
    opts = opts || {};
    const sprite = getTileSprite(tile, w, h, !!opts.faceDown);
    const dw = w + 15, dh = h + 15; // 5px pad * 3
    const dpr = spriteScale();
    // 目标坐标对齐设备像素，避免非整数缩放模糊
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
      ctx.fillStyle = 'rgba(246,200,95,0.16)';
      ctx.fill();
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else if (opts.highlight) {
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

/* 传统三色麻将牌 Canvas 渲染器 v6
 * 对照实体麻将参考图：象牙白瓷面 + 薄翡翠绿侧边，墨黑 / 墨绿 / 朱红三色；
 * 细线同心钱纹筒、书法数字万、细竹节条、字配水墨花卉的花牌。
 */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const cache = new Map();
  const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR = ['東', '南', '西', '北'];
  const FLOWERS = ['梅', '蘭', '竹', '菊', '春', '夏', '秋', '冬'];

  // 毛笔楷/行书优先，回退衬线宋体；无描边，保持笔画清晰
  const FONT = '"KaiTi","STKaiti","Kaiti SC","DFKai-SB","Noto Serif CJK SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif';

  // 参考图三色体系：墨黑、墨绿、朱红（无蓝/橙/紫）
  const C = {
    ink: '#1a1a18',      // 墨黑：万子数字、风牌、白板框、筒条黑圈
    green: '#0c6b3d',    // 墨绿：一筒花环、竹节、發
    red: '#c41f28',      // 朱红：萬、中、红筒、红条、花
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
    ctx.font = `${weight || 600} ${size.toFixed(2)}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  /* ---------------- 筒子：细线同心钱纹 ---------------- */
  const DOT_LAYOUTS = {
    2: [[0.5, 0.26, 0.20], [0.5, 0.74, 0.20]],
    3: [[0.26, 0.23, 0.17], [0.5, 0.50, 0.17], [0.74, 0.77, 0.17]],
    4: [[0.29, 0.27, 0.175], [0.71, 0.27, 0.175], [0.29, 0.73, 0.175], [0.71, 0.73, 0.175]],
    5: [[0.27, 0.23, 0.16], [0.73, 0.23, 0.16], [0.5, 0.5, 0.16], [0.27, 0.77, 0.16], [0.73, 0.77, 0.16]],
    6: [[0.29, 0.20, 0.155], [0.71, 0.20, 0.155], [0.29, 0.50, 0.155], [0.71, 0.50, 0.155], [0.29, 0.80, 0.155], [0.71, 0.80, 0.155]],
    7: [[0.28, 0.15, 0.14], [0.5, 0.27, 0.14], [0.72, 0.39, 0.14], [0.28, 0.63, 0.14], [0.72, 0.63, 0.14], [0.28, 0.85, 0.14], [0.72, 0.85, 0.14]],
    8: [[0.29, 0.15, 0.135], [0.71, 0.15, 0.135], [0.29, 0.38, 0.135], [0.71, 0.38, 0.135], [0.29, 0.62, 0.135], [0.71, 0.62, 0.135], [0.29, 0.85, 0.135], [0.71, 0.85, 0.135]],
    9: [[0.21, 0.20, 0.12], [0.5, 0.20, 0.12], [0.79, 0.20, 0.12], [0.21, 0.5, 0.12], [0.5, 0.5, 0.12], [0.79, 0.5, 0.12], [0.21, 0.80, 0.12], [0.5, 0.80, 0.12], [0.79, 0.80, 0.12]],
  };
  // 与参考图一致：3筒绿红黑、5筒四黑中红、6筒上黑下红、7筒上黑下红、8筒上黑下红、9筒绿红绿
  const DOT_COLORS = {
    2: [C.green, C.green],
    3: [C.green, C.red, C.ink],
    4: [C.ink, C.ink, C.ink, C.ink],
    5: [C.ink, C.ink, C.red, C.ink, C.ink],
    6: [C.ink, C.ink, C.red, C.red, C.red, C.red],
    7: [C.ink, C.ink, C.ink, C.red, C.red, C.red, C.red],
    8: [C.ink, C.ink, C.ink, C.ink, C.red, C.red, C.red, C.red],
    9: [C.green, C.green, C.green, C.red, C.red, C.red, C.green, C.green, C.green],
  };

  // 双同心细线环 + 圆心（参考图钱纹样式）
  function drawRingDot(ctx, cx, cy, r, color) {
    if (r <= 0.6) return;
    ctx.save();
    const lw = Math.max(0.85, r * 0.155);
    ctx.strokeStyle = color;
    ctx.lineJoin = 'round';
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(0.6, r - lw / 2), 0, Math.PI * 2); ctx.stroke();
    if (r >= 2.4) {
      ctx.lineWidth = Math.max(0.75, r * 0.13);
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.60, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.restore();
  }

  // 一筒：墨绿花瓣大花环 + 绿钱纹 + 朱红圆心
  function drawOneDot(ctx, cx, cy, R0) {
    ctx.save();
    ctx.strokeStyle = C.green;
    ctx.fillStyle = C.green;
    const lw = Math.max(1, R0 * 0.085);
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.88, 0, Math.PI * 2); ctx.stroke();
    if (R0 >= 8) {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        ctx.save();
        ctx.translate(cx + Math.cos(a) * R0 * 0.72, cy + Math.sin(a) * R0 * 0.72);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.ellipse(0, 0, R0 * 0.16, R0 * 0.075, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.lineWidth = Math.max(0.9, R0 * 0.055);
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.54, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.36, 0, Math.PI * 2);
    ctx.fillStyle = C.red; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.17, 0, Math.PI * 2);
    ctx.fillStyle = '#fafcf7'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.08, 0, Math.PI * 2);
    ctx.fillStyle = C.red; ctx.fill();
    ctx.restore();
  }

  /* ---------------- 条子：细竹节 ---------------- */
  const BAMBOO_LAYOUTS = {
    2: [[0.5, 0.27], [0.5, 0.73]],
    3: [[0.5, 0.22], [0.29, 0.70], [0.71, 0.70]],
    4: [[0.29, 0.27], [0.71, 0.27], [0.29, 0.73], [0.71, 0.73]],
    5: [[0.27, 0.23], [0.73, 0.23], [0.5, 0.50], [0.27, 0.77], [0.73, 0.77]],
    6: [[0.29, 0.20], [0.71, 0.20], [0.29, 0.50], [0.71, 0.50], [0.29, 0.80], [0.71, 0.80]],
    7: [[0.5, 0.15], [0.28, 0.40], [0.72, 0.40], [0.28, 0.62], [0.72, 0.62], [0.28, 0.84], [0.72, 0.84]],
    8: [[0.29, 0.15], [0.71, 0.15], [0.29, 0.38], [0.71, 0.38], [0.29, 0.62], [0.71, 0.62], [0.29, 0.85], [0.71, 0.85]],
    9: [[0.20, 0.19], [0.5, 0.19], [0.80, 0.19], [0.20, 0.50], [0.5, 0.50], [0.80, 0.50], [0.20, 0.81], [0.5, 0.81], [0.80, 0.81]],
  };
  const BAMBOO_SIZES = {
    2: [0.145, 0.33], 3: [0.14, 0.28], 4: [0.14, 0.29], 5: [0.13, 0.245],
    6: [0.135, 0.225], 7: [0.125, 0.19], 8: [0.13, 0.185], 9: [0.11, 0.21],
  };
  const BAMBOO_COLORS = {
    2: [C.green, C.green],
    3: [C.green, C.green, C.green],
    4: [C.green, C.green, C.green, C.green],
    5: [C.green, C.green, C.red, C.green, C.green],
    6: [C.green, C.green, C.green, C.green, C.green, C.green],
    7: [C.red, C.green, C.green, C.green, C.green, C.green, C.green],
    8: [C.green, C.green, C.green, C.green, C.green, C.green, C.green, C.green],
    9: [C.green, C.green, C.green, C.green, C.red, C.green, C.green, C.green, C.green],
  };

  // 细长竹节：墨绿实心竹筒 + 上下端与中段白横节
  function drawBamboo(ctx, cx, cy, rw, rh, color) {
    if (rw < 1 || rh < 2) return;
    ctx.save();
    const x = cx - rw / 2, y = cy - rh / 2;
    roundRect(ctx, x, y, rw, rh, rw * 0.45);
    ctx.fillStyle = color;
    ctx.fill();
    if (rh >= 5) {
      const lw = Math.max(0.7, rw * 0.17);
      ctx.fillStyle = '#fbfdf8';
      ctx.fillRect(x + rw * 0.15, cy - lw / 2, rw * 0.70, lw);
      if (rh >= 12) {
        ctx.fillRect(x + rw * 0.15, y + rh * 0.14, rw * 0.70, lw * 0.8);
        ctx.fillRect(x + rw * 0.15, y + rh * 0.86 - lw * 0.8, rw * 0.70, lw * 0.8);
      }
    }
    ctx.restore();
  }

  // 八条中央绿色波浪连接线（参考图特色）
  function drawEightBarsWave(ctx, fx, fy, fw, fh) {
    ctx.save();
    ctx.strokeStyle = C.green;
    ctx.lineWidth = Math.max(1.2, fw * 0.048);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const cy of [0.265, 0.735]) {
      const y = fy + fh * cy;
      ctx.beginPath();
      ctx.moveTo(fx + fw * 0.34, y - fh * 0.05);
      ctx.quadraticCurveTo(fx + fw * 0.42, y + fh * 0.075, fx + fw * 0.50, y);
      ctx.quadraticCurveTo(fx + fw * 0.58, y - fh * 0.075, fx + fw * 0.66, y + fh * 0.05);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 一索：墨绿线描翠鸟（白腹、长尾、圆眼）
  function drawBird(ctx, fx, fy, fw, fh) {
    const cx = fx + fw * 0.52, cy = fy + fh * 0.55;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 尾羽
    ctx.strokeStyle = C.green;
    ctx.lineWidth = Math.max(1.3, fw * 0.05);
    for (const [dx, dy] of [[0.10, 0.37], [0.02, 0.40], [-0.07, 0.36]]) {
      ctx.beginPath();
      ctx.moveTo(cx + fw * 0.06, cy + fh * 0.06);
      ctx.quadraticCurveTo(cx + fw * (0.12 + dx), cy + fh * 0.24, cx + fw * dx, cy + fh * dy);
      ctx.stroke();
    }
    // 身体轮廓（墨绿勾线，瓷白留底）
    ctx.fillStyle = '#fbfdf8';
    ctx.strokeStyle = C.green;
    ctx.lineWidth = Math.max(1.4, fw * 0.055);
    ctx.beginPath();
    ctx.ellipse(cx - fw * 0.03, cy + fh * 0.02, fw * 0.24, fh * 0.24, -0.18, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    // 头
    ctx.beginPath();
    ctx.arc(cx - fw * 0.10, cy - fh * 0.22, fw * 0.145, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    // 冠羽与喙
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = Math.max(1.1, fw * 0.04);
    ctx.beginPath();
    ctx.moveTo(cx - fw * 0.08, cy - fh * 0.35);
    ctx.quadraticCurveTo(cx - fw * 0.02, cy - fh * 0.42, cx + fw * 0.04, cy - fh * 0.36);
    ctx.stroke();
    ctx.strokeStyle = C.green;
    ctx.beginPath();
    ctx.moveTo(cx - fw * 0.23, cy - fh * 0.22);
    ctx.lineTo(cx - fw * 0.38, cy - fh * 0.17);
    ctx.stroke();
    // 眼
    ctx.fillStyle = C.ink;
    ctx.beginPath(); ctx.arc(cx - fw * 0.13, cy - fh * 0.25, Math.max(1.1, fw * 0.045), 0, Math.PI * 2); ctx.fill();
    // 翅纹
    ctx.strokeStyle = C.green;
    ctx.beginPath();
    ctx.arc(cx + fw * 0.01, cy + fh * 0.02, fw * 0.13, -0.9, 1.1);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 花牌：左上书法字 + 水墨花卉 ---------------- */
  function petal(ctx, cx, cy, rx, ry, rot, color) {
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(rot);
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.restore();
  }
  function blossom(ctx, cx, cy, r, color) {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n;
      petal(ctx, cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.52, r * 0.36, a, color);
    }
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#e8b21f'; ctx.fill();
  }
  function branch(ctx, pts, lw, color) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.restore();
  }

  function drawFlowerArt(ctx, idx, fx, fy, fw, fh) {
    ctx.save();
    const x0 = fx + fw * 0.32;
    const r = Math.max(2.6, Math.min(fw, fh) * 0.15);
    const lw = Math.max(1.1, fw * 0.038);
    if (idx === 0 || idx === 7) {
      // 梅 / 冬：墨枝 + 红梅
      branch(ctx, [[x0, fy + fh * 0.92], [x0 + fw * 0.10, fy + fh * 0.60], [x0 + fw * 0.42, fy + fh * 0.36]], lw, C.ink);
      branch(ctx, [[x0 + fw * 0.10, fy + fh * 0.60], [x0 - fw * 0.10, fy + fh * 0.42]], lw * 0.8, C.ink);
      blossom(ctx, x0 + fw * 0.40, fy + fh * 0.34, r, C.red);
      blossom(ctx, x0 - fw * 0.08, fy + fh * 0.40, r * 0.8, C.red);
      blossom(ctx, x0 + fw * 0.16, fy + fh * 0.68, r * 0.7, C.red);
    } else if (idx === 1) {
      // 蘭：墨绿兰叶 + 红兰
      for (const [ex, ey] of [[0.12, 0.90], [0.36, 0.82], [0.60, 0.92], [0.76, 0.72]]) {
        branch(ctx, [[x0, fy + fh * 0.92], [x0 + fw * ex * 0.5, fy + fh * 0.55], [fx + fw * ex, fy + fh * ey]], lw * 0.9, C.green);
      }
      blossom(ctx, x0 + fw * 0.28, fy + fh * 0.48, r * 0.95, C.red);
    } else if (idx === 2) {
      // 竹：墨绿竹竿与竹叶
      branch(ctx, [[x0 + fw * 0.22, fy + fh * 0.92], [x0 + fw * 0.18, fy + fh * 0.18]], lw * 1.4, C.green);
      for (const [bx, by, ang] of [[0.20, 0.34, -0.5], [0.20, 0.52, 0.6], [0.34, 0.44, -0.3], [0.06, 0.62, 0.4]]) {
        petal(ctx, x0 + fw * bx, fy + fh * by, r * 1.3, r * 0.30, ang, C.green);
      }
    } else if (idx === 3 || idx === 6) {
      // 菊 / 秋：红菊 + 绿叶
      branch(ctx, [[x0 + fw * 0.22, fy + fh * 0.92], [x0 + fw * 0.22, fy + fh * 0.56]], lw, C.green);
      petal(ctx, x0 + fw * 0.02, fy + fh * 0.76, r * 1.1, r * 0.38, -0.4, C.green);
      petal(ctx, x0 + fw * 0.42, fy + fh * 0.78, r * 1.1, r * 0.38, 0.4, C.green);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        petal(ctx, x0 + fw * 0.22 + Math.cos(a) * r * 0.72, fy + fh * 0.50 + Math.sin(a) * r * 0.72, r * 0.48, r * 0.22, a, C.red);
      }
      ctx.beginPath(); ctx.arc(x0 + fw * 0.22, fy + fh * 0.50, r * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#e8b21f'; ctx.fill();
    } else {
      // 春 / 夏：红牡丹 / 荷花 + 绿叶
      branch(ctx, [[x0 + fw * 0.20, fy + fh * 0.92], [x0 + fw * 0.20, fy + fh * 0.52]], lw, C.green);
      petal(ctx, x0 - fw * 0.02, fy + fh * 0.74, r * 1.15, r * 0.42, -0.35, C.green);
      petal(ctx, x0 + fw * 0.44, fy + fh * 0.74, r * 1.15, r * 0.42, 0.35, C.green);
      blossom(ctx, x0 + fw * 0.20, fy + fh * 0.44, r * 1.25, C.red);
    }
    ctx.restore();
  }

  function paintFace(ctx, tile, x, y, w, h) {
    const padX = w * 0.055, padY = h * 0.05;
    const fx = x + padX, fy = y + padY, fw = w - padX * 2, fh = h - padY * 2;
    const mx = x + w / 2;

    if (tile < 9) {
      // 万：墨黑书法数字 + 朱红「萬」
      glyph(ctx, CN_NUM[tile], mx, y + h * 0.285, fw * 0.52, C.ink, 600);
      glyph(ctx, '萬', mx, y + h * 0.705, fw * 0.66, C.red, 600);
      return;
    }
    if (tile < 18) {
      const n = tile - 8;
      if (n === 1) {
        drawOneDot(ctx, mx, y + h / 2, Math.min(fw, fh) * 0.44);
      } else {
        const cols = DOT_COLORS[n] || [];
        DOT_LAYOUTS[n].forEach(([dx, dy, rr], i) => {
          drawRingDot(ctx, fx + dx * fw, fy + dy * fh, rr * fw, cols[i] || C.ink);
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
        if (n === 8) drawEightBarsWave(ctx, fx, fy, fw, fh);
      }
      return;
    }
    if (tile < 34) {
      const idx = tile - 27;
      if (idx <= 3) {
        glyph(ctx, HONOR[idx], mx, y + h * 0.515, fw * 0.86, C.ink, 600);
      } else if (idx === 4) {
        glyph(ctx, '中', mx, y + h * 0.515, fw * 0.86, C.red, 600);
      } else if (idx === 5) {
        glyph(ctx, '發', mx, y + h * 0.515, fw * 0.84, C.green, 600);
      } else {
        // 白板：墨黑双线回纹方框（参考图样式）
        ctx.save();
        ctx.strokeStyle = C.ink;
        ctx.lineJoin = 'miter';
        ctx.lineWidth = Math.max(1.5, fw * 0.075);
        const bx = fx + fw * 0.11, by = fy + fh * 0.08, bw = fw * 0.78, bh = fh * 0.84;
        const cut = Math.min(bw, bh) * 0.16;
        ctx.beginPath();
        ctx.moveTo(bx + cut, by); ctx.lineTo(bx + bw - cut, by);
        ctx.lineTo(bx + bw, by + cut); ctx.lineTo(bx + bw, by + bh - cut);
        ctx.lineTo(bx + bw - cut, by + bh); ctx.lineTo(bx + cut, by + bh);
        ctx.lineTo(bx, by + bh - cut); ctx.lineTo(bx, by + cut);
        ctx.closePath(); ctx.stroke();
        ctx.lineWidth = Math.max(0.9, fw * 0.032);
        roundRect(ctx, bx + fw * 0.09, by + fh * 0.09, bw - fw * 0.18, bh - fh * 0.18, 0);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }
    if (tile < 42) {
      const idx = tile - 34;
      // 左上小字 + 右下水墨花卉
      glyph(ctx, FLOWERS[idx], fx + fw * 0.20, fy + fh * 0.18, fw * 0.30, C.ink, 600);
      drawFlowerArt(ctx, idx, fx, fy, fw, fh);
    }
  }

  /* ---------------- 牌体精灵 ---------------- */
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
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = pad * 1.2;
    ctx.shadowOffsetY = depth + 1;
    roundRect(ctx, x, y + depth, w, h, rad);
    ctx.fillStyle = '#90998c';
    ctx.fill();
    ctx.restore();

    // 薄翡翠绿侧边（参考图侧边很薄）
    const side = ctx.createLinearGradient(x, y + depth, x, y + h + depth);
    side.addColorStop(0, '#5cb88b');
    side.addColorStop(0.5, '#2e8c60');
    side.addColorStop(1, '#145c3f');
    roundRect(ctx, x + depth * 0.16, y + depth * 0.72, w, h, rad);
    ctx.fillStyle = side;
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,58,38,0.68)';
    ctx.lineWidth = 0.8; ctx.stroke();

    roundRect(ctx, x, y, w, h, rad);
    if (faceDown) {
      const bg = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
      bg.addColorStop(0, '#3ea88a');
      bg.addColorStop(0.45, '#1e7d64');
      bg.addColorStop(1, '#0d4a3d');
      ctx.fillStyle = bg; ctx.fill();
      ctx.save();
      ctx.clip();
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
      // 象牙白瓷面（极淡青灰过渡）
      const bg = ctx.createLinearGradient(x, y, x + w * 0.25, y + h);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.55, '#fafcf8');
      bg.addColorStop(1, '#eaf0e8');
      ctx.fillStyle = bg; ctx.fill();
      ctx.save();
      ctx.clip();
      const gloss = ctx.createLinearGradient(x, y, x, y + h * 0.2);
      gloss.addColorStop(0, 'rgba(255,255,255,0.90)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x, y, w, h * 0.2);
      ctx.restore();
      roundRect(ctx, x, y, w, h, rad);
      ctx.strokeStyle = 'rgba(112,128,112,0.52)';
      ctx.lineWidth = Math.max(0.8, w * 0.018);
      ctx.stroke();
      paintFace(ctx, tile, x, y, w, h);
      roundRect(ctx, x + 0.9, y + 0.9, w - 1.8, h - 1.8, Math.max(1, rad - 0.9));
      ctx.strokeStyle = 'rgba(255,255,255,0.82)';
      ctx.lineWidth = 0.9; ctx.stroke();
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

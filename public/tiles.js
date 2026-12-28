/* 拟真麻将牌 Canvas 渲染器 */
(function (root) {
  'use strict';
  const R = root.MahjongRules;
  const cache = new Map();
  const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR = ['東', '南', '西', '北', '中', '發', '白'];
  const FLOWERS = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];
  const DOT_COLORS = ['#1e5fa8', '#16805a', '#c4312b'];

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

  function dotLayouts(n) {
    const L = {
      1: [[0.5, 0.5, 0.25]],
      2: [[0.5, 0.27, 0.145], [0.5, 0.73, 0.145]],
      3: [[0.28, 0.24, 0.135], [0.5, 0.5, 0.135], [0.72, 0.76, 0.135]],
      4: [[0.32, 0.29, 0.135], [0.68, 0.29, 0.135], [0.32, 0.71, 0.135], [0.68, 0.71, 0.135]],
      5: [[0.29, 0.25, 0.12], [0.71, 0.25, 0.12], [0.5, 0.5, 0.12], [0.29, 0.75, 0.12], [0.71, 0.75, 0.12]],
      6: [[0.30, 0.21, 0.115], [0.70, 0.21, 0.115], [0.30, 0.50, 0.115], [0.70, 0.50, 0.115], [0.30, 0.79, 0.115], [0.70, 0.79, 0.115]],
      7: [[0.30, 0.17, 0.098], [0.50, 0.28, 0.098], [0.70, 0.39, 0.098], [0.30, 0.62, 0.098], [0.70, 0.62, 0.098], [0.30, 0.83, 0.098], [0.70, 0.83, 0.098]],
      8: [[0.30, 0.16, 0.098], [0.70, 0.16, 0.098], [0.30, 0.38, 0.098], [0.70, 0.38, 0.098], [0.30, 0.62, 0.098], [0.70, 0.62, 0.098], [0.30, 0.84, 0.098], [0.70, 0.84, 0.098]],
      9: [[0.27, 0.20, 0.098], [0.5, 0.20, 0.098], [0.73, 0.20, 0.098], [0.27, 0.50, 0.098], [0.5, 0.50, 0.098], [0.73, 0.50, 0.098], [0.27, 0.80, 0.098], [0.5, 0.80, 0.098], [0.73, 0.80, 0.098]],
    };
    return L[n] || L[1];
  }

  function drawDot(ctx, cx, cy, rad, color, idx) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.3, rad * 0.1, cx, cy, rad);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.28, color);
    g.addColorStop(0.85, color);
    g.addColorStop(1, '#102a28');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, rad * 0.11);
    ctx.strokeStyle = '#f6f0dd';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 0.42, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = Math.max(0.7, rad * 0.1);
    ctx.stroke();
    if (idx === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#f6e7b8';
      ctx.fill();
    }
    ctx.restore();
  }

  function drawOneDot(ctx, x, y, w, h) {
    const cx = x + w * 0.5, cy = y + h * 0.5, rad = Math.min(w, h) * 0.25;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = '#17614b';
    ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * rad * 0.62, cy + Math.sin(a) * rad * 0.62, rad * 0.28, rad * 0.16, a, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 ? '#c4312b' : '#1e5fa8';
      ctx.fill();
    }
    drawDot(ctx, cx, cy, rad * 0.56, '#c4312b', 0);
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#f7df98'; ctx.fill();
    ctx.restore();
  }

  function drawBamboo(ctx, cx, cy, rw, rh, color) {
    ctx.save();
    const g = ctx.createLinearGradient(cx - rw / 2, cy, cx + rw / 2, cy);
    g.addColorStop(0, '#0d5538');
    g.addColorStop(0.45, color);
    g.addColorStop(1, '#0b4a31');
    ctx.fillStyle = g;
    roundRect(ctx, cx - rw / 2, cy - rh / 2, rw, rh, rw * 0.35);
    ctx.fill();
    ctx.strokeStyle = '#e8f0d8';
    ctx.lineWidth = Math.max(0.7, rw * 0.13);
    ctx.beginPath();
    ctx.moveTo(cx - rw * 0.42, cy - rh * 0.14);
    ctx.lineTo(cx + rw * 0.42, cy - rh * 0.14);
    ctx.moveTo(cx - rw * 0.42, cy + rh * 0.14);
    ctx.lineTo(cx + rw * 0.42, cy + rh * 0.14);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(cx - rw * 0.12, cy - rh * 0.42, rw * 0.18, rh * 0.84);
    ctx.restore();
  }

  function drawBird(ctx, x, y, w, h) {
    const cx = x + w * 0.5, cy = y + h * 0.55;
    ctx.save();
    // 尾羽
    ctx.fillStyle = '#1a6b4f';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.ellipse(cx + i * w * 0.13, cy + h * 0.26, w * 0.07, h * 0.19, i * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    // 身体
    const g = ctx.createRadialGradient(cx - w * 0.08, cy - h * 0.08, 2, cx, cy, w * 0.34);
    g.addColorStop(0, '#3ea67a'); g.addColorStop(1, '#0f5c41');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.22, h * 0.25, -0.2, 0, Math.PI * 2);
    ctx.fill();
    // 翅膀
    ctx.fillStyle = '#187052';
    ctx.beginPath();
    ctx.ellipse(cx + w * 0.04, cy + h * 0.03, w * 0.17, h * 0.13, -0.5, 0, Math.PI * 2);
    ctx.fill();
    // 头
    ctx.fillStyle = '#c4312b';
    ctx.beginPath();
    ctx.arc(cx - w * 0.09, cy - h * 0.24, w * 0.11, 0, Math.PI * 2);
    ctx.fill();
    // 冠羽
    ctx.strokeStyle = '#c4312b'; ctx.lineWidth = Math.max(1.2, w * 0.025);
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.10, cy - h * 0.33);
    ctx.quadraticCurveTo(cx - w * 0.02, cy - h * 0.43, cx + w * 0.05, cy - h * 0.36);
    ctx.stroke();
    // 喙与眼
    ctx.fillStyle = '#e4a72c';
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.19, cy - h * 0.24);
    ctx.lineTo(cx - w * 0.30, cy - h * 0.20);
    ctx.lineTo(cx - w * 0.19, cy - h * 0.18);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(cx - w * 0.11, cy - h * 0.27, w * 0.024, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(cx - w * 0.115, cy - h * 0.27, w * 0.012, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function paintFace(ctx, tile, x, y, w, h) {
    const pad = w * 0.07;
    const fx = x + pad, fy = y + pad, fw = w - pad * 2, fh = h - pad * 2;
    ctx.save();
    if (tile < 9) {
      // 万
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#b92723';
      ctx.font = `700 ${Math.round(fw * 0.46)}px "KaiTi","STKaiti","SimSun",serif`;
      ctx.fillText(CN_NUM[tile], x + w / 2, y + h * 0.33);
      ctx.font = `700 ${Math.round(fw * 0.44)}px "KaiTi","STKaiti","SimSun",serif`;
      ctx.fillText('萬', x + w / 2, y + h * 0.72);
      ctx.strokeStyle = 'rgba(185,39,35,0.35)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(fx + fw * 0.1, fy + fh * 0.48, fw * 0.8, 1);
    } else if (tile < 18) {
      const n = tile - 8;
      if (n === 1) {
        drawOneDot(ctx, x + w / 2, y + h / 2, fw, fh);
      } else {
        const dots = dotLayouts(n);
        dots.forEach(([dx, dy, r], i) => {
          const color = DOT_COLORS[(i + n) % 3];
          drawDot(ctx, fx + dx * fw, fy + dy * fh, r * Math.min(fw, fh), color, i);
        });
      }
    } else if (tile < 27) {
      const n = tile - 17;
      if (n === 1) {
        drawBird(ctx, fx, fy, fw, fh);
      } else {
        const dots = dotLayouts(n);
        const rw = Math.min(fw, fh) * 0.19;
        const rh = Math.min(fw, fh) * 0.29;
        dots.forEach(([dx, dy], i) => {
          const color = i % 3 === 1 ? '#c4312b' : (i % 2 ? '#16805a' : '#1c7a54');
          drawBamboo(ctx, fx + dx * fw, fy + dy * fh, rw, rh, color);
        });
      }
    } else if (tile < 34) {
      const idx = tile - 27;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(fw * 0.62)}px "KaiTi","STKaiti","SimSun",serif`;
      if (idx === 6) {
        ctx.strokeStyle = '#1e5fa8';
        ctx.lineWidth = Math.max(2, fw * 0.065);
        roundRect(ctx, fx + fw * 0.12, fy + fh * 0.12, fw * 0.76, fh * 0.76, fw * 0.07);
        ctx.stroke();
        ctx.lineWidth = Math.max(1, fw * 0.025);
        ctx.strokeRect(fx + fw * 0.2, fy + fh * 0.2, fw * 0.6, fh * 0.6);
      } else {
        ctx.fillStyle = idx === 4 ? '#c4312b' : (idx === 5 ? '#15805a' : '#173a68');
        ctx.fillText(HONOR[idx], x + w / 2, y + h * 0.52);
      }
    } else if (tile < 42) {
      const idx = tile - 34;
      const colors = ['#c4312b', '#1e8a5c', '#1e5fa8', '#b8861e', '#c2457a', '#16805a', '#1e5fa8', '#b8861e'];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = colors[idx];
      ctx.font = `700 ${Math.round(fw * 0.56)}px "KaiTi","STKaiti","SimSun",serif`;
      ctx.fillText(FLOWERS[idx], x + w / 2, y + h * 0.46);
      ctx.font = `600 ${Math.round(fw * 0.16)}px "KaiTi","STKaiti",serif`;
      ctx.fillText('花', x + w / 2, y + h * 0.82);
      ctx.fillStyle = 'rgba(200,150,50,0.45)';
      ctx.beginPath(); ctx.arc(x + w * 0.22, y + h * 0.24, fw * 0.08, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + w * 0.78, y + h * 0.76, fw * 0.08, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function getTileSprite(tile, w, h, faceDown) {
    const key = (faceDown ? 'B' : 'F') + tile + '_' + Math.round(w) + '_' + Math.round(h);
    const hit = cache.get(key);
    if (hit) return hit;
    if (cache.size > 400) cache.clear();
    const pad = 4;
    const cvs = document.createElement('canvas');
    cvs.width = Math.ceil(w + pad * 3);
    cvs.height = Math.ceil(h + pad * 3);
    const ctx = cvs.getContext('2d');
    const x = pad, y = pad;
    const depth = Math.max(2, h * 0.075);
    const rad = Math.max(3, w * 0.13);

    // 投影与侧面厚度
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = pad * 1.6;
    ctx.shadowOffsetY = depth + 1;
    roundRect(ctx, x, y + depth, w, h, rad);
    ctx.fillStyle = '#cdc3a6';
    ctx.fill();
    ctx.restore();

    const side = ctx.createLinearGradient(x, y, x, y + h + depth);
    side.addColorStop(0, '#e6dcc2');
    side.addColorStop(1, '#b3a88a');
    roundRect(ctx, x, y + depth * 0.45, w, h, rad);
    ctx.fillStyle = side;
    ctx.fill();

    // 牌面底色
    roundRect(ctx, x, y, w, h, rad);
    if (faceDown) {
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#22745f');
      bg.addColorStop(0.55, '#185b4a');
      bg.addColorStop(1, '#0f4236');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,235,180,0.13)';
      ctx.lineWidth = 1;
      for (let i = -h; i < w + h; i += Math.max(5, w * 0.16)) {
        ctx.beginPath(); ctx.moveTo(x + i, y); ctx.lineTo(x + i + h, y + h); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(240,205,130,0.45)';
      ctx.lineWidth = 1.2;
      roundRect(ctx, x + w * 0.09, y + h * 0.09, w * 0.82, h * 0.82, rad * 0.6);
      ctx.stroke();
      ctx.fillStyle = 'rgba(240,205,130,0.32)';
      ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, w * 0.16, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else {
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0, '#fffef7');
      bg.addColorStop(0.55, '#f7f1df');
      bg.addColorStop(1, '#eae0c7');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(164,148,113,0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.save();
      ctx.clip();
      const gloss = ctx.createLinearGradient(x, y, x, y + h * 0.35);
      gloss.addColorStop(0, 'rgba(255,255,255,0.75)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x, y, w, h * 0.35);
      ctx.restore();
      paintFace(ctx, tile, x, y, w, h);
    }
    cache.set(key, cvs);
    return cvs;
  }

  function drawTile(ctx, tile, x, y, w, h, opts) {
    opts = opts || {};
    const sprite = getTileSprite(tile, w, h, !!opts.faceDown);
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
      ctx.shadowBlur = 16;
    }
    ctx.drawImage(sprite, x - 4, y - 4);
    if (opts.selected) {
      roundRect(ctx, x, y - 4, w, h, Math.max(3, w * 0.13));
      ctx.fillStyle = 'rgba(246,200,95,0.22)';
      ctx.fill();
      ctx.strokeStyle = '#f6c85f';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (opts.dim) {
      roundRect(ctx, x, y, w, h, Math.max(3, w * 0.13));
      ctx.fillStyle = 'rgba(10,35,28,0.35)';
      ctx.fill();
    }
    ctx.restore();
  }

  root.MahjongTiles = { drawTile, roundRect, getTileSprite, tileName: R ? R.tileName : null };
})(typeof window !== 'undefined' ? window : globalThis);

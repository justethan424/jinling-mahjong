/* 牌桌布局回归测试：头像卡、手牌、弃牌、花牌/副露展区、牌墙、控制台互不遮挡 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');

global.window = global;
global.MahjongRules = { tileName: (t) => '牌' + t };
global.MahjongTiles = { drawTile() {}, roundRect() {} };
require('../public/table.js');

const computeLayout = global.MahjongTable.computeLayout;

function hit(a, b) {
  const tol = 1.5;
  return a.x < b.x + b.w - tol && a.x + a.w > b.x + tol && a.y < b.y + b.h - tol && a.y + a.h > b.y + tol;
}

const SIZES = [
  { name: '844x390 手机横屏', W: 844, H: 390, ui: { topInset: 62, toolsLeft: 794 } },
  { name: '915x412 长屏手机', W: 915, H: 412, ui: { topInset: 64, toolsLeft: 865 } },
  { name: '800x360 小屏', W: 800, H: 360, ui: { topInset: 58, toolsLeft: 750 } },
  { name: '1100x495 大屏', W: 1100, H: 495, ui: { topInset: 0, toolsLeft: 1050 } },
];

for (const cfg of SIZES) {
  test(`布局无遮挡：${cfg.name}`, () => {
    const { W, H, ui } = cfg;
    const L = computeLayout(W, H, ui);
    const cm = L.cm;

    // 头像卡
    const cards = {};
    for (const k of [0, 1, 2, 3]) cards[k] = { x: L.avatars[k].x, y: L.avatars[k].y, w: L.cw, h: L.CH };
    for (const k of [0, 1, 2, 3]) {
      const c = cards[k];
      assert.ok(c.x >= 0 && c.x + c.w <= W, `头像卡 ${k} 超出画布`);
      assert.ok(c.y >= 0 && c.y + c.h <= H, `头像卡 ${k} 超出画布`);
      // 左上角 HUD 只占左侧，钟山与自己的头像卡不得被其遮挡
      if (k === 0 || k === 3) assert.ok(c.y >= ui.topInset, `头像卡 ${k} 被顶部 HUD 遮挡`);
      // 右侧工具按钮不遮挡右侧头像
      const t = { x: ui.toolsLeft, y: 0, w: W - ui.toolsLeft, h: H };
      assert.ok(!hit(c, t), `头像卡 ${k} 与右侧工具栏重叠`);
    }
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      assert.ok(!hit(cards[i], cards[j]), `头像卡 ${i} 与 ${j} 重叠`);
    }

    // 手牌区
    const hand = { x: L.handX, y: L.handTop, w: L.handWidth, h: L.th };
    for (const k of [0, 1, 2, 3]) assert.ok(!hit(cards[k], hand), `手牌区与头像卡 ${k} 重叠`);

    // 弃牌区（最多 2 行 4 列）
    const gap = Math.max(2, L.dw * 0.1);
    const disc = {};
    for (const k of [0, 1, 2, 3]) {
      const z = L.discards[k];
      const gw = 4 * L.dw + 3 * gap;
      disc[k] = { x: z.align === 'right' ? z.x1 - gw : z.x0, y: z.top, w: gw, h: 2 * L.dh + gap };
    }
    // 花牌 / 副露展区（按 2 行、最大牌宽计算；与 layoutStrip 的 totalH = 2*(sh+3)-3 一致）
    const stripH = 2 * L.sh + 3;
    const strips = {};
    for (const k of [0, 1, 2, 3]) {
      if (k === 0) {
        const zm = L.strips[0].melds, zf = L.strips[0].flowers;
        strips.melds = { x: zm.x0, y: zm.bottom - stripH, w: zm.x1 - zm.x0, h: stripH };
        strips.flowers = { x: zf.x0, y: zf.bottom - stripH, w: zf.x1 - zf.x0, h: stripH };
      } else {
        const z = L.strips[k];
        strips[k] = z.dir === 'up'
          ? { x: z.x0, y: z.bottom - stripH, w: z.x1 - z.x0, h: stripH }
          : { x: z.x0, y: z.top, w: z.x1 - z.x0, h: stripH };
      }
    }
    const allStrips = [strips.melds, strips.flowers, strips[1], strips[2], strips[3]];

    // 弃牌 / 展区 / 控制台 / 手牌 两两不重叠
    const blocks = [];
    for (const k of [0, 1, 2, 3]) blocks.push({ name: '弃牌' + k, r: disc[k] });
    allStrips.forEach((r, i) => blocks.push({ name: '展区' + i, r }));
    blocks.push({ name: '控制台', r: L.console });
    blocks.push({ name: '手牌', r: hand });
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        assert.ok(!hit(blocks[i].r, blocks[j].r), `${blocks[i].name} 与 ${blocks[j].name} 重叠 -> ${JSON.stringify(blocks[i].r)} vs ${JSON.stringify(blocks[j].r)}`);
      }
      for (const k of [0, 1, 2, 3]) {
        assert.ok(!hit(blocks[i].r, cards[k]), `${blocks[i].name} 与头像卡 ${k} 重叠`);
      }
    }

    // 门前弃牌：自己居中贴在手牌正上方；其余三家各占自家区域，互不交叉
    const selfD = disc[0];
    assert.ok(Math.abs(selfD.x + selfD.w / 2 - L.handCenterX) < 2, '自己弃牌应摆在手牌正上方居中');
    assert.ok(selfD.y + selfD.h <= L.handTop && selfD.y + selfD.h >= L.handTop - 14, '自己弃牌应贴近手牌上沿');
    const d3 = disc[3], d2 = disc[2], d1 = disc[1];
    assert.ok(d3.x >= L.strips[3].x0 - 0.5 && d3.x + d3.w <= L.strips[3].x1 + 0.5, '钟山弃牌应在左侧自家区域');
    assert.ok(d2.x >= L.strips[2].x0 - 0.5 && d2.x + d2.w <= L.strips[2].x1 + 0.5, '玄武弃牌应在右侧自家区域');
    assert.ok(d1.x >= L.strips[1].x0 - 0.5 && d1.x + d1.w <= L.strips[1].x1 + 0.5, '秦淮弃牌应在右侧自家区域');
    assert.ok(d2.y + d2.h <= d1.y, '上下两家弃牌不得交叉');
    assert.ok(d3.y > strips[3].y + strips[3].h - 0.5, '钟山弃牌应在副露下方');
    assert.ok(d2.y > strips[2].y + strips[2].h - 0.5, '玄武弃牌应在副露下方');
    assert.ok(d1.y + d1.h <= strips[1].y + 0.5, '秦淮弃牌应在副露上方');
    for (const k of [0, 1, 2, 3]) {
      assert.ok(disc[k].x >= 0 && disc[k].x + disc[k].w <= W && disc[k].y >= 0 && disc[k].y + disc[k].h <= H, `弃牌区 ${k} 超出画布`);
    }

    // 牌墙不与头像、手牌、展区、弃牌重叠
    const topWall = { x: L.cx - 7 * L.wallW * 0.88 - L.wallW / 2, y: L.wallTopY, w: 14 * L.wallW * 0.88 + L.wallW, h: L.wallH };
    const sideH = 8 * L.wallH * 0.86;
    const leftWall = { x: L.wallLX, y: H * 0.15, w: L.wallW, h: sideH };
    const rightWall = { x: L.wallRX, y: H * 0.15, w: L.wallW, h: sideH };
    for (const wall of [topWall, leftWall, rightWall]) {
      for (const b of blocks) assert.ok(!hit(wall, b.r), `牌墙 ${JSON.stringify(wall)} 与 ${b.name} 重叠`);
      for (const k of [0, 1, 2, 3]) assert.ok(!hit(wall, cards[k]), `牌墙 ${JSON.stringify(wall)} 与头像卡 ${k} 重叠`);
    }
  });
}

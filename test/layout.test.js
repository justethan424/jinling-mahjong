/* 牌桌布局回归测试：头像卡、手牌、四家弃牌河、信息台、副露/花牌展区、牌墙互不遮挡 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');

global.window = global;
global.MahjongRules = { tileName: (t) => '牌' + t };
global.MahjongTiles = { drawTile() {}, roundRect() {} };
require('../public/table.js');

const computeLayout = global.MahjongTable.computeLayout;
const layoutDiscards = global.MahjongTable.layoutDiscards;

function hit(a, b) {
  const tol = 1.5;
  return a.x < b.x + b.w - tol && a.x + a.w > b.x + tol && a.y < b.y + b.h - tol && a.y + a.h > b.y + tol;
}

const SIZES = [
  { name: '844x390 手机横屏', W: 844, H: 390, ui: { topInset: 38, toolsLeft: 790 } },
  { name: '915x412 长屏手机', W: 915, H: 412, ui: { topInset: 40, toolsLeft: 860 } },
  { name: '800x360 小屏', W: 800, H: 360, ui: { topInset: 36, toolsLeft: 748 } },
  { name: '1100x495 大屏', W: 1100, H: 495, ui: { topInset: 0, toolsLeft: 1050 } },
];

for (const cfg of SIZES) {
  test(`布局无遮挡：${cfg.name}`, () => {
    const { W, H, ui } = cfg;
    const L = computeLayout(W, H, ui);

    // 头像卡四角
    const cards = {};
    for (const k of [0, 1, 2, 3]) cards[k] = { x: L.avatars[k].x, y: L.avatars[k].y, w: L.cw, h: L.CH };
    for (const k of [0, 1, 2, 3]) {
      const c = cards[k];
      assert.ok(c.x >= 0 && c.x + c.w <= W, `头像卡 ${k} 超出画布`);
      assert.ok(c.y >= 0 && c.y + c.h <= H, `头像卡 ${k} 超出画布`);
      if (k === 0 || k === 3) assert.ok(c.y >= ui.topInset, `头像卡 ${k} 被顶部 HUD 遮挡`);
      const t = { x: ui.toolsLeft, y: 0, w: W - ui.toolsLeft, h: H };
      assert.ok(!hit(c, t), `头像卡 ${k} 与右侧工具栏重叠`);
    }
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      assert.ok(!hit(cards[i], cards[j]), `头像卡 ${i} 与 ${j} 重叠`);
    }

    // 手牌
    const hand = { x: L.handX, y: L.handTop, w: L.handWidth, h: L.th };
    assert.ok(hand.x >= 0 && hand.x + hand.w <= W && hand.y + hand.h <= H, '手牌超出画布');
    for (const k of [0, 1, 2, 3]) assert.ok(!hit(cards[k], hand), `手牌与头像卡 ${k} 重叠`);

    // 信息台
    const con = L.console;
    assert.ok(con.w === con.h, '信息台应为正方形');
    assert.ok(con.x >= 0 && con.x + con.w <= ui.toolsLeft, '信息台超出可用区域');
    assert.ok(con.y >= 0 && con.y + con.h <= H, '信息台超出画布');

    // 四家弃牌河（固定 2×6 格）
    const rivers = {};
    for (const k of [0, 1, 2, 3]) {
      const r = L.rivers[k];
      rivers[k] = { x: r.x0, y: r.y0, w: r.w, h: r.h };
      assert.equal(r.cols * r.rows, 12, `弃牌河 ${k} 应容纳 12 张牌`);
      assert.ok(rivers[k].x >= 0 && rivers[k].x + rivers[k].w <= ui.toolsLeft, `弃牌河 ${k} 超出可用区域`);
      assert.ok(rivers[k].y >= 0 && rivers[k].y + rivers[k].h <= H, `弃牌河 ${k} 超出画布`);
    }
    // 弃牌河围在信息台四周，彼此不交叉
    assert.ok(rivers[2].y + rivers[2].h <= con.y + 0.5, '上家弃牌河应位于信息台正上方');
    assert.ok(rivers[0].y >= con.y + con.h - 0.5, '自家弃牌河应位于信息台正下方');
    assert.ok(rivers[3].x + rivers[3].w <= con.x + 0.5, '左家弃牌河应位于信息台左侧');
    assert.ok(rivers[1].x >= con.x + con.w - 0.5, '右家弃牌河应位于信息台右侧');
    assert.ok(Math.abs(rivers[0].x + rivers[0].w / 2 - con.cx) < 1.5, '自家弃牌河应与信息台同轴');
    assert.ok(Math.abs(rivers[2].x + rivers[2].w / 2 - con.cx) < 1.5, '对家弃牌河应与信息台同轴');
    assert.ok(Math.abs(rivers[1].y + rivers[1].h / 2 - con.cy) < 1.5, '右家弃牌河应与信息台同轴');
    assert.ok(Math.abs(rivers[3].y + rivers[3].h / 2 - con.cy) < 1.5, '左家弃牌河应与信息台同轴');
    assert.ok(rivers[0].y + rivers[0].h <= L.handTop + 0.5, '自家弃牌河不应压到手牌');
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      assert.ok(!hit(rivers[i], rivers[j]), `弃牌河 ${i} 与 ${j} 交叉混杂`);
      assert.ok(!hit(rivers[i], con), `弃牌河 ${i} 压住信息台`);
    }

    // 弃牌落点：12 张全部落在自家河内且互不重叠；上下竖放、左右横放（一头对自己一头对对家）
    for (const k of [0, 1, 2, 3]) {
      const tiles = Array.from({ length: 12 }, (_, i) => i);
      const placed = layoutDiscards(tiles, L.rivers[k], L.dw, L.dh, L.discGap);
      assert.equal(placed.length, 12);
      const land = (k === 1 || k === 3);
      for (const t of placed) {
        if (land) {
          assert.equal(t.rot, Math.PI / 2, `左右家弃牌 ${k} 应横放`);
          assert.ok(Math.abs(t.cellW - L.dh) < 0.5 && Math.abs(t.cellH - L.dw) < 0.5, '横放弃牌格子尺寸不对');
        } else {
          assert.equal(t.rot, 0, `上下家弃牌 ${k} 应竖放`);
          assert.ok(Math.abs(t.cellW - L.dw) < 0.5 && Math.abs(t.cellH - L.dh) < 0.5, '竖放弃牌格子尺寸不对');
        }
        assert.ok(t.cellX >= rivers[k].x - 0.5 && t.cellX + t.cellW <= rivers[k].x + rivers[k].w + 0.5, `弃牌 ${k} 横向越界`);
        assert.ok(t.cellY >= rivers[k].y - 0.5 && t.cellY + t.cellH <= rivers[k].y + rivers[k].h + 0.5, `弃牌 ${k} 纵向越界`);
      }
      for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
        assert.ok(!hit({ x: placed[i].cellX, y: placed[i].cellY, w: placed[i].cellW, h: placed[i].cellH },
          { x: placed[j].cellX, y: placed[j].cellY, w: placed[j].cellW, h: placed[j].cellH }), `弃牌河 ${k} 内牌张重叠`);
      }
    }

    // 副露 / 花牌展区（按最多 3 行计算）
    const stripH = 3 * (L.sh + 3) - 3;
    const strips = {};
    for (const k of [0, 1, 2, 3]) {
      const z = L.strips[k];
      strips[k] = z.dir === 'up'
        ? { x: z.x0, y: z.bottom - stripH, w: z.x1 - z.x0, h: stripH }
        : { x: z.x0, y: z.top, w: z.x1 - z.x0, h: stripH };
      assert.ok(z.x1 > z.x0 + 40, `展区 ${k} 宽度不足`);
      assert.ok(!hit(strips[k], con), `展区 ${k} 压住信息台`);
      assert.ok(!hit(strips[k], hand), `展区 ${k} 压住手牌`);
      for (let r = 0; r < 4; r++) {
        assert.ok(!hit(strips[k], rivers[r]), `展区 ${k} 与弃牌河 ${r} 重叠`);
        assert.ok(!hit(strips[k], cards[r]), `展区 ${k} 与头像卡 ${r} 重叠`);
      }
      assert.ok(strips[k].x >= 0 && strips[k].x + strips[k].w <= ui.toolsLeft, `展区 ${k} 超出可用区域`);
    }
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      assert.ok(!hit(strips[i], strips[j]), `展区 ${i} 与展区 ${j} 重叠`);
    }
    // 左右两列展区互不交叠
    assert.ok(strips[3].y + strips[3].h <= strips[0].y + 0.5, '钟山展区应在上、自家展区在下');
    assert.ok(strips[2].y + strips[2].h <= strips[1].y + 0.5, '玄武展区应在上、秦淮展区在下');

    // 牌墙：位于对家弃牌河上方，且在画布内
    const wall = { x: L.cx - con.w / 2, y: L.wallTopY, w: con.w, h: L.wallH };
    assert.ok(wall.y >= 0, '牌墙超出画布顶部');
    assert.ok(wall.y + wall.h <= rivers[2].y + 0.5, '牌墙压住对家弃牌河');
  });
}

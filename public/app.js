/* 金陵麻将前端主控（纯本地离线 · 人机对战） */
(function () {
  'use strict';
  const R = window.MahjongRules;
  const E = window.MahjongEngine;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const STORE = {
    name: 'nj_mj_name', rules: 'nj_mj_rules', sound: 'nj_mj_sound', history: 'nj_mj_history',
  };
  const load = (key, def) => {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  };
  const save = (key, val) => { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} };

  // 旧版本地缓存里可能存着旧的 aiThinkMs，这里不让它覆盖新的默认节奏（约 1 秒/步）
  const savedRules = load(STORE.rules, {});
  delete savedRules.aiThinkMs;
  let rules = E.sanitizeRules(Object.assign({}, R.DEFAULT_RULES, savedRules));
  let soundOn = load(STORE.sound, true);
  let currentState = null;
  let table = null;
  let roomRef = null;
  let shownSettlementKey = null;
  let installPrompt = null;
  let lastEventSeq = 0;
  let lastEventRound = '';
  let autoNextTimer = null;
  let autoNextTick = null;
  let autoNextAt = 0;
  const AUTO_NEXT_MS = 6000;

  function toast(msg, ms) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), ms || 2200);
  }

  let audioCtx = null;
  function playSound(kind) {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const now = audioCtx.currentTime;
      if (kind === 'hu') {
        [523, 659, 784, 1046].forEach((f, i) => {
          const o = audioCtx.createOscillator(), g = audioCtx.createGain();
          o.type = 'sine'; o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, now + i * 0.09);
          g.gain.exponentialRampToValueAtTime(0.14, now + i * 0.09 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.35);
          o.connect(g); g.connect(audioCtx.destination);
          o.start(now + i * 0.09); o.stop(now + i * 0.09 + 0.36);
        });
      } else {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(kind === 'kong' ? 320 : 480, now);
        o.frequency.exponentialRampToValueAtTime(120, now + 0.07);
        g.gain.setValueAtTime(0.16, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(now); o.stop(now + 0.09);
      }
    } catch (e) {}
  }

  /* ---------- 语音播报（安卓原生 TTS 优先，浏览器回退 Web Speech） ---------- */
  let lastSpokenAt = 0;
  function speak(text) {
    if (!soundOn || !text) return;
    const now = Date.now();
    if (now - lastSpokenAt < 180) return;
    lastSpokenAt = now;
    try {
      if (window.AndroidTTS && typeof window.AndroidTTS.speak === 'function') {
        window.AndroidTTS.speak(text);
        return;
      }
    } catch (e) {}
    try {
      if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
        const u = new window.SpeechSynthesisUtterance(text);
        u.lang = 'zh-CN';
        u.rate = 1.15;
        u.pitch = 1.0;
        u.volume = 1;
        const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
        const zh = voices.find(v => /zh[-_]CN|cmn/i.test(v.lang)) || voices.find(v => /^zh/i.test(v.lang));
        if (zh) u.voice = zh;
        window.speechSynthesis.speak(u);
      }
    } catch (e) {}
  }

  function tileSpeech(tile) {
    if (tile >= 27 && tile <= 30) return R.tileName(tile) + '风';
    return R.tileName(tile);
  }

  // 事件流驱动的声音与语音播报（打牌、碰、杠、胡）
  function handleEvents(state) {
    const evs = state.events || [];
    const roundKey = state.roomId + '|' + state.roundNo;
    if (roundKey !== lastEventRound) { lastEventRound = roundKey; lastEventSeq = 0; }
    for (const ev of evs) {
      if (ev.seq <= lastEventSeq) continue;
      lastEventSeq = ev.seq;
      if (ev.type === 'play') {
        playSound('play');
        speak(tileSpeech(ev.tile));
      } else if (ev.type === 'pong') {
        playSound('kong');
        speak('碰');
      } else if (ev.type === 'kong') {
        playSound('kong');
        speak('杠');
      } else if (ev.type === 'hu') {
        playSound('hu');
        const ws = state.settlement;
        speak(ws && ws.winType === 'zimo' ? '自摸' : '胡牌');
      }
    }
  }

  function clearAutoNext() {
    if (autoNextTimer) { clearTimeout(autoNextTimer); autoNextTimer = null; }
    if (autoNextTick) { clearInterval(autoNextTick); autoNextTick = null; }
  }

  function startNextRound() {
    if (!roomRef) return;
    clearAutoNext();
    closeModal('settlement-modal');
    try {
      shownSettlementKey = null;
      lastEventSeq = 0;
      table.clearSelection();
      E.startGame(roomRef);
    } catch (e) { toast(e.message); }
  }

  // 结算（含荒庄）后倒计时自动进入下一局
  function scheduleAutoNext() {
    clearAutoNext();
    autoNextAt = Date.now() + AUTO_NEXT_MS;
    const tip = $('auto-next-tip');
    const update = () => {
      const left = Math.max(0, Math.ceil((autoNextAt - Date.now()) / 1000));
      if (tip) tip.textContent = `${left} 秒后自动开始下一局`;
    };
    update();
    autoNextTick = setInterval(update, 200);
    autoNextTimer = setTimeout(() => {
      clearAutoNext();
      if (roomRef && currentState && currentState.phase === 'ended') startNextRound();
    }, AUTO_NEXT_MS);
  }

  function showView(id) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    $(id).classList.add('active');
    if (id === 'game-view' && table) setTimeout(() => table.resize(), 30);
  }
  function openModal(id) { $(id).classList.add('open'); }
  function closeModal(id) { $(id).classList.remove('open'); }

  function getNickname() {
    let name = ($('nickname').value || '').trim();
    if (!name) { name = '牌友' + Math.floor(Math.random() * 900 + 100); $('nickname').value = name; }
    save(STORE.name, name);
    return name;
  }

  function rulesSummary(r) {
    return `硬花 20 张（中发白+四季花梅兰竹菊） · 软花（风对/缺一门/压档边枝独占） · ` +
      `${r.flowerDouble ? '砸2' : '不砸2'} · 跑花 ${r.runFlowers} · 每花 ${r.pointsPerFlower} 分 · ` +
      `非门清小胡≥${r.minHardFlowers}硬花 · ${r.missingSuit ? '必须缺一门' : '不限花色'} · ` +
      `${r.pair258 ? '258 将' : '任意将'} · ${r.allowSevenPairs ? '允许七对' : '禁七对'} · ` +
      `${r.flowerSetBonus ? '成套加花' : '无成套加分'}`;
  }

  function renderRulesPreview() {
    $('rules-preview').innerHTML =
      `<b>当前生效规则</b>（点击「规则说明」查看完整口径）<br>` +
      `144 张含 20 张硬花 · 不可吃 · ${rulesSummary(rules)}`;
  }

  function renderCurrentRules() {
    $('rules-current').innerHTML = `<b>当前生效规则</b><div>${rulesSummary(rules)}</div>`;
  }

  function syncRuleInputs() {
    document.querySelectorAll('[data-rule]').forEach(el => {
      const k = el.dataset.rule;
      if (el.type === 'checkbox') el.checked = !!rules[k];
      else el.value = rules[k];
    });
    renderRulesPreview();
    renderCurrentRules();
  }

  function openRulesModal(withSettings) {
    $('rules-modal-title').textContent = withSettings ? '南京麻将规则与设置' : '南京麻将规则说明';
    $('rules-settings').style.display = withSettings ? '' : 'none';
    $('rules-modal').querySelector('.modal-foot').style.display = withSettings ? '' : 'none';
    syncRuleInputs();
    openModal('rules-modal');
    if (withSettings) setTimeout(() => $('rules-settings').scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  function onState(state) {
    currentState = state;
    if (!$('game-view').classList.contains('active')) showView('game-view');
    table.setState(state);
    $('hud-room').textContent = '人机对战';
    $('hud-round').textContent = `第 ${state.roundNo} 局 · 余 ${state.wallLeft} 张`;
    $('btn-sound').textContent = soundOn ? '🔊' : '🔇';
    renderActions(state);

    handleEvents(state);
    if (state.phase === 'ended' && state.settlement) {
      const key = state.roundNo + ':' + state.settlement.timestamp;
      if (shownSettlementKey !== key) {
        shownSettlementKey = key;
        renderSettlement(state.settlement, state.players);
        openModal('settlement-modal');
        saveHistory(state.settlement, state.roomId);
        scheduleAutoNext();
      } else if (!autoNextTimer) {
        scheduleAutoNext();
      }
    }
  }

  function renderActions(state) {
    const bar = $('action-bar');
    const box = $('action-buttons');
    const status = $('action-status');
    const a = state.myActions || {};
    box.innerHTML = '';
    let hasBtn = false;
    const addBtn = (label, cls, handler, disabled) => {
      hasBtn = true;
      const b = document.createElement('button');
      b.className = 'act-btn ' + (cls || '');
      b.textContent = label;
      if (disabled) b.disabled = true;
      b.onclick = handler;
      box.appendChild(b);
    };
    // 只有需要玩家决策时才在桌面中央（信息台上方）弹出提示与按钮；
    // 其余时间隐藏，保证信息台与各家门前弃牌完全可见
    const finish = () => { bar.classList.toggle('hidden', !hasBtn); };

    if (state.phase === 'ended') {
      status.textContent = '本局结束，查看结算明细';
      finish();
      return;
    }
    if (a.canPass) {
      const tileName = R.tileName(a.tile);
      status.textContent = `${state.players[a.from] ? state.players[a.from].name : ''} 打出 ${tileName}，请选择响应`;
      if (a.canHu) addBtn('胡 ' + tileName, 'hu', () => sendAction({ action: 'hu', claimType: 'hu' }));
      if (a.canKong) addBtn('杠 ' + tileName, 'kong', () => sendAction({ action: 'kong', claimType: 'kong', tile: a.tile }));
      if (a.canPong) addBtn('碰 ' + tileName, 'primary', () => sendAction({ action: 'pong', claimType: 'pong', tile: a.tile }));
      addBtn('过', '', () => sendAction({ action: 'pass' }));
      finish();
      return;
    }
    if (a.canPlay) {
      const sel = table && table.selectedTile;
      status.textContent = sel !== null && sel !== undefined
        ? `已选 ${R.tileName(sel)} · 再点即出`
        : '轮到你出牌 · 点击选牌';
      if (a.canHuSelf) addBtn('自摸胡', 'hu', () => sendAction({ action: 'hu', claimType: 'zimo' }));
      (a.canKong || []).forEach(sa => addBtn(sa.name, 'kong', () => sendAction({ action: 'kong', claimType: sa.type, tile: sa.tile })));
      addBtn(sel !== null && sel !== undefined ? '打出 ' + R.tileName(sel) : '打出', 'primary',
        () => {
          if (sel === null || sel === undefined) return toast('请先点选一张手牌');
          sendAction({ action: 'play', tile: sel });
        }, sel === null || sel === undefined);
      finish();
      return;
    }
    if (state.pending && state.pending.seats && state.pending.seats.length) {
      status.textContent = '等待其他玩家响应…';
    } else {
      const p = state.players[state.turn];
      status.textContent = `${p ? p.name : ''} 思考中…`;
    }
    finish();
  }

  function sendAction(payload) {
    if (!roomRef) return;
    try {
      E.applyAction(roomRef, 0, payload);
      table.clearSelection();
    } catch (e) { toast(e.message); }
  }

  function saveHistory(s, roomId) {
    const list = load(STORE.history, []);
    list.unshift({
      roomId, roundNo: s.roundNo, type: s.type,
      winnerName: s.winnerName || '', winTileName: s.winTileName || '',
      totalFlowers: s.totalFlowers || 0, winPoints: s.winPoints || 0,
      winType: s.winType || '', patterns: (s.patterns || []).map(p => p.name),
      at: s.timestamp,
    });
    save(STORE.history, list.slice(0, 40));
  }

  function renderKanSection(s, players) {
    const rows = (s.kanRecords || []).map(k =>
      `<div class="kan-row">${esc(players[k.from] ? players[k.from].name : '玩家' + k.from)} → ${esc(players[k.to] ? players[k.to].name : '玩家' + k.to)}：${esc(k.type)} ${esc(R.tileName(k.tile))}，${k.amount} 分</div>`);
    return `<div class="settle-section"><h3>杠分流水（即时结算）</h3>${rows.length ? rows.join('') : '<div class="kan-row">本局无杠分</div>'}</div>`;
  }

  function renderRulesFooter(s) {
    const r = s.rulesSnapshot;
    if (!r) return '';
    return `<div class="settle-section"><h3>本局生效规则</h3><div class="rules-mini">${esc(rulesSummary(r))}</div></div>`;
  }

  function renderSettlement(s, players) {
    const body = $('settle-body');
    $('settle-title').textContent = s.type === 'hu' ? `第 ${s.roundNo} 局 · 胡牌结算` : `第 ${s.roundNo} 局 · 荒庄`;

    if (s.type !== 'hu') {
      body.innerHTML = `<div class="settle-draw">牌墙摸尽，本局荒庄<br><small>牌分不变，杠分已即时结算</small></div>` +
        renderKanSection(s, players) + renderScoreTable(s, players) + renderRulesFooter(s);
      return;
    }

    const groups = (s.groups || []).map(g =>
      `<span class="tile-group"><i>${esc(g.type)}</i>${esc(g.text)}</span>`).join('');
    const hardList = (s.flowerItems || []).length
      ? (s.flowerItems || []).map(n => `<span class="pattern-chip">${esc(n)}</span>`).join('')
      : '<span class="pattern-chip">无</span>';
    const hardBonusRows = (s.hardBonusItems || []).map(p =>
      `<tr><td>${esc(p.name)}（成套硬花）</td><td>+${p.flowers} 花</td></tr>`).join('');
    const softRows = (s.softItems || []).map(p =>
      `<tr><td>${esc(p.name)}（软花）</td><td>+${p.flowers} 花</td></tr>`).join('');
    const patternRows = (s.patternItems || []).map(p =>
      `<tr><td>${esc(p.name)}</td><td>+${p.flowers} 花</td></tr>`).join('');
    const payText = s.winType === 'zimo'
      ? `自摸：其余三家各付 ${s.winPoints} 分`
      : `点炮：${esc(s.loserName || '')} 独付 ${s.winPoints} 分`;
    const transferRows = (s.transfers || []).map(t =>
      `<div class="kan-row">${esc(players[t.from] ? players[t.from].name : '玩家' + t.from)} → ${esc(players[t.to] ? players[t.to].name : '玩家' + t.to)}：${esc(t.reason)} ${t.amount} 分</div>`).join('');

    body.innerHTML = `
      <div class="settle-hero">
        <div class="settle-winner">${esc(s.winnerName)} ${s.winType === 'zimo' ? '自摸胡牌' : '胡 ' + esc(s.loserName || '') + ' 打出的牌'}</div>
        <div class="settle-winrow">
          <span class="big-tile">${esc(s.winTileName)}</span>
          <span class="flower-count">${s.totalFlowers}<em>花</em></span>
        </div>
        <div class="settle-formula">${esc(s.totalFormula)} · ${payText}</div>
      </div>
      <div class="settle-section">
        <h3>胡牌拆解（4 面子 + 1 将 / 七对）</h3>
        <div class="group-list">${groups}</div>
        <div class="settle-sub">手牌：${esc(s.handText)}</div>
      </div>
      <div class="settle-section">
        <h3>硬花明细（${s.hardCount} 张）</h3>
        <div class="pattern-list">${hardList}</div>
        <table class="detail-table"><tbody>${hardBonusRows}
          <tr class="detail-total"><td>硬花小计</td><td>${s.hardCount} 张${s.hardBonus ? ' + 成套 ' + s.hardBonus + ' 花' : ''}</td></tr>
        </tbody></table>
      </div>
      <div class="settle-section">
        <h3>软花与花数计算公式</h3>
        <table class="detail-table"><tbody>${softRows}
          <tr><td>软花小计</td><td>${s.softTotal} 花</td></tr>
          <tr class="detail-total"><td>花数公式</td><td>${esc(s.hardFormula)}</td></tr>
        </tbody></table>
      </div>
      <div class="settle-section">
        <h3>番型与跑花（${s.patternTotal + s.runTotal} 花）</h3>
        <table class="detail-table"><tbody>${patternRows}
          <tr class="detail-total"><td>合计</td><td>${esc(s.totalFormula)}</td></tr>
        </tbody></table>
      </div>
      ${renderKanSection(s, players)}
      <div class="settle-section"><h3>胡牌支付明细</h3>${transferRows || '<div class="kan-row">无</div>'}</div>
      ${renderScoreTable(s, players)}
      ${renderRulesFooter(s)}
      <div class="scroll-hint">↓ 向下滚动查看完整花数拆解、杠分与输赢明细</div>`;
  }

  function renderScoreTable(s, players) {
    const rows = (players || []).map((p, i) => {
      const delta = (s.roundScores && s.roundScores[i] !== undefined) ? s.roundScores[i] : 0;
      const total = (s.scores && s.scores[i] !== undefined) ? s.scores[i] : p.score;
      const cls = delta > 0 ? 'pos' : (delta < 0 ? 'neg' : '');
      return `<tr><td>${esc(p.name)}</td><td class="${cls}">${delta > 0 ? '+' : ''}${delta}</td><td>${total > 0 ? '+' : ''}${total}</td></tr>`;
    }).join('');
    return `<div class="settle-section"><h3>本局输赢与累计分</h3>
      <table class="score-table"><thead><tr><th>玩家</th><th>本局</th><th>累计</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderHistory() {
    const list = load(STORE.history, []);
    $('history-body').innerHTML = list.length
      ? list.map(h => `<div class="history-item"><b>${esc(h.type === 'hu' ? h.winnerName + ' 胡 ' + h.winTileName + '（' + (h.winType === 'zimo' ? '自摸' : '点炮') + '）' : '荒庄')}</b>` +
        (h.type === 'hu' ? ` · ${h.totalFlowers} 花 / ${h.winPoints} 分 · ${esc((h.patterns || []).join(' + '))}` : '') +
        `<br><small>第 ${h.roundNo} 局 · ${new Date(h.at).toLocaleString('zh-CN')}</small></div>`).join('')
      : '<p style="color:var(--muted);font-size:13px">暂无对局记录，快开一局吧</p>';
  }

  function renderListen() {
    const s = currentState;
    if (!s || !s.players || !s.players[s.mySeat]) return toast('请先进入牌桌');
    const me = s.players[s.mySeat];
    const need = 13 - me.melds.length * 3;
    if (me.hand.length !== need) {
      $('listen-body').innerHTML = `<p style="font-size:13px;color:var(--muted)">当前手牌 ${me.hand.length} 张，打出一张剩 ${need} 张时可查看听牌。</p>`;
    } else {
      const waits = R.getWaits(me.hand, me.melds, s.rules, me.flowers);
      $('listen-body').innerHTML = waits.length
        ? `<p style="font-size:13px;color:var(--gold-soft)">当前听 ${waits.length} 种牌：</p>` + waits.map(w => `<span class="listen-wait">${R.tileName(w)}</span>`).join('')
        : '<p style="font-size:13px;color:var(--muted)">尚未听牌，继续做牌</p>';
    }
    openModal('listen-modal');
  }

  function doAI() {
    clearAutoNext();
    if (roomRef) E.destroyRoom(roomRef.id);
    const d = E.createRoom(getNickname(), rules, 3);
    roomRef = d.room;
    shownSettlementKey = null;
    lastEventSeq = 0;
    lastEventRound = '';
    showView('game-view');
    E.startGame(roomRef);
  }

  function backToLobby() {
    clearAutoNext();
    if (roomRef) {
      E.destroyRoom(roomRef.id);
      roomRef = null;
    }
    currentState = null;
    shownSettlementKey = null;
    closeModal('settlement-modal');
    showView('lobby');
  }

  function bindEvents() {
    $('nickname').value = load(STORE.name, '');
    $('btn-ai').onclick = () => { try { doAI(); } catch (e) { toast(e.message); } };
    $('btn-rules').onclick = () => openRulesModal(false);
    $('btn-rule-setup').onclick = () => openRulesModal(true);
    $('btn-rules-ingame').onclick = () => openRulesModal(true);
    $('btn-history').onclick = () => { renderHistory(); openModal('history-modal'); };
    $('btn-save-rules').onclick = () => {
      document.querySelectorAll('[data-rule]').forEach(el => {
        const k = el.dataset.rule;
        rules[k] = el.type === 'checkbox' ? el.checked : Number(el.value);
      });
      rules = E.sanitizeRules(rules);
      save(STORE.rules, rules);
      syncRuleInputs();
      closeModal('rules-modal');
      toast('规则已保存，新对局生效');
    };
    $('btn-reset-rules').onclick = () => { rules = Object.assign({}, R.DEFAULT_RULES); save(STORE.rules, rules); syncRuleInputs(); };
    $('btn-sound').onclick = () => {
      soundOn = !soundOn;
      save(STORE.sound, soundOn);
      $('btn-sound').textContent = soundOn ? '🔊' : '🔇';
      if (!soundOn) {
        try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
        try { if (window.AndroidTTS && window.AndroidTTS.stop) window.AndroidTTS.stop(); } catch (e) {}
      }
    };
    $('btn-listen').onclick = renderListen;
    $('btn-flow').onclick = () => {
      const evs = (currentState && currentState.events) || [];
      $('flow-body').innerHTML = evs.length
        ? evs.slice(-40).reverse().map(e => `<div class="kan-row">${esc(e.text || '')}</div>`).join('')
        : '<p style="font-size:13px;color:var(--muted)">暂无对局流水</p>';
      openModal('flow-modal');
    };
    $('btn-install').onclick = async () => {
      if (!installPrompt) return toast('请在浏览器菜单中选择「添加到主屏幕」');
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      $('btn-install').hidden = true;
    };
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      installPrompt = e;
      $('btn-install').hidden = false;
    });
    $('btn-back').onclick = backToLobby;
    $('btn-next-round').onclick = () => startNextRound();
    $('btn-close-settle').onclick = () => closeModal('settlement-modal');
    $('btn-settle-lobby').onclick = () => { closeModal('settlement-modal'); backToLobby(); };
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeModal(b.dataset.close));
    document.querySelectorAll('.modal-backdrop').forEach(m => m.addEventListener('click', e => { if (e.target === m) m.classList.remove('open'); }));

    const canvas = $('table');
    table = new window.MahjongTable(canvas, {
      onSelectTile: () => { if (currentState) renderActions(currentState); },
      onPlayTile: (tile) => {
        if (currentState && currentState.myActions && currentState.myActions.canPlay) sendAction({ action: 'play', tile });
      },
    });

    E.setUpdateHook((room) => {
      if (room === roomRef) onState(E.getVisibleState(room, 0));
    });
  }

  function checkOrientation() {
    const tip = $('rotate-tip');
    if (!tip) return;
    const portraitPhone = window.matchMedia('(orientation: portrait)').matches &&
      window.matchMedia('(pointer: coarse)').matches;
    tip.hidden = !portraitPhone;
  }

  function init() {
    bindEvents();
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', () => setTimeout(checkOrientation, 120));
    syncRuleInputs();
    $('btn-sound').textContent = soundOn ? '🔊' : '🔇';
    const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    if (!isNative && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    // 调试入口：?autostart=1 直接进入人机对局
    if (/[?&]autostart=1/.test(location.search)) { try { doAI(); } catch (e) {} }
  }

  init();
})();

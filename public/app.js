/* 金陵麻将前端主控 */
(function () {
  'use strict';
  const R = window.MahjongRules;
  const $ = (id) => document.getElementById(id);

  const STORE = {
    name: 'nj_mj_name', rules: 'nj_mj_rules', sound: 'nj_mj_sound', history: 'nj_mj_history',
    session: 'nj_mj_session', server: 'nj_mj_server',
  };
  const load = (key, def) => {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  };
  const save = (key, val) => { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} };

  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  let serverBase = (load(STORE.server, '') || '').replace(/\/+$/, '');
  let installPrompt = null;

  function appOrigin() { return serverBase || location.origin; }
  function checkOrientation() {
    const tip = $('rotate-tip');
    if (!tip) return;
    const portraitPhone = window.matchMedia('(orientation: portrait)').matches &&
      window.matchMedia('(pointer: coarse)').matches && isNative;
    tip.hidden = !portraitPhone;
  }

  let rules = Object.assign({}, R.DEFAULT_RULES, load(STORE.rules, {}));
  let soundOn = load(STORE.sound, true);
  let session = load(STORE.session, null);
  let currentState = null;
  let table = null;
  let es = null;
  let pollTimer = null;
  let shownSettlementKey = null;

  function toast(msg, ms) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), ms || 2200);
  }

  async function api(path, data) {
    const res = await fetch(serverBase + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    });
    let body;
    try { body = await res.json(); } catch (e) { throw new Error('服务响应异常'); }
    if (!res.ok || body.error) throw new Error(body.error || '请求失败');
    return body;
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

  function renderRulesPreview() {
    const on = [];
    if (rules.missingSuit) on.push('缺一门');
    if (rules.pair258) on.push('258 将');
    if (rules.allowSevenPairs) on.push('七对');
    if (!rules.allowKong) on.push('禁止杠');
    if (rules.flowerSetBonus) on.push('花牌成套加分');
    $('rules-preview').innerHTML = `<b>当前规则</b>：144 张含 8 花 · 不可吃 · 可碰/杠 · 每花 ${rules.pointsPerFlower} 分 · 起胡 ${rules.minFlowers} 花` +
      (on.length ? '<br>已开启：' + on.join(' / ') : '<br>开关：全部默认（可点击「规则设置」自定义）');
  }

  function syncRuleInputs() {
    document.querySelectorAll('[data-rule]').forEach(el => {
      const k = el.dataset.rule;
      if (el.type === 'checkbox') el.checked = !!rules[k];
      else el.value = rules[k];
    });
    renderRulesPreview();
  }

  function startSession(data) {
    session = { roomId: data.roomId, seat: data.seat, token: data.token };
    save(STORE.session, session);
    shownSettlementKey = null;
    if (data.state && data.state.phase === 'waiting') {
      showWaiting(data.state);
    } else {
      showView('game-view');
      connect(data.state);
    }
  }

  function showWaiting(state) {
    showView('waiting');
    $('waiting-room-code').textContent = state.roomId;
    $('waiting-seats').innerHTML = state.players.map((p, i) =>
      `<div class="seat-item"><span>${p.name}${i === 0 ? '（房主）' : ''}</span><span class="seat-tag">${p.isAI ? 'AI 补位' : '已就绪'}</span></div>`
    ).join('');
    $('btn-start-game').style.display = session.seat === 0 ? '' : 'none';
  }

  function connect(initialState) {
    stopConnection();
    if (initialState) onState(initialState);
    const url = `${serverBase}/api/events?roomId=${encodeURIComponent(session.roomId)}&token=${encodeURIComponent(session.token)}`;
    try {
      es = new EventSource(url);
      es.addEventListener('state', (e) => {
        try { onState(JSON.parse(e.data)); } catch (err) {}
      });
      es.onerror = () => { toast('连接中断，正在重连…'); };
    } catch (e) {}
    pollTimer = setInterval(async () => {
      if (es && es.readyState === EventSource.OPEN) return;
      try {
        const res = await api(`/api/state?roomId=${encodeURIComponent(session.roomId)}&token=${encodeURIComponent(session.token)}`);
        onState(res.state);
      } catch (e) {}
    }, 2500);
  }

  function stopConnection() {
    if (es) { es.close(); es = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function onState(state) {
    currentState = state;
    if (state.phase === 'waiting') { showWaiting(state); return; }
    if (!$('game-view').classList.contains('active')) showView('game-view');
    table.setState(state);
    $('hud-room').textContent = `房间 ${state.roomId}`;
    $('hud-round').textContent = `第 ${state.roundNo} 局 · 余 ${state.wallLeft} 张`;
    $('btn-sound').textContent = soundOn ? '🔊' : '🔇';
    renderActions(state);

    const prevAction = state.lastAction;
    if (prevAction && ['play', 'pong', 'kong', 'hu'].includes(prevAction.type)) {
      const key = state.roundNo + ':' + prevAction.type + ':' + (prevAction.tile || '') + ':' + (prevAction.seat || '');
      if (state.lastAction._sounded !== key) {
        state.lastAction._sounded = key;
        playSound(prevAction.type === 'hu' ? 'hu' : (prevAction.type === 'play' ? 'play' : 'kong'));
      }
    }
    if (state.phase === 'ended' && state.settlement) {
      const key = state.roundNo + ':' + state.settlement.timestamp;
      if (shownSettlementKey !== key) {
        shownSettlementKey = key;
        renderSettlement(state.settlement, state.players);
        openModal('settlement-modal');
        saveHistory(state.settlement, state.roomId);
      }
    }
  }

  function renderActions(state) {
    const box = $('action-buttons');
    const status = $('action-status');
    const a = state.myActions || {};
    box.innerHTML = '';
    const addBtn = (label, cls, handler, disabled) => {
      const b = document.createElement('button');
      b.className = 'act-btn ' + (cls || '');
      b.textContent = label;
      if (disabled) b.disabled = true;
      b.onclick = handler;
      box.appendChild(b);
    };

    if (state.phase === 'ended') {
      status.textContent = '本局结束，查看结算明细';
      return;
    }
    if (a.canPass) {
      const tileName = R.tileName(a.tile);
      status.textContent = `${state.players[a.from] ? state.players[a.from].name : ''} 打出 ${tileName}，请选择响应`;
      if (a.canHu) addBtn('胡 ' + tileName, 'hu', () => sendAction({ action: 'hu', claimType: 'hu' }));
      if (a.canKong) addBtn('杠 ' + tileName, 'kong', () => sendAction({ action: 'kong', claimType: 'kong', tile: a.tile }));
      if (a.canPong) addBtn('碰 ' + tileName, 'primary', () => sendAction({ action: 'pong', claimType: 'pong', tile: a.tile }));
      addBtn('过', '', () => sendAction({ action: 'pass' }));
      return;
    }
    if (a.canPlay) {
      const sel = table && table.selectedTile;
      status.textContent = sel !== null && sel !== undefined
        ? `已选 ${R.tileName(sel)} · 再次点击该牌或点「打出」`
        : '轮到你出牌 · 点击手牌选中';
      if (a.canHuSelf) addBtn('自摸胡', 'hu', () => sendAction({ action: 'hu', claimType: 'zimo' }));
      (a.canKong || []).forEach(sa => addBtn(sa.name, 'kong', () => sendAction({ action: 'kong', claimType: sa.type, tile: sa.tile })));
      addBtn(sel !== null && sel !== undefined ? '打出 ' + R.tileName(sel) : '打出', 'primary',
        () => {
          if (sel === null || sel === undefined) return toast('请先点选一张手牌');
          sendAction({ action: 'play', tile: sel });
        }, sel === null || sel === undefined);
      return;
    }
    if (state.pending && state.pending.seats && state.pending.seats.length) {
      status.textContent = '等待其他玩家响应…';
    } else {
      const p = state.players[state.turn];
      status.textContent = `${p ? p.name : ''} 思考中…`;
    }
  }

  async function sendAction(payload) {
    if (!session) return;
    try {
      await api('/api/game/action', Object.assign({ roomId: session.roomId, token: session.token }, payload));
      if (table) table.clearSelection();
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

  function renderSettlement(s, players) {
    const body = $('settle-body');
    $('settle-title').textContent = s.type === 'hu' ? `第 ${s.roundNo} 局 · 胡牌结算` : `第 ${s.roundNo} 局 · 荒庄`;
    if (s.type !== 'hu') {
      body.innerHTML = `<div class="settle-draw">牌墙摸尽，本局荒庄<br><small>杠分已即时结算，牌分不变</small></div>` + renderScoreTable(s, players);
      return;
    }
    const patterns = (s.patterns || []).map(p =>
      `<span class="pattern-chip">${p.name} <b>+${p.flowers} 花</b></span>`).join('');
    const flowers = (s.flowerTiles || []).map(R.tileName).join('、') || '无';
    const kans = (s.kanRecords || []).length
      ? (s.kanRecords.map(k => `<div class="kan-row">${players[k.from] ? players[k.from].name : '玩家' + k.from} → ${players[k.to] ? players[k.to].name : '玩家' + k.to}：${k.type} ${R.tileName(k.tile)}，${k.amount} 分</div>`).join(''))
      : '<div class="kan-row">本局无杠分</div>';
    body.innerHTML = `
      <div class="settle-hero">
        <div style="font-size:13px;color:var(--muted)">${s.winnerName} ${s.winType === 'zimo' ? '自摸' : '胡 ' + (s.loserName || '') + ' 打出的'}</div>
        <div class="big-tile">${s.winTileName}</div>
        <div class="flower-count">${s.totalFlowers} <em>花</em></div>
        <div style="font-size:12px;color:var(--muted)">每花 ${s.pointsPerFlower} 分 · 胡牌得分 ${s.winPoints} 分</div>
        <div class="hand-text">胡牌手牌：${s.handText}</div>
      </div>
      <div class="settle-section"><h3>番型与花数明细（共 ${s.totalFlowers} 花）</h3><div class="pattern-list">${patterns}</div></div>
      <div class="settle-section"><h3>花牌明细（${s.flowerCount} 张）</h3><div class="pattern-chip">${flowers}</div></div>
      <div class="settle-section"><h3>杠分流水</h3>${kans}</div>
      ${renderScoreTable(s, players)}`;
  }

  function renderScoreTable(s, players) {
    const rows = (players || []).map((p, i) => {
      const delta = (s.roundScores && s.roundScores[i] !== undefined) ? s.roundScores[i] : 0;
      const total = (s.scores && s.scores[i] !== undefined) ? s.scores[i] : p.score;
      const cls = delta > 0 ? 'pos' : (delta < 0 ? 'neg' : '');
      return `<tr><td>${p.name}</td><td class="${cls}">${delta > 0 ? '+' : ''}${delta}</td><td>${total > 0 ? '+' : ''}${total}</td></tr>`;
    }).join('');
    return `<div class="settle-section"><h3>本局输赢与累计分</h3>
      <table class="score-table"><thead><tr><th>玩家</th><th>本局</th><th>累计</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderHistory() {
    const list = load(STORE.history, []);
    $('history-body').innerHTML = list.length
      ? list.map(h => `<div class="history-item"><b>${h.type === 'hu' ? h.winnerName + ' 胡 ' + h.winTileName + '（' + h.winType + '）' : '荒庄'}</b>` +
        (h.type === 'hu' ? ` · ${h.totalFlowers} 花 / ${h.winPoints} 分 · ${h.patterns.join('+')}` : '') +
        `<br><small>房间 ${h.roomId} · 第 ${h.roundNo} 局 · ${new Date(h.at).toLocaleString('zh-CN')}</small></div>`).join('')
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
      const waits = R.getWaits(me.hand, me.melds, s.rules);
      $('listen-body').innerHTML = waits.length
        ? `<p style="font-size:13px;color:var(--gold-soft)">当前听 ${waits.length} 种牌：</p>` + waits.map(w => `<span class="listen-wait">${R.tileName(w)}</span>`).join('')
        : '<p style="font-size:13px;color:var(--muted)">尚未听牌，继续做牌</p>';
    }
    openModal('listen-modal');
  }

  async function doAI() {
    const d = await api('/api/room/quick', { name: getNickname(), rules });
    startSession(d);
  }
  async function doMatch() {
    try {
      const d = await api('/api/room/match', { name: getNickname(), rules });
      startSession(d);
      if (d.state.phase === 'waiting') toast('已创建房间，等待其他玩家加入…');
    } catch (e) { toast(e.message); }
  }
  async function doCreate() {
    const d = await api('/api/room/create', { name: getNickname(), rules, aiCount: 0 });
    startSession(d);
    try { await navigator.clipboard.writeText(appOrigin() + '/?room=' + d.roomId); } catch (e) {}
    toast('房间已创建，房间码 ' + d.roomId);
  }
  async function doJoin(code) {
    const d = await api('/api/room/join', { roomId: code, name: getNickname() });
    startSession(d);
    closeModal('join-modal');
    toast('已进入房间 ' + d.roomId);
  }

  function bindEvents() {
    $('nickname').value = load(STORE.name, '');
    $('btn-ai').onclick = () => doAI().catch(e => toast(e.message));
    $('btn-match').onclick = () => doMatch().catch(e => toast(e.message));
    $('btn-create').onclick = () => doCreate().catch(e => toast(e.message));
    $('btn-join').onclick = () => { $('join-code').value = ''; openModal('join-modal'); };
    $('btn-confirm-join').onclick = () => {
      const code = $('join-code').value.trim();
      if (!/^\d{6}$/.test(code)) return toast('请输入 6 位数字房间码');
      doJoin(code).catch(e => toast(e.message));
    };
    $('btn-rules').onclick = () => { syncRuleInputs(); openModal('rules-modal'); };
    $('btn-rules-ingame').onclick = () => { syncRuleInputs(); openModal('rules-modal'); };
    $('btn-history').onclick = () => { renderHistory(); openModal('history-modal'); };
    $('btn-save-rules').onclick = () => {
      document.querySelectorAll('[data-rule]').forEach(el => {
        const k = el.dataset.rule;
        rules[k] = el.type === 'checkbox' ? el.checked : Number(el.value);
      });
      rules = Object.assign({}, R.DEFAULT_RULES, rules);
      save(STORE.rules, rules);
      syncRuleInputs();
      closeModal('rules-modal');
      toast('规则已保存，新对局生效');
    };
    $('btn-reset-rules').onclick = () => { rules = Object.assign({}, R.DEFAULT_RULES); save(STORE.rules, rules); syncRuleInputs(); };
    $('btn-sound').onclick = () => { soundOn = !soundOn; save(STORE.sound, soundOn); $('btn-sound').textContent = soundOn ? '🔊' : '🔇'; };
    $('btn-listen').onclick = renderListen;
    $('btn-copy-code').onclick = async () => {
      const code = $('waiting-room-code').textContent;
      try { await navigator.clipboard.writeText(appOrigin() + '/?room=' + code); toast('邀请链接已复制'); }
      catch (e) { toast('房间码：' + code); }
    };
    $('btn-flow').onclick = () => {
      const evs = (currentState && currentState.events) || [];
      $('flow-body').innerHTML = evs.length
        ? evs.slice(-40).reverse().map(e => `<div class="kan-row">${e.text || ''}</div>`).join('')
        : '<p style="font-size:13px;color:var(--muted)">暂无对局流水</p>';
      openModal('flow-modal');
    };
    $('btn-server').onclick = () => {
      $('server-url').value = serverBase;
      $('server-current').textContent = '当前连接：' + appOrigin();
      openModal('server-modal');
    };
    $('btn-save-server').onclick = async () => {
      const raw = ($('server-url').value || '').trim().replace(/\/+$/, '');
      if (raw && !/^https?:\/\/[^\s/]+(:\d+)?(\/[^\s]*)?$/.test(raw)) {
        return toast('请输入完整地址，如 http://192.168.1.8:3000');
      }
      serverBase = raw;
      save(STORE.server, serverBase);
      closeModal('server-modal');
      toast('服务器已切换：' + appOrigin());
      if (session && session.roomId && session.token) {
        try {
          const res = await api(`/api/state?roomId=${encodeURIComponent(session.roomId)}&token=${encodeURIComponent(session.token)}`);
          startSession({ roomId: session.roomId, seat: session.seat, token: session.token, state: res.state });
        } catch (e) { toast('新服务器无此房间，请重新开局'); stopConnection(); session = null; save(STORE.session, null); showView('lobby'); }
      }
    };
    $('btn-reset-server').onclick = () => {
      $('server-url').value = '';
      serverBase = '';
      save(STORE.server, '');
      closeModal('server-modal');
      toast('已恢复默认地址：' + appOrigin());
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
    $('btn-start-game').onclick = () => api('/api/room/start', { roomId: session.roomId, token: session.token }).then(res => {
      showView('game-view'); connect(res.state);
    }).catch(e => toast(e.message));
    $('btn-leave-waiting').onclick = () => { stopConnection(); session = null; save(STORE.session, null); showView('lobby'); };
    $('btn-back').onclick = () => { stopConnection(); session = null; save(STORE.session, null); showView('lobby'); };
    $('btn-next-round').onclick = () => {
      closeModal('settlement-modal');
      api('/api/room/next', { roomId: session.roomId, token: session.token }).then(res => {
        shownSettlementKey = null;
        table.clearSelection();
        onState(res.state);
      }).catch(e => toast(e.message));
    };
    $('btn-close-settle').onclick = () => closeModal('settlement-modal');
    $('btn-settle-lobby').onclick = () => { closeModal('settlement-modal'); stopConnection(); session = null; save(STORE.session, null); showView('lobby'); };
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeModal(b.dataset.close));
    document.querySelectorAll('.modal-backdrop').forEach(m => m.addEventListener('click', e => { if (e.target === m) m.classList.remove('open'); }));

    const canvas = $('table');
    table = new window.MahjongTable(canvas, {
      onSelectTile: () => { if (currentState) renderActions(currentState); },
      onPlayTile: (tile) => {
        if (currentState && currentState.myActions && currentState.myActions.canPlay) sendAction({ action: 'play', tile });
      },
    });
  }

  async function init() {
    bindEvents();
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', () => setTimeout(checkOrientation, 120));
    syncRuleInputs();
    $('btn-sound').textContent = soundOn ? '🔊' : '🔇';
    if (!isNative && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    if (isNative && !serverBase) {
      $('server-url').value = '';
      $('server-current').textContent = '请填写电脑端显示的局域网地址';
      openModal('server-modal');
    }
    const params = new URLSearchParams(location.search);
    const invite = params.get('room');
    if (invite && /^\d{6}$/.test(invite)) {
      $('join-code').value = invite;
      openModal('join-modal');
    } else if (session && session.roomId && session.token) {
      try {
        const res = await api(`/api/state?roomId=${encodeURIComponent(session.roomId)}&token=${encodeURIComponent(session.token)}`);
        startSession({ roomId: session.roomId, seat: session.seat, token: session.token, state: res.state });
      } catch (e) { save(STORE.session, null); }
    }
  }

  init();
})();

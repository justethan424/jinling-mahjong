const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const game = require('./game');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const clients = new Set();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 1024 * 1024) reject(new Error('请求体过大'));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(new Error('JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}

function broadcast(room) {
  for (const c of clients) {
    if (c.roomId !== room.id) continue;
    const player = room.players.find(p => p.token && p.token === c.token);
    if (!player) continue;
    try {
      c.res.write('event: state\ndata: ' + JSON.stringify(game.getVisibleState(room, player.seat)) + '\n\n');
    } catch (e) { clients.delete(c); }
  }
}

game.setUpdateHook(broadcast);

const heartbeat = setInterval(() => {
  for (const c of clients) {
    try { c.res.write(': ping\n\n'); } catch (e) { clients.delete(c); }
  }
}, 20000);
heartbeat.unref();

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  const baseDir = rel.startsWith('/shared/') ? path.join(__dirname, '..') : PUBLIC_DIR;
  const full = path.resolve(baseDir, '.' + rel);
  if (!full.startsWith(baseDir + path.sep) && full !== baseDir) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  try {
    if (pathname === '/api/health') {
      return sendJSON(res, 200, { ok: true, rooms: game.rooms.size, time: Date.now() });
    }
    if (req.method === 'POST' && pathname === '/api/room/create') {
      const body = await readBody(req);
      const r = game.createRoom(body.name, body.rules, body.aiCount);
      return sendJSON(res, 200, { roomId: r.roomId, seat: r.seat, token: r.token, state: game.getVisibleState(r.room, r.seat) });
    }
    if (req.method === 'POST' && pathname === '/api/room/quick') {
      const body = await readBody(req);
      const r = game.createRoom(body.name || '人机对局', body.rules, body.aiCount === undefined ? 3 : body.aiCount);
      game.startGame(r.room);
      return sendJSON(res, 200, { roomId: r.roomId, seat: r.seat, token: r.token, state: game.getVisibleState(r.room, r.seat) });
    }
    if (req.method === 'POST' && pathname === '/api/room/match') {
      const body = await readBody(req);
      let r = game.findOpenRoom();
      let created = false;
      if (!r) { r = game.createRoom(body.name || '线上对局', body.rules, 0); created = true; }
      r = game.joinRoom(r.roomId, body.name || '玩家', body.token);
      if (r.room.players.length === 4 && r.room.players.every(p => !p.isAI)) game.startGame(r.room);
      return sendJSON(res, 200, { roomId: r.roomId, seat: r.seat, token: r.token, state: game.getVisibleState(r.room, r.seat), created });
    }
    if (req.method === 'POST' && pathname === '/api/room/join') {
      const body = await readBody(req);
      const r = game.joinRoom(body.roomId, body.name, body.token);
      return sendJSON(res, 200, { roomId: r.roomId, seat: r.seat, token: r.token, state: game.getVisibleState(r.room, r.seat) });
    }
    if (req.method === 'POST' && (pathname === '/api/room/start' || pathname === '/api/room/next')) {
      const body = await readBody(req);
      const room = game.getRoom(body.roomId);
      if (!room) throw new Error('房间不存在');
      game.authPlayer(room, body.token);
      if (pathname === '/api/room/next') {
        if (room.phase !== 'ended') throw new Error('本局尚未结束');
      } else if (room.phase === 'playing') {
        throw new Error('对局已开始');
      }
      game.startGame(room);
      return sendJSON(res, 200, { state: game.getVisibleState(room, room.players.findIndex(p => p.token === body.token)) });
    }
    if (req.method === 'POST' && pathname === '/api/game/action') {
      const body = await readBody(req);
      const room = game.getRoom(body.roomId);
      if (!room) throw new Error('房间不存在');
      const player = game.authPlayer(room, body.token);
      game.applyAction(room, player.seat, body);
      return sendJSON(res, 200, { ok: true });
    }
    if (req.method === 'GET' && (pathname === '/api/state' || pathname === '/api/history')) {
      const room = game.getRoom(url.searchParams.get('roomId'));
      if (!room) throw new Error('房间不存在');
      const player = game.authPlayer(room, url.searchParams.get('token'));
      if (pathname === '/api/history') {
        return sendJSON(res, 200, { history: room.history, scores: room.players.map(p => ({ name: p.name, score: p.score })) });
      }
      return sendJSON(res, 200, { state: game.getVisibleState(room, player.seat) });
    }
    if (req.method === 'GET' && pathname === '/api/events') {
      const room = game.getRoom(url.searchParams.get('roomId'));
      const token = url.searchParams.get('token');
      if (!room || !room.players.some(p => p.token && p.token === token)) {
        return sendJSON(res, 401, { error: '无效的连接凭证' });
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const client = { roomId: room.id, token, res };
      clients.add(client);
      game.setConnected(room.id, token, true);
      const player = room.players.find(p => p.token === token);
      res.write('event: state\ndata: ' + JSON.stringify(game.getVisibleState(room, player.seat)) + '\n\n');
      req.on('close', () => {
        clients.delete(client);
        const still = Array.from(clients).some(c => c.roomId === room.id && c.token === token);
        if (!still) game.setConnected(room.id, token, false);
      });
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    sendJSON(res, 404, { error: '接口不存在' });
  } catch (e) {
    sendJSON(res, 400, { error: e.message || '请求处理失败' });
  }
});

function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) out.push(n.address);
    }
  }
  return out;
}

server.listen(PORT, HOST, () => {
  console.log(`南京麻将服务已启动: http://127.0.0.1:${PORT}`);
  const ips = lanAddresses();
  if (ips.length) {
    console.log('手机同 Wi-Fi 连接地址：');
    ips.forEach(ip => console.log(`  http://${ip}:${PORT}`));
  }
});

module.exports = { server };

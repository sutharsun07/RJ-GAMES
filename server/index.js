// RJ Arena WiFi LAN Server
// Serves static client files + local Three.js/addons (zero internet required!)
// Hosts up to 5 independent authoritative 60 Hz WebSocket rooms with:
//   - 6-character Room IDs
//   - Optional scrypt-hashed room passwords
//   - Host-only start / rematch / bot controls (auto-transfers if host leaves)
//   - 5-minute idle lobby auto-close & 30s post-game lobby return

import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { GameRoom } from './room.js';
import { handleAuthRoute, getAuthBackendLabel } from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SHARED_DIR = path.join(ROOT, 'shared');
const THREE_BUILD = path.join(ROOT, 'node_modules', 'three', 'build');
const THREE_ADDONS = path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_ROOMS = 5;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push({ iface: name, ip: net.address, url: `http://${net.address}:${PORT}` });
      }
    }
  }
  return urls;
}

// scrypt password hashing (built-in Node crypto, zero extra deps)
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored) return true;
  if (typeof password !== 'string') return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

const sockets = new Map();     // clientId -> ws
const clientRoom = new Map();  // clientId -> roomId
const rooms = new Map();       // roomId -> GameRoom
let roomSeq = 1;

function sendTo(clientId, msg) {
  const ws = sockets.get(clientId);
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcastAll(msg) {
  const data = JSON.stringify(msg);
  for (const ws of sockets.values()) {
    if (ws.readyState === 1) ws.send(data);
  }
}

function broadcastToRoom(roomId, msg) {
  const data = JSON.stringify(msg);
  for (const [cid, rid] of clientRoom) {
    if (rid !== roomId) continue;
    const ws = sockets.get(cid);
    if (ws && ws.readyState === 1) ws.send(data);
  }
}

function getRoomsListPayload() {
  return {
    type: 'rooms_list',
    maxRooms: MAX_ROOMS,
    rooms: [...rooms.values()].map((r) => r.getSummary()),
  };
}

function broadcastRoomsList() {
  broadcastAll(getRoomsListPayload());
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function closeRoom(roomId, reason) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const [cid, rid] of clientRoom) {
    if (rid !== roomId) continue;
    clientRoom.delete(cid);
    sendTo(cid, { type: 'room_left', reason: reason || 'Room closed.' });
  }
  room.stopLoop();
  rooms.delete(roomId);
  broadcastRoomsList();
}

function leaveCurrentRoom(clientId) {
  const rid = clientRoom.get(clientId);
  if (!rid) return;
  clientRoom.delete(clientId);
  const room = rooms.get(rid);
  if (!room) return;
  room.removePlayer(clientId);
  if (room.clients.size === 0) {
    room.stopLoop();
    rooms.delete(rid);
  }
  broadcastRoomsList();
}

function createRoomForClient(clientId, payload = {}) {
  const currentRid = clientRoom.get(clientId);
  if (currentRid) {
    const cur = rooms.get(currentRid);
    if (cur && cur.clients.size <= 1) leaveCurrentRoom(clientId);
  }
  if (rooms.size >= MAX_ROOMS) {
    sendTo(clientId, {
      type: 'room_error',
      error: `All ${MAX_ROOMS} rooms are active. Join an open room or wait for one to close.`,
    });
    return null;
  }
  if (clientRoom.has(clientId)) leaveCurrentRoom(clientId);

  const id = generateRoomCode();
  const cleanName = typeof payload.name === 'string' ? payload.name.trim().slice(0, 22) : '';
  const name = cleanName || `Arena ${roomSeq++}`;
  const rawPw = typeof payload.password === 'string' ? payload.password.trim() : '';
  const hasPassword = rawPw.length > 0;
  const passwordHash = hasPassword ? hashPassword(rawPw) : null;
  const allowedSizes = [2, 4, 6];
  const maxPlayers = allowedSizes.includes(Number(payload.maxPlayers)) ? Number(payload.maxPlayers) : 6;
  const duration = [120, 180, 300].includes(Number(payload.duration)) ? Number(payload.duration) : 180;
  const difficulty = payload.difficulty === 'chill' ? 'chill' : 'pro';

  const room = new GameRoom(
    (msg) => broadcastToRoom(id, msg),
    sendTo,
    {
      id,
      name,
      hasPassword,
      passwordHash,
      maxPlayers,
      hostId: clientId,
      onChange: () => broadcastRoomsList(),
      onIdleClose: () => closeRoom(id, 'Room closed after 5 minutes of inactivity.'),
    },
  );
  room.matchDuration = duration;
  room.timeRemaining = duration;
  room.botDifficulty = difficulty;

  rooms.set(id, room);
  room.startLoop();

  clientRoom.set(clientId, id);
  const car = room.addPlayer(clientId, payload.profile || {});
  sendTo(clientId, {
    type: 'room_joined',
    roomId: id,
    roomName: name,
    hostId: room.hostId,
    hasPassword,
    maxPlayers,
    team: car.team,
    color: car.color,
    name: car.name,
    lobby: room.getLobbyPayload(),
  });
  broadcastRoomsList();
  return room;
}

function joinRoomForClient(clientId, roomId, password, profile = {}) {
  const targetId = String(roomId || '').trim().toUpperCase();
  const room = rooms.get(targetId);
  if (!room) {
    sendTo(clientId, { type: 'room_error', error: `Room "${targetId || '?'}" not found.` });
    broadcastRoomsList();
    return null;
  }
  if (clientRoom.get(clientId) === targetId) return room;
  if (room.clients.size >= room.maxPlayers) {
    sendTo(clientId, { type: 'room_error', error: `"${room.name}" is full (${room.maxPlayers}/${room.maxPlayers}).` });
    return null;
  }
  if (room.hasPassword && !verifyPassword(password || '', room.passwordHash)) {
    sendTo(clientId, {
      type: 'room_error',
      code: 'WRONG_PASSWORD',
      roomId: room.id,
      error: 'Incorrect room password.',
    });
    return null;
  }

  leaveCurrentRoom(clientId);
  clientRoom.set(clientId, targetId);
  const car = room.addPlayer(clientId, profile);
  sendTo(clientId, {
    type: 'room_joined',
    roomId: room.id,
    roomName: room.name,
    hostId: room.hostId,
    hasPassword: room.hasPassword,
    maxPlayers: room.maxPlayers,
    team: car.team,
    color: car.color,
    name: car.name,
    lobby: room.getLobbyPayload(),
  });
  broadcastRoomsList();
  return room;
}

function requireHost(room, clientId) {
  if (!room) return false;
  if (room.hostId !== clientId) {
    sendTo(clientId, { type: 'room_error', error: 'Only the room host can do that.' });
    return false;
  }
  return true;
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  });
}

function safeResolve(base, relPath) {
  const resolved = path.resolve(base, '.' + relPath);
  if (!resolved.startsWith(base)) return null;
  return resolved;
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  // Allow cross-origin API calls from a Vercel-hosted frontend
  if (urlPath.startsWith('/api/') || urlPath === '/health') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
  }

  if (urlPath === '/config.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end('window.RA_SERVER_URL = "";\n');
    return;
  }

  if (urlPath.startsWith('/api/auth/')) {
    handleAuthRoute(req, res, urlPath).catch((err) => {
      console.error('Auth error:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err?.message || 'Authentication server error.' }));
      }
    });
    return;
  }

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: sockets.size }));
    return;
  }

  if (urlPath === '/api/info') {
    const lans = getLanAddresses();
    const primaryUrl = lans[0]?.url || `http://localhost:${PORT}`;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      port: PORT,
      primaryUrl,
      urls: lans,
      playerCount: sockets.size,
      maxRooms: MAX_ROOMS,
      roomCount: rooms.size,
      rooms: [...rooms.values()].map((r) => r.getSummary()),
    }));
    return;
  }

  if (urlPath.startsWith('/shared/')) {
    const fp = safeResolve(SHARED_DIR, urlPath.slice('/shared'.length));
    if (!fp) { res.writeHead(403); res.end('Forbidden'); return; }
    return serveFile(res, fp);
  }
  if (urlPath.startsWith('/vendor/three/')) {
    const fp = safeResolve(THREE_BUILD, urlPath.slice('/vendor/three'.length));
    if (!fp) { res.writeHead(403); res.end('Forbidden'); return; }
    return serveFile(res, fp);
  }
  if (urlPath.startsWith('/vendor/three-addons/')) {
    const fp = safeResolve(THREE_ADDONS, urlPath.slice('/vendor/three-addons'.length));
    if (!fp) { res.writeHead(403); res.end('Forbidden'); return; }
    return serveFile(res, fp);
  }

  const target = urlPath === '/' ? '/index.html' : urlPath;
  const fp = safeResolve(PUBLIC_DIR, target);
  if (!fp) { res.writeHead(403); res.end('Forbidden'); return; }
  serveFile(res, fp);
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  const clientId = crypto.randomBytes(6).toString('hex');
  sockets.set(clientId, ws);

  sendTo(clientId, {
    type: 'welcome',
    id: clientId,
    maxRooms: MAX_ROOMS,
    rooms: [...rooms.values()].map((r) => r.getSummary()),
  });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    const activeRid = clientRoom.get(clientId);
    const activeRoom = activeRid ? rooms.get(activeRid) : null;

    switch (msg.type) {
      case 'create_room':
        createRoomForClient(clientId, msg);
        break;
      case 'join_room':
        joinRoomForClient(clientId, msg.roomId, msg.password, msg.profile || {});
        break;
      case 'leave_room':
        leaveCurrentRoom(clientId);
        sendTo(clientId, { type: 'room_left' });
        break;
      case 'list_rooms':
        sendTo(clientId, getRoomsListPayload());
        break;
      case 'profile':
        activeRoom?.touchActivity();
        activeRoom?.updatePlayer(clientId, msg);
        break;
      case 'input':
        activeRoom?.setInput(clientId, msg.input || {});
        break;
      case 'add_bot':
        if (requireHost(activeRoom, clientId)) {
          activeRoom.touchActivity();
          activeRoom.addBot(msg.team ?? null);
        }
        break;
      case 'remove_bot':
        if (requireHost(activeRoom, clientId)) {
          activeRoom.touchActivity();
          activeRoom.removeBot(msg.team ?? null);
        }
        break;
      case 'fill_bots':
        if (requireHost(activeRoom, clientId)) {
          activeRoom.touchActivity();
          activeRoom.fillBots();
        }
        break;
      case 'start': {
        let targetRoom = activeRoom;
        if (!targetRoom) {
          targetRoom = createRoomForClient(clientId, {
            name: msg.name || '',
            profile: msg.profile || {},
            duration: msg.options?.duration,
            difficulty: msg.options?.difficulty,
          });
        } else if (!requireHost(targetRoom, clientId)) {
          break;
        }
        const res = targetRoom?.startMatch(msg.options || {});
        if (res && res.ok === false) {
          sendTo(clientId, { type: 'room_error', code: res.code, error: res.error });
        }
        break;
      }
      case 'lobby':
        if (activeRoom && activeRoom.hostId === clientId) {
          activeRoom.returnToLobby();
        } else if (activeRoom) {
          sendTo(clientId, { type: 'room_error', error: 'Only the host can return everyone to the lobby.' });
        }
        break;
      case 'reset_ball':
        activeRoom?.resetFreeplayBall();
        break;
      case 'quick_chat':
        activeRoom?.broadcastQuickChat(clientId, msg.chatId);
        break;
      case 'ping':
        sendTo(clientId, { type: 'pong', t: msg.t });
        break;
      default:
        break;
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(clientId);
    sockets.delete(clientId);
  });
});

server.listen(PORT, HOST, () => {
  const lans = getLanAddresses();
  console.log('\n========================================');
  console.log('   🚀 RJ ARENA — WiFi LAN Server');
  console.log(`   Rooms: up to ${MAX_ROOMS} (6-char IDs + optional pw)`);
  console.log(`   Auth DB: ${getAuthBackendLabel()}`);
  console.log('========================================');
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const lan of lans) {
    console.log(`  WiFi (${lan.iface}): ${lan.url}`);
  }
  console.log('========================================\n');
});

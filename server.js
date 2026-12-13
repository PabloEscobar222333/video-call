// Static file server + WebSocket signaling server for the WebRTC video chat.
// The server never touches media: it only relays offers/answers/ICE candidates
// between peers in the same room. Media flows peer-to-peer.

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const MAX_PEERS_PER_ROOM = 4; // each room holds at most 4 people

// ICE servers handed to clients. STUN works for most networks; add a TURN
// server (TURN_URL / TURN_USERNAME / TURN_CREDENTIAL) for strict NATs/firewalls.
function iceServers() {
  const servers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) {
    servers.push({
      urls: process.env.TURN_URL.split(',').map((u) => u.trim()),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  return servers;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

function handleHttp(req, res) {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/config') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ iceServers: iceServers() }));
    return;
  }

  const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

// Optional HTTPS: browsers only allow camera access on https:// or localhost,
// so set SSL_KEY and SSL_CERT to test from a phone on your LAN.
const server =
  process.env.SSL_KEY && process.env.SSL_CERT
    ? https.createServer(
        { key: fs.readFileSync(process.env.SSL_KEY), cert: fs.readFileSync(process.env.SSL_CERT) },
        handleHttp,
      )
    : http.createServer(handleHttp);

// ---- Signaling ------------------------------------------------------------

/** @type {Map<string, Map<string, {ws: import('ws').WebSocket, name: string}>>} */
const rooms = new Map();
/** room -> secret key held by whoever created it (the first person into an empty room). */
const roomHosts = new Map();
const wss = new WebSocketServer({ server, path: '/ws' });

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

wss.on('connection', (ws) => {
  const id = crypto.randomUUID();
  let roomId = null;

  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === 'join' && !roomId) {
      const requested = String(msg.room || '').trim().slice(0, 64);
      if (!requested) return send(ws, { type: 'error', message: 'Room name required' });
      const existing = rooms.get(requested);
      const room = existing ?? new Map();
      if (room.size >= MAX_PEERS_PER_ROOM) {
        return send(ws, { type: 'error', message: `This room is full — a call can have at most ${MAX_PEERS_PER_ROOM} people.` });
      }
      roomId = requested;
      const name = String(msg.name || 'Guest').trim().slice(0, 40) || 'Guest';

      // The creator gets a host key; showing it again later (Rejoin, reload) restores host rights.
      let hostKey;
      if (!existing) {
        hostKey = crypto.randomUUID();
        roomHosts.set(requested, hostKey);
      }
      const host = !existing || (typeof msg.hostKey === 'string' && msg.hostKey === roomHosts.get(requested));

      // Tell existing peers first so they're ready for the newcomer's offers.
      for (const [peerId, peer] of room) send(peer.ws, { type: 'peer-joined', id, name });
      const peers = [...room].map(([peerId, p]) => ({ id: peerId, name: p.name }));
      room.set(id, { ws, name });
      rooms.set(roomId, room);
      send(ws, { type: 'joined', id, peers, host, hostKey });
      return;
    }

    if (!roomId) return;
    const room = rooms.get(roomId);

    // Relay anything addressed to a specific peer (SDP, ICE, screen-share metadata).
    if (msg.type === 'signal' && msg.to) {
      const target = room?.get(msg.to);
      if (target) send(target.ws, { type: 'signal', from: id, data: msg.data });
    }
  });

  ws.on('close', () => {
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    room.delete(id);
    for (const peer of room.values()) send(peer.ws, { type: 'peer-left', id });
    if (room.size === 0) {
      rooms.delete(roomId);
      roomHosts.delete(roomId);
    }
  });
});

// Drop dead connections (e.g. phone lost network) so rooms don't fill with ghosts.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  const proto = server instanceof https.Server ? 'https' : 'http';
  console.log(`Video chat running at ${proto}://localhost:${PORT}`);
});

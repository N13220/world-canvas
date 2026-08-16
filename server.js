/**
 * 世界观画布 · 实时协作后端
 * - HTTP 静态托管 world-canvas.html
 * - WebSocket 房间制：每个房间一份 state，增量 op 广播
 * 运行：node server.js   （可选 PORT 环境变量）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const HTML_FILE = path.join(__dirname, 'world-canvas.html');
const HTML = fs.readFileSync(HTML_FILE);

const rooms = {}; // id -> state
const ROOM_DIR = path.join(__dirname, 'rooms');
try { fs.mkdirSync(ROOM_DIR); } catch (e) {}

function roomFile(id) { return path.join(ROOM_DIR, id + '.json'); }
function loadRoom(id) { try { return JSON.parse(fs.readFileSync(roomFile(id))); } catch (e) { return null; } }
function saveRoom(id, state) { try { fs.writeFileSync(roomFile(id), JSON.stringify(state)); } catch (e) {} }

function applyOp(state, op) {
  switch (op.kind) {
    case 'addNode': state.nodes.push(op.node); break;
    case 'updateNode': { const n = state.nodes.find(x => x.id === op.id); if (n) Object.assign(n, op.patch); break; }
    case 'moveNode': { const n = state.nodes.find(x => x.id === op.id); if (n) { n.x = op.x; n.y = op.y; } break; }
    case 'deleteNode':
      state.nodes = state.nodes.filter(n => n.id !== op.id);
      state.edges = state.edges.filter(e => e.from !== op.id && e.to !== op.id);
      state.nodes.forEach(m => { if (m.parent === op.id) m.parent = null; });
      break;
    case 'addEdge': state.edges.push(op.edge); break;
    case 'updateEdge': { const e = state.edges.find(x => x.id === op.id); if (e) { e.label = op.label; if (op.rel !== undefined) e.rel = op.rel; } break; }
    case 'deleteEdge': state.edges = state.edges.filter(e => e.id !== op.id); break;
    case 'clear': state.nodes = []; state.edges = []; break;
    case 'updateMeta': { if (op.patch) Object.assign(state.meta, op.patch); break; }
  }
  state.meta = state.meta || {};
  state.meta.updatedAt = Date.now();
}

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '' || req.url.startsWith('/?')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML);
  } else if (req.url === '/favicon.ico') {
    res.writeHead(204);
    res.end();
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  ws.room = null;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (m.t === 'join') {
      ws.room = m.room;
      if (!rooms[ws.room]) rooms[ws.room] = loadRoom(ws.room) || { meta: { title: '世界观', updatedAt: 0 }, nodes: [], edges: [] };
      ws.send(JSON.stringify({ t: 'state', state: rooms[ws.room] }));
    } else if (m.t === 'full') {
      if (!ws.room) return;
      rooms[ws.room] = m.state;
      saveRoom(ws.room, m.state);
      broadcast(ws, JSON.stringify({ t: 'full', state: m.state }));
    } else if (m.t === 'op') {
      if (!ws.room || !rooms[ws.room]) return;
      applyOp(rooms[ws.room], m.op);
      saveRoom(ws.room, rooms[ws.room]);
      broadcast(ws, JSON.stringify({ t: 'op', op: m.op }));
    }
  });
  ws.on('close', () => {});
});

function broadcast(self, data) {
  wss.clients.forEach(c => {
    if (c !== self && c.room === self.room && c.readyState === 1) c.send(data);
  });
}

server.listen(PORT, () => {
  console.log('世界观画布 · 协作服务已启动: http://localhost:' + PORT);
});

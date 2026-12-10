const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
// Serve A-Frame locally (no CDN dependency, works offline / behind firewalls)
app.get('/vendor/aframe.min.js', (req, res) =>
  res.sendFile(path.join(__dirname, 'node_modules/aframe/dist/aframe-v1.6.0.min.js'))
);

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Number of slides (so the server can clamp slide changes)
let slideCount = 1;
try {
  slideCount = JSON.parse(fs.readFileSync(path.join(__dirname, 'public/slides.json'), 'utf8')).length;
} catch {
  /* keep default */
}

// Authoritative shared state (kept on the server)
const users = new Map(); // id -> { p, r }
let slide = 0;
const obj = { ry: 0, hue: 200 }; // shared 3D object
let nextId = 0;

function broadcast(msg, except) {
  const s = JSON.stringify(msg);
  wss.clients.forEach((c) => {
    if (c !== except && c.readyState === 1) c.send(s);
  });
}

wss.on('connection', (ws) => {
  ws.id = ++nextId;

  // Late joiners receive the full current state
  ws.send(
    JSON.stringify({
      t: 'init',
      id: ws.id,
      users: [...users],
      slide,
      obj,
    })
  );

  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return; // ignore malformed messages
    }

    if (m.t === 'pose' && m.p && m.r) {
      users.set(ws.id, { p: m.p, r: m.r });
      broadcast({ t: 'pose', id: ws.id, p: m.p, r: m.r }, ws);
    } else if (m.t === 'slide' && Number.isInteger(m.n)) {
      slide = Math.min(Math.max(m.n, 0), slideCount - 1);
      broadcast({ t: 'slide', n: slide });
    } else if (m.t === 'obj') {
      obj.ry = (obj.ry + 45) % 360;
      obj.hue = (obj.hue + 40) % 360;
      broadcast({ t: 'obj', obj });
    } else if (m.t === 'ping') {
      ws.send(JSON.stringify({ t: 'pong', ts: m.ts }));
    }
  });

  ws.on('close', () => {
    users.delete(ws.id);
    broadcast({ t: 'leave', id: ws.id });
  });
});

server.listen(PORT, () => console.log(`Spatial Classroom running at http://localhost:${PORT}`));

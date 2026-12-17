const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const CLASSROOM_CODE = process.env.CLASSROOM_CODE || 'CSC712';
const LECTURER_PASSWORD = process.env.LECTURER_PASSWORD || 'ChangeThisLecturerPassword';
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/vendor/aframe.min.js', (req, res) => res.sendFile(path.join(__dirname, 'node_modules/aframe/dist/aframe-v1.6.0.min.js')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
let slideCount = 1;
try { slideCount = JSON.parse(fs.readFileSync(path.join(__dirname, 'public/slides.json'), 'utf8')).length; } catch {}
const rooms = new Map();
let nextId = 0;
const initialObj = () => ({ ry: 0, hue: 200, scale: 1 });
function getRoom(code) {
  if (!rooms.has(code)) rooms.set(code, { users: new Map(), slide: 0, obj: initialObj(), lecturerId: null });
  return rooms.get(code);
}
function send(ws, data) { if (ws.readyState === 1) ws.send(JSON.stringify(data)); }
function broadcast(room, data, except = null) {
  const payload = JSON.stringify(data);
  for (const client of room.users.values()) if (client !== except && client.readyState === 1) client.send(payload);
}
function publicUsers(room) {
  return [...room.users.values()].map(c => [c.id, { name: c.userName, role: c.role, p: c.pose.p, r: c.pose.r }]);
}
wss.on('connection', ws => {
  ws.id = ++nextId; ws.joined = false;
  send(ws, { t: 'hello', id: ws.id });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'join') {
      if (ws.joined) return;
      const name = String(m.name || '').trim().slice(0, 32);
      const code = String(m.roomId || '').trim().toUpperCase().slice(0, 24);
      const role = m.role === 'lecturer' ? 'lecturer' : 'student';
      if (!name || !code || code !== CLASSROOM_CODE.toUpperCase()) return send(ws, { t: 'error', msg: 'Invalid classroom code or display name.' });
      if (role === 'lecturer') {
        const provided = String(m.lecturerPassword || '');
        const a = Buffer.from(provided), b = Buffer.from(LECTURER_PASSWORD);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(ws, { t: 'error', msg: 'Incorrect lecturer password.' });
        const room = getRoom(code);
        if (room.lecturerId !== null) return send(ws, { t: 'error', msg: 'A lecturer is already connected to this classroom.' });
      }
      const room = getRoom(code);
      ws.roomId = code; ws.userName = name; ws.role = role;
      ws.pose = { p: { x: 0, y: 1.6, z: 1.5 }, r: { x: 0, y: 0, z: 0 } };
      ws.joined = true; room.users.set(ws.id, ws);
      if (role === 'lecturer') room.lecturerId = ws.id;
      send(ws, { t: 'init', id: ws.id, role, roomId: code, users: publicUsers(room).filter(([id]) => id !== ws.id), participants: publicUsers(room), slide: room.slide, obj: room.obj });
      broadcast(room, { t: 'join', id: ws.id, name, role, p: ws.pose.p, r: ws.pose.r }, ws);
      return;
    }
    if (!ws.joined) return send(ws, { t: 'error', msg: 'Join a classroom first.' });
    const room = rooms.get(ws.roomId); if (!room) return;
    if (m.t === 'pose' && m.p && m.r) {
      const p = { x: Number(m.p.x)||0, y: Number(m.p.y)||1.6, z: Number(m.p.z)||0 };
      const r = { x: Number(m.r.x)||0, y: Number(m.r.y)||0, z: Number(m.r.z)||0 };
      ws.pose = { p, r }; broadcast(room, { t: 'pose', id: ws.id, name: ws.userName, role: ws.role, p, r }, ws);
    } else if (m.t === 'slide' && Number.isInteger(m.n)) {
      if (ws.role !== 'lecturer' || room.lecturerId !== ws.id) return send(ws, { t: 'error', msg: 'Only the authenticated lecturer can change slides.' });
      room.slide = Math.min(Math.max(m.n, 0), slideCount - 1); broadcast(room, { t: 'slide', n: room.slide });
    } else if (m.t === 'obj') {
      if (m.action === 'reset') { room.obj.ry = 0; room.obj.scale = 1; }
      else if (m.action === 'zoom') room.obj.scale = room.obj.scale >= 1.3 ? 1 : +(room.obj.scale + 0.15).toFixed(2);
      else { const dir = m.dir === -1 ? -1 : 1; room.obj.ry = (room.obj.ry + 45 * dir + 360) % 360; room.obj.hue = (room.obj.hue + 40) % 360; }
      broadcast(room, { t: 'obj', obj: room.obj });
    } else if (m.t === 'chat') {
      const message = String(m.message || '').trim().slice(0, 500);
      if (!message) return;
      broadcast(room, { t: 'chat', id: ws.id, name: ws.userName, role: ws.role, message, at: Date.now() });
    } else if (m.t === 'ping') send(ws, { t: 'pong', ts: m.ts });
  });
  ws.on('close', () => {
    if (!ws.joined) return;
    const room = rooms.get(ws.roomId); if (!room) return;
    room.users.delete(ws.id);
    if (room.lecturerId === ws.id) room.lecturerId = null;
    broadcast(room, { t: 'leave', id: ws.id });
    if (room.users.size === 0) rooms.delete(ws.roomId);
  });
});
server.listen(PORT, () => console.log(`Spatial Classroom running on port ${PORT}`));

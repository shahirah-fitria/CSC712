const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const CLASSROOM_CODE = process.env.CLASSROOM_CODE || 'CSC712';

const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/vendor/aframe.min.js', (req, res) =>
  res.sendFile(path.join(__dirname, 'node_modules/aframe/dist/aframe-v1.6.0.min.js'))
);

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 50 * 1024 * 1024 });

let defaultSlides = [{ title: 'COMPUTER NETWORKING', bullets: ['CSC712 Spatial Classroom'] }];
try {
  defaultSlides = JSON.parse(fs.readFileSync(path.join(__dirname, 'public/slides.json'), 'utf8'));
} catch {}

// In-memory prototype storage for downloadable materials (slides & videos)
const uploadedMaterials = {
  slides: [], // { id, name, type, dataUrl, uploadedBy, at }
  videos: []
};

const rooms = new Map();
let nextId = 0;

// Chair coordinates matching the 6 desks in public/index.html
// Desk z = -3.5 -> Chair z = -2.5 | Desk z = 0 -> Chair z = 1.0
const STUDENT_SEATS = [
  { x: -2.5, y: 1.35, z: -2.5 }, // Seat 1 (Front Left)
  { x:  0.0, y: 1.35, z: -2.5 }, // Seat 2 (Front Center)
  { x:  2.5, y: 1.35, z: -2.5 }, // Seat 3 (Front Right)
  { x: -2.5, y: 1.35, z:  1.0 }, // Seat 4 (Back Left)
  { x:  0.0, y: 1.35, z:  1.0 }, // Seat 5 (Back Center)
  { x:  2.5, y: 1.35, z:  1.0 }  // Seat 6 (Back Right)
];

function assignSeat(room) {
  const taken = new Set();
  for (const client of room.users.values()) {
    if (typeof client.seatIndex === 'number') taken.add(client.seatIndex);
  }
  const freeIndex = STUDENT_SEATS.findIndex((_, i) => !taken.has(i));
  if (freeIndex !== -1) {
    return { seatIndex: freeIndex, p: { ...STUDENT_SEATS[freeIndex] } };
  }
  // Overflow fallback behind the back row
  const extra = room.users.size;
  return { seatIndex: null, p: { x: ((extra % 3) - 1) * 2.5, y: 1.6, z: 3.5 } };
}

function getRoom(code) {
  if (!rooms.has(code)) {
    rooms.set(code, {
      users: new Map(),
      vcSlides: JSON.parse(JSON.stringify(defaultSlides)),
      vcSlide: 0,
      obj: { ry: 0, hue: 200, scale: 1 },
      quiz: {
        question: 'Which device in the 3D topology connects separate IP networks together?',
        options: ['Router', 'Patch Cable', 'End Host (PC 01)'],
        correctIndex: 0
      },
      lecturerId: null
    });
  }
  return rooms.get(code);
}

function send(ws, data) {
  if (ws.readyState === 1) ws.send(JSON.stringify(data));
}

function broadcast(room, data, except = null) {
  const payload = JSON.stringify(data);
  for (const client of room.users.values()) {
    if (client !== except && client.readyState === 1) client.send(payload);
  }
}

function publicUsers(room) {
  return [...room.users.values()].map(c => [
    c.id,
    { name: c.userName, email: c.email, role: c.role, p: c.pose.p, r: c.pose.r }
  ]);
}

function parseUiTMEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (clean.endsWith('@student.uitm.edu.my')) {
    const matric = clean.split('@')[0];
    return { valid: !!matric, role: 'student', name: matric.toUpperCase(), email: clean };
  }
  if (clean.endsWith('@uitm.edu.my')) {
    const local = clean.split('@')[0].replace(/[._-]+/g, ' ');
    const display = local.replace(/\b\w/g, c => c.toUpperCase());
    return { valid: !!local, role: 'lecturer', name: display, email: clean };
  }
  return { valid: false };
}

// REST endpoints for uploading/downloading slides & videos
app.get('/api/materials', (req, res) => {
  res.json({
    slides: uploadedMaterials.slides.map(({ id, name, uploadedBy, at }) => ({ id, name, uploadedBy, at })),
    videos: uploadedMaterials.videos.map(({ id, name, uploadedBy, at }) => ({ id, name, uploadedBy, at }))
  });
});

app.post('/api/materials/:kind', (req, res) => {
  const kind = req.params.kind === 'videos' ? 'videos' : 'slides';
  const { name, dataUrl, role, uploadedBy } = req.body || {};
  if (role !== 'lecturer') return res.status(403).json({ error: 'Only lecturers can upload materials.' });
  if (!name || !dataUrl) return res.status(400).json({ error: 'Missing file name or content.' });

  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(name).slice(0, 120),
    dataUrl,
    uploadedBy: uploadedBy || 'Lecturer',
    at: Date.now()
  };
  uploadedMaterials[kind].unshift(item);

  const room = getRoom(CLASSROOM_CODE.toUpperCase());
  broadcast(room, { t: 'materials_updated' });
  res.json({ ok: true, id: item.id });
});

app.get('/api/materials/:kind/:id/download', (req, res) => {
  const kind = req.params.kind === 'videos' ? 'videos' : 'slides';
  const item = uploadedMaterials[kind].find(m => m.id === req.params.id);
  if (!item) return res.status(404).send('File not found');

  const match = String(item.dataUrl).match(/^data:([^;]+);base64,(.*)$/);
  if (!match) return res.status(400).send('Invalid file encoding');

  const mime = match[1];
  const buf = Buffer.from(match[2], 'base64');
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `attachment; filename="${item.name.replace(/"/g, '')}"`);
  res.send(buf);
});

wss.on('connection', ws => {
  ws.id = ++nextId;
  ws.joined = false;
  send(ws, { t: 'hello', id: ws.id });

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'join') {
      if (ws.joined) return;
      const parsed = parseUiTMEmail(m.email);
      const code = String(m.roomId || CLASSROOM_CODE).trim().toUpperCase();
      if (!parsed.valid) {
        return send(ws, {
          t: 'error',
          msg: 'Use matricnumber@student.uitm.edu.my (student) or name@uitm.edu.my (lecturer).'
        });
      }
      if (!String(m.password || '').trim()) {
        return send(ws, { t: 'error', msg: 'Please enter your password.' });
      }

      const room = getRoom(code);
      ws.roomId = code;
      ws.email = parsed.email;
      ws.userName = parsed.name;
      ws.role = parsed.role;

      // Assign unique chair for students, front of room for lecturer
      let spawnPose = { x: 0, y: 1.6, z: -6.5 };
      ws.seatIndex = null;
      if (ws.role === 'student') {
        const seat = assignSeat(room);
        ws.seatIndex = seat.seatIndex;
        spawnPose = seat.p;
      }

      ws.pose = { p: spawnPose, r: { x: 0, y: 0, z: 0 } };
      ws.joined = true;
      room.users.set(ws.id, ws);
      if (ws.role === 'lecturer') room.lecturerId = ws.id;

      send(ws, {
        t: 'init',
        id: ws.id,
        name: ws.userName,
        email: ws.email,
        role: ws.role,
        roomId: code,
        spawn: ws.pose.p,
        seatIndex: ws.seatIndex,
        users: publicUsers(room).filter(([id]) => id !== ws.id),
        participants: publicUsers(room),
        vcSlides: room.vcSlides,
        vcSlide: room.vcSlide,
        quiz: room.quiz,
        obj: room.obj
      });

      broadcast(room, { t: 'join', id: ws.id, name: ws.userName, email: ws.email, role: ws.role, p: ws.pose.p, r: ws.pose.r }, ws);
      return;
    }

    if (!ws.joined) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;

    if (m.t === 'pose' && m.p && m.r) {
      const p = { x: Number(m.p.x) || 0, y: Number(m.p.y) || 1.6, z: Number(m.p.z) || 0 };
      const r = { x: Number(m.r.x) || 0, y: Number(m.r.y) || 0, z: Number(m.r.z) || 0 };
      ws.pose = { p, r };
      broadcast(room, { t: 'pose', id: ws.id, name: ws.userName, role: ws.role, p, r }, ws);
    } else if (m.t === 'slide' && Number.isInteger(m.n)) {
      if (ws.role !== 'lecturer') return send(ws, { t: 'error', msg: 'Only the lecturer can change Virtual Classroom slides.' });
      room.vcSlide = Math.min(Math.max(m.n, 0), room.vcSlides.length - 1);
      broadcast(room, { t: 'slide', n: room.vcSlide });
    } else if (m.t === 'upload_vc_slides' && Array.isArray(m.slides) && m.slides.length > 0) {
      if (ws.role !== 'lecturer') return;
      room.vcSlides = m.slides;
      room.vcSlide = 0;
      broadcast(room, { t: 'vc_slides', slides: room.vcSlides, n: 0 });
    } else if (m.t === 'update_quiz' && m.quiz) {
      if (ws.role !== 'lecturer') return;
      room.quiz = {
        question: String(m.quiz.question || '').trim(),
        options: Array.isArray(m.quiz.options) ? m.quiz.options.map(o => String(o).trim()) : [],
        correctIndex: Number(m.quiz.correctIndex) || 0
      };
      broadcast(room, { t: 'quiz_updated', quiz: room.quiz });
    } else if (m.t === 'obj') {
      if (m.action === 'reset') { room.obj.ry = 0; room.obj.scale = 1; }
      else if (m.action === 'zoom') room.obj.scale = room.obj.scale >= 1.3 ? 1 : +(room.obj.scale + 0.15).toFixed(2);
      else {
        const dir = m.dir === -1 ? -1 : 1;
        room.obj.ry = (room.obj.ry + 45 * dir + 360) % 360;
        room.obj.hue = (room.obj.hue + 40) % 360;
      }
      broadcast(room, { t: 'obj', obj: room.obj });
    } else if (m.t === 'chat') {
      const message = String(m.message || '').trim().slice(0, 500);
      if (!message) return;
      broadcast(room, { t: 'chat', id: ws.id, name: ws.userName, role: ws.role, message, at: Date.now() });
    } else if (m.t === 'ping') {
      send(ws, { t: 'pong', ts: m.ts });
    }
  });

  ws.on('close', () => {
    if (!ws.joined) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;
    room.users.delete(ws.id);
    if (room.lecturerId === ws.id) room.lecturerId = null;
    broadcast(room, { t: 'leave', id: ws.id });
    if (room.users.size === 0) rooms.delete(ws.roomId);
  });
});

server.listen(PORT, () => console.log(`Spatial Classroom running at http://localhost:${PORT}`));
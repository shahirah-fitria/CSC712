// Simple automated check: two clients connect, pose + slide + shared object must sync.
const WebSocket = require('ws');

const URL = process.env.URL || 'ws://localhost:3000';
const fail = (msg) => { console.error('FAIL:', msg); process.exit(1); };

const a = new WebSocket(URL);
const b = new WebSocket(URL);
const got = { poseOnB: false, slideOnB: false, slideOnA: false, objOnB: false, pong: false };

function check() {
  if (Object.values(got).every(Boolean)) {
    console.log('PASS: pose sync, slide sync (both clients), shared object sync, ping/pong all OK');
    process.exit(0);
  }
}

b.on('message', (raw) => {
  const m = JSON.parse(raw);
  if (m.t === 'pose' && m.p.x === 1 && m.p.y === 1.6) got.poseOnB = true;
  if (m.t === 'slide' && m.n === 3) got.slideOnB = true;
  if (m.t === 'obj' && typeof m.obj.ry === 'number' && m.obj.ry % 45 === 0) got.objOnB = true;
  check();
});

a.on('message', (raw) => {
  const m = JSON.parse(raw);
  if (m.t === 'slide' && m.n === 3) got.slideOnA = true;
  if (m.t === 'pong') got.pong = true;
  check();
});

let open = 0;
function ready() {
  if (++open < 2) return;
  a.send(JSON.stringify({ t: 'pose', p: { x: 1, y: 1.6, z: 0 }, r: { x: 0, y: 0, z: 0 } }));
  a.send(JSON.stringify({ t: 'slide', n: 3 }));
  a.send(JSON.stringify({ t: 'obj' }));
  a.send(JSON.stringify({ t: 'ping', ts: 1 }));
}
a.on('open', ready);
b.on('open', ready);
a.on('error', (e) => fail(e.message));
b.on('error', (e) => fail(e.message));

setTimeout(() => fail('timeout: ' + JSON.stringify(got)), 4000);

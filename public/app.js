// ================= STATE =================
let currentUser = { name: '', email: '', initial: '', role: 'student', code: 'CSC712' };
let ws = null;
let myId = null;
let poseTimer = null, pingTimer = null;
const avatars = {}, peerNames = {}, peerRoles = {};

// 1. Virtual Classroom screen (lecturer-locked, synced over WebSocket)
let vcSlides = [{ title: 'COMPUTER NETWORKING', bullets: ['CSC712 Spatial Classroom'] }];
let vcSlideNo = 0;

// 2. Lecture Slides menu tab (independent, students can control freely)
let personalSlides = [{ title: 'COMPUTER NETWORKING', bullets: ['CSC712 Spatial Classroom'] }];
let personalSlideNo = 0;

let materials = { slides: [], videos: [] };
let quizState = {
  question: 'Which device in the 3D topology connects separate IP networks together?',
  options: ['Router', 'Patch Cable', 'End Host (PC 01)'],
  correctIndex: 0
};
let activeTab = 'classroom';

// ================= SIDEBAR COLLAPSE =================
document.getElementById('sidebarToggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('collapsed');
});

// ================= LOGIN =================
document.getElementById('loginForm').addEventListener('submit', e => {
  e.preventDefault();
  const email = document.getElementById('emailInput').value.trim().toLowerCase();
  const password = document.getElementById('passwordInput').value;
  const err = document.getElementById('loginError');

  if (!email.endsWith('@student.uitm.edu.my') && !email.endsWith('@uitm.edu.my')) {
    err.textContent = 'Use matricnumber@student.uitm.edu.my or name@uitm.edu.my';
    return;
  }
  err.textContent = '';
  initRealtime(email, password);
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  if (ws) ws.close();
  location.reload();
});

// ================= UPLOAD VIRTUAL CLASSROOM SLIDES (.json) =================
document.getElementById('vcSlideUpload').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed) || !parsed.length) throw new Error('Invalid JSON slide array');
    ws.send(JSON.stringify({ t: 'upload_vc_slides', slides: parsed }));
    alert(`Uploaded ${parsed.length} slides to the Virtual Classroom screen.`);
  } catch {
    alert('Slide JSON must be an array of { "title": "...", "bullets": ["..."] } objects.');
  }
  e.target.value = '';
});

// ================= LIVE CHAT =================
document.getElementById('liveChatForm').addEventListener('submit', e => {
  e.preventDefault();
  const input = document.getElementById('liveChatInput');
  const message = input.value.trim();
  if (!message || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ t: 'chat', message }));
  input.value = '';
});

function appendChatMessage(m) {
  const box = document.getElementById('liveChatMessages');
  if (!box) return;
  const item = document.createElement('div');
  item.className = m.id === myId ? 'msg-me' : 'msg-ai';
  item.innerHTML = `<strong>${escapeHtml(m.name)} (${m.role})</strong><div>${escapeHtml(m.message)}</div>`;
  box.appendChild(item);
  box.scrollTop = box.scrollHeight;
}

function escapeHtml(v) {
  return String(v).replace(/[&<>"']/g, c => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": "'" }[c]));
}

// ================= NAVIGATION =================
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('spatialView').classList.toggle('hidden', tab !== 'classroom');
  document.getElementById('secondaryView').classList.toggle('hidden', tab === 'classroom');

  const title = document.getElementById('pageTitle');
  const sub = document.getElementById('pageSub');

  if (tab === 'classroom') {
    title.textContent = 'Main Virtual Classroom';
    sub.textContent = 'Lecturer-controlled 3D presentation board • Shared space';
  } else if (tab === 'slides') {
    title.textContent = 'Lecture Slides (Self-Paced)';
    sub.textContent = 'Independent from the Virtual Classroom screen — students can navigate freely and download materials.';
    renderSlideDeckTab();
  } else if (tab === 'tutor') {
    title.textContent = 'AI Networking Tutor';
    sub.textContent = 'Ask questions about OSI layers, routers, and switches.';
    renderTutorTab();
  } else if (tab === 'quiz') {
    title.textContent = 'Concept Check Quiz';
    sub.textContent = currentUser.role === 'lecturer' ? 'Edit the live question and answer for students.' : "Answer today's networking check.";
    renderQuizTab();
  } else if (tab === 'analytics') {
    title.textContent = 'Learning & Session Analytics';
    sub.textContent = 'Real-time classroom telemetry.';
    renderAnalyticsTab();
  } else if (tab === 'video') {
    title.textContent = 'Video Learning';
    sub.textContent = 'Upload and download lesson videos.';
    renderVideoTab();
  }
}

// ================= VIRTUAL CLASSROOM SLIDES =================
function wrap(g, text, maxWidth) {
  const words = String(text || '').split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function drawVCSlide() {
  const c = document.getElementById('slideCanvas');
  const g = c.getContext('2d');
  const s = vcSlides[vcSlideNo] || { title: '', bullets: [] };
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#2563eb';
  g.fillRect(0, 0, c.width, 14);
  g.textAlign = 'left';
  g.textBaseline = 'top';

  g.fillStyle = '#0e1738';
  g.font = 'bold 52px sans-serif';
  let y = 64;
  for (const l of wrap(g, s.title, c.width - 140)) { g.fillText(l, 70, y); y += 64; }
  y += 24;

  g.font = '36px sans-serif';
  for (const b of (s.bullets || [])) {
    g.fillStyle = '#2563eb';
    g.fillText('•', 80, y);
    g.fillStyle = '#334155';
    for (const l of wrap(g, b, c.width - 220)) { g.fillText(l, 120, y); y += 48; }
    y += 16;
  }

  g.fillStyle = '#94a3b8';
  g.font = '24px sans-serif';
  g.textAlign = 'right';
  g.fillText(`${vcSlideNo + 1} / ${vcSlides.length}`, c.width - 50, c.height - 48);

  const boardEl = document.querySelector('#board');
  const mesh = boardEl && boardEl.getObject3D('mesh');
  if (mesh && mesh.material.map) mesh.material.map.needsUpdate = true;
}

function setVCSlide(n) {
  vcSlideNo = Math.min(Math.max(n, 0), vcSlides.length - 1);
  document.getElementById('vcSlideNo').textContent = `Slide ${vcSlideNo + 1}/${vcSlides.length}`;
  drawVCSlide();
}

function goVC(d) {
  if (currentUser.role !== 'lecturer') return;
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ t: 'slide', n: Math.min(Math.max(vcSlideNo + d, 0), vcSlides.length - 1) }));
  }
}

function applyRoleUI() {
  const isLec = currentUser.role === 'lecturer';
  document.getElementById('slidePrevBtn').style.display = isLec ? '' : 'none';
  document.getElementById('slideNextBtn').style.display = isLec ? '' : 'none';
  document.getElementById('vcUploadLabel').classList.toggle('hidden', !isLec);
  document.getElementById('roleBadge').textContent = isLec ? 'LECTURER VIEW' : 'STUDENT VIEW';
}

// ================= PARTICIPANTS & 3D =================
function colorFor(id) {
  const palette = ['#6c8ef2', '#4bc0c8', '#eeb462', '#d982b5', '#829ab1'];
  return palette[id % palette.length];
}

function renderParticipants() {
  const list = document.getElementById('participantList');
  const entries = Object.entries(peerNames);
  document.getElementById('countLabel').textContent = `${entries.length + (myId ? 1 : 0)} participants in this room`;
  const row = (id, name, role, own) =>
    `<div class="p-row"><div class="p-left"><div class="p-dot" style="background:${colorFor(Number(id) || 1)}"></div><span>${escapeHtml(name)}</span><small style="color:var(--muted)">${role === 'lecturer' ? 'Lecturer' : 'Student'}</small></div>${own ? '<span class="you-badge">YOU</span>' : ''}</div>`;
  list.innerHTML = (myId ? row(myId, currentUser.name, currentUser.role, true) : '') + entries.map(([id, n]) => row(id, n, peerRoles[id] || 'student', false)).join('');
}

function avatar(id, name = '') {
  if (avatars[id]) {
    if (name) {
      const label = avatars[id].querySelector('a-text');
      if (label) label.setAttribute('value', name);
    }
    return avatars[id];
  }

  const e = document.createElement('a-sphere');
  e.setAttribute('radius', 0.24);
  e.setAttribute('color', colorFor(id));

  // Floating name tag above the user's head
  const label = document.createElement('a-text');
  label.setAttribute('value', name || peerNames[id] || '');
  label.setAttribute('align', 'center');
  label.setAttribute('position', '0 0.45 0');
  label.setAttribute('scale', '0.9 0.9 0.9');
  label.setAttribute('color', '#0f172a');
  label.setAttribute('side', 'double'); // Visible from both front and back
  e.appendChild(label);

  document.querySelector('#others').appendChild(e);
  avatars[id] = e;
  return e;
}

function setPose(id, p, r, name) {
  if (name && peerNames[id] !== name) {
    peerNames[id] = name;
    renderParticipants();
  }
  const e = avatar(id, name || peerNames[id]);
  e.object3D.position.set(p.x, p.y, p.z);
  e.object3D.rotation.set(r.x, r.y, r.z);
}

function setObj(o) {
  const cube = document.getElementById('sharedCube');
  cube.object3D.rotation.y = (o.ry * Math.PI) / 180;
  const sc = o.scale || 1;
  cube.object3D.scale.set(sc, sc, sc);
  cube.setAttribute('color', `hsl(${o.hue}, 75%, 52%)`);
}

function sendObj(action, dir) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'obj', action, dir }));
}

async function toggleClassroomFullscreen() {
  const stage = document.querySelector('.stage-wrap');
  if (document.fullscreenElement === stage) await document.exitFullscreen();
  else await stage.requestFullscreen();
}

// ================= MATERIALS API =================
async function loadMaterials() {
  try {
    const res = await fetch('/api/materials');
    materials = await res.json();
    if (activeTab === 'slides') renderSlideDeckTab();
    if (activeTab === 'video') renderVideoTab();
  } catch {}
}

function uploadMaterial(kind, fileInputId) {
  const file = document.getElementById(fileInputId).files[0];
  if (!file) return alert('Choose a file first.');
  const reader = new FileReader();
  reader.onload = async () => {
    const res = await fetch(`/api/materials/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name, dataUrl: reader.result, role: currentUser.role, uploadedBy: currentUser.name })
    });
    if (res.ok) {
      alert(`Uploaded "${file.name}" for students to download.`);
      loadMaterials();
    } else {
      alert('Upload failed.');
    }
  };
  reader.readAsDataURL(file);
}

// ================= SECONDARY TABS =================
function goPersonalSlide(d) {
  personalSlideNo = Math.min(Math.max(personalSlideNo + d, 0), personalSlides.length - 1);
  renderSlideDeckTab();
}

function renderSlideDeckTab() {
  const s = personalSlides[personalSlideNo] || { title: '', bullets: [] };
  const isLec = currentUser.role === 'lecturer';
  const uploadBox = isLec ? `
    <div class="subpage-card">
      <h3 style="margin-bottom:8px">Upload Downloadable Lecture Slide (Lecturer)</h3>
      <div style="display:flex;gap:10px;align-items:center">
        <input type="file" id="slideFileInput">
        <button class="ctrl-primary" onclick="uploadMaterial('slides', 'slideFileInput')">Upload Slide</button>
      </div>
    </div>` : '';

  const filesHtml = materials.slides.length
    ? materials.slides.map(f => `<div class="file-row"><span>${escapeHtml(f.name)}</span><a class="ctrl-secondary" href="/api/materials/slides/${f.id}/download">Download</a></div>`).join('')
    : '<p style="font-size:13px;color:var(--muted);margin-top:8px">No downloadable slides uploaded yet.</p>';

  document.getElementById('secondaryView').innerHTML = `
    <div class="subpage-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>Self-Paced Slide ${personalSlideNo + 1} of ${personalSlides.length} (Does not change Virtual Classroom)</strong>
        <div style="display:flex;gap:8px">
          <button class="ctrl-secondary" onclick="goPersonalSlide(-1)">← Previous</button>
          <button class="ctrl-primary" onclick="goPersonalSlide(1)">Next →</button>
        </div>
      </div>
      <div class="slide-deck-preview">
        <div class="slide-sheet">
          <h2 style="font-size:24px;color:var(--navy);margin-bottom:18px">${escapeHtml(s.title)}</h2>
          <ul class="bullet-clean" style="font-size:16px">${(s.bullets || []).map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
        </div>
      </div>
    </div>
    ${uploadBox}
    <div class="subpage-card">
      <h3>Downloadable Lecture Slides</h3>
      ${filesHtml}
    </div>`;
}

function renderVideoTab() {
  const isLec = currentUser.role === 'lecturer';
  const uploadBox = isLec ? `
    <div class="subpage-card">
      <h3 style="margin-bottom:8px">Upload Lesson Video (Lecturer)</h3>
      <div style="display:flex;gap:10px;align-items:center">
        <input type="file" id="videoFileInput" accept="video/*">
        <button class="ctrl-primary" onclick="uploadMaterial('videos', 'videoFileInput')">Upload Video</button>
      </div>
    </div>` : '';

  const filesHtml = materials.videos.length
    ? materials.videos.map(f => `<div class="file-row"><span>${escapeHtml(f.name)}</span><a class="ctrl-secondary" href="/api/materials/videos/${f.id}/download">Download Video</a></div>`).join('')
    : '<p style="font-size:13px;color:var(--muted);margin-top:8px">No downloadable videos uploaded yet.</p>';

  document.getElementById('secondaryView').innerHTML = `${uploadBox}<div class="subpage-card"><h3>Available Lesson Videos</h3>${filesHtml}</div>`;
}

function renderQuizTab() {
  const isLec = currentUser.role === 'lecturer';
  const editor = isLec ? `
    <div class="subpage-card">
      <h3 style="margin-bottom:12px">Edit Quiz Question & Answer (Lecturer)</h3>
      <form onsubmit="saveQuiz(event)">
        <div class="field"><label>Question</label><input id="qText" value="${escapeHtml(quizState.question)}" required></div>
        <div class="field"><label>Option A</label><input id="qOpt0" value="${escapeHtml(quizState.options[0] || '')}" required></div>
        <div class="field"><label>Option B</label><input id="qOpt1" value="${escapeHtml(quizState.options[1] || '')}" required></div>
        <div class="field"><label>Option C</label><input id="qOpt2" value="${escapeHtml(quizState.options[2] || '')}" required></div>
        <div class="field"><label>Correct Answer</label>
          <select id="qCorrect">
            <option value="0" ${quizState.correctIndex === 0 ? 'selected' : ''}>Option A</option>
            <option value="1" ${quizState.correctIndex === 1 ? 'selected' : ''}>Option B</option>
            <option value="2" ${quizState.correctIndex === 2 ? 'selected' : ''}>Option C</option>
          </select>
        </div>
        <button type="submit" class="ctrl-primary">Save & Broadcast Quiz</button>
      </form>
    </div>` : '';

  const optsHtml = quizState.options.map((opt, idx) =>
    `<button class="ctrl-secondary" style="text-align:left" onclick="checkAnswer(this, ${idx})">${String.fromCharCode(65 + idx)}. ${escapeHtml(opt)}</button>`
  ).join('');

  document.getElementById('secondaryView').innerHTML = `
    <div class="subpage-card">
      <h3 style="margin-bottom:10px">Live Concept Check</h3>
      <p style="font-size:15px;margin-bottom:16px">${escapeHtml(quizState.question)}</p>
      <div style="display:flex;flex-direction:column;gap:10px;max-width:460px">${optsHtml}</div>
    </div>
    ${editor}`;
}

function saveQuiz(e) {
  e.preventDefault();
  const updated = {
    question: document.getElementById('qText').value,
    options: [
      document.getElementById('qOpt0').value,
      document.getElementById('qOpt1').value,
      document.getElementById('qOpt2').value
    ],
    correctIndex: Number(document.getElementById('qCorrect').value)
  };
  ws.send(JSON.stringify({ t: 'update_quiz', quiz: updated }));
  alert('Quiz updated for all students!');
}

function checkAnswer(btn, idx) {
  const ok = idx === quizState.correctIndex;
  btn.style.borderColor = ok ? '#10b981' : '#ef4444';
  btn.textContent += ok ? ' — ✓ Correct!' : ' — ✗ Try again';
}

function renderTutorTab() {
  document.getElementById('secondaryView').innerHTML = `
    <div class="subpage-card">
      <div class="chat-box" id="chatBox"><div class="msg-ai">Hi ${escapeHtml(currentUser.name)}! Ask me anything about Computer Networking.</div></div>
      <form onsubmit="askTutor(event)" style="display:flex;gap:10px">
        <input id="tutorInput" type="text" placeholder="Ask about OSI layers, routers, or switches..." style="flex:1;padding:11px;border:1px solid var(--border);border-radius:10px">
        <button type="submit" class="ctrl-primary">Send</button>
      </form>
    </div>`;
}

function askTutor(e) {
  e.preventDefault();
  const input = document.getElementById('tutorInput');
  const q = input.value.trim();
  if (!q) return;
  const box = document.getElementById('chatBox');
  box.innerHTML += `<div class="msg-me">${escapeHtml(q)}</div>`;
  input.value = '';
  const reply = /osi/i.test(q)
    ? 'The OSI model has 7 layers: Physical, Data Link, Network, Transport, Session, Presentation, and Application.'
    : 'Switches connect local devices at Layer 2 (MAC addresses), while routers connect different networks at Layer 3 (IP addresses).';
  box.innerHTML += `<div class="msg-ai">${reply}</div>`;
  box.scrollTop = box.scrollHeight;
}

function renderAnalyticsTab() {
  const count = Object.keys(peerNames).length + (myId ? 1 : 0);
  document.getElementById('secondaryView').innerHTML = `
    <div class="subpage-card">
      <h3 style="margin-bottom:16px">Live Session Telemetry</h3>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">
        <div class="card"><div class="widget-sub">Active Users</div><div style="font-size:28px;font-weight:800">${count}</div></div>
        <div class="card"><div class="widget-sub">Virtual Screen Slide</div><div style="font-size:28px;font-weight:800">${vcSlideNo + 1} / ${vcSlides.length}</div></div>
        <div class="card"><div class="widget-sub">Your Self-Paced Slide</div><div style="font-size:28px;font-weight:800">${personalSlideNo + 1} / ${personalSlides.length}</div></div>
      </div>
    </div>`;
}

// ================= WEBSOCKET INIT =================
function initRealtime(email, password) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);

  ws.onmessage = async ev => {
    const m = JSON.parse(ev.data);
    if (m.t === 'error') {
      document.getElementById('loginError').textContent = m.msg;
      ws.close();
      ws = null;
      return;
    }
    if (m.t === 'init') {
      myId = m.id;
      currentUser = { name: m.name, email: m.email, initial: m.name[0].toUpperCase(), role: m.role, code: m.roomId };
      vcSlides = m.vcSlides || vcSlides;
      personalSlides = JSON.parse(JSON.stringify(vcSlides));
      vcSlideNo = m.vcSlide || 0;
      if (m.quiz) quizState = m.quiz;

      document.getElementById('sbName').textContent = currentUser.name;
      document.getElementById('sbInitial').textContent = currentUser.initial;
      document.getElementById('sbRole').textContent = currentUser.role === 'lecturer' ? 'Lecturer' : 'Student';
      document.getElementById('topName').textContent = currentUser.name;
      document.getElementById('topInitial').textContent = currentUser.initial;

      document.getElementById('loginScreen').style.display = 'none';
      document.getElementById('appShell').style.display = 'flex';
      applyRoleUI();
      if (m.spawn) {
        const cam = document.querySelector('#cam');
        if (cam) {
          cam.object3D.position.set(m.spawn.x, m.spawn.y, m.spawn.z);
          cam.setAttribute('position', `${m.spawn.x} ${m.spawn.y} ${m.spawn.z}`);
          console.log('Assigned seat:', m.seatIndex, 'at', m.spawn);
        }
      }

      m.users.forEach(([id, u]) => { peerNames[id] = u.name; peerRoles[id] = u.role; if (u.p && u.r) setPose(id, u.p, u.r, u.name); });
      renderParticipants();
      setVCSlide(vcSlideNo);
      setObj(m.obj);
      loadMaterials();
    } else if (m.t === 'join') {
      peerNames[m.id] = m.name; peerRoles[m.id] = m.role;
      if (m.p && m.r) setPose(m.id, m.p, m.r, m.name);
      renderParticipants();
    } else if (m.t === 'pose') {
      setPose(m.id, m.p, m.r, m.name);
    } else if (m.t === 'slide') {
      setVCSlide(m.n);
    } else if (m.t === 'vc_slides') {
      vcSlides = m.slides;
      setVCSlide(m.n || 0);
    } else if (m.t === 'quiz_updated') {
      quizState = m.quiz;
      if (activeTab === 'quiz') renderQuizTab();
    } else if (m.t === 'materials_updated') {
      loadMaterials();
    } else if (m.t === 'obj') {
      setObj(m.obj);
    } else if (m.t === 'chat') {
      appendChatMessage(m);
    } else if (m.t === 'leave') {
      if (avatars[m.id]) { avatars[m.id].remove(); delete avatars[m.id]; }
      delete peerNames[m.id]; delete peerRoles[m.id];
      renderParticipants();
    } else if (m.t === 'pong') {
      const ms = Math.max(1, Math.round(performance.now() - m.ts));
      document.getElementById('latVal').textContent = `${ms} ms`;
      document.getElementById('latStatus').textContent = ms < 100 ? 'Good connection' : 'Moderate latency';
    }
  };

  ws.onopen = () => {
    ws.send(JSON.stringify({ t: 'join', email, password, roomId: 'CSC712' }));
    const cam = document.querySelector('#cam');
    document.getElementById('sharedCube').addEventListener('click', () => sendObj('rotate', 1));
    poseTimer = setInterval(() => {
      if (ws.readyState !== 1) return;
      const p = cam.object3D.position, r = cam.object3D.rotation;
      ws.send(JSON.stringify({ t: 'pose', p: { x: p.x, y: p.y, z: p.z }, r: { x: r.x, y: r.y, z: r.z } }));
    }, 100);
    pingTimer = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', ts: performance.now() })); }, 1000);
  };
  ws.onclose = () => { clearInterval(poseTimer); clearInterval(pingTimer); };
}

// ================= BOTTOM POP-UP PARTICIPATION MENU =================
let microphoneMuted = false;
let handRaised = false;
let toastTimer = null;

function showClassroomToast(message) {
  const toast = document.getElementById('classroomToast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
}

function toggleSpatialMenu(forceState) {
  const panel = document.getElementById('spatialQuickMenu');
  const launcher = document.getElementById('spatialMenuLauncher');
  if (!panel || !launcher) return;
  const shouldOpen = typeof forceState === 'boolean' ? forceState : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !shouldOpen);
  launcher.setAttribute('aria-expanded', String(shouldOpen));
}

function updateParticipationUI() {
  document.getElementById('muteIcon').textContent = microphoneMuted ? '🔇' : '🎙️';
  document.getElementById('muteLabel').textContent = microphoneMuted ? 'Unmute' : 'Mute';
  document.getElementById('muteControl').classList.toggle('active', microphoneMuted);

  document.getElementById('raiseHandIcon').textContent = handRaised ? '✋' : '🙋';
  document.getElementById('raiseHandLabel').textContent = handRaised ? 'Hand Down' : 'Hand Up';
  document.getElementById('raiseHandControl').classList.toggle('active', handRaised);

  document.getElementById('classroomStatus').textContent =
    `${microphoneMuted ? '🔇 Mic muted' : '🎙️ Mic on'} · ${handRaised ? '✋ Hand up' : 'Hand down'}`;
}

function toggleMic() {
  microphoneMuted = !microphoneMuted;
  updateParticipationUI();
  showClassroomToast(microphoneMuted ? 'Microphone muted' : 'Microphone unmuted');
}

function toggleRaiseHand() {
  handRaised = !handRaised;
  updateParticipationUI();
  showClassroomToast(handRaised ? `${currentUser.name || 'You'} raised hand` : 'Hand lowered');
}

function toggleReactionPicker() {
  const picker = document.getElementById('reactionPicker');
  if (picker) picker.classList.toggle('hidden');
}

function sendReaction(emoji) {
  showClassroomToast(`${emoji} ${currentUser.name || 'You'} reacted`);
  const pop = document.createElement('div');
  pop.textContent = emoji;
  pop.style.cssText =
    'position:absolute;left:50%;top:45%;transform:translate(-50%,-50%);font-size:58px;z-index:22;pointer-events:none;animation:floatReaction .9s ease-out forwards';
  document.querySelector('.stage-wrap').appendChild(pop);
  setTimeout(() => pop.remove(), 950);
}

// Close pop-up when pressing Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleSpatialMenu(false);
});
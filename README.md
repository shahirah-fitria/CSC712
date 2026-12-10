# Shared Spatial Classroom (PoC)

**Project:** Enhancing Remote Education Through Interactive Spatial Computing
**Question:** How can interactive spatial computing be used to create more engaging and effective remote learning experiences for tertiary education?
**Deliverable:** PoC prototype

## What it demonstrates

| Feature | What it shows |
|---|---|
| Shared 3D room | Students share one virtual classroom (spatial co-presence) |
| Avatars | Each user's head position and orientation is synced at 20 Hz |
| Synced slide board | Any user can change the slide; everyone sees it at once. Slide content lives in `public/slides.json` (edit it to change the lecture) |
| Shared 3D object | Click the cube (or "Rotate object"): everyone sees it rotate and change colour |
| Late-join state | Users who join late receive the current room state |
| Live latency (RTT) | Ping/pong round trip shown on screen, usable for evaluation |

## Architecture

```
Browser (A-Frame / WebXR)  <-- WebSocket (JSON) -->  Node.js server (authoritative state)
   pose @ 20 Hz, slide cmd                              broadcast to others
```

## Run

```bash
npm install
npm start
```

Open `http://localhost:3000` in 2-3 browser tabs. Move with WASD and mouse, click Next/Prev. Avatars and slides should sync across tabs.

## Automated sync test

With the server running (in a second terminal):

```bash
npm test
```

## Try it on other devices (same Wi-Fi)

Find your computer's IP (`ipconfig` on Windows, `ip a` on Linux, `ifconfig` on macOS), then open `http://<your-ip>:3000` on the other device. For a VR headset browser, WebXR needs HTTPS (for example via `ngrok http 3000`).

## Suggested next steps

1. Role-based control (only the lecturer can change slides)
2. Hand/controller tracking and VR mode on a headset
3. Spatial voice chat (WebRTC)
4. A learning interaction, such as a shared 3D model or a quiz
5. User testing and metrics (latency, engagement, usability)

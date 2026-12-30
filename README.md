# Shared Spatial Classroom — Multiplayer Upgrade

## Features added
- Room-code validation (default classroom code: `CSC712`).
- Lecturer role requires a server-side password.
- Only the authenticated lecturer can change slides; the server enforces this.
- Student and lecturer presence list with role labels.
- Live chat broadcast to everyone in the same classroom.
- Room-scoped avatar pose, slide and shared-object synchronization.
- HTTPS/WSS-compatible connection URL for deployment.

## Run locally
1. Install Node.js (LTS).
2. Open a terminal in this folder.
3. Run `npm install` (the `node_modules` folder is not required in the ZIP).
4. Set a lecturer password before starting:
   - PowerShell: `$env:LECTURER_PASSWORD="YourStrongPassword"; $env:CLASSROOM_CODE="CSC712"`
   - macOS/Linux: `export LECTURER_PASSWORD="YourStrongPassword" CLASSROOM_CODE="CSC712"`
5. Run `npm start`.
6. Open `http://localhost:3000` in your browser.
7. Join as lecturer using the classroom code and password. Open another browser/incognito window to join as students.

Default classroom code is `CSC712`. If `LECTURER_PASSWORD` is not set, the server uses the unsafe development fallback `ChangeThisLecturerPassword`; always set a strong environment value before sharing or deploying.

## Multi-computer local testing
All devices must be on a network that can reach the host computer. Find the host's LAN IP and visit `http://HOST-LAN-IP:3000`. Allow inbound TCP port 3000 through the host firewall. For internet access, deploy the Node.js app to a host that supports persistent WebSocket connections and configure `LECTURER_PASSWORD` and `CLASSROOM_CODE` as environment variables. Do not use a static-only host.

## Important limitations
This is a coursework prototype, not production authentication. Lecturer password is a shared secret; use HTTPS in deployment, a strong secret, and proper user authentication/rate limiting for public use. Chat history is live-only and is not stored. Rooms are in-memory and are cleared when their last participant leaves or the server restarts.

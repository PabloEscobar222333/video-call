# Meetup: browser video chat

Realtime video chat built on WebRTC. Features:

- **Video + audio calls** with up to 4 people per room. Media goes directly between browsers (peer-to-peer).
- **Front/back camera switch** on phones. On laptops with several cameras, the same button cycles through them. The call keeps going while you switch.
- **Screen sharing while your camera stays on.** The screen is sent as a second video stream, so others see your screen on the main stage and your camera in the side strip.
- **Pop-out video** (picture-in-picture): keep the other person's video floating on top while you present another window.
- **Zoom each video yourself:** every tile, including your own and the lobby preview, has a Fit/Fill button (show the whole picture, or the default view: filled and slightly zoomed in). Pinch on a phone, or Ctrl/⌘ + scroll on a computer, to zoom in up to 2× fill. Zoom only changes your own view, never what others see. Your self-view zoom is remembered.
- The camera stays on for the whole call (there is no camera-off button). Mute and connection status are shown to everyone, plus an invite link.
- **Works on phones:** portrait and landscape layouts (in landscape the controls move to a side column). A fullscreen button on shared screens, which also turns Android to landscape. The Invite button opens the phone's share sheet. The screen stays awake during a call.

## Run it

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000, type your name and join a room. Open the invite link in a second browser tab or on another device to join the same room.

## Testing on a phone

Browsers only allow camera access on `https://` (or on `localhost`), so a phone on your Wi-Fi can't use `http://192.168.x.x:3000`. Two options:

**1. A tunnel (easiest).** This gives you a public https URL that points at your laptop:

```bash
npx cloudflared tunnel --url http://localhost:3000
```

Open the `https://….trycloudflare.com` address it prints on both devices.

**2. A self-signed certificate on your LAN:**

```bash
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 365 -subj "/CN=localhost"
```

```bash
SSL_KEY=key.pem SSL_CERT=cert.pem npm start
```

Then open `https://<your-laptop-ip>:3000` on the phone and accept the certificate warning.

## Deploying

**Render (one click):** [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/PabloEscobar222333/video-call)

The repo includes a `render.yaml` Blueprint (a free Node web service with `npm install` / `npm start`). Render gives you an `https://….onrender.com` URL, so cameras work on phones too. On the free plan the service sleeps after about 15 minutes idle and takes roughly 30 seconds to wake on the next visit. To add a TURN server, set the `TURN_*` variables below under the service's **Environment** tab.

**Anywhere else:** run `npm start` on any Node 18+ host behind HTTPS (Render, Fly.io, Railway, a VPS with Caddy or nginx, and so on). The WebSocket runs on the same port at `/ws`.

For calls between strict networks (corporate firewalls, some mobile carriers), add a TURN server. STUN alone won't connect every pair of networks:

```bash
TURN_URL=turn:turn.example.com:3478 TURN_USERNAME=user TURN_CREDENTIAL=pass npm start
```

Other setting: `PORT` (default 3000).

## Platform notes

- **Screen sharing is desktop-only.** iOS Safari and Android browsers don't support `getDisplayMedia`, so the share button is hidden there. Phones can still *watch* a shared screen.
- **Background tabs:** on desktop, the call (camera and screen) keeps running when you switch tabs or apps. Phones pause the camera when the browser goes to the background; that's an OS rule a web app can't override.
- **Room size:** a call holds at most 4 people; a 5th person trying to join sees a "room is full" message. Every person connects directly to every other person (a mesh), which works well at this size. To change the limit, edit `MAX_PEERS_PER_ROOM` in `server.js`.

## Files

- `server.js`: serves `public/` and relays WebRTC signaling messages over WebSocket.
- `public/app.js`: the client: media capture, peer connections, camera flip, screen share and layout.
- `public/style.css`, `public/index.html`: the UI.

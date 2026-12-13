// WebRTC video chat client.
//
// Topology: full mesh. Every participant has one RTCPeerConnection per other
// participant. Each connection carries:
//   - the camera stream (audio + video), always
//   - the screen stream (video [+ audio]), only while screen sharing
// Because the screen is sent as an *extra* stream instead of replacing the
// camera track, everyone keeps seeing your camera while you present.
//
// Negotiation uses the "perfect negotiation" pattern so either side can add or
// remove tracks (e.g. start/stop screen share) at any time without glare.

const $ = (sel) => document.querySelector(sel);

// Ask for Full HD: the browser picks the closest the camera supports, so a 720p webcam
// gives 720p and a 1080p/4K camera gives 1080p. Not higher on purpose: every person
// encodes a separate stream per other person (mesh), and 4K x3 would overheat phones and
// need far more upload bandwidth than almost anyone has.
const VIDEO_CONSTRAINTS = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };

// Sending quality. Chrome's defaults cap camera video around 2.5 Mbps and start at
// ~300 kbps, which keeps the first seconds of a call blurry.
const CAMERA_MAX_BITRATE = 4_500_000; // enough for crisp 1080p30
const SCREEN_MAX_BITRATE = 3_000_000;
const START_BITRATE_KBPS = 1500;
const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

const ICONS = {
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  micOff:
    '<path d="m2 2 20 20"/><path d="M18.9 13.5A7 7 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.3V5a3 3 0 0 0-5.7-1.3"/><path d="M9 9v3a3 3 0 0 0 5.1 2.1"/><path d="M12 19v3"/>',
  flip: '<path d="M20 7h-3.5l-2-3h-5l-2 3H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Z"/><path d="M9 13.5a3 3 0 0 1 5.4-1.8"/><path d="M14.5 10v1.9h-1.9"/><path d="M15 13.5a3 3 0 0 1-5.4 1.8"/><path d="M9.5 17v-1.9h1.9"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  screen: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="m9 10 3-3 3 3"/><path d="M12 7v6"/>',
  screenOff: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="m9.5 7.5 5 5"/><path d="m14.5 7.5-5 5"/>',
  popout: '<path d="M21 11V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6"/><rect x="13" y="13" width="9" height="7" rx="1"/>',
  fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  phone:
    '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>',
  shrink:
    '<path d="m15 15 6 6m-6-6v4.8m0-4.8h4.8"/><path d="M9 19.8V15m0 0H4.2M9 15l-6 6"/><path d="M15 4.2V9m0 0h4.8M15 9l6-6"/><path d="M9 4.2V9m0 0H4.2M9 9 3 3"/>',
  expand:
    '<path d="m21 21-6-6m6 6v-4.8m0 4.8h-4.8"/><path d="M3 16.2V21m0 0h4.8M3 21l6-6"/><path d="M21 7.8V3m0 0h-4.8M21 3l-6 6"/><path d="M3 7.8V3m0 0h4.8M3 3l6 6"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  ws: null,
  myId: null,
  name: '',
  room: '',
  inCall: false,
  /** True for the person who created the room: only they can zoom tiles out. */
  isHost: false,
  callStartedAt: 0,
  rtcConfig: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
  localStream: new MediaStream(), // camera + mic (stream object stays the same across camera flips)
  screenStream: null,
  facingMode: 'user', // 'user' (front) | 'environment' (back) | undefined on desktop webcams
  cameraCount: 0,
  micOn: true,
  camOn: true,
  hideSelfView: false,
  flipping: false,
  /** @type {Map<string, Peer>} */
  peers: new Map(),
  /** @type {Map<string, Tile>} */
  tiles: new Map(),
  featuredKey: null,
};

/**
 * @typedef {Object} Peer
 * @property {string} id
 * @property {string} name
 * @property {RTCPeerConnection} pc
 * @property {boolean} polite
 * @property {boolean} makingOffer
 * @property {boolean} ignoreOffer
 * @property {Record<string, RTCRtpSender>} camSenders
 * @property {RTCRtpSender[]} screenSenders
 * @property {Map<string, MediaStream>} remoteStreams
 * @property {{audio:boolean, video:boolean, camStreamId:string|null, screenStreamId:string|null}} meta
 * @property {Promise<void>} queue
 */

/** @typedef {{el: HTMLElement, video: HTMLVideoElement}} Tile */

// ---------------------------------------------------------------------------
// Local media
// ---------------------------------------------------------------------------

// Built-in browsers of social apps often can't use the camera at all.
const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|Snapchat|musical_ly|TikTok|LinkedInApp|Line\/|Twitter|; wv\)/i.test(navigator.userAgent);
const OPEN_IN_BROWSER = 'Open this link in Safari or Chrome. The app you opened it in doesn’t allow camera access.';

/** Explain why getUserMedia failed, in words the person can act on. */
function mediaErrorText(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      if (IN_APP_BROWSER) return OPEN_IN_BROWSER;
      return 'Camera and microphone permission was denied. Allow them for this site (the camera icon in the address bar, or your browser’s site settings), then tap Try again.';
    case 'NotReadableError':
    case 'AbortError':
    case 'TrackStartError':
      return 'Your camera or microphone is being used by another app or tab (Zoom, FaceTime…). Close it, then tap Try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'No camera or microphone was found on this device.';
    default:
      return `Could not start camera or microphone (${err?.name || 'unknown error'}).`;
  }
}

function showMediaProblem(text, canRetry) {
  const msg = $('#previewMsg');
  msg.textContent = text;
  if (canRetry) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip retry';
    btn.textContent = 'Try again';
    btn.addEventListener('click', () => {
      msg.textContent = 'Starting camera…';
      mediaReady = startLocalMedia();
    });
    msg.append(' ', btn);
  }
}

async function startLocalMedia() {
  // Start clean so "Try again" doesn't stack tracks.
  for (const t of state.localStream.getTracks()) {
    t.stop();
    state.localStream.removeTrack(t);
  }
  state.camOn = true;
  state.micOn = true;

  if (!navigator.mediaDevices?.getUserMedia) {
    state.camOn = false;
    state.micOn = false;
    showMediaProblem(
      IN_APP_BROWSER
        ? OPEN_IN_BROWSER
        : 'Camera access needs a secure (https://) page. Open the https:// link to use your camera.',
      false,
    );
    syncControls();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { ...VIDEO_CONSTRAINTS, facingMode: 'user' },
      audio: AUDIO_CONSTRAINTS,
    });
    stream.getTracks().forEach((t) => state.localStream.addTrack(t));
    $('#previewMsg').textContent = '';
  } catch (err) {
    console.warn('Camera+mic failed, trying mic only', err);
    try {
      const audio = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
      audio.getTracks().forEach((t) => state.localStream.addTrack(t));
      state.camOn = false;
      showMediaProblem(`Joining with audio only. ${mediaErrorText(err)}`, err.name !== 'NotFoundError');
    } catch (err2) {
      console.warn('Mic failed too', err2);
      state.camOn = false;
      state.micOn = false;
      showMediaProblem(`${mediaErrorText(err2)} You can still join to watch and listen.`, true);
    }
  }
  const vt = state.localStream.getVideoTracks()[0];
  if (vt) state.facingMode = vt.getSettings().facingMode ?? 'user';
  attachPreview();
  await refreshCameraCount();
  syncControls();
}

function attachPreview() {
  const video = $('#previewVideo');
  video.srcObject = state.localStream;
  $('#previewTile').classList.toggle('mirrored', isMirrored());
  video.play().catch(() => {});
}

function isMirrored() {
  // Mirror the self view for front/desktop cameras only; the back camera should read naturally.
  return state.facingMode !== 'environment';
}

async function refreshCameraCount() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    state.cameraCount = devices.filter((d) => d.kind === 'videoinput').length;
  } catch {
    state.cameraCount = 0;
  }
}

/**
 * Switch between front and back camera (or cycle cameras on desktop).
 * Uses RTCRtpSender.replaceTrack so the call keeps going with no renegotiation.
 */
async function flipCamera() {
  if (state.flipping) return;
  const oldTrack = state.localStream.getVideoTracks()[0];
  if (!oldTrack) return;
  state.flipping = true;
  syncControls();

  const oldDeviceId = oldTrack.getSettings().deviceId;
  const wanted = state.facingMode === 'environment' ? 'user' : 'environment';
  const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');

  // Many phones can't open two cameras at once, so release the current one first.
  oldTrack.stop();

  let newTrack = null;
  let gotWantedFacing = false;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO_CONSTRAINTS, facingMode: { exact: wanted } } });
    newTrack = s.getVideoTracks()[0];
    gotWantedFacing = true;
    // Some desktop browsers ignore facingMode and hand back the same camera.
    if (newTrack.getSettings().deviceId === oldDeviceId && cameras.length > 1) {
      newTrack.stop();
      newTrack = null;
      gotWantedFacing = false;
    }
  } catch {
    /* facingMode not supported (typical on laptops) – fall back to deviceId cycling */
  }

  if (!newTrack && cameras.length > 1) {
    const idx = cameras.findIndex((c) => c.deviceId === oldDeviceId);
    const next = cameras[(idx + 1) % cameras.length];
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO_CONSTRAINTS, deviceId: { exact: next.deviceId } } });
      newTrack = s.getVideoTracks()[0];
    } catch (err) {
      console.warn('Could not open next camera', err);
    }
  }

  if (!newTrack) {
    // Couldn't switch — reopen the original camera so the call doesn't lose video.
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { ...VIDEO_CONSTRAINTS, deviceId: oldDeviceId ? { exact: oldDeviceId } : undefined },
      });
      newTrack = s.getVideoTracks()[0];
    } catch (err) {
      console.error('Lost camera', err);
    }
    toast('Could not switch camera');
  }

  state.localStream.removeTrack(oldTrack);
  if (newTrack) {
    newTrack.enabled = state.camOn;
    state.localStream.addTrack(newTrack);
    // Desktop webcams usually don't report facingMode; treat them as front-facing (mirrored).
    state.facingMode = newTrack.getSettings().facingMode ?? (gotWantedFacing ? wanted : 'user');
  }

  // Swap the outgoing track on every connection in place.
  await Promise.all(
    [...state.peers.values()].map((peer) => {
      const sender = peer.camSenders.video;
      if (sender) return sender.replaceTrack(newTrack).catch((e) => console.warn('replaceTrack failed', e));
      if (newTrack) peer.camSenders.video = peer.pc.addTrack(newTrack, state.localStream);
      return null;
    }),
  );

  refreshLocalVideos();
  state.flipping = false;
  afterLocalStateChange();
}

/** Re-attach the local stream after its tracks changed so every <video> picks up the new camera. */
function refreshLocalVideos() {
  attachPreview();
  const tile = state.tiles.get('local:cam');
  if (tile) {
    tile.video.srcObject = null;
    tile.video.srcObject = state.localStream;
    tile.video.play().catch(() => {});
    tile.el.classList.toggle('mirrored', isMirrored());
  }
}

function toggleMic() {
  const track = state.localStream.getAudioTracks()[0];
  if (!track) return toast('No microphone available');
  state.micOn = !state.micOn;
  track.enabled = state.micOn;
  afterLocalStateChange();
}


function toggleSelfView() {
  state.hideSelfView = !state.hideSelfView;
  if (state.hideSelfView && state.featuredKey === 'local:cam') {
    state.featuredKey = null;
  }
  const hasCam = state.localStream.getVideoTracks().length > 0;
  if (state.hideSelfView) {
    toast(
      state.camOn && hasCam
        ? 'Self-view hidden — gg'
        : 'Self-view hidden — your camera is off',
    );
  } else {
    toast('Self-view shown');
  }
  syncControls();
  layout();
}

function afterLocalStateChange() {
  syncControls();
  broadcastMeta();
  if (state.inCall) renderLocal();
}

// ---------------------------------------------------------------------------
// Screen sharing
// ---------------------------------------------------------------------------

const canShareScreen = !!navigator.mediaDevices?.getDisplayMedia;

async function startScreenShare() {
  if (!canShareScreen) return toast('Screen sharing is not supported on this device');
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 15, max: 30 } },
      audio: true, // tab/system audio where the browser supports it
    });
  } catch (err) {
    if (err.name !== 'NotAllowedError') toast('Could not start screen share');
    return;
  }
  if (!state.inCall) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }

  const [videoTrack] = stream.getVideoTracks();
  if ('contentHint' in videoTrack) videoTrack.contentHint = 'detail'; // favour sharp text over framerate
  // Fires when the user clicks the browser's own "Stop sharing" button.
  videoTrack.addEventListener('ended', stopScreenShare);

  state.screenStream = stream;
  broadcastMeta(); // tell peers which incoming stream is the screen *before* the tracks arrive
  for (const peer of state.peers.values()) addScreenTracks(peer);

  upsertTile('local:screen', { stream, label: 'Your screen', screen: true, muted: true });
  syncControls();
  toast('You are sharing your screen — your camera is still on');
}

function addScreenTracks(peer) {
  if (!state.screenStream) return;
  peer.screenSenders = state.screenStream.getTracks().map((t) => peer.pc.addTrack(t, state.screenStream));
}

function stopScreenShare() {
  if (!state.screenStream) return;
  state.screenStream.getTracks().forEach((t) => t.stop());
  for (const peer of state.peers.values()) {
    for (const sender of peer.screenSenders) {
      try {
        peer.pc.removeTrack(sender); // triggers renegotiation
      } catch {
        /* connection may already be closed */
      }
    }
    peer.screenSenders = [];
  }
  state.screenStream = null;
  broadcastMeta();
  removeTile('local:screen');
  syncControls();
}

// ---------------------------------------------------------------------------
// Signaling
// ---------------------------------------------------------------------------

function wsSend(msg) {
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(msg));
}

function sendSignal(to, data) {
  wsSend({ type: 'signal', to, data });
}

function localMeta() {
  return {
    kind: 'meta',
    audio: state.micOn && state.localStream.getAudioTracks().length > 0,
    video: state.camOn && state.localStream.getVideoTracks().length > 0,
    camStreamId: state.localStream.id,
    screenStreamId: state.screenStream?.id ?? null,
    away: isAway(),
    // Rata Touille: others may switch our camera only if there's another camera to switch to.
    canFlip: state.camOn && state.cameraCount > 1 && state.localStream.getVideoTracks().length > 0,
  };
}

function broadcastMeta() {
  const meta = localMeta();
  for (const id of state.peers.keys()) sendSignal(id, meta);
}

// The room's creator gets a key from the server; keeping it lets them rejoin as host.
function hostKeyStorage(room) {
  return `vc-host:${room}`;
}

function loadHostKey(room) {
  try {
    return localStorage.getItem(hostKeyStorage(room)) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveHostKey(room, key) {
  try {
    localStorage.setItem(hostKeyStorage(room), key);
  } catch {
    /* storage unavailable: host rights last until they leave */
  }
}

async function joinRoom(name, room) {
  state.name = name;
  state.room = room;
  try {
    const res = await fetch('/config');
    if (res.ok) state.rtcConfig = { iceServers: (await res.json()).iceServers };
  } catch {
    /* fall back to default STUN */
  }

  return new Promise((resolve, reject) => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    state.ws = ws;
    let joined = false;

    ws.onopen = () => wsSend({ type: 'join', room, name, hostKey: loadHostKey(room) });
    ws.onerror = () => {
      if (!joined) reject(new Error('Could not reach the server'));
    };
    ws.onclose = () => {
      if (!joined) return reject(new Error('Connection closed'));
      if (state.inCall) leaveRoom({ disconnected: true });
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      switch (msg.type) {
        case 'joined':
          joined = true;
          state.myId = msg.id;
          state.isHost = !!msg.host;
          if (msg.hostKey) saveHostKey(room, msg.hostKey);
          enterCallView();
          // The newcomer starts every connection; people already here wait for its offer.
          for (const p of msg.peers) createPeer(p.id, p.name, true);
          resolve();
          break;
        case 'peer-joined':
          createPeer(msg.id, msg.name, false);
          toast(`${msg.name} joined`);
          break;
        case 'peer-left': {
          const peer = state.peers.get(msg.id);
          if (peer) toast(`${peer.name} left`);
          removePeer(msg.id);
          break;
        }
        case 'signal':
          handleSignal(msg.from, msg.data);
          break;
        case 'error':
          if (!joined) reject(new Error(msg.message));
          else toast(msg.message);
          ws.close();
          break;
      }
    };
  });
}

/** End the call: hang up on everyone, turn the camera and mic off, and show "Call ended". */
function leaveRoom({ disconnected = false } = {}) {
  if (!state.inCall) return;
  state.inCall = false;
  state.hideSelfView = false;
  releaseWakeLock();
  stopScreenShare();
  for (const id of [...state.peers.keys()]) removePeer(id);
  if (state.ws) {
    state.ws.onclose = null;
    state.ws.close();
    state.ws = null;
  }
  for (const key of [...state.tiles.keys()]) removeTile(key);
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  stopLocalMedia();

  const duration = formatDuration(Date.now() - state.callStartedAt);
  $('#endedTitle').textContent = disconnected ? 'Disconnected' : 'Call ended';
  $('#endedInfo').textContent = disconnected
    ? `You lost connection to ${state.room} after ${duration}. Check your internet and rejoin.`
    : `You left ${state.room} · ${duration}`;
  $('#endedError').textContent = '';
  $('#rejoinBtn').disabled = false;
  $('#call').hidden = true;
  $('#ended').hidden = false;
  syncControls();
  $('#rejoinBtn').focus();
}

/** Release the camera and mic so the camera light goes off. */
function stopLocalMedia() {
  for (const t of state.localStream.getTracks()) {
    t.stop();
    state.localStream.removeTrack(t);
  }
  $('#previewVideo').srcObject = null;
}

function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** "Rejoin": turn the camera back on and go straight back into the same room. */
async function rejoin() {
  const btn = $('#rejoinBtn');
  btn.disabled = true;
  $('#endedError').textContent = '';
  try {
    mediaReady = startLocalMedia();
    await mediaReady;
    await joinRoom(state.name, state.room);
    $('#ended').hidden = true;
  } catch (err) {
    $('#endedError').textContent = err.message;
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Peer connections (perfect negotiation)
// ---------------------------------------------------------------------------

// If a connection hasn't come up after this long, restart ICE instead of leaving a black tile.
const CONNECT_TIMEOUT_MS = 8000;

/**
 * @param {boolean} initiator  true if we send the first offer. Only one side of each pair
 *   offers first: when both did at once, Chrome sometimes stopped gathering ICE candidates
 *   after the polite side rolled back, and the call stayed on "Connecting…" forever.
 */
function createPeer(id, name, initiator) {
  if (state.peers.has(id)) return state.peers.get(id);

  const pc = new RTCPeerConnection(state.rtcConfig);
  /** @type {Peer} */
  const peer = {
    id,
    name: name || 'Guest',
    pc,
    polite: state.myId > id, // deterministic: exactly one side of each pair is polite
    makingOffer: false,
    ignoreOffer: false,
    canOffer: initiator,
    watchdog: 0,
    camSenders: {},
    screenSenders: [],
    remoteStreams: new Map(),
    meta: { audio: true, video: true, camStreamId: null, screenStreamId: null },
    queue: Promise.resolve(),
  };
  state.peers.set(id, peer);

  // Send metadata first so the other side can tell camera vs screen apart.
  sendSignal(id, localMeta());

  for (const track of state.localStream.getTracks()) {
    peer.camSenders[track.kind] = pc.addTrack(track, state.localStream);
  }
  // Make sure we can still *receive* even if we have no camera/mic ourselves.
  if (!peer.camSenders.audio) pc.addTransceiver('audio', { direction: 'recvonly' });
  if (!peer.camSenders.video) pc.addTransceiver('video', { direction: 'recvonly' });
  addScreenTracks(peer);

  // Until the other side's first offer has been answered, hold our own offers back
  // (processSignal sends one afterwards if anything is still un-negotiated).
  pc.onnegotiationneeded = () => {
    if (peer.canOffer) negotiate(peer);
  };

  pc.onicecandidate = ({ candidate }) => {
    if (candidate) sendSignal(id, { candidate });
  };

  // Encoding parameters only take effect once a sender is negotiated, so re-apply after each negotiation.
  pc.onsignalingstatechange = () => {
    if (pc.signalingState === 'stable') tuneSenders(peer);
  };

  pc.ontrack = ({ track, streams }) => {
    const stream = streams[0];
    if (!stream) return;
    peer.remoteStreams.set(stream.id, stream);
    track.onunmute = () => renderPeer(peer);
    stream.onremovetrack = () => {
      if (stream.getTracks().length === 0) peer.remoteStreams.delete(stream.id);
      renderPeer(peer);
    };
    renderPeer(peer);
  };

  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    if (s === 'connected') clearTimeout(peer.watchdog);
    else if (s === 'failed') restartConnection(peer);
    else if (s === 'disconnected') watchConnection(peer);
    renderPeer(peer);
  };

  watchConnection(peer);
  renderPeer(peer);
  updatePeopleCount();
  return peer;
}

/** Let video use the full resolution and a higher bitrate (the browser still backs off on slow networks). */
function tuneSenders(peer) {
  const video = [
    [peer.camSenders.video, CAMERA_MAX_BITRATE],
    ...peer.screenSenders.filter((s) => s.track?.kind === 'video').map((s) => [s, SCREEN_MAX_BITRATE]),
  ];
  for (const [sender, maxBitrate] of video) {
    if (!sender) continue;
    const params = sender.getParameters();
    const enc = params.encodings?.[0];
    if (!enc || (enc.maxBitrate === maxBitrate && enc.scaleResolutionDownBy === 1)) continue;
    enc.maxBitrate = maxBitrate;
    enc.scaleResolutionDownBy = 1;
    sender.setParameters(params).catch((err) => console.warn('Could not set video quality', err));
  }
}

/**
 * Ask the other side to start sending at START_BITRATE_KBPS instead of Chrome's ~300 kbps,
 * so video is sharp within a few seconds. Applied to the *remote* description because the
 * sender reads these hints from what the receiver declared. Ignored by non-Chromium browsers.
 */
function withStartBitrate(sdp) {
  return sdp
    .split(/(?=\r\nm=)/)
    .map((section) => {
      if (!section.startsWith('\r\nm=video')) return section;
      const codecs = [...section.matchAll(/a=rtpmap:(\d+) (?!rtx|red|ulpfec|flexfec)[\w-]+\//gi)].map((m) => m[1]);
      for (const pt of codecs) {
        const fmtp = new RegExp(`a=fmtp:${pt} [^\\r\\n]*`);
        if (fmtp.test(section)) {
          section = section.replace(fmtp, (line) =>
            line.includes('x-google-start-bitrate') ? line : `${line};x-google-start-bitrate=${START_BITRATE_KBPS}`,
          );
        } else {
          section = section.replace(
            new RegExp(`a=rtpmap:${pt} [^\\r\\n]*`),
            (line) => `${line}\r\na=fmtp:${pt} x-google-start-bitrate=${START_BITRATE_KBPS}`,
          );
        }
      }
      return section;
    })
    .join('');
}

async function negotiate(peer) {
  const { pc } = peer;
  if (pc.signalingState !== 'stable' || peer.makingOffer) return;
  try {
    peer.makingOffer = true;
    await pc.setLocalDescription();
    sendSignal(peer.id, { description: pc.localDescription });
  } catch (err) {
    console.error('Negotiation failed', err);
  } finally {
    peer.makingOffer = false;
  }
}

/** Restart ICE if the connection isn't up within CONNECT_TIMEOUT_MS. */
function watchConnection(peer) {
  clearTimeout(peer.watchdog);
  peer.watchdog = setTimeout(() => {
    if (state.peers.get(peer.id) !== peer) return;
    if (['connected', 'closed'].includes(peer.pc.connectionState)) return;
    restartConnection(peer);
  }, CONNECT_TIMEOUT_MS);
}

function restartConnection(peer) {
  console.warn(`Connection to ${peer.name} is ${peer.pc.connectionState}; restarting ICE`);
  peer.canOffer = true; // the other side's offer may never have arrived
  peer.pc.restartIce(); // fires negotiationneeded with an ICE-restart offer
  if (peer.pc.signalingState === 'stable') negotiate(peer);
  watchConnection(peer);
}

function handleSignal(from, data) {
  const peer = state.peers.get(from);
  if (!peer) return;
  // Process messages for each peer strictly in order.
  peer.queue = peer.queue.then(() => processSignal(peer, data)).catch((err) => console.error('Signal error', err));
}

async function processSignal(peer, data) {
  const { pc } = peer;

  if (data.kind === 'rata-touille') {
    await rataTouilleFrom(peer);
    return;
  }

  if (data.kind === 'meta') {
    const oldScreen = peer.meta.screenStreamId;
    peer.meta = { ...peer.meta, ...data };
    if (oldScreen && oldScreen !== data.screenStreamId) peer.remoteStreams.delete(oldScreen);
    renderPeer(peer);
    return;
  }

  if (data.description) {
    const description = { type: data.description.type, sdp: withStartBitrate(data.description.sdp) };
    const offerCollision = description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
    peer.ignoreOffer = !peer.polite && offerCollision;
    if (peer.ignoreOffer) return;

    await pc.setRemoteDescription(description);
    if (description.type === 'offer') {
      await pc.setLocalDescription();
      sendSignal(peer.id, { description: pc.localDescription });
    }
    if (!peer.canOffer) {
      // First offer answered: from now on either side may renegotiate. Offer right away
      // for anything their offer didn't cover (e.g. a screen share already running).
      peer.canOffer = true;
      if (pc.getTransceivers().some((t) => !t.mid && !t.stopped)) negotiate(peer);
    }
    return;
  }

  if (data.candidate) {
    try {
      await pc.addIceCandidate(data.candidate);
    } catch (err) {
      if (!peer.ignoreOffer) throw err;
    }
  }
}

function removePeer(id) {
  const peer = state.peers.get(id);
  if (!peer) return;
  clearTimeout(peer.watchdog);
  peer.pc.close();
  state.peers.delete(id);
  removeTile(`${id}:cam`);
  removeTile(`${id}:screen`);
  updatePeopleCount();
}

// ---------------------------------------------------------------------------
// Per-tile zoom (only changes how *you* see a tile; what is sent is untouched)
// ---------------------------------------------------------------------------
//
// Zoom level z: 0 = whole picture (fit, nothing cropped), 1 = fill the tile (cropped, the
// old default), up to ZOOM_MAX = that many times "fill". It is stored as a level rather
// than a pixel scale so Fit/Fill stay exact when tiles resize or a phone rotates.

const ZOOM_MAX = 4;
/** Cameras start a little closer than "fill" so faces read better. */
const DEFAULT_CAMERA_ZOOM = 1.2;
/** Your own picture in the small corner frame (1:1 calls) starts closer still. */
const PIP_DEFAULT_ZOOM = 3;
// v3: the default changed, so earlier saved self-view settings are not reused.
const SELF_ZOOM_STORAGE = 'vc-self-zoom-v3';
/** zoom key -> level. Your preview and your in-call tile share the key 'self'. */
const zoomLevels = new Map();
/** @type {Set<{el: HTMLElement, video: HTMLVideoElement, zk: string, fallback: number, btn: HTMLButtonElement, pinchedAt: number}>} */
const zoomTargets = new Set();
const zoomResize = new ResizeObserver((entries) => {
  for (const { target } of entries) if (target._zoom) applyZoom(target._zoom);
});

function zoomKeyFor(key) {
  return key === 'preview' || key === 'local:cam' ? 'self' : key;
}

/** In a call, only the room's creator may zoom out past a tile's default. */
function canZoomOut() {
  return !state.inCall || state.isHost;
}

function minZoom(t) {
  return canZoomOut() ? 0 : defaultZoom(t);
}

function getZoom(t) {
  return Math.max(chosenZoom(t), minZoom(t));
}

function chosenZoom(t) {
  if (zoomLevels.has(t.zk)) return zoomLevels.get(t.zk);
  if (t.zk === 'self') {
    try {
      const saved = parseFloat(localStorage.getItem(SELF_ZOOM_STORAGE) ?? '');
      if (Number.isFinite(saved)) return saved;
    } catch {
      /* storage unavailable */
    }
  }
  return defaultZoom(t);
}

/** Default level for a tile that hasn't been zoomed by hand: depends on where it is shown. */
function defaultZoom(t) {
  if (t.fallback >= 1 && t.el.parentElement?.id === 'pipSlot') return PIP_DEFAULT_ZOOM;
  return t.fallback;
}

function setZoom(zk, z) {
  zoomLevels.set(zk, z);
  if (zk === 'self') {
    try {
      localStorage.setItem(SELF_ZOOM_STORAGE, String(z));
    } catch {
      /* ignore */
    }
  }
  for (const t of zoomTargets) if (t.zk === zk) applyZoom(t);
}

/** How much bigger "fill" is than "fit" for this tile and video, or null before the video has a size. */
function coverRatio(t) {
  const w = t.el.clientWidth;
  const h = t.el.clientHeight;
  const vw = t.video.videoWidth;
  const vh = t.video.videoHeight;
  if (!w || !h || !vw || !vh) return null;
  const tile = w / h;
  const vid = vw / vh;
  return Math.max(tile / vid, vid / tile);
}

function levelToScale(z, cover) {
  return z <= 1 ? 1 + (cover - 1) * z : cover * z;
}

function scaleToLevel(scale, cover) {
  if (cover - 1 < 0.01) return scale; // same shape: fit and fill are identical
  return scale <= cover ? (scale - 1) / (cover - 1) : scale / cover;
}

function applyZoom(t) {
  const z = getZoom(t);
  const cover = coverRatio(t);
  if (cover == null) {
    // Size unknown yet: approximate with object-fit until the first frame arrives.
    t.video.style.objectFit = z >= 1 ? 'cover' : 'contain';
    t.el.style.setProperty('--zoom', '1');
  } else {
    t.video.style.objectFit = 'contain';
    t.el.style.setProperty('--zoom', levelToScale(z, cover).toFixed(4));
  }
  const filled = z >= 1;
  t.btn.innerHTML = icon(filled ? 'shrink' : 'expand');
  const label = filled ? 'Zoom out: show the whole picture' : 'Zoom in: fill the tile';
  t.btn.title = label;
  t.btn.setAttribute('aria-label', label);
}

/** Pinch (touch), Ctrl/⌘ + scroll or trackpad pinch (desktop), and a Fit/Fill button. */
function addZoom(el, video, key, fallback) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'zoom';
  el.append(btn);
  const t = { el, video, zk: zoomKeyFor(key), fallback, btn, pinchedAt: 0 };
  el._zoom = t;
  zoomTargets.add(t);
  zoomResize.observe(el);
  video.addEventListener('loadedmetadata', () => applyZoom(t));
  video.addEventListener('resize', () => applyZoom(t)); // camera flip / phone rotation changes the shape

  btn.addEventListener('click', (e) => {
    e.stopPropagation(); // don't also move the tile to the stage
    if (!canZoomOut()) return; // the button is hidden for everyone but the room's creator
    // Toggle between the whole picture and this tile's default zoom.
    setZoom(t.zk, getZoom(t) >= 1 ? 0 : Math.max(defaultZoom(t), 1));
  });

  const zoomBy = (factor) => {
    const cover = coverRatio(t);
    if (cover == null) return;
    const floor = levelToScale(minZoom(t), cover);
    const scale = Math.min(Math.max(levelToScale(getZoom(t), cover) * factor, floor), cover * ZOOM_MAX);
    setZoom(t.zk, scaleToLevel(scale, cover));
  };

  el.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return; // plain scrolling keeps working
      e.preventDefault(); // stop the browser zooming the whole page
      zoomBy(Math.exp(-e.deltaY * 0.01));
    },
    { passive: false },
  );

  const pointers = new Map();
  let pinch = null;
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) pinch = { dist: distance() };
  });
  el.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || pointers.size !== 2) return;
    const d = distance();
    zoomBy(d / pinch.dist);
    pinch.dist = d;
    t.pinchedAt = Date.now();
  });
  const lift = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
  };
  el.addEventListener('pointerup', lift);
  el.addEventListener('pointercancel', lift);

  applyZoom(t);
}

function removeZoom(el) {
  const t = el._zoom;
  if (!t) return;
  zoomTargets.delete(t);
  zoomResize.unobserve(el);
  if (t.zk !== 'self') zoomLevels.delete(t.zk);
}

/** True right after a pinch, so lifting the fingers doesn't count as a tap on the tile. */
function justPinched(el) {
  return Date.now() - (el._zoom?.pinchedAt ?? 0) < 400;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderPeer(peer) {
  if (!state.peers.has(peer.id)) return;
  const { camStreamId, screenStreamId } = peer.meta;
  const screenStream = screenStreamId ? peer.remoteStreams.get(screenStreamId) : null;
  const camStream =
    (camStreamId && peer.remoteStreams.get(camStreamId)) ||
    [...peer.remoteStreams.values()].find((s) => s.id !== screenStreamId) ||
    null;

  const conn = peer.pc.connectionState;
  const status = conn === 'connected' ? (peer.meta.away ? 'Away' : '') : conn === 'failed' ? 'Reconnecting…' : conn === 'disconnected' ? 'Connection unstable' : 'Connecting…';

  upsertTile(`${peer.id}:cam`, {
    stream: camStream,
    label: peer.name,
    initials: peer.name,
    videoOff: !peer.meta.video || !camStream?.getVideoTracks().length,
    micOff: !peer.meta.audio,
    status,
    away: !!peer.meta.away,
    canRata: !!peer.meta.canFlip && !peer.meta.away,
  });

  if (screenStream) {
    upsertTile(`${peer.id}:screen`, { stream: screenStream, label: `${peer.name}'s screen`, screen: true });
  } else {
    removeTile(`${peer.id}:screen`);
  }
}

function renderLocal() {
  upsertTile('local:cam', {
    stream: state.localStream,
    label: `${state.name} (you)`,
    initials: state.name,
    muted: true,
    mirrored: isMirrored(),
    videoOff: !state.camOn || !state.localStream.getVideoTracks().length,
    micOff: !state.micOn,
  });
}

function initialsOf(name) {
  return (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function upsertTile(key, opts) {
  let tile = state.tiles.get(key);
  const isNew = !tile;
  if (!tile) {
    const el = document.createElement('div');
    el.className = 'tile';
    el.dataset.key = key;
    el.innerHTML = `
      <video autoplay playsinline></video>
      <div class="avatar"><span></span></div>
      <div class="status"></div>
      <button class="fs" type="button" aria-label="Full screen" title="Full screen">${icon('fullscreen')}</button>
      <button class="rata" type="button" aria-label="Rata Touille: switch their camera" title="Rata Touille: switch their camera">${icon('flip')}</button>
      <div class="label">${icon('micOff')}<span class="name"></span></div>`;
    el.querySelector('.rata').addEventListener('click', (e) => {
      e.stopPropagation(); // don't also move the tile to the stage
      rataTouille(key.split(':')[0]);
    });
    el.querySelector('.fs').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFullscreen(el);
    });
    el.addEventListener('click', () => {
      if (justPinched(el)) return;
      state.featuredKey = state.featuredKey === key ? null : key;
      layout();
    });
    tile = { el, video: el.querySelector('video') };
    // Cameras start slightly zoomed in; shared screens start showing the whole screen.
    addZoom(el, tile.video, key, opts.screen ? 0 : DEFAULT_CAMERA_ZOOM);
    state.tiles.set(key, tile);
  }

  const { el, video } = tile;
  video.muted = !!opts.muted;
  if (video.srcObject !== opts.stream) {
    video.srcObject = opts.stream ?? null;
    video.play().catch(() => {});
  }
  el.classList.toggle('screen', !!opts.screen);
  el.classList.toggle('mirrored', !!opts.mirrored);
  el.classList.toggle('video-off', !!opts.videoOff);
  el.classList.toggle('mic-off', !!opts.micOff);
  el.classList.toggle('can-rata', !!opts.canRata);
  el.querySelector('.name').textContent = opts.label;
  el.querySelector('.avatar span').textContent = initialsOf(opts.initials ?? opts.label);
  el.querySelector('.status').textContent = opts.status ?? '';
  setFrozen(tile, !!opts.away);

  // A newly started remote screen share takes the stage automatically.
  if (isNew && opts.screen && !key.startsWith('local:')) state.featuredKey = key;
  layout();
}

function removeTile(key) {
  const tile = state.tiles.get(key);
  if (!tile) return;
  removeZoom(tile.el);
  tile.video.srcObject = null;
  tile.el.remove();
  state.tiles.delete(key);
  if (state.featuredKey === key) {
    // Fall back to another active screen share, if any.
    state.featuredKey = [...state.tiles.keys()].find((k) => k.endsWith(':screen') && !k.startsWith('local:')) ?? null;
  }
  layout();
}

async function toggleFullscreen(el) {
  const video = el.querySelector('video');
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
    return;
  }
  try {
    if (el.requestFullscreen) await el.requestFullscreen();
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); // iPhone Safari: video-only fullscreen
    else return toast('Full screen is not supported here');
    // Android Chrome: a shared desktop screen reads much better sideways.
    await screen.orientation?.lock?.('landscape')?.catch(() => {});
  } catch {
    toast('Full screen is not supported here');
  }
}

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) screen.orientation?.unlock?.();
});

function place(el, parent) {
  if (el.parentElement === parent) return;
  parent.appendChild(el);
  if (el._zoom) applyZoom(el._zoom); // the default zoom depends on where the tile is shown
  const v = el.querySelector('video');
  if (v?.srcObject) v.play().catch(() => {}); // moving a <video> in the DOM can pause it
}

function layout() {
  const call = $('#call');
  const stage = $('#stage');
  const grid = $('#grid');
  const pipSlot = $('#pipSlot');

  const keys = [...state.tiles.keys()];
  const visibleKeys = keys.filter((k) => !(state.hideSelfView && k === 'local:cam'));
  const staged = state.featuredKey && visibleKeys.includes(state.featuredKey) ? state.featuredKey : null;
  if (!staged) state.featuredKey = null;
  const rest = visibleKeys.filter((k) => k !== staged);
  // 1:1 style: with no stage, float your own camera over the others.
  const pipLocal = !staged && rest.length > 1 && visibleKeys.includes('local:cam');

  for (const key of keys) {
    const { el } = state.tiles.get(key);
    if (state.hideSelfView && key === 'local:cam') el.remove();
    else if (key === staged) place(el, stage);
    else if (pipLocal && key === 'local:cam') place(el, pipSlot);
    else place(el, grid);
  }

  call.classList.toggle('has-stage', !!staged);
  sizeGrid();
}

/** Pick the column count that makes 16:9 tiles as large as possible in the available space. */
function sizeGrid() {
  const grid = $('#grid');
  const n = grid.children.length || 1;
  const { width, height } = grid.getBoundingClientRect();
  if (!width || !height) return;
  let best = { cols: 1, area: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = Math.min(width / cols, ((height / rows) * 16) / 9);
    const area = w * w;
    if (area > best.area) best = { cols, area };
  }
  grid.style.setProperty('--cols', best.cols);
  grid.style.setProperty('--rows', Math.ceil(n / best.cols));
}

function updatePeopleCount() {
  const n = state.peers.size + 1;
  $('#peopleCount').textContent = n === 1 ? 'Waiting for others…' : `${n} people`;
}

// Keep the phone screen from dimming/locking during a call.
let wakeLock = null;
async function requestWakeLock() {
  if (!state.inCall || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    /* not allowed (e.g. low battery mode) */
  }
}
function releaseWakeLock() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
// The lock is dropped automatically when the tab is hidden; take it again on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') requestWakeLock();
});

// ---------------------------------------------------------------------------
// Rata Touille: switch someone else's camera between front and back
// ---------------------------------------------------------------------------
//
// Everyone is told about this in the lobby before joining. A phone can only run one camera
// at a time, so the switched camera is what everyone sees, including the person's own
// self-view, and they're told who switched it so they can switch back.

function rataTouille(peerId) {
  const peer = state.peers.get(peerId);
  if (!peer?.meta.canFlip) return;
  sendSignal(peerId, { kind: 'rata-touille' });
  toast(`Switching ${peer.name}'s camera…`);
}

let lastRataAt = 0;

async function rataTouilleFrom(peer) {
  const hasCam = state.localStream.getVideoTracks().length > 0;
  if (!state.inCall || !state.camOn || !hasCam || state.cameraCount < 2 || state.flipping) return;
  if (Date.now() - lastRataAt < 1500) return; // ignore rapid repeat taps
  lastRataAt = Date.now();
  await flipCamera();
  const which = state.facingMode === 'environment' ? 'back' : 'front';
  toast(`${peer.name} switched you to your ${which} camera (Rata Touille). Tap the flip button to switch back.`);
}

// ---------------------------------------------------------------------------
// Stepping away (e.g. switching to WhatsApp on a phone)
// ---------------------------------------------------------------------------
//
// Phones stop a web page's camera while the browser is in the background, and no web page
// can prevent that. So tell the others we're away (they keep our last picture on screen,
// marked "Away", instead of a black tile) and get the camera and mic going again on return.

const IS_PHONE = matchMedia('(pointer: coarse)').matches;

function isAway() {
  // On a computer the camera keeps running in a background tab, so that isn't "away".
  return state.inCall && IS_PHONE && document.visibilityState === 'hidden';
}

document.addEventListener('visibilitychange', async () => {
  if (!state.inCall) return;
  if (document.visibilityState === 'visible') await reviveLocalTracks();
  broadcastMeta();
});

/** Replace a camera or mic track the phone shut down while we were in another app. */
async function reviveLocalTracks() {
  if (state.flipping) return;
  let changed = false;
  for (const old of state.localStream.getTracks()) {
    if (old.readyState !== 'ended') continue;
    const { kind } = old;
    let track;
    try {
      const s = await navigator.mediaDevices.getUserMedia(
        kind === 'video'
          ? { video: { ...VIDEO_CONSTRAINTS, facingMode: state.facingMode ?? 'user' } }
          : { audio: AUDIO_CONSTRAINTS },
      );
      track = s.getTracks()[0];
    } catch (err) {
      console.warn(`Could not restart the ${kind === 'video' ? 'camera' : 'microphone'}`, err);
      continue;
    }
    if (!state.inCall) {
      track.stop(); // they hung up while we were waiting
      return;
    }
    track.enabled = kind === 'video' ? state.camOn : state.micOn;
    state.localStream.removeTrack(old);
    state.localStream.addTrack(track);
    changed = true;
    await Promise.all(
      [...state.peers.values()].map((peer) =>
        peer.camSenders[kind]?.replaceTrack(track).catch((e) => console.warn('replaceTrack failed', e)),
      ),
    );
  }
  if (changed) refreshLocalVideos();
}

/** Keep someone's last picture on their tile (instead of black) while they're away. */
function setFrozen(tile, frozen) {
  const { el, video } = tile;
  if (!frozen) {
    tile.freeze?.remove();
    tile.freeze = null;
    el.classList.remove('away', 'away-blank');
    return;
  }
  if (el.classList.contains('away')) return;
  el.classList.add('away');
  const w = video.videoWidth;
  const h = video.videoHeight;
  const canvas = document.createElement('canvas');
  if (w && h) {
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(video, 0, 0, w, h);
  }
  if (!w || !h || looksBlack(canvas)) {
    el.classList.add('away-blank'); // no usable picture: show their initials instead
    return;
  }
  canvas.className = 'freeze';
  video.after(canvas);
  tile.freeze = canvas;
}

function looksBlack(canvas) {
  const probe = document.createElement('canvas');
  probe.width = 16;
  probe.height = 9;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, 16, 9);
  const px = ctx.getImageData(0, 0, 16, 9).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
  return sum / (px.length / 4) / 3 < 8;
}

function enterCallView() {
  state.inCall = true;
  $('#call').classList.toggle('host', state.isHost);
  state.callStartedAt = Date.now();
  requestWakeLock();
  $('#lobby').hidden = true;
  $('#ended').hidden = true;
  $('#call').hidden = false;
  $('#roomName').textContent = state.room;
  const url = new URL(location.href);
  url.searchParams.set('room', state.room);
  history.replaceState(null, '', url);
  renderLocal();
  updatePeopleCount();
  syncControls();
}

// ---------------------------------------------------------------------------
// Picture-in-picture: keep the call visible while you present another window
// ---------------------------------------------------------------------------

const canPopout = !!document.pictureInPictureEnabled;

async function togglePopout() {
  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture().catch(() => {});
    return;
  }
  // Prefer a remote camera; fall back to whatever is on stage.
  const pick =
    [...state.tiles.entries()].find(([k, t]) => k.endsWith(':cam') && !k.startsWith('local:') && t.video.srcObject) ??
    (state.featuredKey && [state.featuredKey, state.tiles.get(state.featuredKey)]);
  if (!pick) return toast('Nobody else is here yet');
  try {
    await pick[1].video.requestPictureInPicture();
  } catch {
    toast('Pop-out is not available for this video');
  }
}

document.addEventListener('enterpictureinpicture', syncControls, true);
document.addEventListener('leavepictureinpicture', syncControls, true);

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

function syncControls() {
  const hasMic = state.localStream.getAudioTracks().length > 0;
  const hasCam = state.localStream.getVideoTracks().length > 0;
  const sharing = !!state.screenStream;

  for (const btn of document.querySelectorAll('[data-action]')) {
    const action = btn.dataset.action;
    let label = '';
    switch (action) {
      case 'mic':
        btn.innerHTML = icon(state.micOn ? 'mic' : 'micOff');
        btn.classList.toggle('off', !state.micOn);
        btn.disabled = !hasMic;
        label = state.micOn ? 'Mute microphone' : 'Unmute microphone';
        break;
      case 'flip':
        btn.innerHTML = icon('flip');
        btn.hidden = state.cameraCount < 2;
        btn.disabled = state.flipping || !hasCam;
        label = state.facingMode === 'environment' ? 'Switch to front camera' : 'Switch to back camera';
        break;
      case 'selfview':
        btn.innerHTML = icon(state.hideSelfView ? 'eyeOff' : 'eye');
        btn.classList.toggle('active', state.hideSelfView);
        label = state.hideSelfView
          ? state.camOn && hasCam
            ? 'Show self-view (gg)'
            : 'Show self-view (camera is off)'
          : 'Hide self-view (hh)';
        break;
      case 'show-selfview':
        label = 'Show self-view';
        break;
      case 'screen':
        btn.innerHTML = icon(sharing ? 'screenOff' : 'screen');
        btn.classList.toggle('active', sharing);
        btn.hidden = !canShareScreen;
        label = sharing ? 'Stop sharing screen' : 'Share screen';
        break;
      case 'popout':
        btn.innerHTML = icon('popout');
        btn.classList.toggle('active', !!document.pictureInPictureElement);
        btn.hidden = !canPopout;
        label = document.pictureInPictureElement ? 'Close floating video' : 'Float video over other windows';
        break;
      case 'invite':
        btn.innerHTML = `${icon('link')}<span>Invite</span>`;
        label = 'Invite people';
        break;
      case 'leave':
        btn.innerHTML = icon('phone');
        label = 'Leave call';
        break;
    }
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
  syncSelfViewBanner();
}

function syncSelfViewBanner() {
  const banner = $('#selfViewBanner');
  if (!banner) return;
  const show = state.inCall && state.hideSelfView;
  banner.hidden = !show;
  if (!show) return;
  const camActive = state.camOn && state.localStream.getVideoTracks().length > 0;
  banner.classList.toggle('cam-live', camActive);
  $('#selfViewText').textContent = camActive
    ? 'Self-view hidden — gg'
    : 'Self-view hidden — camera is off';
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn || btn.disabled) return;
  switch (btn.dataset.action) {
    case 'mic':
      return toggleMic();
    case 'flip':
      return flipCamera();
    case 'selfview':
    case 'show-selfview':
      return toggleSelfView();
    case 'screen':
      return state.screenStream ? stopScreenShare() : startScreenShare();
    case 'popout':
      return togglePopout();
    case 'invite':
      return copyInvite();
    case 'leave':
      return leaveRoom();
  }
});

async function copyInvite() {
  const url = new URL(location.href);
  url.searchParams.set('room', state.room);
  // On phones, open the native share sheet (WhatsApp, Messages, etc.).
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: 'Join my video call', url: url.toString() });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // user closed the sheet
    }
  }
  try {
    await navigator.clipboard.writeText(url.toString());
    toast('Invite link copied');
  } catch {
    prompt('Copy this link:', url.toString());
  }
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function randomRoom() {
  const words = ['sunny', 'blue', 'quiet', 'swift', 'bright', 'happy', 'calm', 'bold'];
  const things = ['river', 'forest', 'harbor', 'meadow', 'canyon', 'island', 'garden', 'summit'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  return `${pick(words)}-${pick(things)}-${Math.floor(100 + Math.random() * 900)}`;
}

function boot() {
  const params = new URLSearchParams(location.search);
  $('#roomInput').value = params.get('room') || randomRoom();
  try {
    $('#nameInput').value = localStorage.getItem('vc-name') || '';
  } catch {
    /* storage unavailable */
  }

  $('#joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#nameInput').value.trim();
    const room = $('#roomInput').value.trim();
    if (!name || !room) return;
    try {
      localStorage.setItem('vc-name', name);
    } catch {
      /* ignore */
    }
    $('#lobbyError').textContent = '';
    $('#joinBtn').disabled = true;
    try {
      await mediaReady; // don't join until the camera/mic request has settled
      await joinRoom(name, room);
    } catch (err) {
      $('#lobbyError').textContent = err.message;
      $('#joinBtn').disabled = false;
    }
  });

  addZoom($('#previewTile'), $('#previewVideo'), 'preview', DEFAULT_CAMERA_ZOOM);
  $('#rejoinBtn').addEventListener('click', rejoin);
  new ResizeObserver(sizeGrid).observe($('#grid'));
  navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
    await refreshCameraCount();
    syncControls();
  });
  window.addEventListener('beforeunload', () => state.ws?.close());

  syncControls();
  mediaReady = startLocalMedia();
}

let mediaReady = Promise.resolve();

boot();

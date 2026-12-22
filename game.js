import * as T from 'three';
import { TICK, LENGTH, MAX_TICKS, K, RUN, AIR, TUMBLE, FIELD, PARTS, WALL_A, WALL_B, EASE, buildCourse, newRunner, step, slot, runField, cheeseAt, baseHeight, fallRate, canTry, feetDown, rankKey } from './sim.js';
import { makeWorld, FOG } from './world.js';
import { tex } from './paint.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { setAniso } from './photo.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeYou, makeOther } from './people.js';
import { loadPeople, CHOICES, muddy, manager as peopleLoad } from './realpeople.js';
import { LocalSocket } from './local.js';
import { initKTX } from './ktx.js';
import { loadProps } from './props.js';
import { makeRagdolls } from './ragdoll.js';
const rag = makeRagdolls();

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ['title', 'wait', 'end', 'err']) $(s).hidden = s !== id; $('tap').classList.toggle('on', id == null); };

// ---------- 3D setup
const renderer = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
initKTX(renderer);
renderer.toneMapping = T.AgXToneMapping; renderer.toneMappingExposure = 1.05; // film-like handling of bright sky and dark shade
const PHONE = matchMedia('(pointer:coarse)').matches; // phones and tablets: lighter settings so they can keep up
const DPR = PHONE ? 1 : 1.25;
renderer.setPixelRatio(Math.min(devicePixelRatio, DPR));
setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
document.body.prepend(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color(FOG);
scene.fog = new T.Fog(FOG, 110, 650);
// Golden-hour sun with soft shadows; its shadow area travels with the runner
const sun = new T.DirectionalLight(0xffd6a8, 4.6);
sun.castShadow = true; sun.shadow.mapSize.set(PHONE ? 1024 : 2048, PHONE ? 1024 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 40, bottom: -40, near: 1, far: 140 });
scene.add(sun, sun.target);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
// Where the sun sits, as seen from the runner: low, behind and to the right
const SUN = new T.Vector3(0.62, 0.42, 0.66).normalize();
function light(x, y, z) { sun.target.position.set(x, y, z); sun.position.set(x, y, z).addScaledVector(SUN, 70); }
// The sky is a 360° photo of a real grassland at sunset. It also lights everything, so reflections and shade match it.
new HDRLoader().setDataType(T.FloatType).load('assets/sky.hdr', (hdr) => {
  hdr.mapping = T.EquirectangularReflectionMapping;
  // Find the sun in the photo, then turn the photo so it lines up with our sun
  const { data, width: W, height: H } = hdr.image; let best = -1, at = 0;
  for (let i = 0; i < W * H; i++) { const l = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]; if (l > best) { best = l; at = i; } }
  const u = ((at % W) + 0.5) / W, photoAz = (u - 0.5) * Math.PI * 2, wantAz = Math.atan2(SUN.z, SUN.x);
  scene.environmentRotation.y = photoAz - wantAz;
  scene.environment = hdr; scene.environmentIntensity = 0.55;
  // The haze takes the photo's own colour just above the horizon, so far-off land melts into the sky
  const c = [0, 0, 0]; let n = 0;
  for (let y = Math.floor(H * 0.44); y < Math.floor(H * 0.48); y++) for (let x = 0; x < W; x += 4) { const i = (y * W + x) * 4; c[0] += data[i]; c[1] += data[i + 1]; c[2] += data[i + 2]; n++; }
  scene.fog.color.setRGB(c[0] / n * 0.92, c[1] / n * 0.92, c[2] / n * 0.92); scene.background = scene.fog.color;
  // Our own sky dome: the photo above the horizon, the haze below it (the photo's ground never shows)
  sky.material.uniforms.uSky.value = hdr; sky.material.uniforms.uRot.value = photoAz - wantAz; sky.material.uniforms.uFog.value = scene.fog.color; sky.visible = true;
  window.__sky = { photoAz, wantAz, v: Math.floor(at / W) / H };
});
const cam = new T.PerspectiveCamera(68, 1, 0.2, 700);
const sky = new T.Mesh(new T.SphereGeometry(640, 48, 24), new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false, fog: false,
  uniforms: { uSky: { value: null }, uRot: { value: 0 }, uFog: { value: new T.Color() } },
  vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D uSky; uniform float uRot; uniform vec3 uFog; varying vec3 vDir;
    void main() {
      vec3 d = normalize(vDir); float c = cos(uRot), s = sin(uRot); d.xz = mat2(c, -s, s, c) * d.xz;
      vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
      vec3 col = min(texture2D(uSky, uv).rgb, vec3(40.0)); // the sun in the photo is brighter than the picture can hold: cap it, or the glow turns it into a black or white screen
      col = mix(uFog, col, smoothstep(0.0, 0.09, d.y)); // haze at the horizon, then only haze below
      gl_FragColor = vec4(col, 1.0);
    }`,
}));
sky.renderOrder = -1; sky.frustumCulled = false; sky.visible = false; scene.add(sky);
// After the picture is drawn: a soft glow around the brightest light, then the film-like tone
const target = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: PHONE ? 0 : 2 });
const composer = new EffectComposer(renderer, target), bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.12, 0.4, 3.5);
// Last touch, like a camera lens: slightly warm grade, darker corners, a little fringing at the edges, fine film grain
const lens = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    void main() {
      vec2 d = vUv - 0.5; float r2 = dot(d, d);
      vec3 c = vec3(texture2D(tDiffuse, vUv - d * r2 * 0.012).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + d * r2 * 0.012).b);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 1.08);                         // a touch more colour
      c *= mix(vec3(0.97, 0.99, 1.04), vec3(1.04, 1.0, 0.95), smoothstep(0.1, 0.8, l)); // cool shade, warm light
      c *= 1.0 - r2 * 0.55;                              // darker corners
      float g = fract(sin(dot(vUv * 1000.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453);
      c += (g - 0.5) * 0.025;                            // grain
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass()); composer.addPass(lens);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / Math.max(1, innerHeight); cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
// Loading: a bar over everything until every picture is in, so nobody sees a black hill with bare trees
const loads = { a: [0, 0], b: [0, 0] }; let shown = 0;
const loadBar = () => { const d = loads.a[0] + loads.b[0], n = Math.max(1, loads.a[1] + loads.b[1]); shown = Math.max(shown, d / n); $('loadBar').firstChild.style.width = (shown * 100).toFixed(0) + '%'; };
T.DefaultLoadingManager.onProgress = (u, d, n) => { loads.a = [d, n]; loadBar(); };
peopleLoad.onProgress = (u, d, n) => { loads.b = [d, n]; loadBar(); };
await Promise.all([loadPeople(), loadProps()]);
$('loadT').textContent = 'Almost there';
await new Promise((ok) => { // then wait for anything still on its way (ground, trees, sky)
  const check = () => (loads.a[0] >= loads.a[1] && loads.b[0] >= loads.b[1] ? ok() : setTimeout(check, 200));
  setTimeout(check, 400);
});
window.__dbg = { scene, cam, renderer, rag, get mine() { return mine; }, get G() { return G; } };
// Who you are: picked on the title screen, remembered for next time
let pickI = Math.max(0, CHOICES.findIndex(([n]) => n === localStorage.getItem('cg_who')));
let mine = makeYou(CHOICES[pickI][0]); const others = Array.from({ length: FIELD - 1 }, (_, i) => makeOther(i)), theirs = others[0];
for (const q of [mine, ...others]) { q.root.visible = q.shadow.visible = false; scene.add(q.root, q.shadow); }
let turnIn = 0, turnDir = 1; // the new runner swings round into view
$('dots').innerHTML = CHOICES.map(() => '<i></i>').join('');
function label() {
  $('who').textContent = CHOICES[pickI][1]; $('whoN').textContent = String(pickI + 1).padStart(2, '0') + ' / ' + CHOICES.length;
  [...$('dots').children].forEach((d, k) => d.classList.toggle('on', k === pickI));
}
function choose(i) {
  turnDir = i < pickI ? -1 : 1;
  pickI = (i + CHOICES.length) % CHOICES.length; const [who] = CHOICES[pickI];
  localStorage.setItem('cg_who', who);
  $('who').classList.add('swap'); setTimeout(() => { label(); $('who').classList.remove('swap'); }, 160);
  if (mine.who === who) return;
  scene.remove(mine.root, mine.shadow); mine = makeYou(who); mine.who = who; mine.mud = muddy(mine.real); scene.add(mine.root, mine.shadow);
  turnIn = 1; tone(520, 780, 0.08, 0.05, 'triangle');
}
mine.who = CHOICES[pickI][0]; mine.mud = muddy(mine.real); label();
$('prev').onclick = () => choose(pickI - 1); $('next').onclick = () => choose(pickI + 1);
// Swipe the runner left or right to change
let swipeX = null;
$('title').addEventListener('pointerdown', (e) => { if (e.target.closest('button,input')) return; swipeX = e.clientX; });
$('title').addEventListener('pointerup', (e) => { if (swipeX == null) return; const dx = e.clientX - swipeX; swipeX = null; if (Math.abs(dx) > 40) choose(pickI + (dx < 0 ? 1 : -1)); });
addEventListener('keydown', (e) => { if (G.phase === 'title' && $('how').hidden && e.target !== $('name')) { if (e.code === 'ArrowLeft') choose(pickI - 1); if (e.code === 'ArrowRight') choose(pickI + 1); } });
$('howB').onclick = () => { $('how').hidden = false; }; $('howX').onclick = () => { $('how').hidden = true; };
$('how').onclick = (e) => { if (e.target === $('how')) $('how').hidden = true; };
const loadEl = $('load'); loadEl.classList.add('done'); setTimeout(() => { loadEl.hidden = true; }, 700);

// ---------- Mud and grass kicked up by feet and falls
const DUST = 500, dpos = new Float32Array(DUST * 3).fill(-1e4), dcol = new Float32Array(DUST * 3), dvel = new Float32Array(DUST * 3), dlife = new Float32Array(DUST);
const dgeo = new T.BufferGeometry(); dgeo.setAttribute('position', new T.BufferAttribute(dpos, 3)); dgeo.setAttribute('color', new T.BufferAttribute(dcol, 3));
const dust = new T.Points(dgeo, new T.PointsMaterial({ size: 0.11, vertexColors: true, map: tex('soft'), transparent: true, depthWrite: false })); dust.frustumCulled = false; scene.add(dust);
const SOIL = [[0.32, 0.22, 0.13], [0.24, 0.17, 0.1], [0.36, 0.42, 0.16], [0.46, 0.5, 0.2]];
let dnext = 0;
function spray(x, y, z, n, power, mud = 0.6) {
  for (let i = 0; i < n; i++) {
    const k = dnext++ % DUST, c = SOIL[Math.random() < mud ? (Math.random() * 2) | 0 : 2 + ((Math.random() * 2) | 0)], a = Math.random() * 6.28;
    dpos.set([x + (Math.random() - 0.5) * 0.5, y + 0.1, z + (Math.random() - 0.5) * 0.5], k * 3); dcol.set(c, k * 3);
    dvel.set([Math.cos(a) * power * 0.5, power * (0.6 + Math.random() * 0.8), Math.abs(Math.sin(a)) * power * 0.6 + power * 0.3], k * 3); dlife[k] = 0.5 + Math.random() * 0.6;
  }
}
function dustStep(dt) {
  for (let k = 0; k < DUST; k++) {
    if (dlife[k] <= 0) continue;
    dlife[k] -= dt; dvel[k * 3 + 1] -= 14 * dt;
    if (dlife[k] <= 0) { dpos[k * 3 + 1] = -1e4; continue; }
    for (let j = 0; j < 3; j++) dpos[k * 3 + j] += dvel[k * 3 + j] * dt;
  }
  dgeo.attributes.position.needsUpdate = true; dgeo.attributes.color.needsUpdate = true;
}
// Speed streaks, drawn at the same low resolution as the game
const streak = document.createElement('canvas'); streak.id = 'streaks'; streak.width = 320; streak.height = 200; document.body.prepend(streak);
const sg = streak.getContext('2d'), lines = Array.from({ length: 46 }, () => ({ a: Math.random() * 6.28, r: Math.random() }));
function streaks(power, dt) {
  sg.clearRect(0, 0, 320, 200);
  if (power <= 0.01) return;
  sg.strokeStyle = `rgba(255,236,210,${Math.min(0.4, power * 0.4)})`; sg.lineWidth = 1;
  for (const l of lines) {
    l.r += dt * (1.6 + power * 2.5); if (l.r > 1) { l.r = 0.25 + Math.random() * 0.2; l.a = Math.random() * 6.28; }
    const r0 = 95 + l.r * 140, r1 = r0 + 14 + power * 26, c = Math.cos(l.a), s = Math.sin(l.a) * 0.62;
    sg.beginPath(); sg.moveTo(160 + c * r0, 100 + s * r0); sg.lineTo(160 + c * r1, 100 + s * r1); sg.stroke();
  }
}

// ---------- Sound (generated, no audio files)
let ac, muted = false, master, crowd;
function audio() {
  if (ac) return ac.resume();
  ac = new AudioContext(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
  const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), a = buf.getChannelData(0);
  for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
  audio.noise = buf;
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(); crowd = ac.createGain();
  src.buffer = buf; src.loop = true; f.type = 'bandpass'; f.frequency.value = 750; f.Q.value = 0.7; crowd.gain.value = 0;
  src.connect(f).connect(crowd).connect(master); src.start();
}
function tone(f1, f2, len, vol = 0.2, type = 'square', delay = 0) {
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + delay;
  o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(master); o.start(t); o.stop(t + len);
}
function breath(vol) { // an in-and-out of air: soft hiss through a mouth-shaped filter
  if (!ac) return;
  for (const [delay, f, len] of [[0, 1100, 0.22], [0.26, 800, 0.3]]) {
    const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime + delay;
    s.buffer = audio.noise; fl.type = 'bandpass'; fl.frequency.value = f; fl.Q.value = 1.4;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + len * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(fl).connect(g).connect(master); s.start(t); s.stop(t + len + 0.05);
  }
}
function thud(freq, len, vol) {
  if (!ac) return;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
  s.buffer = audio.noise; f.type = 'lowpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + len);
}
// The crowd: a gasp when someone goes down, a cheer when they're back up
function voices(f1, f2, len, vol, q = 4) {
  if (!ac) return;
  for (const [k, d] of [[1, 0], [1.9, 0.02], [0.62, 0.04]]) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime + d;
    s.buffer = audio.noise; f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(f1 * k, t); f.frequency.exponentialRampToValueAtTime(f2 * k, t + len);
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(vol / k, t + len * 0.25); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + len);
  }
}
const ooh = (v = 1) => voices(620, 380, 1.3, 0.9 * v), cheer = (v = 1) => voices(1300, 1500, 1.1, 0.7 * v, 1.2);
const bell = (hi) => { tone(hi ? 1180 : 790, hi ? 1170 : 780, 0.35, 0.16); tone(hi ? 1750 : 1190, hi ? 1740 : 1180, 0.2, 0.08); };

// ---------- State
const G = window.__game = { phase: 'title', course: null, me: null, field: null, result: null };
// pack: everybody but you. Strangers have snaps (updates from the server), bots have a recorded race.
let breathT = 0, camMode = Number(localStorage.getItem('cg_cam')) || 0, frameN = 0, stepK = 0, lastSteps = 0, world, ws, keys = 0, outbox = [], pack = [], startAt = 0, lastCount = '', popT = 0, stepT = 0, waitEnd = 0, joining = false, place = 0, leader = null, part = 0, shake = 0, swing = 0, roll = 0, steepCam = 0, inWindow = false, freeze = 0, punch = 0, lastOoh = 0, camOff = 0;

function setCourse(seed) {
  if (world) { scene.remove(world.group); world.dispose(); }
  rag.clear();
  G.course = buildCourse(seed); world = makeWorld(G.course); scene.add(world.group);
}
setCourse(7);

// ---------- Network
function connect(then) {
  if (ws && ws.readyState === 1) return then();
  if (joining) return;
  joining = true;
  ws = window.CG_LOCAL || /[?&]local\b/.test(location.search) ? new LocalSocket() : new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host); // no server (a plain web page): race in the browser
  ws.onopen = () => { joining = false; then(); };
  ws.onclose = () => { joining = false; G.phase = 'title'; $('hud').hidden = true; if (crowd) crowd.gain.value = 0; show('err'); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); on[m.t]?.(m); };
}
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const on = {
  wait(m) {
    G.phase = 'wait'; waitEnd = performance.now() + m.ms; $('hud').hidden = true; show('wait');
    $('waitN').textContent = m.names.length === 1 ? 'You and 50 computer runners' : m.names.length + ' real people: ' + m.names.slice(0, 12).join(', ');
  },
  match(m) {
    startAt = performance.now() + m.delay;
    setCourse(m.seed);
    const p = slot(m.me), n = m.names.length;
    $('endK').textContent = 'Result'; G.field = runField(G.course, n); G.me = newRunner(p.x, p.d0); G.result = null; G.phase = 'race'; mine.mud.value = 0.08; tape.length = 0; replay.fall = 0; replay.clip = null; replay.t0 = 0;
    pack = [];
    for (let i = 0, k = 0; i < FIELD; i++) {
      if (i === m.me) continue;
      const q = slot(i), bot = i >= n ? G.field.bots[i - n] : null;
      pack.push({ slot: i, rig: others[k++], bot, b: i - n, name: bot ? bot.name : m.names[i], snaps: [], down: 0, s: { ...newRunner(q.x, q.d0) } });
    }
    keys = 0; outbox = []; lastCount = ''; stepT = 0; camPos = null; part = 0; shake = 0; swing = 0; roll = 0;
    third('Big Cheese Downhill', n > 1 ? `${n} people, ${FIELD - n} bots · catch the cheese or be first down` : `You and ${FIELD - 1} bots · catch the cheese or be first down`, 3600);
    show(null); $('hud').hidden = false; document.activeElement?.blur();
  },
  st(m) { for (const a of m.p) { const q = pack.find((x) => x.slot === a[0] && !x.bot); if (q) { q.snaps.push(a); if (q.snaps.length > 40) q.snaps.shift(); } } },
  result(m) { G.result = m; results(); },
};
const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
function results() {
  const r = G.result, fresh = $('end').hidden, p = r.me.place;
  $('endH').textContent = !p ? 'Did not finish' : r.me.caught && p === 1 ? 'You caught the cheese' : r.me.caught ? 'Caught it · ' + nth(p) : p === 1 ? 'Winner' : p <= 3 ? nth(p) + ', on the podium' : p <= 10 ? nth(p) + ', top ten' : `${nth(p)} of ${r.field}`;
  const n = (k, one, many) => (k === 1 ? '1 ' + one : k + ' ' + many);
  $('endS').textContent = (!r.falls ? 'Clean run: you never went down.' : `${n(r.falls, 'fall', 'falls')}, ${r.saves ? n(r.saves, 'quick recovery', 'quick recoveries') : 'no quick recoveries'}.`) + ' Catching the cheese beats crossing the line.';
  const t = $('endT'); t.textContent = '';
  const row = (l) => {
    const tr = t.insertRow(); if (l.me) tr.className = 'me';
    const cells = [l.place || '–', l.name + (l.bot ? '' : ' ●'), l.caught ? 'Caught the cheese' : l.falls === 1 ? '1 fall' : l.falls + ' falls', l.time ? l.time.toFixed(2) : '—'];
    cells.forEach((x, i) => { const c = tr.insertCell(); c.textContent = x; if (i === 2) c.className = l.caught ? 's chz' : 's'; if (i === 3) c.className = 't'; });
  };
  r.top.forEach(row); if (!r.top.some((l) => l.me)) row(r.me);
  show('end');
  if (fresh) (p && p <= 10 ? [523, 659, 784, 1046] : [392, 440, 523]).forEach((f, i) => tone(f, f, 0.22, 0.14, 'square', i * 0.14));
}

// ---------- Input
const MAP = { ArrowLeft: K.L, ArrowRight: K.R, ArrowUp: K.U, ArrowDown: K.D, Space: K.J, KeyA: K.L, KeyD: K.R, KeyW: K.U, KeyS: K.D, KeyE: K.B, ShiftLeft: K.B, ShiftRight: K.B };
addEventListener('keydown', (e) => {
  if (e.target === $('name')) return;
  if (e.code === 'KeyC' && !e.repeat && G.phase === 'race') { camMode = (camMode + 1) % 3; localStorage.setItem('cg_cam', camMode); third('Camera', ['Close behind', 'Further back', 'Through your eyes'][camMode], 1400); }
  if (e.code === 'KeyM' && !e.repeat) { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; }
  if (G.phase === 'race' && $('end').hidden && MAP[e.code]) { keys |= MAP[e.code]; e.preventDefault(); }
});
addEventListener('keyup', (e) => { if (MAP[e.code]) keys &= ~MAP[e.code]; });
addEventListener('blur', () => { keys = 0; });
// Phones: only tapping. Hold to sprint (left third steers left, right third right, middle straight); swipe up = jump, swipe down = dig in, two fingers = barge
const touches = new Map();
function touchKeys() {
  let k = 0;
  for (const t of touches.values()) { k |= K.U; if (t.x < innerWidth / 3) k |= K.L; else if (t.x > (innerWidth * 2) / 3) k |= K.R; if (t.down) k |= K.D; }
  if (touches.size >= 2) k |= K.B;
  keys = (keys & K.J) | k;
}
const tap = $('tap');
tap.addEventListener('pointerdown', (e) => { if (G.phase !== 'race' || !$('end').hidden) return; tap.setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y0: e.clientY, down: false }); touchKeys(); e.preventDefault(); });
tap.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId); if (!t) return;
  const dy = e.clientY - t.y0;
  if (dy < -45) { keys |= K.J; setTimeout(() => { keys &= ~K.J; }, 150); t.y0 = e.clientY; } // swipe up: jump / get up
  t.down = dy > 45; t.x = e.clientX; touchKeys();
});
const lift = (e) => { touches.delete(e.pointerId); touchKeys(); };
tap.addEventListener('pointerup', lift); tap.addEventListener('pointercancel', lift);
try { $('name').value = localStorage.getItem('cheese-name') || ''; } catch {}
$('form').onsubmit = (e) => {
  e.preventDefault(); audio();
  try { localStorage.setItem('cheese-name', $('name').value); } catch {}
  connect(() => send({ t: 'join', name: $('name').value }));
};
$('cancel').onclick = () => { send({ t: 'leave' }); G.phase = 'title'; show('title'); };
$('again').onclick = () => connect(() => send({ t: 'join', name: $('name').value }));
$('home').onclick = () => { send({ t: 'leave' }); G.phase = 'title'; $('hud').hidden = true; show('title'); };
$('reload').onclick = () => location.reload();

// ---------- Game loop
// Big moments flash in the middle; everything else slides in as a lower third, like a TV caption
let thirdT = 0;
function flash(text, ms = 1300) { $('flash').textContent = text; $('flash').style.opacity = 1; popT = performance.now() + ms; }
function third(h, sub = '', ms = 2600) { $('thirdH').textContent = h; $('thirdS').textContent = sub; $('third').classList.add('show'); thirdT = performance.now() + ms; }
const pop = (text, ms) => third(text, '', ms);
const WHY = { legs: ['Legs gone!', 'You ran out of stamina'], wall: ['Down The Wall you go', 'Too fast on tired legs'], mud: ['Slipped in the mud', 'Sprinting and turning in mud'], land: ['Bad landing', 'Too much drop'], rock: ['Rock!', 'Watch the line'], hay: ['Hay bale!', 'Watch the line'], wobble: ['Lost your footing', ''] };
const burst = (o, n, p) => spray(o.x, o.y, -o.d, n, p);
function events(s) {
  for (const e of s.events) {
    if (e.type === 'catch') { flash('Cheese caught', 2600); third('You caught the cheese', 'Get it over the line: you beat everyone who didn\'t', 4200); cheer(1.6); bell(true); shake = Math.max(shake, 0.6); }
    else if (e.type === 'barge') { thud(330, 0.12, 0.5); shake = Math.max(shake, 0.2); }
    else if (e.type === 'bowl') { const q = pack.find((x) => x.bot && x.b === e.i); if (q) { q.down = s.tick; burst(q.s, 30, 4); } third(`${q?.name ?? 'Someone'} goes down`, 'Shoulder barge', 1800); thud(500, 0.3, 0.8); tone(700, 200, 0.2, 0.1); shake = Math.max(shake, 0.4); }
    else if (e.type === 'bump') { thud(260, 0.18, 0.7); shake = Math.max(shake, 0.35); if (e.down) pop('Tripped over someone!'); }
    else if (e.type === 'fall') { if (!replay.fall) replay.fall = performance.now(); mine.mud.value = Math.min(1, mine.mud.value + (e.why === 'mud' ? 0.4 : 0.22)); const [h, sub] = WHY[e.why] ?? WHY.wobble; third(h, sub, 1900); thud(160, 0.5, 1.2); thud(420, 0.3, 0.8); tone(420, 90, 0.5, 0.12, 'sawtooth'); shake = 1; freeze = performance.now() + 90; punch = 1; ooh(); burst(s, 45, 4.5); }
    else if (e.type === 'thump') { thud(240, 0.2, 0.8); shake = Math.max(shake, 0.35); burst(s, 14, 3); }
    else if (e.type === 'miss') tone(160, 120, 0.12, 0.1, 'square');
    else if (e.type === 'up') { if (e.timed) { third('Back on your feet', 'Timed it perfectly', 1500); cheer(); [660, 990].forEach((f, i) => tone(f, f, 0.1, 0.12, 'square', i * 0.06)); } else tone(300, 420, 0.15, 0.08, 'triangle'); }
    else if (e.type === 'jump') tone(240, 520, 0.16, 0.08, 'triangle');
    else if (e.type === 'land') { thud(200, 0.2, 0.9); shake = Math.max(shake, 0.3); burst(s, 22, 3.5); }
    else if (e.type === 'finish') { flash('Finished', 2000); bell(true); cheer(1.4); }
  }
}
function simulate(now) {
  if (G.phase !== 'race' || !G.me) return;
  const want = Math.floor(((now - startAt) / 1000) * TICK), s = G.me;
  let n = 0;
  while (s.tick < want && s.tick < MAX_TICKS && n++ < 900) {
    const k = s.finish ? 0 : keys;
    step(s, k, G.course, G.field); if (!s.finish || s.finish === s.tick) outbox.push(k); events(s);
    if (outbox.length >= 3 || s.finish === s.tick) { if (outbox.length) send({ t: 'in', r: G.course.seed, k: outbox }); outbox = []; }
  }
}
const lerp = (a, b, f) => a + (b - a) * f;
// Where somebody is at this moment
function locate(q, tick) {
  const o = q.s;
  if (q.bot) {
    const T = G.field.data, k = Math.max(1, Math.floor(tick)), f = Math.min(1, tick - k), a = G.field.at(q.b, k), b = G.field.at(q.b, k + 1), same = T[a + 5] === T[b + 5];
    if (tick < 1) return o;
    o.x = lerp(T[a], T[b], f); o.d = lerp(T[a + 1], T[b + 1], f); o.y = lerp(T[a + 2], T[b + 2], f); o.v = T[a + 3]; o.vx = T[a + 4]; o.mode = T[a + 5];
    o.flip = same ? lerp(T[a + 6], T[b + 6], f) : T[a + 6]; o.spin = 0; o.wobble = T[a + 7]; o.finish = q.bot.finish && q.bot.finish <= tick ? q.bot.finish : 0;
    const dn = tick - q.down; // bowled over: a tumble for show, the bot keeps its own race
    if (q.down && dn < 70 && o.mode !== TUMBLE) { o.mode = TUMBLE; o.flip = (dn / 70) * Math.PI * 4; o.y += Math.sin((dn / 70) * Math.PI) * 1.8; }
    return o;
  }
  const at = tick - 10;
  let a = q.snaps[0], b = a;
  for (const s of q.snaps) { if (s[1] <= at) a = b = s; else { b = s; break; } }
  if (!a) return o;
  const f = b[1] > a[1] ? Math.min(1, Math.max(0, (at - a[1]) / (b[1] - a[1]))) : 0, same = a[7] === b[7], m = (i) => lerp(a[i], b[i], f);
  o.x = m(2); o.d = m(3); o.y = m(4); o.v = b[5]; o.vx = b[6]; o.mode = a[7]; o.flip = same ? m(8) : a[8]; o.spin = 0; o.wobble = b[9]; o.finish = q.snaps.at(-1)[10];
  return o;
}

let camPos = null, last = performance.now();
const look = new T.Vector3(), want = new T.Vector3(), tagV = new T.Vector3();
let frameMs = 16, lastNow = 0, nextScale = 4000, scaleK = 1;
// Replay: the last few seconds are always kept; your first fall is saved and shown in slow motion behind the results
const tape = [], replay = { fall: 0, clip: null, t0: 0 };
function record(now) {
  const rigs = [];
  for (const q of [mine, ...others]) {
    if (!q.root.visible || (q !== mine && Math.abs(q.root.position.z - mine.root.position.z) > 30)) continue;
    const pv = q.root.children[0];
    rigs.push({ q, p: q.root.position.clone(), pp: pv.position.clone(), pq: pv.quaternion.clone(), b: Object.values(q.B).map((b) => b.quaternion.clone()), sh: q.shadow.position.clone() });
  }
  tape.push({ now, rigs, cheese: world.cheese.position.clone(), cq: world.cheese.quaternion.clone() });
  while (tape.length && tape[0].now < now - 3000) tape.shift();
  if (replay.fall && !replay.clip && now > replay.fall + 1900) replay.clip = tape.filter((f) => f.now > replay.fall - 900);
}
function playback(now) {
  const clip = replay.clip, span = clip.at(-1).now - clip[0].now, at = clip[0].now + (((now - replay.t0) * 0.35) % span);
  const f = clip.find((x) => x.now >= at) ?? clip.at(-1), on = new Set(f.rigs.map((r) => r.q));
  for (const q of [mine, ...others]) { q.root.visible = on.has(q); q.shadow.visible = on.has(q); }
  for (const r of f.rigs) {
    const pv = r.q.root.children[0]; r.q.root.position.copy(r.p); pv.position.copy(r.pp); pv.quaternion.copy(r.pq); r.q.shadow.position.copy(r.sh);
    Object.values(r.q.B).forEach((b, i) => b.quaternion.copy(r.b[i]));
  }
  world.cheese.position.copy(f.cheese); world.cheese.quaternion.copy(f.cq);
  const me = f.rigs.find((r) => r.q === mine)?.p ?? mine.root.position, a = (now - replay.t0) / 1000 * 0.25;
  cam.position.set(me.x + 4.2 * Math.cos(a), me.y + 1.6, me.z + 4.2 * Math.sin(a)); cam.lookAt(me.x, me.y + 0.5, me.z); // slowly round the action
  if (Math.abs(cam.fov - 50) > 0.1) { cam.fov = 50; cam.updateProjectionMatrix(); }
  light(me.x, me.y, me.z);
}
const perf = (window.__perf = { cpu: 0, logic: 0, calls: 0, tris: 0, get scale() { return scaleK; } }); renderer.info.autoReset = false;
function frame(now) {
  requestAnimationFrame(frame);
  const c0 = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000), t = now / 1000;
  last = now;
  simulate(now);
  const c = G.course;
  if (now < freeze) return; // a split-second freeze on a big fall
  if (G.phase !== 'race') {
    for (const q of others) q.root.visible = q.shadow.visible = false;
    // Title: the two runners at the top of the hill, seen from below against the sky
    const at = (x, d) => ({ x, d, y: baseHeight(c, x, d), v: 0, vx: 0, mode: RUN, flip: 0, spin: 0, wobble: 0 });
    // Title: your runner alone, centre stage at the top of the hill, the cheese waiting behind
    mine.root.visible = true; theirs.root.visible = theirs.shadow.visible = false;
    mine.detail(true, true);
    mine.pose(at(0, 0.5), c, dt, t);
    turnIn = Math.min(1, Math.max(0, turnIn - Math.max(0, dt) * 2.2)); /* the very first frames can report a step back in time */ const e = turnIn * turnIn * (3 - 2 * turnIn);
    mine.root.rotation.y = Math.PI - turnDir * e * 2.4 + Math.sin(t * 0.3) * 0.08; // faces us, with the whole course behind; swings round after a swap
    mine.B.head.rotation.y = -0.1 + Math.sin(t * 0.5) * 0.12;
    world.cheese.position.set(2.6, baseHeight(c, 2.6, 4.5) + 0.95, -4.5); world.cheese.rotation.set(0, 1.2, 0); // waiting a little way down the hill
    const wide = cam.aspect < 1 ? 1.5 : 1, sway = Math.sin(t * 0.25) * 0.15, back = 3.4 * wide, gy = baseHeight(c, 0, 0.5 - back); // phones held upright: step back so the whole runner fits
    cam.position.set(sway, Math.max(gy, baseHeight(c, 0, 0.5)) + 1.15, -(0.5 - back)); cam.lookAt(0, baseHeight(c, 0, 0.5) + (cam.aspect < 1 ? 0.85 : 0.95), -0.5); light(0, 0, -0.5);
    if (Math.abs(cam.fov - 42) > 0.1) { cam.fov = 42; cam.updateProjectionMatrix(); }
    world.animate(t, 0); camPos = null;
    if (G.phase === 'wait') $('waitT').textContent = waitEnd - now > 500 ? 'Starting in ' + Math.ceil((waitEnd - now) / 1000) + 's' : '';
  } else if (G.result && replay.clip) {
    if (!replay.t0) { replay.t0 = now; $('endK').textContent = 'Result · replay of your fall'; }
    playback(now); $('hud').hidden = true; world.animate(t, -mine.root.position.z);
  } else {
    const s = G.me;
    // Smooth between fixed game steps
    const frac = s.tick ? Math.min(1, Math.max(0, ((now - startAt) / 1000) * TICK - s.tick)) / TICK : 0;
    const view = { ...s, x: s.x + s.vx * frac, d: s.d + s.v * frac, y: s.y + (s.mode === AIR ? s.vy : s.tick ? (baseHeight(c, s.x, s.d + 0.5) - baseHeight(c, s.x, s.d - 0.5)) * s.v : 0) * frac };
    mine.root.rotation.y = 0; mine.root.visible = true; mine.detail(true, true); mine.pose(view, c, dt, t, s.finish); rag.track(mine, view, c, true, true);
    let ahead = 0, best = -1e9; const mark = s.finish ? 0 : s.d - s.d0; leader = null;
    for (const q of pack) {
      const o = locate(q, s.tick + frac * TICK), dz = o.d - view.d, prog = o.finish ? 1e6 - o.finish : o.d - q.s.d0;
      if (prog > best) { best = prog; leader = q; }
      if (s.finish ? o.finish && o.finish < s.finish : o.finish || o.d - q.s.d0 > mark) ahead++;
      const inShot = s.tick > 20 && !s.finish && dz < -1.1 && Math.abs(o.x - view.x) < 2.4; // would block the camera
      const vis = dz > -9 && dz < 150 && !inShot; q.dz = dz;
      q.rig.root.visible = vis; if (!vis) { q.rig.shadow.visible = false; continue; }
      q.rig.detail(dz > -8 && dz < 7, dz < 22); q.rig.pose(o, c, dt, t + q.slot, o.finish && o.finish < (s.finish || 1e9)); rag.track(q.rig, o, c, dz > -6 && dz < 40);
      if (dz < 25 && dz > -6) { // nearby: their feet kick up mud too, and the crowd gasps when they go down
        if (o.mode === TUMBLE && Math.random() < dt * 20) spray(o.x, o.y, -o.d, 2, 2.5);
        else if (o.mode === RUN && o.v > 8 && Math.random() < dt * 6) spray(o.x, o.y, -o.d, 1, 1.6);
        if (o.mode === TUMBLE && q.was !== TUMBLE && now - lastOoh > 2500) { lastOoh = now; ooh(0.5); }
      }
      q.was = o.mode;
    }
    if (!s.finish && mark >= best) leader = null; // that's you
    place = s.finish && G.result ? G.result.me.place : 1 + ahead;
    const ch = cheeseAt(c, s.tick + frac * TICK);
    if (s.caught) { // carried under your arm
      const hand = new T.Vector3(); mine.B.handR.getWorldPosition(hand);
      world.cheese.position.copy(hand).add(new T.Vector3(-0.15, 0.05, 0)); world.cheese.rotation.set(0, 0.2, 1.4); world.cheese.scale.setScalar(0.55);
    } else { world.cheese.position.set(ch.x, ch.y + 0.35, -ch.d); world.cheese.rotation.set(-ch.d / 0.95, 0, 0); world.cheese.scale.setScalar(1); }

    // While you're a ragdoll the camera watches your body, not the spot the rules have you at
    const rp = rag.where(mine), cv = rp ? { ...view, ...rp } : view;
    // Camera: low and close behind you. When you fall it swings out to the side to watch you cartwheel.
    const g = baseHeight(c, cv.x, cv.d), up = Math.max(0, cv.y - g), down = s.mode === TUMBLE && !s.finish;
    light(cv.x, g, -cv.d - 9);
    swing = lerp(swing, down ? 1 : 0, 1 - Math.exp(-(down ? 5 : 2.5) * dt));
    steepCam = lerp(steepCam, s.finish ? 0 : Math.min(1, Math.max(0, (fallRate(c, cv.x, cv.d + 4) - 0.5) * 2)), 1 - Math.exp(-1.5 * dt)); // down The Wall: higher and a little to the side, like a drone
    const far = camMode === 1 ? 1 : 0, sd = cv.x > 0 ? -1 : 1, back = 3.3 + Math.min(s.v, 16) * 0.07 + swing * 0.8 + far * 3.2 + steepCam * 1.4, cx = cv.x * 0.85 + sd * (swing * 2.6 + steepCam * 1.0 * (1 - swing)), cd = cv.d - back + swing * 2.2;
    want.set(cx, Math.max(g + 2 + swing * 0.6 + far * 1.4 + steepCam * 1.3, baseHeight(c, cx, cd) + 1.45) + up * 0.45, -cd);
    if (s.finish) { const a = (s.tick - s.finish) / TICK; want.set(Math.max(-10.5, Math.min(10.5, cv.x + Math.sin(a * 0.5) * 5)), g + 2.6, -cv.d + Math.cos(a * 0.5) * 5); }
    if (!camPos) { camPos = want.clone(); camOff = want.y - g; } else { camPos.x = lerp(camPos.x, want.x, 1 - Math.exp(-7 * dt)); camOff = lerp(camOff, want.y - g, 1 - Math.exp(-9 * dt)); camPos.y = g + camOff; /* relative to the ground, so it doesn't trail behind on The Wall */ camPos.z = s.finish || swing > 0.02 ? lerp(camPos.z, want.z, 1 - Math.exp(-8 * dt)) : want.z; }
    cam.position.copy(camPos);
    // Shake: from hits and falls, plus a rumble at high speed
    shake = Math.max(0, shake - dt * 1.8);
    const amp = shake * shake * 0.32;
    cam.position.x += Math.sin(t * 47) * amp; cam.position.y += Math.sin(t * 59 + 1) * amp * 0.8;
    // Footsteps: each time your foot lands the camera dips with you and you hear it, harder the faster you go
    if (mine.steps !== lastSteps) {
      lastSteps = mine.steps;
      if (s.mode === RUN && s.v > 2 && !s.finish) {
        stepK = Math.min(1, s.v / 15);
        if (s.inMud) { thud(320, 0.16, 0.3 + stepK * 0.2); mine.mud.value = Math.min(1, mine.mud.value + 0.004); } // a wet squelch, and a splash on your legs
        else thud(150 + s.v * 8, 0.09, 0.12 + stepK * 0.22);
      }
    }
    stepK = Math.max(0, stepK - dt * 7);
    // Breathing: you hear yourself once your legs start to go, faster and harder as they empty
    if (s.mode !== RUN || s.finish || s.stam > 0.55) breathT = now + 400;
    else if (now > breathT) { const k = 1 - s.stam / 0.55; breathT = now + 900 - k * 520; breath(0.05 + k * 0.12 + (s.tired ? 0.06 : 0)); }
    cam.position.y -= stepK * stepK * 0.06 * (1 - swing);
    const lead = (6.5 + steepCam * 3) * (1 - swing);
    if (s.finish) look.set(cv.x, cv.y + 2.3, -cv.d);
    else look.set(cv.x * (0.9 + swing * 0.1), lerp(lerp(baseHeight(c, cv.x, cv.d + lead), g, 0.2) + 1.2, cv.y + 0.7, swing) + up * 0.3, -(cv.d + lead));
    // Through your eyes: from your head, looking down the hill (you only see yourself again when you go down)
    const eyes = camMode === 2 && !down && !s.finish;
    mine.real.group.visible = !eyes;
    if (eyes) { mine.B.head.getWorldPosition(cam.position); cam.position.y += 0.08; cam.position.z -= 0.12; look.set(cv.x + (s.vx || 0) * 0.3, baseHeight(c, cv.x, cv.d + 9) + 1.3, -(cv.d + 9)); }
    // Before the start: a wide shot of the whole field and the cheese, then down to you as the count runs out
    const intro = Math.max(0, Math.min(1, (startAt - now) / 1300));
    if (intro > 0) {
      const e = intro * intro * (3 - 2 * intro);
      cam.position.lerp(want.set(cv.x + 8, g + 4.2, -(cv.d + 10)), e);
      look.lerp(tagV.set(cv.x - 1.5, g + 0.6, -(cv.d - 1)), e);
    }
    cam.lookAt(look);
    roll = lerp(roll, s.finish ? 0 : -(s.vx || 0) * 0.016 + (down ? Math.sin(t * 3) * 0.08 : 0), 1 - Math.exp(-6 * dt));
    cam.rotateZ(roll);
    punch = Math.max(0, punch - dt * 3);
    const fov = (Math.min(80, 60 + Math.max(0, s.v - 10) * 1.3) + (s.barge > 0 ? 3 : 0) - punch * 9) * (cam.aspect < 1 ? 1.3 : 1); // phones held upright see a wider slice
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = lerp(cam.fov, fov, 1 - Math.exp(-4 * dt)); cam.updateProjectionMatrix(); }
    // Entering a new part of the hill
    while (part < PARTS.length - 1 && s.d >= PARTS[part + 1].d) { part++; if (!s.finish) { third(PARTS[part].name, part === 1 ? 'Nearly a cliff. Sprinting here burns stamina three times faster.' : 'Bumpy and losing pace: the cheese is slowing. Go get it.', 3200); if (part === 1) [330, 247].forEach((f, i) => tone(f, f, 0.3, 0.12, 'square', i * 0.2)); } }
    world.animate(t, view.d);
    hud(now, s, ch);
    if (s.mode === RUN && s.v > 2 && (stepT -= dt * s.v) < 0) { stepT = 3.3; thud(170 + Math.random() * 60, 0.08, 0.32); spray(view.x, view.y, -view.d, 3 + (s.v > 14 ? 3 : 0), 1.5 + s.v * 0.12); }
    streaks(s.finish ? 0 : Math.max(0, (s.v - 15) / 6), dt);
    const closeIn = s.caught ? 1 : Math.max(0, 1 - Math.max(0, ch.d - s.d) / 30); // the crowd gets louder as you close on the cheese
    if (crowd) crowd.gain.value = 0.05 + (part === 1 ? 0.1 : 0) + 0.16 * Math.max(0, (s.d - LENGTH + 130) / 130) + (s.mode === TUMBLE ? 0.08 : 0) + closeIn * 0.14;
  }
  if (G.phase !== 'race') { if (crowd) crowd.gain.value = 0; streaks(0, dt); }
  dustStep(dt);
  rag.step(dt);
  // Only the 12 runners nearest you get every frame of movement worked out; further back it's every third frame
  frameN++;
  const close = new Set(pack.filter((q) => q.rig.root.visible).sort((a, b) => Math.abs(a.dz) - Math.abs(b.dz)).slice(0, 12).map((q) => q.rig));
  const playing = G.result && replay.clip;
  [mine, ...others].forEach((q, i) => { if (!q.root.visible) return; if (!playing) rag.apply(q, dt); if (playing || q === mine || close.has(q) || rag.has(q) || (frameN + i) % 3 === 0) q.sync(); });
  if (G.phase === 'race' && !G.result && !G.me.finish) record(now);
  lens.uniforms.uTime.value = t % 100;
  sky.position.copy(cam.position);
  const c1 = performance.now(); renderer.info.reset();
  composer.render(dt);
  const c2 = performance.now(), k = 0.05; // a running average, for the test meter
  // Sharpness that follows the computer: if frames get slow, draw slightly fewer pixels; when there's room again, go back up
  frameMs += (Math.min(100, now - (lastNow || now)) - frameMs) * 0.05; lastNow = now;
  if (now > nextScale) {
    nextScale = now + 2000;
    const want = frameMs > 19 ? scaleK - 0.1 : frameMs < 12.5 ? scaleK + 0.05 : scaleK, k2 = Math.max(0.65, Math.min(1, want));
    if (Math.abs(k2 - scaleK) > 0.01) { scaleK = k2; renderer.setPixelRatio(Math.min(devicePixelRatio, DPR) * scaleK); resize(); }
  }
  perf.logic += (c1 - c0 - perf.logic) * k; perf.cpu += (c2 - c0 - perf.cpu) * k; perf.calls += (renderer.info.render.calls - perf.calls) * k; perf.tris += (renderer.info.render.triangles - perf.tris) * k;
}
const bar = $('bar').getContext('2d'), tags = Array.from({ length: 7 }, () => { const e = document.createElement('div'); e.className = 'tag'; $('hud').append(e); return e; });
const text = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
const PIPS = 20; for (let i = 0; i < PIPS; i++) $('stam').append(document.createElement('b'));
const cls = (id, k, on) => $(id).classList.toggle(k, !!on);
function hud(now, s, ch) {
  const wait = startAt - now, cd = wait > 3000 ? 'Ready' : wait > 0 ? String(Math.ceil(wait / 1000)) : wait > -800 ? 'Go!' : '';
  if (cd !== lastCount) { $('count').textContent = lastCount = cd; if (cd && cd !== 'Ready') bell(cd === 'Go!'); }
  if (now > popT) $('flash').style.opacity = 0;
  if (now > thirdT) $('third').classList.remove('show');
  text('place', s.tick < 30 || !place ? '–' : String(place)); text('of', '/' + FIELD);
  text('time', ((s.finish || s.tick) / TICK).toFixed(1)); text('part', PARTS[part].name);
  // The course strip: a hairline with the field as faint dots, the cheese gold, you a white tick
  const W = bar.canvas.width, Hh = bar.canvas.height, X = (d) => 6 + Math.max(0, Math.min(1, d / LENGTH)) * (W - 12), my = Hh / 2; bar.clearRect(0, 0, W, Hh);
  bar.fillStyle = 'rgba(255,255,255,.35)'; bar.fillRect(6, my - 1, W - 12, 2);
  bar.fillStyle = 'rgba(255,255,255,.6)'; for (const d of [WALL_A - 10, WALL_B + EASE]) bar.fillRect(X(d) - 1, my - 5, 2, 10);
  for (const q of pack) { bar.fillStyle = q.bot ? 'rgba(255,255,255,.4)' : '#9fb4ff'; bar.beginPath(); bar.arc(X(q.s.d), my, q.bot ? 2 : 3, 0, 7); bar.fill(); }
  bar.fillStyle = '#f3c15a'; bar.beginPath(); bar.arc(X(s.caught ? s.d : ch.d), my, 5, 0, 7); bar.fill();
  bar.fillStyle = '#fff'; bar.fillRect(X(s.d) - 2, 1, 4, Hh - 2);
  // The cheese: how far ahead it is, or that you've got it
  cls('chase', 'got', s.caught); cls('hud', 'caught', s.caught);
  text('chaseV', s.caught ? 'in your arms' : ch.d >= LENGTH ? 'got away' : `${Math.max(0, ch.d - s.d).toFixed(0)} m ahead`);
  // Stamina pips, the barge, and the warning glow when your footing goes
  const on = Math.round(s.stam * PIPS), pips = $('stam').children;
  for (let i = 0; i < PIPS; i++) { const k = i < on; if (pips[i].classList.contains('on') !== k) pips[i].classList.toggle('on', k); }
  cls('meter', 'low', s.stam < 0.3 && !s.tired); cls('meter', 'out', s.tired); cls('meter', 'show', s.mode === RUN && !s.finish && (s.stam < 0.7 || (keys & K.U) || s.bcool > 0)); text('stamK', s.tired ? 'Legs gone' : 'Stamina');
  cls('barge', 'ready', s.bcool <= 0 && s.stam > 0.12 && s.mode === RUN);
  const danger = s.mode === RUN && !s.finish ? Math.max(0, (s.wobble - 0.35) / 0.65) : 0;
  $('edge').style.opacity = s.caught ? 0.5 + 0.2 * Math.sin(now / 200) : danger * (0.7 + 0.3 * Math.sin(now / 70));
  // Down: when to press Space
  const down = s.mode === TUMBLE && !s.finish, now2 = down && canTry(s) && feetDown(s);
  if (now2 && !inWindow) tone(880, 880, 0.05, 0.06);
  inWindow = now2;
  $('up').hidden = !down; $('up').className = now2 ? 'now' : s.lock > 0 ? 'miss' : '';
  text('up', !down ? '' : now2 ? 'Now · Space' : s.lock > 0 ? 'Too early' : 'Wait for it');
  // Name tags: real people, the 3 bots nearest you, and whoever leads
  const near = pack.filter((q) => q.rig.root.visible && !q.bot && q !== leader && q.dz > -3 && q.dz < 60).sort((a, b) => (a.bot ? 100 : 0) - (b.bot ? 100 : 0) + Math.abs(a.dz) - Math.abs(b.dz));
  const list = [];
  for (const q of near) { if (list.length === tags.length - 1 || (q.bot && list.filter((x) => x.bot).length >= 3)) break; list.push(q); }
  if (leader?.rig.root.visible) list.push(leader);
  let n = 0; const placed = [];
  if (!s.finish) for (const q of list) {
    tagV.set(q.s.x, q.s.y + 2.1, -q.s.d).project(cam);
    if (tagV.z > 1 || Math.abs(tagV.x) > 1 || Math.abs(tagV.y) > 1) continue;
    const e = tags[n++], lead = q === leader, label = (lead ? 'Leader · ' : '') + q.name; if (e.textContent !== label) e.textContent = label;
    e.classList.toggle('real', !q.bot); e.classList.toggle('lead', lead); e.hidden = false;
    let x = (tagV.x * 0.5 + 0.5) * innerWidth, y = (0.5 - tagV.y * 0.5) * innerHeight;
    for (let k = 0; k < 6 && placed.some((p) => Math.abs(p[0] - x) < 110 && Math.abs(p[1] - y) < 16); k++) y -= 16;
    placed.push([x, y]); e.style.left = x + 'px'; e.style.top = y + 'px';
  }
  for (; n < tags.length; n++) tags[n].hidden = true;
}
// Keeps the race going when this window is hidden behind another one.
setInterval(() => simulate(performance.now()), 200);
requestAnimationFrame(frame);

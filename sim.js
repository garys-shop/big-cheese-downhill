// Game rules. Runs identically in the browser and on the server.
// d = distance downhill, x = left/right, y = height.
export const TICK = 60, DT = 1 / TICK, LENGTH = 420, HALF_WIDTH = 11.5;
export const MAX_TICKS = 90 * TICK;
export const K = { L: 1, R: 2, U: 4, D: 8, J: 16, B: 32 }; // B = shoulder barge
export const RUN = 0, AIR = 1, TUMBLE = 2;
export const FIELD = 51; // runners per race
const G = 18, TAU = Math.PI * 2;
// Own sine and distance, because browsers round the built-in ones differently and every copy of the race must match exactly.
function sin(x) {
  x -= Math.floor(x / TAU + 0.5) * TAU;
  if (x > TAU / 4) x = TAU / 2 - x; else if (x < -TAU / 4) x = -TAU / 2 - x;
  const q = x * x;
  return x * (1 - (q / 6) * (1 - (q / 20) * (1 - (q / 42) * (1 - (q / 72) * (1 - q / 110)))));
}
const cos = (x) => sin(x + TAU / 4), dist = (a, b) => Math.sqrt(a * a + b * b);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The hill has three parts: a gentle meadow, The Wall (very steep), and a bumpy run-out to the village.
export const WALL_A = 135, WALL_B = 255, EASE = 18;
export const PARTS = [{ name: 'The Meadow', d: 0 }, { name: 'The Wall', d: WALL_A - 10 }, { name: 'The Run-out', d: WALL_B + EASE }];
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const grade = (d) => 0.14 + 0.16 * smooth(0, 14, d) + 0.75 * smooth(WALL_A - EASE, WALL_A, d) - 0.78 * smooth(WALL_B, WALL_B + EASE, d);
const onWall = (d) => d > WALL_A - EASE - 6 && d < WALL_B + EASE + 4;
const rollers = (d) => 0.55 * sin((d - WALL_B - EASE) * 0.34) * smooth(WALL_B + EASE, WALL_B + EASE + 12, d) * smooth(LENGTH - 4, LENGTH - 20, d);
const STEP = 0.25, DROP = new Float64Array(LENGTH / STEP + 2);
for (let i = 1; i < DROP.length; i++) DROP[i] = DROP[i - 1] + (grade((i - 1) * STEP) + grade(i * STEP)) * 0.5 * STEP;

export function buildCourse(seed) {
  const r = rng(seed), items = [];
  let lastRamp = -99;
  for (let d = 38; d < LENGTH - 22; d += 10 + r() * 5) {
    const x = (r() * 2 - 1) * 8.5, k = r();
    if (onWall(d)) continue; // The Wall is clear: staying upright is the challenge there
    if (k < 0.34 && d - lastRamp > 24) {
      items.push({ type: 'ramp', x, d, w: 2.6, len: 5, h: 1.6 });
      lastRamp = d;
    } else if (k < 0.55) items.push({ type: 'mud', x, d, r: 2.4 });
    else {
      items.push({ type: r() < 0.5 ? 'rock' : 'hay', x, d, r: 1.0, h: 1.1 });
      if (r() < 0.55) {
        const x2 = x > 0 ? x - 6 - r() * 4 : x + 6 + r() * 4;
        items.push({ type: r() < 0.5 ? 'rock' : 'hay', x: x2, d: d + r() * 3, r: 1.0, h: 1.1 });
      }
    }
  }
  return { seed, items, p1: r() * 6, p2: r() * 6, p3: r() * 6 };
}

function drop(d) { const f = d / STEP, i = Math.floor(f); return DROP[i] + (DROP[i + 1] - DROP[i]) * (f - i) + rollers(d); }
const END_SLOPE = grade(LENGTH);
export function baseHeight(c, x, d) {
  let y;
  if (d <= 0) y = 0;
  else if (d <= LENGTH) y = -drop(d);
  else y = -drop(LENGTH) - END_SLOPE * 8 * (1 - 1 / ((1 + (d - LENGTH) / 16) * (1 + (d - LENGTH) / 16)));
  const f = clamp(d / 15, 0, 1) * clamp((LENGTH + 15 - d) / 15, 0, 1);
  y += f * (0.35 * sin(d * 0.3 + c.p1) * sin(x * 0.4 + c.p2) + 0.1 * sin(d * 0.8 + c.p3));
  const bank = Math.abs(x) - 13;
  return bank > 0 ? y + bank * 0.22 : y;
}
// How steep it is right here (1 = 45 degrees)
export const fallRate = (c, x, d) => baseHeight(c, x, d - 0.5) - baseHeight(c, x, d + 0.5);
function rampAt(c, x, d) {
  for (const i of c.items)
    if (i.type === 'ramp' && Math.abs(x - i.x) < i.w && d >= i.d && d < i.d + i.len) return ((d - i.d) / i.len) * i.h;
  return 0;
}

// The cheese follows the same path for everybody: quick off the top, flying down The Wall,
// then losing speed on the bumpy run-out, where the strongest runners can catch it.
export const CHEESE = { meadow: 14, wall: 20, out: 8.3, ease: 76 }; // tuned: the wheel gets caught in about 1 race in 4
const CD = new Float64Array(MAX_TICKS + 2);
CD[0] = 9;
for (let i = 1; i < CD.length; i++) {
  const d = CD[i - 1], v = d < WALL_A - 6 ? CHEESE.meadow : d < WALL_B + EASE ? CHEESE.wall : CHEESE.out + (CHEESE.wall - CHEESE.out) * Math.max(0, 1 - (d - WALL_B - EASE) / CHEESE.ease);
  CD[i] = Math.min(LENGTH + 14, d + v * DT);
}
export function cheeseAt(c, tick) {
  const k = Math.max(0, Math.min(MAX_TICKS, Math.floor(tick))), f = Math.max(0, tick) - k, d = CD[k] + (CD[k + 1] - CD[k]) * Math.min(1, f), t = Math.max(0, tick) * DT;
  const x = 6 * sin(t * 0.55 + c.p2);
  return { d, x, y: baseHeight(c, x, d) + 0.6 + Math.abs(sin(t * 5)) * 0.7 };
}
// Places: anyone who caught the cheese beats everyone who didn't (earliest catch first); then first across the line
export const rankKey = (s) => (s.caught ? s.caught : MAX_TICKS + (s.finish || MAX_TICKS * 2));

export function newRunner(lane, d0 = 0) {
  return {
    tick: 0, x: lane, d: d0, d0, y: 0, v: 0, vx: 0, vy: 0, mode: RUN,
    flip: 0, spin: 0, wobble: 0, timer: 0, grace: 0, lock: 0, hop: 0, hv: 0,
    prev: 0, wasRamp: false, finish: 0, falls: 0, saves: 0, events: [],
    pace: 1, brake: 13, hit: {}, cool: 0,
    stam: 1, tired: false, barge: 0, bcool: 0, caught: 0,
  };
}

// Falling over: you cartwheel down the hill. Press Space as your feet come round to get straight back up.
export const TUMBLE_T = 2.4, FIRST_TRY = 0.45;
export const feetDown = (s) => cos(s.flip) > 0.45;
export const canTry = (s) => s.mode === TUMBLE && s.lock <= 0 && s.timer < TUMBLE_T - FIRST_TRY;
function fall(s, why) {
  s.mode = TUMBLE; s.timer = TUMBLE_T; s.falls++; s.flip = 0; s.wobble = 0; s.lock = 0;
  s.v *= 0.85; s.hop = 0; s.hv = 3 + s.v * 0.12;
  s.events.push({ type: 'fall', why });
}
function getUp(s, timed) {
  s.mode = RUN; s.flip = 0; s.hop = 0; s.grace = 0.9; s.wobble = timed ? 0.1 : 0.3;
  if (timed) s.saves++; else s.v *= 0.6;
  s.events.push({ type: 'up', timed });
}

// field = the bots' recorded race (see runField), for bumping into them
export function step(s, keys, c, field) {
  s.events.length = 0;
  s.tick++;
  if (s.finish) keys = 0;
  const L = keys & K.L, R = keys & K.R, U = keys & K.U, D = keys & K.D;
  const jump = (keys & K.J) && !(s.prev & K.J), shove = (keys & K.B) && !(s.prev & K.B);
  s.prev = keys;
  const dir = (R ? 1 : 0) - (L ? 1 : 0), fr = fallRate(c, s.x, s.d), steep = Math.max(0, fr - 0.5);
  s.grace = Math.max(0, s.grace - DT);
  s.barge = Math.max(0, s.barge - DT); s.bcool = Math.max(0, s.bcool - DT);
  s.cool = Math.max(0, s.cool - DT);
  s.lock = Math.max(0, s.lock - DT);

  if (s.mode === TUMBLE) {
    s.v += clamp((s.finish ? 0 : 3.5 + fr * 9) - s.v, -7 * DT, 7 * DT);
    s.vx *= 1 - 2 * DT;
    const before = Math.floor(s.flip / (TAU / 2));
    s.flip += (3 + Math.min(s.v, 14) * 0.6) * DT;
    s.timer -= DT;
    s.hv -= G * DT; s.hop += s.hv * DT;
    if (s.hop <= 0) { s.hop = 0; s.hv = s.hv < -1.5 ? -s.hv * 0.45 : 0; }
    if (s.hop === 0 && Math.floor(s.flip / (TAU / 2)) !== before) { s.hv = 1.2 + s.v * 0.12; s.events.push({ type: 'thump' }); }
    s.stam = Math.min(1, s.stam + 0.1 * DT); // a breather while you're down
    if (jump && !s.finish) {
      if (canTry(s) && feetDown(s)) getUp(s, true);
      else { s.lock = 0.4; s.events.push({ type: 'miss' }); }
    } else if (s.timer <= 0 && feetDown(s)) getUp(s, false);
  } else if (s.mode === RUN) {
    // wobble = how close you are to losing your footing (hidden; shows as a warning)
    if (s.wobble >= 1 && !s.finish) fall(s, s.inMud ? 'mud' : steep > 0.2 ? 'wall' : 'legs');
    else {
      let mud = false;
      for (const i of c.items) if (i.type === 'mud' && dist(s.x - i.x, s.d - i.d) < i.r) mud = true;
      s.inMud = mud;
      // Stamina: sprinting drains it (far quicker down The Wall), easing off refills it. Run it dry and you're stuck jogging.
      if (s.stam <= 0) s.tired = true; else if (s.stam > 0.35) s.tired = false;
      const sprint = U && !s.tired && !s.finish;
      s.stam = clamp(s.stam + (sprint ? -(0.13 + steep * 0.5 + (mud ? 0.25 : 0)) : D ? 0.3 : 0.12) * DT, 0, 1);
      let target = (sprint ? 15.5 : D ? 6.5 : s.tired ? 9.5 : 11.5) * s.pace + (fr - 0.35) * 8;
      if (mud) target *= 0.55;
      if (s.finish) target = 0;
      // Weight: quicker to slow down than to speed up; turning gets harder the faster you go, and mud barely grips
      s.v += clamp(target - s.v, -(s.finish ? s.brake : mud ? 9 : 11) * DT, (sprint ? 6.5 : 4.5) * DT);
      const grip = mud ? 1.6 : 8 / (1 + Math.max(0, s.v - 8) * 0.09);
      s.vx += (dir * (mud ? 5 : 7) - s.vx) * grip * DT;
      // Footing: sprinting down The Wall on tired legs, sprinting through mud with a turn, scraping the walls, hard cuts at speed
      let w = -0.55;
      if (sprint && steep > 0.15) w = s.stam < 0.3 ? 0.45 + steep * 1.6 : -0.1;
      if (s.tired && steep > 0.15 && s.v > 13) w = 0.35 + steep;
      if (mud && sprint && dir) w = 1.4;
      if (dir && s.v > 17) w += 0.3;
      if (Math.abs(s.x) >= HALF_WIDTH - 0.05) w += 0.8;
      s.wobble = clamp(s.wobble + w * DT, 0, 1);
      // Shoulder barge: a quick lunge to the side. Catch someone with it and they go down.
      if (shove && s.bcool <= 0 && s.stam > 0.12 && !s.finish) {
        s.barge = 0.4; s.bcool = 1.6; s.stam -= 0.12; s.vx += (dir || (s.vx >= 0 ? 1 : -1)) * 5.5;
        s.events.push({ type: 'barge' });
      }
    }
  } else s.vx += (dir * 4 - s.vx) * 3 * DT;

  s.x = clamp(s.x + s.vx * DT, -HALF_WIDTH, HALF_WIDTH);
  s.d += s.v * DT;
  const ramp = rampAt(c, s.x, s.d);
  const ground = baseHeight(c, s.x, s.d) + ramp;

  if (s.mode === AIR) {
    s.vy -= G * DT;
    s.y += s.vy * DT;
    if (s.y <= ground) {
      s.y = ground; s.mode = RUN;
      const hit = -fallRate(c, s.x, s.d) * s.v - s.vy; // how much harder than the slope you came down
      if (hit > 12) fall(s, 'land');
      else { s.wobble = Math.min(0.95, s.wobble + Math.max(0, hit - 4) * 0.045); s.events.push({ type: 'land' }); }
    }
  } else {
    const offLip = s.wasRamp && !ramp;
    if (s.mode === RUN && !s.finish && (jump || (offLip && s.y - ground > 0.8))) {
      s.vy = -fr * s.v + (jump ? 7.2 : 0) + (s.wasRamp ? 0.32 * s.v : 0);
      s.mode = AIR;
      s.y += s.vy * DT;
      s.events.push({ type: 'jump' });
    } else s.y = ground + (s.mode === TUMBLE ? s.hop : 0);
  }
  s.wasRamp = ramp > 0;

  if (s.mode !== TUMBLE && s.grace <= 0 && !s.finish)
    for (const i of c.items)
      if (i.h && i.type !== 'ramp' && Math.abs(i.d - s.d) < 2 &&
          dist(s.x - i.x, s.d - i.d) < i.r + 0.35 && s.y - baseHeight(c, s.x, s.d) < i.h) { fall(s, i.type); break; }

  if (!s.finish && !s.caught) catchCheese(s, c);
  if (field && !s.finish) crowd(s, field);
  // Everyone runs exactly the same distance, whichever row they start in
  if (!s.finish && s.d >= LENGTH + s.d0) { s.finish = s.tick; s.events.push({ type: 'finish' }); }
}

// Catching the cheese: get to it on your feet
function catchCheese(s, c) {
  if (s.mode !== RUN || s.tick < 60) return;
  const ch = cheeseAt(c, s.tick);
  if (dist(ch.x - s.x, ch.d - s.d) < 1.5 && Math.abs(ch.y - s.y - 0.6) < 1.6) { s.caught = s.tick; s.events.push({ type: 'catch' }); }
}
// Running into and through the bots
function crowd(s, f) {
  if (s.tick < 150 || s.mode !== RUN) return;
  for (let i = 0; i < f.n; i++) {
    const o = f.at(i, s.tick), T = f.data, dx = s.x - T[o], dd = s.d - T[o + 1];
    if (dx > 0.8 || dx < -0.8 || dd > 0.9 || dd < -0.9) continue;
    const up = s.y - T[o + 2], down = T[o + 5] === TUMBLE, fresh = !s.hit[i] || s.tick - s.hit[i] > 120;
    if (up > 1.1 || up < -1.1) continue;
    if (s.barge > 0 && !down) {
      if (fresh) { s.hit[i] = s.tick; s.v *= 0.96; s.events.push({ type: 'bowl', i }); }
    } else if (s.cool <= 0 && s.grace <= 0 && Math.abs(dx) < 0.62) {
      s.cool = 0.7; s.wobble = Math.min(0.99, s.wobble + (down ? 0.35 : 0.18)); s.stam = Math.max(0, s.stam - 0.05); s.v *= down ? 0.8 : 0.93; s.vx += dx >= 0 ? 4 : -4;
      s.events.push({ type: 'bump', down });
    }
  }
}

// ---------- The field: 51 places on the start line, real people first, bots in the rest
export function slot(i) {
  const front = i < 26, k = front ? i : i - 26, o = k % 2 ? (k + 1) / 2 : -k / 2;
  return { x: o * 0.84 + (front ? 0 : 0.42), d0: front ? 0 : -1.2 };
}
const NAMES = ['Gouda Vibes', 'Brie Happy', 'Cheddar Late', 'Feta Compli', 'Edam Fast', 'Sir Rind', 'Curd Nerd', 'Fon Dude', 'Stilton John', 'Holey Swiss', 'Grate Scott', 'Mild Mike', 'Extra Mature', 'Blue Vinny', 'Hallou Mi', 'Parma Shaun', 'Wheyne', 'Quark Kent', 'Manche Go', 'Ricotta Run', 'Paneer Miss', 'Moldy Mary', 'Rolling Ron', 'Muddy Knees', 'Ankle Dave', 'Wonky Wendy', 'Tumble Tim', 'Slippy Sue', 'Gravity Greg', 'Bruised Bruce', 'Faceplant Fay', 'Wobbly Bob', 'Downhill Di', 'Limping Lou', 'Oops Oliver', 'Kneecap Ken', 'Grassy Cass', 'Turbo Nan', 'Uncle Barry', 'Big Trev', 'Welly Nelly', 'Pickle Pete', 'Cracker Jackie', 'Chutney Chas', 'Toastie Tess', 'Rarebit Rhys', 'Ploughman Phil', 'Crumbly Kim', 'Soggy Doug', 'Wedge Reg', 'Nibbles'];
export const S = 8; // numbers stored per bot per tick: x d y v vx mode flip wobble
export function runField(c, humans) {
  const r = rng(c.seed + 77), bots = [], names = NAMES.slice();
  for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
  for (let i = humans; i < FIELD; i++) {
    const p = slot(i), s = newRunner(p.x, p.d0), q = r();
    s.brake = 5 + r() * 8;
    const ai = { skill: clamp(q * 0.8 + r() * 0.35 - 0.05, 0, 1), rand: rng(c.seed + i * 31), rest: false, off: r() * 2 - 1, reach: 1.5 + r() * 4 };
    // A real field, not a peloton: who turned up to race, who's a weekend jogger, who's a liability.
    // talent sets top speed (skewed: few quick ones, a big middle, a tail); fitness decides how much they fade;
    // effort = how keen they are to sprint; risk = ignores the warning wobble and keeps sprinting down The Wall.
    const t = (q + q * q * (3 - 2 * q)) / 2, roll = r(); // bunched a little towards the middle
    let pace = 0.77 + 0.23 * t;
    if (roll < 0.08) pace += 0.03 + 0.03 * r(); else if (roll > 0.88) pace -= 0.05 + 0.06 * r(); // a couple of ringers, a few stragglers
    s.pace = ai.pace = pace;
    ai.fade = clamp(0.22 - 0.22 * t + (r() - 0.5) * 0.2, 0, 0.3); // pace lost by the bottom of the hill
    ai.effort = clamp(0.35 + 0.65 * t + (r() - 0.5) * 0.5, 0.15, 1);
    ai.risk = r() < 0.12 ? 0.85 + 0.15 * r() : r() * 0.3; // a handful of kamikazes
    bots.push({ s, name: names[i - humans], ai });
  }
  const n = bots.length, chunks = [];
  let ticks = 0, tail = 0;
  while (ticks < MAX_TICKS && tail < 300) {
    ticks++;
    let open = false;
    for (const b of bots) { step(b.s, botKeys(b.s, c, b.ai), c); if (!b.s.finish) open = true; }
    if (!open) tail++;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { // shoulder to shoulder
      const a = bots[i].s, b = bots[j].s, dd = a.d - b.d, dx = a.x - b.x;
      if (dd > 0.7 || dd < -0.7 || dx > 0.62 || dx < -0.62) continue;
      const k = dx >= 0 ? 0.035 : -0.035;
      if (a.mode === RUN) a.x = clamp(a.x + k, -HALF_WIDTH, HALF_WIDTH);
      if (b.mode === RUN) b.x = clamp(b.x - k, -HALF_WIDTH, HALF_WIDTH);
      if (ticks > 180 && a.mode !== b.mode && (a.mode === TUMBLE || b.mode === TUMBLE)) { const up = a.mode === TUMBLE ? b : a; if (up.mode === RUN && up.grace <= 0) up.wobble = Math.min(1, up.wobble + 0.025); }
    }
    const row = new Float32Array(n * S);
    bots.forEach(({ s }, i) => row.set([s.x, s.d, s.y, s.v, s.vx, s.mode, s.flip, s.wobble], i * S));
    chunks.push(row);
  }
  const data = new Float32Array(ticks * n * S);
  chunks.forEach((q, t) => data.set(q, t * n * S));
  return { n, data, ticks, at: (i, tick) => (Math.max(0, Math.min(ticks, tick) - 1) * n + i) * S, bots: bots.map(({ s, name }) => ({ name, finish: s.finish, caught: s.caught, falls: s.falls, d0: s.d0 })) };
}

// Computer runner. skill 0..1
export function botKeys(s, c, b) {
  if (s.mode === TUMBLE) { // good bots time it, bad ones flail
    const r = b.rand();
    return canTry(s) && feetDown(s) ? (r < 0.03 + b.skill * 0.14 ? K.J : 0) : r < 0.012 * (1 - b.skill) ? K.J : 0;
  }
  if (s.mode === AIR) return 0;
  let k = 0;
  const steep = fallRate(c, s.x, s.d) > 0.7, nearWall = s.d > WALL_A - 30 && s.d < WALL_A;
  const effort = b.effort ?? 1, risk = b.risk ?? 0;
  if (b.pace) s.pace = b.pace * (1 - (b.fade ?? 0) * clamp((s.d - s.d0) / LENGTH, 0, 1)); // legs going
  // Good bots save their legs for The Wall and ease off before they run dry; bad ones sprint till they drop
  const base = steep ? 0.2 + b.skill * 0.25 : nearWall ? 0.3 + b.skill * 0.5 : 0.08 + b.skill * 0.15;
  let low = base;
  low += (1 - effort) * 0.6 * (steep ? 1 - risk : 1); // half-hearted: only sprint on fresh legs
  if (steep) low -= risk * 0.45; // kamikaze: throws themselves down The Wall on empty legs
  if (s.stam < low) b.rest = true;
  if (s.stam > Math.max(base + 0.25 + b.skill * 0.2, Math.min(0.97, low + 0.25 + b.skill * 0.2))) b.rest = false; // never wait for more than a full tank
  if (s.wobble > 0.5 - b.skill * 0.1 + risk * 0.6 && b.skill > 0.3) b.rest = true;
  if (!b.rest) k |= K.U;
  else if (steep && s.wobble > 0.4 && b.skill > 0.3) k |= K.D;
  let goal = s.x;
  const ch = cheeseAt(c, s.tick);
  if (!s.caught && ch.d - s.d < 25 && ch.d > s.d) goal = ch.x; // go for the wheel
  for (const i of c.items) {
    const ahead = i.d - s.d;
    if (ahead < -5 || ahead > 6 + b.skill * 8) continue;
    if (i.type !== 'ramp' && (i.d * 7.3) % 1 > 0.65 + 0.35 * b.skill - risk * 0.35) continue; // didn't see it
    if (i.type === 'mud' && b.skill > 0.5 && ahead > 0 && Math.abs(s.x - i.x) < i.r + 0.8) { goal = i.x + (s.x >= i.x ? 1 : -1) * (i.r + 1.2); continue; }
    const dx = s.x - i.x;
    if (i.type === 'ramp') {
      if (Math.abs(dx) < (b.reach ?? 5)) goal = i.x + (b.off ?? 0) * 2;
    } else if (ahead > -1 && Math.abs(dx) < i.r + 1.2) {
      let side = dx >= 0 ? 1 : -1;
      if (Math.abs(i.x + side * (i.r + 1.5)) > HALF_WIDTH) side = -side;
      goal = i.x + side * (i.r + 1.5);
      break;
    }
  }
  if (goal - s.x > 0.4) k |= K.R; else if (goal - s.x < -0.4) k |= K.L;
  return k;
}

// The race without a server: the same referee as server.js, run inside the browser.
// Used when the game is a plain web page (for example on GitHub Pages), where there is no server to talk to.
import { TICK, MAX_TICKS, FIELD, buildCourse, newRunner, step, slot, runField, rankKey } from './sim.js';

const COUNTDOWN = 3600;
const cleanName = (n) => String(n ?? '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 14) || 'Runner';

export class LocalSocket {
  constructor() { this.readyState = 1; this.m = null; setTimeout(() => this.onopen?.(), 0); }
  emit(msg) { setTimeout(() => this.onmessage?.({ data: JSON.stringify(msg) }), 0); }
  close() { this.stop(); this.readyState = 3; this.onclose?.(); }
  stop() { if (this.m) clearInterval(this.m.timer); this.m = null; }
  send(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.t === 'join') this.start(cleanName(msg.name));
    else if (msg.t === 'leave') this.stop();
    else if (msg.t === 'in' && this.m && msg.r === this.m.seed && Array.isArray(msg.k)) {
      const m = this.m;
      for (const k of msg.k) { if (this.ended()) break; step(m.sim, k & 63, m.course, m.field); }
    }
  }
  ended() { const s = this.m.sim; return s.finish || s.tick >= MAX_TICKS; }
  start(name) {
    this.stop();
    const seed = (Math.random() * 2 ** 31) | 0, course = buildCourse(seed), q = slot(0);
    this.m = { seed, course, name, field: runField(course, 1), sim: newRunner(q.x, q.d0), sent: false };
    this.emit({ t: 'match', seed, me: 0, names: [name], delay: COUNTDOWN });
    this.m.timer = setInterval(() => this.results(), 100);
  }
  results() {
    const m = this.m;
    if (!m || m.sent || !this.ended()) return;
    m.sent = true; clearInterval(m.timer);
    const s = m.sim, all = m.field.bots.map((b, i) => ({ id: 1 + i, name: b.name, bot: true, fin: b.finish, caught: b.caught, falls: b.falls }));
    all.push({ id: 0, name: m.name, bot: false, fin: s.finish, caught: s.caught, falls: s.falls });
    for (const a of all) a.rank = rankKey({ caught: a.caught, finish: a.fin });
    const done = all.filter((a) => a.fin).sort((a, b) => a.rank - b.rank);
    const place = (a) => 1 + done.filter((o) => o.rank < a.rank).length;
    const line = (a) => ({ place: a.fin ? place(a) : 0, name: a.name, bot: a.bot, me: a.id === 0, time: a.fin / TICK, caught: !!a.caught, falls: a.falls });
    this.emit({ t: 'result', me: line(all.find((a) => a.id === 0)), falls: s.falls, saves: s.saves, field: FIELD, top: done.slice(0, 10).map(line), over: true });
  }
}

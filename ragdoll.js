// Ragdoll falls. When someone goes down near the camera, their body turns into linked physical parts
// (cannon-es physics) that tumble down the real shape of the hill. The game rules still decide where
// they are and when they're back up; a soft pull keeps the body with them, so every screen agrees.
import * as T from 'three';
import * as C from 'cannon-es';
import { baseHeight } from './sim.js';

const MAX = 6; // ragdolls at once; anyone else falling far away uses the old tumble
// simple skeleton bone → its body part: child bone it reaches to, half-width, half-depth, mass, joint limit to parent
const PARTS = {
  hips: { to: 'spine', w: 0.17, z: 0.11, m: 10 },
  spine: { to: 'head', w: 0.19, z: 0.12, m: 15, lim: 0.3, tw: 0.25 },
  head: { ball: 0.12, m: 5, lim: 0.45, tw: 0.5 },
  armL: { to: 'foreL', w: 0.055, z: 0.055, m: 2.5, lim: 1.5, tw: 0.8 }, foreL: { to: 'handL', w: 0.045, z: 0.045, m: 2, lim: 1.3, tw: 0.4, ext: 0.1 },
  armR: { to: 'foreR', w: 0.055, z: 0.055, m: 2.5, lim: 1.5, tw: 0.8 }, foreR: { to: 'handR', w: 0.045, z: 0.045, m: 2, lim: 1.3, tw: 0.4, ext: 0.1 },
  legL: { to: 'shinL', w: 0.08, z: 0.08, m: 9, lim: 0.85, tw: 0.25 }, shinL: { to: 'footL', w: 0.06, z: 0.06, m: 4, lim: 1.2, tw: 0.2, ext: 0.09 },
  legR: { to: 'shinR', w: 0.08, z: 0.08, m: 9, lim: 0.85, tw: 0.25 }, shinR: { to: 'footR', w: 0.06, z: 0.06, m: 4, lim: 1.2, tw: 0.2, ext: 0.09 },
};
const PARENT = { spine: 'hips', head: 'spine', armL: 'spine', armR: 'spine', foreL: 'armL', foreR: 'armR', legL: 'hips', legR: 'hips', shinL: 'legL', shinR: 'legR' };
// every bone of the simple skeleton, parents first; bones without a part (chest, hands, feet) just follow
const ORDER = ['hips', 'spine', 'chest', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'];
const UP = { spine: 'hips', chest: 'spine', head: 'chest', armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR', legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR' };

const v1 = new T.Vector3(), v2 = new T.Vector3(), q1 = new T.Quaternion(), q2 = new T.Quaternion();
const cv = (v) => new C.Vec3(v.x, v.y, v.z), tv = (c, out = new T.Vector3()) => out.set(c.x, c.y, c.z), tq = (c, out = new T.Quaternion()) => out.set(c.x, c.y, c.z, c.w);

export function makeRagdolls() {
  const world = new C.World({ gravity: new C.Vec3(0, -13, 0) });
  world.allowSleep = false; world.solver.iterations = 12;
  const stuff = new C.Material(), floor = new C.Material();
  world.addContactMaterial(new C.ContactMaterial(stuff, floor, { friction: 0.42, restitution: 0.04 }));
  const live = new Map(); // rig → its ragdoll
  const ending = new Map(); // rig → blend back to running

  function start(rig, s, course, first) {
    if (live.size >= MAX) { // full: you always get one, by taking it from someone else
      if (!first) return false;
      const other = [...live.keys()].find((k) => !live.get(k).first); if (!other) return false; drop(other);
    }
    const B = rig.B, scale = rig.root.scale.x;
    rig.root.updateMatrixWorld(true);
    // A patch of the hill around and below them
    const es = 0.6, nx = 26, nd = 151, x0 = s.x - 7.5, d0 = s.d - 4, data = []; // 15 m wide, 90 m down the hill: enough for a slide down The Wall
    for (let i = 0; i < nx; i++) { const row = []; for (let j = 0; j < nd; j++) row.push(baseHeight(course, x0 + i * es, d0 + j * es)); data.push(row); }
    const ground = new C.Body({ mass: 0, material: floor, collisionFilterGroup: 1, collisionFilterMask: 2 });
    ground.addShape(new C.Heightfield(data, { elementSize: es }));
    ground.position.set(x0, 0, -d0); ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(ground);
    const bodies = {}, cons = [], off = {}, vel = new C.Vec3(s.vx || 0, Math.max(0, s.vy || 0) * 0.5, -(s.v || 0));
    for (const [n, p] of Object.entries(PARTS)) {
      const bone = B[n], a = bone.getWorldPosition(new T.Vector3()), wq = bone.getWorldQuaternion(new T.Quaternion());
      let centre, shape;
      if (p.ball) { centre = a.clone().add(v1.set(0, p.ball * scale, 0).applyQuaternion(wq)); shape = new C.Sphere(p.ball * scale); }
      else {
        const b = B[p.to].getWorldPosition(new T.Vector3()), len = a.distanceTo(b) + (p.ext ?? 0) * scale;
        const dir = b.clone().sub(a).normalize();
        centre = a.clone().addScaledVector(dir, len / 2);
        shape = new C.Box(new C.Vec3(p.w * scale, len / 2, p.z * scale));
        // turn the part so its long side runs along the bone
        const local = dir.clone().applyQuaternion(q1.copy(wq).invert());
        wq.multiply(q2.setFromUnitVectors(new T.Vector3(0, Math.sign(local.y || -1), 0), local));
      }
      const body = new C.Body({ mass: p.m, material: stuff, collisionFilterGroup: 2, collisionFilterMask: 1, linearDamping: 0.06, angularDamping: 0.45 });
      body.addShape(shape); body.position.copy(cv(centre)); body.quaternion.set(wq.x, wq.y, wq.z, wq.w);
      body.velocity.copy(vel);
      world.addBody(body); bodies[n] = body;
      // where the bone sits inside the part, and how the bone is turned relative to it
      const bq = bone.getWorldQuaternion(new T.Quaternion());
      off[n] = { pos: a.clone().sub(centre).applyQuaternion(q1.copy(wq).invert()), rot: q1.copy(wq).invert().multiply(bq).clone() };
    }
    for (const [n, par] of Object.entries(PARENT)) { // joints, at the bone's own pivot
      const a = bodies[par], b = bodies[n], joint = cv(B[n].getWorldPosition(v1));
      const pa = new C.Vec3(), pb = new C.Vec3(); a.pointToLocalFrame(joint, pa); b.pointToLocalFrame(joint, pb);
      const axisW = b.quaternion.vmult(new C.Vec3(0, n === 'head' || n === 'spine' ? 1 : -1, 0)), axisA = a.quaternion.inverse().vmult(axisW), axisB = b.quaternion.inverse().vmult(axisW);
      const c = new C.ConeTwistConstraint(a, b, { pivotA: pa, pivotB: pb, axisA, axisB, angle: PARTS[n].lim, twistAngle: PARTS[n].tw, collideConnected: false });
      world.addConstraint(c); cons.push(c);
    }
    // They pitch forward over their feet, a little sideways too
    const spin = new C.Vec3(-(s.v || 0) * 0.3 - 1.5, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.8); // a forward pitch, not a cartwheel
    bodies.spine.angularVelocity.copy(spin); bodies.hips.angularVelocity.copy(spin.scale(0.6));
    bodies.spine.velocity.y += 0.8; bodies.head.velocity.y += 1;
    live.set(rig, { bodies, cons, ground, off, s, d0, x0, course, first });
    ending.delete(rig);
    return true;
  }

  function drop(rig) {
    const r = live.get(rig); if (!r) return;
    for (const c of r.cons) world.removeConstraint(c);
    for (const b of Object.values(r.bodies)) world.removeBody(b);
    world.removeBody(r.ground); live.delete(rig);
  }

  return {
    has: (rig) => live.has(rig),
    where(rig) { const r = live.get(rig); if (!r) return null; const p = r.bodies.hips.position; return { x: p.x, y: p.y - 0.45, d: -p.z }; }, // where the body really is
    // Each frame, for every runner: s = where the rules say they are
    track(rig, s, course, near, first = false) {
      const down = s.mode === 2 && !s.finish;
      if (down && !live.has(rig) && near && rig.wasMode !== 2) start(rig, s, course, first);
      if (!down && live.has(rig)) { // back on their feet: remember the limp pose and blend out of it
        const save = {}; for (const n of ORDER) save[n] = rig.B[n].quaternion.clone();
        ending.set(rig, { save, root: rig.root.position.clone(), t: 0 });
        drop(rig);
      }
      if (live.has(rig)) live.get(rig).s = s;
      rig.wasMode = s.mode;
    },
    step(dt) {
      for (const r of live.values()) { // the pull towards where the rules have them
        const h = r.bodies.hips, s = r.s, parts = Object.values(r.bodies);
        const above = h.position.y - baseHeight(r.course, h.position.x, -h.position.z); // never left hanging in the air
        if (above > 0.8) for (const b of parts) b.applyForce(new C.Vec3(0, -(above - 0.8) * 60 * b.mass, 0));
        // The whole body is pulled as one (every part by its own weight, by how far the hips are off and how fast the
        // body as a whole is going), so the tumble itself is untouched. Down the hill it holds tighter, and tighter still
        // as getting up comes near, so the hand-off back to running doesn't slide.
        let mass = 0, vx = 0, vz = 0; for (const b of parts) { mass += b.mass; vx += b.velocity.x * b.mass; vz += b.velocity.z * b.mass; }
        vx /= mass; vz /= mass;
        const soon = Math.max(0, Math.min(1, (0.6 - (s.timer ?? 1)) / 0.6)), kx = 30 + 50 * soon, kd = 60 + 90 * soon;
        const ax = (s.x - h.position.x) * kx - (vx - (s.vx || 0)) * 2 * Math.sqrt(kx), az = (-s.d - h.position.z) * kd - (vz + (s.v || 0)) * 2 * Math.sqrt(kd);
        // and along the slope, not flat out over it: pulled down a steep bit, the pull leans into the hill so it can't fling them off
        const px = h.position.x, pd = -h.position.z, fall = baseHeight(r.course, px, pd + 0.5) - baseHeight(r.course, px, pd - 0.5);
        const ay = Math.min(0, -az * fall);
        for (const b of parts) b.applyForce(new C.Vec3(ax * b.mass, ay * b.mass, az * b.mass));
      }
      if (live.size) world.step(1 / 90, Math.min(dt, 0.05), 6);
    },
    // Put the bones where the parts are (call after the runner's normal pose, before drawing)
    apply(rig, dt) {
      const r = live.get(rig), B = rig.B, pivot = rig.root.children[0];
      if (r) {
        const wq = {};
        const h = r.bodies.hips, hq = tq(h.quaternion);
        rig.root.position.copy(tv(h.position)).add(v1.copy(r.off.hips.pos).applyQuaternion(hq)); // the hips go where the pelvis is
        if (rig.shadow) rig.shadow.position.set(h.position.x, baseHeight(r.course, h.position.x, -h.position.z) + 0.1, h.position.z); // the soft shade stays under the body
        pivot.position.set(0, 0, 0); pivot.rotation.set(0, 0, 0);
        for (const n of ORDER) {
          const parent = UP[n] ? wq[UP[n]] : q2.identity();
          if (r.bodies[n]) wq[n] = tq(r.bodies[n].quaternion).multiply(r.off[n].rot);
          else wq[n] = parent.clone().multiply(B[n].quaternion.identity());
          B[n].quaternion.copy(q1.copy(parent).invert().multiply(wq[n]));
        }
        return;
      }
      const e = ending.get(rig);
      if (e) { // ease from the limp pose back into running over a third of a second
        e.t += dt / 0.32; const k = Math.min(1, e.t), sm = k * k * (3 - 2 * k);
        for (const n of ORDER) B[n].quaternion.copy(e.save[n].clone().slerp(B[n].quaternion, sm));
        rig.root.position.lerpVectors(e.root, rig.root.position, sm);
        if (k >= 1) ending.delete(rig);
      }
    },
    debug() { return [...live.values()].map((r) => ({ hips: [r.bodies.hips.position.x, r.bodies.hips.position.y, r.bodies.hips.position.z].map((v) => +v.toFixed(2)), ground: +baseHeight(r.course, r.bodies.hips.position.x, -r.bodies.hips.position.z).toFixed(2), sim: [r.s.x, r.s.y, r.s.d].map((v) => +v.toFixed(2)) })); },
    clear() { for (const rig of [...live.keys()]) drop(rig); ending.clear(); },
  };
}

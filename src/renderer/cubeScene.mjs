import { moveHeld, orient, simulate, REST_Y, SIZE } from './cubePhysics.mjs';
import { cubeShape, IDENTITY, multiply, relative, rotationVector, turn } from './cubeRotation.mjs';
export { FLOOR_Y } from './cubePhysics.mjs';

export const MAX_CUBES = 12;
const STEP = 1 / 120;
const REACH = 0.13;
const CONTACT = 0.088;
const now = () => performance.now() / 1000;
const colors = ['#ff9860', '#b59aff', '#ff769f', '#57baff', '#ffda73', '#8bdfba'];
// Mirrored pairs in player-relative meters. Stagger their heights and depths
// so all twelve centers remain clickable before they drop to the grid.
const slots = [
  [0.16, 0, -0.42], [0.31, -0.15, -0.28], [0.31, 0.22, -0.85],
  [0.31, -0.15, -0.70], [0.31, 0.22, -0.15], [0.46, -0.08, -0.56],
].flatMap(([x, y, z]) => [[-x, y, z], [x, y, z]]);
// Spare slots for when cubes have been moved.
for (const z of [-0.42, -0.72, -0.12]) {
  for (const x of [-0.45, -0.15, 0.15, 0.45]) slots.push([x, 0.11, z]);
}
const valid = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);

// The user can reach a grounded cube with the lower edge of their palm.
// Keep the same horizontal and depth tolerance as an airborne grab.
const palmAllowance = cube => Math.max(0, 0.08 - (cube.center[1] - REST_Y));

function reach(center, cube) {
  const [x, y, z] = center.map((v, i) => v - cube.center[i]);
  const extra = palmAllowance(cube);
  return Math.hypot(x, y > 0 ? Math.max(0, y - extra) : y, z);
}

// Test the whole swipe against the same vertical segment as reach(). A fast
// palm may be outside the contact radius at both ends of a detector frame.
function crossesCube(start, dx, dy, dz, cube) {
  const [x, y, z] = cube.center.map((v, i) => v - start[i]);
  const horizontal = dx * dx + dz * dz;
  const dot = x * dx + z * dz;
  const clampTime = t => Math.max(0, Math.min(1, t));
  const height = dy * clampTime(dot / horizontal);
  const nearestY = Math.max(y, Math.min(y + palmAllowance(cube), height));
  const t = clampTime((dot + nearestY * dy) / (horizontal + dy * dy));
  return Math.hypot(x - t * dx, nearestY - t * dy, z - t * dz) <= CONTACT;
}

const sample = (cube, time) => ({ time, center: [...cube.center], quat: cube.quat });

function hold(cube, who, time, offset, wrist) {
  cube.heldBy = who;
  cube.velocity.fill(0);
  cube.spin.fill(0);
  cube.near = false;
  return { cube, offset, wrist, start: cube.quat, lastTarget: [...cube.center], samples: [sample(cube, time)] };
}

function move(cubes, grip, target, time, quat) {
  const { cube, samples, lastTarget } = grip;
  if (samples.length && time - samples.at(-1).time > 0.15) samples.length = 0;
  // Reacquisition must not push a neighbour with the speed of a teleport.
  moveHeld(cubes, cube, target, samples.length ? time - samples.at(-1).time : Infinity, lastTarget);
  grip.lastTarget = [...target];
  if (quat) orient(cubes, cube, quat);
  samples.push(sample(cube, time));
  while (samples.length > 2 && (samples.length > 24 || time - samples[0].time > 0.10)) samples.shift();
}

function drop({ cube, samples }, time, throwing) {
  cube.heldBy = null;
  if (!throwing || !samples.length) return;
  const elapsed = time - samples[0].time;
  if (elapsed <= 0 || time - samples.at(-1).time > 0.10) return;
  const delta = cube.center.map((v, i) => v - samples[0].center[i]);
  const distance = Math.hypot(...delta);
  // Filter translation and rotation independently. A wrist can spin a cube
  // in place without moving its center enough to count as a throw.
  if (distance >= 0.01) cube.velocity = delta.map(n => n / Math.max(elapsed, distance / 2.5, 1 / 60));
  const rotation = rotationVector(relative(cube.quat, samples[0].quat));
  const angle = Math.hypot(...rotation);
  if (angle > 0.12) cube.spin = rotation.map(n => n / Math.max(elapsed, angle / 12, 1 / 60));
}

// Only the preview owns these objects. Changing the viewing angle never changes their positions.
export class CubeScene {
  cubes = [];
  #nextId = 1;
  #drag = null;
  #holds = new Map();
  #closed = new Set();
  #palms = new Map();
  #remainder = 0;
  moving = false;

  step(seconds) {
    if (!this.moving || !Number.isFinite(seconds) || seconds <= 0) return;
    this.#remainder += Math.min(seconds, 0.1);
    while (this.#remainder >= STEP && this.moving) {
      this.#remainder -= STEP;
      this.moving = simulate(this.cubes, STEP);
    }
    if (!this.moving) this.#remainder = 0;
    this.#highlight();
  }

  #highlight() {
    for (const c of this.cubes) c.near = false;
    for (const { center } of this.#palms.values()) {
      let best = Infinity, target = null;
      for (const c of this.cubes) {
        if (c.heldBy) continue;
        const d = reach(center, c);
        if (d <= REACH && d < best) { best = d; target = c; }
      }
      if (target) target.near = true;
    }
  }

  spawn() {
    if (this.cubes.length >= MAX_CUBES) return null;
    // Let the next cube fall into its own column, even if the previous
    // one has already landed.
    const slot = slots.find(([x, , z]) => this.cubes.every(c => {
      const { extent } = cubeShape(c);
      return Math.abs(x - c.center[0]) >= SIZE/2 + extent[0] + 0.005 ||
        Math.abs(z - c.center[2]) >= SIZE/2 + extent[2] + 0.005;
    }));
    return slot ? this.#createCube([...slot]) : null;
  }

  #createCube(center, velocity = [0, 0, 0], spin = [0, 0, 0]) {
    const cube = { id: this.#nextId++, center, size: SIZE, quat: IDENTITY, spin, velocity,
      color: colors[this.cubes.length % colors.length], heldBy: null, near: false };
    this.cubes.push(cube);
    this.moving = true;
    return cube;
  }

  // Starting poses only. Every test runs through the same solver as free play.
  loadScenario(name = 'free') {
    this.clear();
    if (name === 'collision') {
      // Meet in mid-air, before floor friction can stop the two cubes.
      for (const side of [-1, 1]) {
        this.#createCube([side * 0.40, 0.055, -0.52], [-side * 1.65, 1.2, 0]);
      }
    } else if (name === 'stack' || name === 'knockdown') {
      for (let i = 0; i < 3; i++) this.#createCube([0, REST_Y + i * SIZE, -0.52]);
      if (name === 'knockdown') this.#createCube([-0.44, REST_Y + SIZE, -0.52], [2.45, 0, 0]);
      else this.moving = false;
    } else if (name === 'throw') {
      this.#createCube([-0.25, 0.055, -0.68], [1.05, 1.55, 0.76], [0.2, 2.2, -0.1]);
    } else if (name === 'spin') {
      this.#createCube([0, 0.14, -0.52], [0, 1.3, 0], [3.9, 8.5, -3.8]);
    } else {
      this.spawn();
      return 'free';
    }
    return name;
  }

  clear() {
    this.releaseAll();
    this.cubes.length = 0;
    this.moving = false;
    this.#remainder = 0;
  }

  releaseHand(label) {
    const grip = this.#holds.get(label);
    if (!grip) return;
    grip.cube.heldBy = null;
    this.#holds.delete(label);
    this.moving = true;
  }

  releaseAll() {
    this.#drag = null;
    this.#holds.clear();
    this.#palms.clear();
    for (const cube of this.cubes) {
      if (cube.heldBy) this.moving = true;
      cube.heldBy = null;
      cube.near = false;
    }
    // Keep closed hands disarmed until they open again, even after tracking loss.
  }

  pause() {
    this.releaseAll();
    // A fist can close while the preview ignores incoming gestures. Require
    // an observed open hand before accepting another pickup after resume.
    this.#closed.add('Left');
    this.#closed.add('Right');
  }

  beginDrag(cube, time = now()) {
    if (this.#drag || !this.cubes.includes(cube) || cube.heldBy) return false;
    this.#drag = hold(cube, 'pointer', time);
    return true;
  }

  moveDrag(center, time = now()) {
    if (!this.#drag || !valid(center)) return false;
    move(this.cubes, this.#drag, center, time);
    this.moving = true;
    return true;
  }

  rotateDrag(vector, time = now()) {
    if (!this.#drag || !valid(vector)) return false;
    const { cube } = this.#drag;
    move(this.cubes, this.#drag, cube.center, time, multiply(turn(vector), cube.quat));
    this.moving = true;
    return true;
  }

  endDrag(throwing = false, time = now()) {
    if (!this.#drag) return;
    drop(this.#drag, time, throwing);
    this.#drag = null;
    this.moving = true;
  }

  update(hands, time = now()) {
    const candidates = [];
    for (const label of ['Left', 'Right']) {
      const hand = hands.find(h => h.label === label && valid(h.center));
      const grip = this.#holds.get(label);
      const previous = this.#palms.get(label);
      this.#palms.delete(label);
      if (hand?.heldPose) {
        // No new grabs, swipes or throw history while the camera has no pose.
        if (grip) grip.samples.length = 0;
        continue;
      }
      if (grip) {
        this.moving = true;
        if (hand?.closed) {
          // Rotate about the cube's center relative to the wrist at pickup.
          // A grounded cube may sit well below the palm and mustn't orbit it.
          const quat = hand.quat && grip.wrist && multiply(relative(hand.quat, grip.wrist), grip.start);
          // The visual catch-up after a missed pose isn't a physical impulse.
          // Keep a held cube attached, without driving neighbours or throwing.
          if (hand.reacquiring) grip.samples.length = 0;
          move(this.cubes, grip, hand.center.map((v, i) => v + grip.offset[i]), time, quat);
          if (hand.reacquiring) grip.samples.length = 0;
          continue;
        }
        drop(grip, time, !!hand && !hand.reacquiring);
        this.#holds.delete(label);
      }
      if (!hand) continue;
      if (hand.reacquiring) {
        // Don't grab a cube on the way to the observed palm or start a swipe.
        if (hand.closed || hand.closing) this.#closed.add(label);
        else if (grip) this.#closed.delete(label); // Confirmed release of the old grip.
        continue;
      }
      if (hand.closed) {
        if (this.#closed.has(label)) continue;
        this.#closed.add(label);
      } else if (!hand.closing) {
        // After tracking loss the first frame of a fist is still debouncing.
        // Only a genuinely open hand can re-arm the grip.
        this.#closed.delete(label);
      }
      if (hand.closed) candidates.push(hand);
      else {
        this.#palms.set(label, { center: [...hand.center], time });
        if (previous && !hand.closing) this.#nudge(previous, hand.center, time);
      }
    }

    // Resolve competing grips by proximity, independently of detector order.
    const pairs = [];
    for (const hand of candidates) {
      for (const cube of this.cubes) {
        if (cube.heldBy) continue;
        const offset = cube.center.map((v, i) => v - hand.center[i]);
        const distance = reach(hand.center, cube);
        if (distance <= REACH) pairs.push({ hand, cube, offset, distance });
      }
    }
    pairs.sort((a, b) => a.distance - b.distance);
    for (const { hand, cube, offset } of pairs) {
      if (cube.heldBy || this.#holds.has(hand.label)) continue;
      this.#holds.set(hand.label, hold(cube, hand.label, time, offset, hand.quat));
    }
    this.#highlight();
  }

  // A quick open-palm swipe can bat a cube. Slow approaches remain easy to grab.
  #nudge(previous, center, time) {
    const dt = time - previous.time;
    if (dt < 0.005 || dt > 0.12) return;
    const dx = center[0] - previous.center[0], dz = center[2] - previous.center[2];
    const speed = Math.hypot(dx, dz) / dt;
    if (speed < 0.6 || speed > 3.5) return;
    const dy = center[1] - previous.center[1];
    for (const cube of this.cubes) {
      if (cube.heldBy || reach(previous.center, cube) <= CONTACT ||
          !crossesCube(previous.center, dx, dy, dz, cube)) continue;
      cube.velocity[0] = dx * 0.6 / dt;
      cube.velocity[2] = dz * 0.6 / dt;
      this.moving = true;
    }
  }
}

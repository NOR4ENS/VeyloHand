import { clamp } from '../shared/handMath.mjs';

export const MAX_CUBES = 12;
const SIZE = 0.11;
const REACH = 0.13;
const colors = ['#ff9860', '#b59aff', '#ff769f', '#57baff', '#ffda73', '#8bdfba'];
// Mirrored pairs in player-relative meters. Stagger their heights and depths
// so all twelve centers remain clickable from every preset, even the sides.
const slots = [
  [0.16, 0, -0.42], [0.31, -0.15, -0.28], [0.31, 0.22, -0.85],
  [0.31, -0.15, -0.70], [0.31, 0.22, -0.15], [0.46, -0.08, -0.56],
].flatMap(([x, y, z]) => [[-x, y, z], [x, y, z]]);
// Spare slots for when cubes have been moved. One cube can block at most one of these.
for (const z of [-0.42, -0.72, -0.12]) {
  for (const x of [-0.45, -0.15, 0.15, 0.45]) slots.push([x, 0.11, z]);
}
const valid = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const bounded = ([x, y, z]) => [clamp(x, -0.55, 0.55), clamp(y, -0.17, 0.29), clamp(z, -0.90, -0.09)];

// Only the preview owns these objects. Changing the viewing angle never changes their positions.
export class CubeScene {
  cubes = [];
  #nextId = 1;
  #drag = null;
  #holds = new Map();
  #closed = new Set();

  spawn() {
    if (this.cubes.length >= MAX_CUBES) return null;
    const slot = slots.find(p => this.cubes.every(cube =>
      p.some((v, i) => Math.abs(v - cube.center[i]) >= SIZE + 0.01)));
    if (!slot) return null;
    const cube = { id: this.#nextId++, center: [...slot], size: SIZE,
      color: colors[this.cubes.length % colors.length], heldBy: null, near: false };
    this.cubes.push(cube);
    return cube;
  }

  clear() {
    this.releaseAll();
    this.cubes.length = 0;
  }

  releaseAll() {
    this.#drag = null;
    this.#holds.clear();
    for (const cube of this.cubes) {
      cube.heldBy = null;
      cube.near = false;
    }
    // Keep closed hands disarmed until they open again, even after tracking loss.
  }

  beginDrag(cube) {
    if (this.#drag || !this.cubes.includes(cube) || cube.heldBy) return false;
    this.#drag = cube;
    cube.heldBy = 'pointer';
    cube.near = false;
    return true;
  }

  moveDrag(center) {
    if (!this.#drag || !valid(center)) return false;
    this.#drag.center = bounded(center);
    return true;
  }

  endDrag() {
    if (this.#drag) this.#drag.heldBy = null;
    this.#drag = null;
  }

  update(hands) {
    const candidates = [];
    for (const cube of this.cubes) cube.near = false;
    for (const label of ['Left', 'Right']) {
      const hand = hands.find(h => h.label === label && valid(h.center));
      const hold = this.#holds.get(label);
      if (hold) {
        if (hand?.closed) {
          hold.cube.center = bounded(hand.center.map((v, i) => v + hold.offset[i]));
          continue;
        }
        hold.cube.heldBy = null;
        this.#holds.delete(label);
      }
      if (!hand) continue;
      if (hand.closed) {
        if (this.#closed.has(label)) continue;
        this.#closed.add(label);
      } else if (!hand.closing) {
        // After tracking loss the first frame of a fist is still debouncing.
        // Only a genuinely open hand can re-arm the grip.
        this.#closed.delete(label);
      }
      candidates.push(hand);
    }

    // Resolve competing grips by proximity, independently of detector order.
    const pairs = [];
    for (const hand of candidates) {
      for (const cube of this.cubes) {
        if (cube.heldBy) continue;
        const offset = cube.center.map((v, i) => v - hand.center[i]);
        const distance = Math.hypot(...offset);
        if (distance <= REACH) pairs.push({ hand, cube, offset, distance });
      }
    }
    pairs.sort((a, b) => a.distance - b.distance);
    for (const { hand, cube, offset } of pairs) {
      if (!hand.closed || cube.heldBy || this.#holds.has(hand.label)) continue;
      cube.heldBy = hand.label;
      this.#holds.set(hand.label, { cube, offset });
    }
    for (const hand of candidates) {
      if (hand.closed) continue;
      const target = pairs.find(pair => pair.hand === hand && !pair.cube.heldBy);
      if (target) target.cube.near = true;
    }
  }
}

import { clamp } from '../shared/handMath.mjs';
import { cross, cubeShape, dot, multiply, turn } from './cubeRotation.mjs';

// Units are meters and seconds. The walls bound the actual corners of a
// turned box, so its center may need to rise as it rolls onto an edge.
export const FLOOR_Y = -0.24;
export const SIZE = 0.11;
export const REST_Y = FLOOR_Y + SIZE / 2;
const lower = [-0.605, FLOOR_Y, -0.955], upper = [0.605, 0.345, -0.035];
const EPS = 1e-8;
const GRAVITY = 9.81;
const MAX_SPEED = 2.5;

function radius(shape, axis) {
  const [x, y, z] = shape.axes;
  return shape.size / 2 * (Math.abs(dot(x, axis)) + Math.abs(dot(y, axis)) + Math.abs(dot(z, axis)));
}

// Swept separating-axis test. A contact requires the two projected intervals
// to overlap at the same time on every face normal and every pair of edges.
// With no travel axis this is a static overlap test for rotations.
function contactDistance(body, other, axis, dir) {
  const a = cubeShape(body), b = cubeShape(other);
  const delta = other.center.map((v, i) => v - body.center[i]);
  for (let i = 0; i < 3; i++) {
    if (axis !== i && Math.abs(delta[i]) >= a.extent[i] + b.extent[i] - EPS) return Infinity;
  }
  let enter = 0, exit = Infinity;
  function overlap(normal) {
    const speed = axis === undefined ? 0 : dir * normal[axis];
    const offset = dot(delta, normal), r = radius(a, normal) + radius(b, normal);
    if (Math.abs(speed) < EPS) return Math.abs(offset) < r - EPS;
    const start = (offset - r) / speed, end = (offset + r) / speed;
    enter = Math.max(enter, Math.min(start, end));
    exit = Math.min(exit, Math.max(start, end));
    return exit > enter + EPS;
  }
  for (const normal of a.axes) if (!overlap(normal)) return Infinity;
  for (const normal of b.axes) if (!overlap(normal)) return Infinity;
  for (const u of a.axes) for (const v of b.axes) {
    const n = cross(u, v), len = Math.hypot(...n);
    if (len > EPS && !overlap(n.map(x => x / len))) return Infinity;
  }
  return enter;
}

export function orient(cubes, cube, quat) {
  const next = { ...cube, quat };
  const { extent } = cubeShape(next);
  const grounded = cube.center[1] <= FLOOR_Y + cubeShape(cube).extent[1] + EPS;
  next.center = cube.center.map((v, i) => i === 1 && grounded ? FLOOR_Y + extent[1]
    : clamp(v, lower[i] + extent[i], upper[i] - extent[i]));
  if (cubes.some(other => other !== cube && contactDistance(next, other) === 0)) return false;
  cube.quat = quat;
  cube.center = next.center;
  return true;
}

// Sweep one axis up to the nearest face. This also handles a pointer moving
// across the whole preview in a single event without crossing a stack.
function moveAxis(cubes, body, axis, distance, drive = null) {
  if (!distance) return;
  const p = body.center, dir = Math.sign(distance);
  const extent = cubeShape(body).extent[axis];
  const wall = dir > 0 ? upper[axis] - extent : lower[axis] + extent;
  let gap = dir * (wall - p[axis]);
  let hit = null;
  for (const other of cubes) {
    if (other === body) continue;
    const d = contactDistance(body, other, axis, dir);
    if (d >= gap) continue;
    gap = d;
    hit = other;
  }
  if (Math.abs(distance) < gap) {
    p[axis] += distance;
    return;
  }
  p[axis] = hit ? p[axis] + dir * gap : wall;

  const dynamic = hit && !hit.heldBy;
  // A moving hand can push a free box, but pressing down on the table
  // or another stack cannot force either body through the floor.
  if (drive) {
    if (dynamic && (axis !== 1 || dir > 0)) {
      const speed = Math.min(MAX_SPEED, dir * drive[axis]);
      if (speed > 0) hit.velocity[axis] = dir * Math.max(dir * hit.velocity[axis], speed);
    }
    return;
  }

  const v = body.velocity;
  body.spin.fill(0);
  const speed = dir * (v[axis] - (dynamic ? hit.velocity[axis] : 0));
  if (speed <= 0) return;
  // A gentle impact settles instead of creating an endless train of bounces.
  const bounce = speed > 0.44 ? 0.32 : 0;
  if (axis === 1 && dir < 0 && (!dynamic || hit.velocity[1] === 0)) {
    v[1] = speed * bounce;
    const horizontal = Math.hypot(v[0], v[2]);
    if (horizontal > 0) {
      const friction = Math.max(0, 1 - speed * 0.38 / horizontal);
      v[0] *= friction;
      v[2] *= friction;
    }
  } else {
    const impulse = dir * speed * (1 + bounce) / (dynamic ? 2 : 1);
    v[axis] -= impulse;
    if (dynamic) hit.velocity[axis] += impulse;
  }
}

export function moveHeld(cubes, cube, target, elapsed, lastTarget = cube.center) {
  const delta = target.map((x, i) => x - cube.center[i]);
  // Contact can leave the box behind its target. Only fresh movement of
  // the hand or pointer into the obstacle should transfer momentum.
  const drive = target.map((x, i) => (x - lastTarget[i]) / Math.max(1 / 120, elapsed));
  // Lift before crossing another box, lower after clearing it.
  for (const i of delta[1] > 0 ? [1, 0, 2] : [0, 2, 1]) {
    moveAxis(cubes, cube, i, delta[i], drive);
  }
}

// Let a tilted cube settle onto its nearest face on the table. Rotate about
// a horizontal axis only, so a deliberate turn around Y survives the landing.
function settleOnFloor(cubes, cube, dt) {
  const { axes, extent } = cubeShape(cube);
  if (cube.center[1] > FLOOR_Y + extent[1] + EPS || cube.velocity[1] !== 0) return false;
  const up = axes.reduce((a, b) => Math.abs(a[1]) >= Math.abs(b[1]) ? a : b);
  const tilt = Math.hypot(up[0], up[2]);
  if (tilt < EPS) return false;
  const k = Math.sign(up[1]) * Math.min(Math.asin(tilt), 5 * dt) / tilt;
  return orient(cubes, cube, multiply(turn([-k * up[2], 0, k * up[0]]), cube.quat));
}

export function simulate(cubes, dt) {
  // Resolve lower supports first, independently of spawn order. Do not
  // reorder the actual scene: the renderer and hit tester keep stable IDs.
  const free = cubes.filter(c => !c.heldBy).sort((a, b) => a.center[1] - b.center[1]);
  // An upward throw can have exactly zero velocity for one tick at the
  // apex or on hitting the ceiling. Gravity must still run on the next tick.
  const rising = free.some(c => c.velocity[1] > 0);
  for (const c of free) {
    if (c.spin.some(v => v !== 0)) {
      const q = multiply(turn(c.spin.map(v => v * dt)), c.quat);
      if (!orient(cubes, c, q)) c.spin.fill(0);
    }
    moveAxis(cubes, c, 0, c.velocity[0] * dt);
    moveAxis(cubes, c, 2, c.velocity[2] * dt);
  }
  let settling = false;
  for (const c of free) {
    c.velocity[1] -= GRAVITY * dt;
    moveAxis(cubes, c, 1, c.velocity[1] * dt);
    if (settleOnFloor(cubes, c, dt)) settling = true;
  }
  return rising || settling || free.some(c => c.velocity.some(v => Math.abs(v) > EPS));
}

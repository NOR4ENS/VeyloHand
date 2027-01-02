// Units are meters and seconds. Each preview box stays axis-aligned, so the
// visible faces, pointer hits and physical contacts use exactly the same shape.
export const FLOOR_Y = -0.24;
export const SIZE = 0.11;
export const REST_Y = FLOOR_Y + SIZE / 2;
const lower = [-0.55, REST_Y, -0.90], upper = [0.55, 0.29, -0.09];
const EPS = 1e-8;
const GRAVITY = 9.81;
const MAX_SPEED = 2.5;

// Sweep one axis up to the nearest face. This also handles a pointer moving
// across the whole preview in a single event without crossing a stack.
function moveAxis(cubes, body, axis, distance, drive = null) {
  if (!distance) return;
  const p = body.center, dir = Math.sign(distance);
  const a = (axis + 1) % 3, b = (axis + 2) % 3;
  let gap = dir > 0 ? upper[axis] - p[axis] : p[axis] - lower[axis];
  let hit = null;
  for (const other of cubes) {
    if (other === body) continue;
    const q = other.center;
    if (Math.abs(q[a] - p[a]) >= SIZE - EPS || Math.abs(q[b] - p[b]) >= SIZE - EPS) continue;
    const d = dir * (q[axis] - p[axis]) - SIZE;
    if (d < -EPS || d >= gap) continue;
    gap = Math.max(0, d);
    hit = other;
  }
  if (Math.abs(distance) < gap) {
    p[axis] += distance;
    return;
  }
  p[axis] = hit ? hit.center[axis] - dir * SIZE : dir > 0 ? upper[axis] : lower[axis];

  const dynamic = hit && !hit.heldBy;
  // A moving hand can push a free box, but pressing down on the table
  // or another stack cannot force either body through the floor.
  if (drive) {
    if (dynamic && (axis !== 1 || dir > 0)) {
      const speed = Math.min(MAX_SPEED, Math.abs(drive[axis]));
      hit.velocity[axis] = dir * Math.max(dir * hit.velocity[axis], speed);
    }
    return;
  }

  const v = body.velocity;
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

export function moveHeld(cubes, cube, target, elapsed) {
  const delta = target.map((x, i) => x - cube.center[i]);
  const drive = delta.map(n => n / Math.max(1 / 120, elapsed));
  // Lift before crossing another box, lower after clearing it.
  for (const i of delta[1] > 0 ? [1, 0, 2] : [0, 2, 1]) {
    moveAxis(cubes, cube, i, delta[i], drive);
  }
}

export function simulate(cubes, dt) {
  // Resolve lower supports first, independently of spawn order. Do not
  // reorder the actual scene: the renderer and hit tester keep stable IDs.
  const free = cubes.filter(c => !c.heldBy).sort((a, b) => a.center[1] - b.center[1]);
  // An upward throw can have exactly zero velocity for one tick at the
  // apex or on hitting the ceiling. Gravity must still run on the next tick.
  const rising = free.some(c => c.velocity[1] > 0);
  for (const c of free) {
    moveAxis(cubes, c, 0, c.velocity[0] * dt);
    moveAxis(cubes, c, 2, c.velocity[2] * dt);
  }
  for (const c of free) {
    c.velocity[1] -= GRAVITY * dt;
    moveAxis(cubes, c, 1, c.velocity[1] * dt);
  }
  return rising || free.some(c => c.velocity.some(v => Math.abs(v) > EPS));
}

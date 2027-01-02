// Unit quaternions use the same [x, y, z, w] convention as the controllers.
// World-space turns premultiply the previous orientation.
export const IDENTITY = Object.freeze([0, 0, 0, 1]);
export const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
export const cross = (a, b) => [
  a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0],
];

export function multiply(a, b) {
  const q = cross(a, b).map((v, i) => v + a[3]*b[i] + b[3]*a[i]);
  q.push(a[3]*b[3] - dot(a, b));
  const length = Math.hypot(...q);
  return length > 1e-9 ? q.map(v => v / length) : IDENTITY;
}

export function relative(current, start) {
  return multiply(current, [-start[0], -start[1], -start[2], start[3]]);
}

// A rotation vector points along its axis and has length in radians.
export function turn(vector) {
  const half = Math.hypot(...vector) / 2;
  if (half < 1e-10) return IDENTITY;
  const k = Math.sin(half) / (2 * half);
  return [vector[0]*k, vector[1]*k, vector[2]*k, Math.cos(half)];
}

export function rotationVector(q) {
  const length = Math.hypot(q[0], q[1], q[2]);
  if (length < 1e-10) return [0, 0, 0];
  // q and -q represent the same rotation. Always take the shorter arc.
  const k = 2 * Math.atan2(length, Math.abs(q[3])) / length * (q[3] < 0 ? -1 : 1);
  return [q[0]*k, q[1]*k, q[2]*k];
}

// Render, ray tests and the contact solver share the same three face normals
// and world-aligned half extents. Orientations are replaced, never mutated.
const shapes = new WeakMap();
export function cubeShape(cube) {
  const { quat = IDENTITY, size } = cube;
  const saved = shapes.get(cube);
  if (saved && saved.quat === quat && saved.size === size) return saved;
  const [x, y, z, w] = quat;
  const axes = [
    [1 - 2*(y*y + z*z), 2*(x*y + z*w), 2*(x*z - y*w)],
    [2*(x*y - z*w), 1 - 2*(x*x + z*z), 2*(y*z + x*w)],
    [2*(x*z + y*w), 2*(y*z - x*w), 1 - 2*(x*x + y*y)],
  ];
  const extent = [0, 1, 2].map(i =>
    (Math.abs(axes[0][i]) + Math.abs(axes[1][i]) + Math.abs(axes[2][i])) * size / 2);
  const shape = { quat, size, axes, extent };
  shapes.set(cube, shape);
  return shape;
}

// The floor silhouette is the sum of three projected line segments. Walk
// their six directed edges in polar order, starting on the lowest Z edge.
export function footprint(axes) {
  const edges = [];
  let x = 0, z = 0;
  for (const [dx, , dz] of axes) {
    if (Math.hypot(dx, dz) < 1e-9) continue;
    const sign = dz < 0 || (dz === 0 && dx < 0) ? -1 : 1;
    x -= sign * dx;
    z -= sign * dz;
    edges.push([sign * dx, sign * dz]);
  }
  edges.sort(([ax, az], [bx, bz]) => az * bx - ax * bz);
  const half = edges.map(([dx, dz]) => {
    x += 2 * dx;
    z += 2 * dz;
    return [x, z];
  });
  return half.concat(half.map(([x, z]) => [-x, -z]));
}

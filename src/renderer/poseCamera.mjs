import { cubeShape, dot } from './cubeRotation.mjs';

// Coordinates are in meters relative to the calibrated palm height.
// The player faces -Z. The camera orbits the workspace, never the tracker.
const focus = [0, 0.025, -0.49];
const distance = 2.8;
const side = Math.PI / 2;
export const views = {
  // Front camera reflected horizontally. A desk user sees their own left
  // hand on the left and a reach toward the lens comes toward the viewer.
  mirror: { yaw: Math.PI, pitch: 0.33, mirror: true },
  back:  { yaw: 0, pitch: 0.33 },
  front: { yaw: Math.PI, pitch: 0.33 },
  left:  { yaw: -side, pitch: 0.33 },
  right: { yaw: side, pitch: 0.33 },
  top:   { yaw: 0, pitch: side },
};

export function createCamera(view = 'back') {
  const { yaw, pitch, mirror = false } = typeof view === 'string' ? views[view] || views.back : view;
  const s = Math.sin(yaw), c = Math.cos(yaw), h = Math.sin(pitch), v = Math.cos(pitch);
  const right = mirror ? [-c, 0, s] : [c, 0, -s];
  const up = [-s*h, v, -c*h], toward = [s*v, h, c*v];
  const eye = focus.map((n, i) => n + toward[i] * distance);
  const depth = point => dot(toward, point) - dot(toward, focus);
  // Fit the entire playable volume, even during a diagonal orbit.
  let scale = 850;
  for (const x of [-0.61, 0.61]) for (const y of [-0.24, 0.35]) for (const z of [-0.96, -0.03]) {
    const delta = [x, y - focus[1], z - focus[2]];
    const k = 1 - dot(toward, delta) / distance;
    scale = Math.min(scale, 607 * k / Math.abs(dot(right, delta)), 335 * k / Math.abs(dot(up, delta)));
  }
  function project(point) {
    const delta = point.map((n, i) => n - focus[i]);
    const k = scale / Math.max(0.2, 1 - dot(toward, delta) / distance);
    return [640 + k * dot(right, delta), 360 - k * dot(up, delta)];
  }
  function unproject([x, y], d) {
    const k = (1 - d / distance) / scale;
    return focus.map((n, i) => n + toward[i]*d + ((x - 640)*right[i] + (360 - y)*up[i])*k);
  }

  // Intersect a camera ray with each box and pick the closest visible face.
  function pick(pixel, cubes) {
    const ray = unproject(pixel, 0).map((n, i) => n - eye[i]);
    let chosen = null, nearest = Infinity;
    for (const cube of cubes) {
      let enter = 0, exit = Infinity;
      const offset = cube.center.map((v, i) => v - eye[i]);
      for (const normal of cubeShape(cube).axes) {
        const delta = dot(offset, normal), radius = cube.size / 2;
        const direction = dot(ray, normal);
        if (Math.abs(direction) < 1e-9) {
          if (Math.abs(delta) > radius) { exit = -1; break; }
          continue;
        }
        const a = (delta - radius) / direction, b = (delta + radius) / direction;
        enter = Math.max(enter, Math.min(a, b));
        exit = Math.min(exit, Math.max(a, b));
      }
      if (enter <= exit && enter < nearest) { chosen = cube; nearest = enter; }
    }
    return chosen;
  }
  return { yaw, pitch, mirror, eye, right, up, toward, depth, project, unproject, pick };
}

// object-fit: contain can letterbox either dimension. Keep its margins out of hit testing.
export function canvasPixel(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const k = Math.min(rect.width / canvas.width, rect.height / canvas.height);
  return [(event.clientX - rect.left - rect.width / 2) / k + canvas.width / 2,
    (event.clientY - rect.top - rect.height / 2) / k + canvas.height / 2];
}

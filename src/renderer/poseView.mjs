import {
  HAND_B_LOCAL_LEFT_T, HAND_B_LOCAL_RIGHT_T, HAND_PALM_OFFSET_LEFT, HAND_PALM_OFFSET_RIGHT,
  quatApply,
} from '../shared/handMath.mjs';
import { createCamera } from './poseCamera.mjs';
import { drawHandModel } from './handModel.mjs';
import { FLOOR_Y } from './cubeScene.mjs';
import { cubeShape, dot as dot3, footprint } from './cubeRotation.mjs';

const fingers = [
  // Knuckle offsets, spread and phalanx lengths in meters.
  [-0.032, 0.025, -0.13, 0.042, 0.025, 0.017],
  [-0.010, 0.030, -0.03, 0.046, 0.029, 0.018],
  [ 0.012, 0.026,  0.08, 0.042, 0.027, 0.017],
  [ 0.032, 0.017,  0.23, 0.034, 0.021, 0.015],
];
const plus = (a, b) => a.map((x, i) => x + b[i]);

// Reconstruct the palm from the actual outgoing controller pose. Only the
// finger geometry is illustrative. VMT receives one curl value per finger.
export function previewBones(hand, mode) {
  const rotate = v => quatApply(hand.lastQuat, v);
  if (mode === 'wand') {
    return { center: hand.lastPos, ray: plus(hand.lastPos, rotate([0, 0, -0.24])) };
  }
  const left = hand.label === 'Left';
  const sign = left ? -1 : 1;
  const center = plus(hand.lastPos, rotate(left ? HAND_PALM_OFFSET_LEFT : HAND_PALM_OFFSET_RIGHT));
  const [across, up, back] = (left ? HAND_B_LOCAL_LEFT_T : HAND_B_LOCAL_RIGHT_T).map(rotate);
  const point = (x, y, z = 0) => center.map((c, i) => c + sign * x * across[i] + y * up[i] + z * back[i]);
  const thumb = hand.lastCurls[0];
  const chains = [[point(-0.028, -0.035), point(-0.051 + thumb * 0.020, -0.014, -0.016),
    point(-0.068 + thumb * 0.061, 0.005, -0.020 - thumb * 0.017),
    point(-0.080 + thumb * 0.097, 0.025 - thumb * 0.014, -0.020 - thumb * 0.019)]];
  fingers.forEach(([x, y, spread, ...lengths], index) => {
    const curl = hand.lastCurls[index + 1];
    const chain = [point(x, y)];
    let z = 0;
    lengths.forEach((length, j) => {
      const angle = [1.30, 2.95, 4.05][j] * curl;
      const reach = length * Math.cos(angle);
      x += reach * Math.sin(spread);
      y += reach * Math.cos(spread);
      z -= length * Math.sin(angle);
      chain.push(point(x, y, z));
    });
    chains.push(chain);
  });
  return { center, chains, across: across.map(v => v * sign), up, back,
    palm: [point(-0.023, -0.059), ...chains.map(c => c[0]), point(0.022, -0.059)] };
}

export function projectPoint([x, y, z], baseY, view = 'back') {
  return createCamera(view).project([x, y - baseY, z]);
}

export function drawPoseView(ctx, hands, mode, attached, colors, t, view = 'back', cubes = [], style = 'realistic') {
  const base = attached ? -0.18 : 1.15;
  const local = ([x, y, z]) => [x, y - base, z];
  const camera = createCamera(view);
  const { project, depth } = camera;
  const palmPoint = v => project(local(v));
  const floor = (x, z) => project([x, FLOOR_Y, z]);
  function path(points, color, width, fill) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }
  function dot([x, y], radius, fill, stroke, width = 2) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  const sky = ctx.createRadialGradient(640, 300, 10, 640, 300, 720);
  sky.addColorStop(0, '#162f45');
  sky.addColorStop(1, '#07111e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1280, 720);

  const line = i => i === 0 ? '#41647b' : i % 2 ? '#203749' : '#2b485e';
  for (let i = -8; i <= 8; i++) {
    path([floor(i / 10, -1.1), floor(i / 10, 0.1)], line(i), 1.5);
  }
  for (let i = -6; i <= 6; i++) {
    const z = i / 10 - 0.5;
    path([floor(-0.8, z), floor(0.8, z)], line(i), 1.5);
  }

  if (cubes.length) {
    // Mark the physical play area on the floor in every projection.
    const x = 0.605, near = -0.035, far = -0.955;
    const rim = [floor(-x, near), floor(-x, far), floor(x, far), floor(x, near)];
    path(rim, '#6996b65c', 1.7, '#68b7ff09');
  }

  // Use the same camera and depth ordering for the floor, cubes, and both hands.
  const items = cubes.map(cube => ({ cube, position: cube.center }));
  for (const hand of hands) {
    const bones = previewBones(hand, mode);
    items.push({ ...bones, position: local(bones.center),
      color: hand.label === 'Left' ? colors.leftHand : colors.rightHand });
  }
  items.sort((a, b) => depth(a.position) - depth(b.position));
  const ink = '#081524';
  for (const { cube, position, color } of items) {
    const [x, , z] = position;
    if (cube) {
      const { axes, extent } = cubeShape(cube);
      const lift = Math.max(0, position[1] - extent[1] - FLOOR_Y);
      const outline = footprint(axes);
      // A small, dark contact shadow spreads and fades as the cube rises.
      for (let j = 3; j >= 0; j--) {
        const s = cube.size / 2 + j * (0.002 + 0.022 * lift);
        path(outline.map(([dx, dz]) => floor(x + dx*s, z + dz*s)),
          null, 0, 'rgba(1, 6, 14, ' + (0.24 / (1 + 5 * lift)) + ')');
      }
    } else {
      const ground = floor(x, z);
      ctx.setLineDash([4, 7]);
      path([project(position), ground], color + '88', 2);
      ctx.setLineDash([]);
      dot(ground, 8, ink, color);
    }
  }

  function drawCube(cube) {
    const { center, size, color, near, heldBy } = cube;
    const { axes } = cubeShape(cube);
    const eye = camera.eye.map((v, i) => v - center[i]);
    const radius = size / 2;
    const edge = heldBy ? '#ffffff' : near ? '#fff4be' : color;
    // Cull in cube space and light in world space as the wrist turns.
    for (const [axis, normal] of axes.entries()) {
      const delta = dot3(eye, normal);
      if (Math.abs(delta) <= radius) continue;
      const side = Math.sign(delta), u = axes[(axis + 1) % 3], v = axes[(axis + 2) % 3];
      const corners = [[-1,-1], [1,-1], [1,1], [-1,1]].map(([a,b]) => {
        return project(center.map((n, i) => n + radius * (side*normal[i] + a*u[i] + b*v[i])));
      });
      path(corners, null, 0, color + (heldBy ? 'a0' : 'dd'));
      const light = side * dot3(normal, [-0.36, 0.84, 0.38]) - 0.46;
      const shade = light > 0 ? 'rgba(255,255,255,' + light * 0.54 + ')'
        : 'rgba(7,19,47,' + -light * 0.42 + ')';
      path(corners, edge, heldBy || near ? 4 : 2, shade);
      // Inset edge helps distinguish the front face from the top in a shallow view.
      const middle = [0, 1].map(i => corners.reduce((sum, p) => sum + p[i], 0) / 4);
      path(corners.map(p => p.map((n, i) => n * 0.81 + middle[i] * 0.19)),
        '#ffffff40', 1.5, '#ffffff08');
    }
  }
  for (const item of items) {
    const { cube, position, color, palm, chains, ray } = item;
    if (cube) { drawCube(cube); continue; }
    const point = project(position);
    if (ray) {
      path([point, palmPoint(ray)], color, 5);
      dot(palmPoint(ray), 9, ink, color, 3);
      dot(point, 18, ink, color, 6);
    } else {
      if (style === 'realistic' && drawHandModel(ctx, item, color, camera, base)) continue;
      path(palm.map(palmPoint), color, 4, color + '30');
      for (const chain of chains) {
        const points = chain.map(palmPoint);
        path(points, ink, 13);
        path(points, color, 7);
        points.forEach((p, i) => dot(p, i === 3 ? 7 : 5, i === 3 ? '#ffffff' : ink, color, 3));
      }
      dot(point, 6, color, ink);
    }
  }
  if (!items.length) {
    ctx.fillStyle = '#b4d3e6';
    ctx.font = '500 26px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(t('poseEmpty'), 640, 280);
  }
  ctx.restore();
}

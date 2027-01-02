import {
  HAND_B_LOCAL_LEFT_T, HAND_B_LOCAL_RIGHT_T, HAND_PALM_OFFSET_LEFT, HAND_PALM_OFFSET_RIGHT,
  clamp, quatApply,
} from '../shared/handMath.mjs';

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
  return { center, chains, palm: [point(-0.023, -0.059), ...chains.map(c => c[0]), point(0.022, -0.059)] };
}

// Looking slightly down from the player's side. Negative Z is forward.
// A fixed scale keeps a reach visible even when both hands move together.
export function projectPoint([x, y, z], baseY) {
  const scale = 940 / (1 + (-z - 0.42) * 0.42);
  return [640 + x * scale, 365 - ((y - baseY) * 0.93 - (z + 0.42) * 0.37) * scale];
}

export function drawPoseView(ctx, hands, mode, attached, colors, t) {
  const base = attached ? -0.18 : 1.15;
  const project = v => projectPoint(v, base);
  const floor = (x, z) => project([x, base - 0.18, z]);
  function path(points, color, width, fill) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function dot([x, y], r, fill, stroke, width = 2) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  const sky = ctx.createRadialGradient(640, 300, 10, 640, 300, 720);
  sky.addColorStop(0, '#152f44');
  sky.addColorStop(1, '#07111e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1280, 720);
  ctx.font = '500 19px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a1bbd2';
  for (let i = -8; i <= 8; i++) {
    path([floor(i / 10, -1.1), floor(i / 10, -0.04)], i ? '#264256' : '#407188', 1.5);
  }
  for (let i = 1; i <= 11; i++) {
    const z = -i / 10;
    const y = floor(0, z)[1];
    path([[100, y], [1180, y]], i % 2 ? '#213b50' : '#32526b', 1.5);
    if (!(i % 2)) ctx.fillText(t('depthCm', { n: i * 10 }), 54, y + 6);
  }
  ctx.fillStyle = '#b4d3e6';
  ctx.font = '600 21px "Segoe UI", sans-serif';
  path([[629, 43], [640, 32], [651, 43]], '#87daca', 3);
  ctx.fillText(t('forward'), 640, 72);
  ctx.font = '500 18px "Segoe UI", sans-serif';
  ctx.fillText(t('poseCaption'), 640, 695);
  if (!hands.length) {
    ctx.font = '500 26px "Segoe UI", sans-serif';
    ctx.fillText(t('poseEmpty'), 640, 280);
  }
  const items = hands.map(hand => ({ hand, ...previewBones(hand, mode) })).sort((a, b) => a.center[2] - b.center[2]);
  let previousLabel;
  for (const { hand, center, palm, chains, ray } of items) {
    const color = hand.label === 'Left' ? colors.leftHand : colors.rightHand;
    const [x, y] = project(center);
    const ground = floor(center[0], center[2]);
    const ink = '#091827';
    ctx.setLineDash([4, 7]);
    path([[x, y], ground], color + '99', 2);
    ctx.setLineDash([]);
    dot(ground, 9, ink, color);
    if (ray) {
      path([[x, y], project(ray)], color, 5);
      dot(project(ray), 9, ink, color, 3);
      dot([x, y], 18, ink, color, 6);
    } else {
      path(palm.map(project), color, 4, color + '30');
      for (const chain of chains) {
        const points = chain.map(project);
        path(points, ink, 13);
        path(points, color, 7);
        points.forEach((p, i) => dot(p, i === 3 ? 7 : 5, i === 3 ? '#ffffff' : ink, color, 3));
      }
      dot([x, y], 6, color, ink);
    }
    // Keep the marker in view even if the palm is outside the preview.
    const tx = clamp(x, 78, 1202);
    let ty = clamp(Math.max(y + 95, ground[1] + 36), 65, 644);
    if (previousLabel && Math.abs(previousLabel.x - tx) < 140 && Math.abs(previousLabel.y - ty) < 45) {
      ty = previousLabel.y + (previousLabel.y > 596 ? -48 : 48);
    }
    previousLabel = { x: tx, y: ty };
    const label = t(hand.label.toLowerCase()) + '  ·  ' + t('depthCm', { n: Math.round(-100 * center[2]) });
    ctx.beginPath();
    ctx.roundRect(tx - 68, ty - 20, 136, 40, 20);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.strokeStyle = color + '88';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = '600 21px "Segoe UI", sans-serif';
    ctx.fillText(label, tx, ty + 7);
  }
  ctx.restore();
}

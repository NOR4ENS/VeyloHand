import assert from 'node:assert/strict';
import { compute6DofPose, computeRawDepth, LENS_PRESETS } from '../src/shared/handMath.mjs';
import { createTrackers, trackHands } from '../src/shared/trackingFrame.mjs';

// The four points used for the controller's palm center average to zero.
// Project each joint at its own depth. Using one common scale for the whole
// hand hides the effect of perspective, especially above/below the lens.
const palm = [[0, 0.063, 0]];
for (let i = 1; i <= 4; i++) palm.push([-0.016 * i, 0.05 - 0.02 * i, 0]);
for (const x of [-0.032, 0, 0.014, 0.032]) {
  for (const y of [-0.021, -0.057, -0.082, -0.10]) palm.push([x, y, 0]);
}
const xyz = ([x, y, z]) => ({ x, y, z });
function sample({ pitch, yaw = 0, x, y, distance, focal, aspect, fit = pitch }) {
  const rotated = degrees => {
    const a = degrees * Math.PI / 180, b = yaw * Math.PI / 180;
    return palm.map(([u, v]) => [
      u * Math.cos(b) + v * Math.sin(a) * Math.sin(b),
      v * Math.cos(a),
      v * Math.sin(a) * Math.cos(b) - u * Math.sin(b),
    ]);
  };
  const img = rotated(pitch).map(([u, v, z]) => [
    0.5 + focal * (x + u) / (distance + z),
    0.5 + focal * (y + v) / ((distance + z) * aspect),
    z * focal / distance,
  ]);
  // Local model coordinates can have a different origin in every frame.
  const world = rotated(fit).map(([u, v, z]) => [u + 0.011, v - 0.032, z + 0.014]);
  return { img, world };
}

let maxError = 0;
for (const { focalX: focal } of Object.values(LENS_PRESETS)) {
  for (const aspect of [9 / 16, 3 / 4]) for (const distance of [0.42, 0.60, 0.90]) {
    for (const yaw of [0, 28, -47, 85]) for (const pitch of [-85, -60, -35, 0, 35, 60, 85]) {
      for (const [x, y] of [[0, 0], [0.24, -0.12], [-0.29, 0.12]]) {
        const frame = { x: x * distance, y: y * distance, pitch, yaw, distance, focal, aspect };
        const { img, world } = sample(frame);
        const pose = compute6DofPose(img, world, 'Right', aspect, false, 'hands', 0, focal);
        assert.equal(computeRawDepth(img, world, aspect, focal), pose.distM);
        const error = Math.abs(pose.distM - distance);
        maxError = Math.max(maxError, error);
        assert.ok(error < 0.003, JSON.stringify({ frame, measured: pose.distM }));
      }
    }
  }
}
console.log('TEST_PERSPECTIVE_DEPTH_OK', { maxError });

// A stale upright world estimate during a pitch should not create a large
// reach. The knuckle row still measures image scale in this case.
for (const pitch of [-80, -60, -45, -30, 30, 45, 60, 80]) {
  for (const fit of [0, pitch * 0.4]) {
    const { img, world } = sample({ x: 0.06, y: 0.04, pitch, fit, distance: 0.6, focal: 0.85, aspect: 9/16 });
    const depth = computeRawDepth(img, world, 9/16, 0.85);
    assert.ok(Math.abs(depth - 0.6) < 0.035, JSON.stringify({ pitch, fit, depth }));
  }
}
console.log('TEST_PITCH_STALE_FIT_OK');

// Independent noise on the image and the 3D model should not turn a
// rotation into a reach. Keep this deterministic across CPU/GPU runners.
let seed = 1935;
const noise = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return 0.001 * (2 * seed / 4294967296 - 1);
};
for (const [lensMode, { focalX: focal }] of Object.entries(LENS_PRESETS)) {
  const errors = [];
  for (const x of [-0.20, 0, 0.20]) for (const y of [-0.12, 0.12]) {
    for (const yaw of [0, 35]) {
      const trackers = createTrackers();
      const cfg = { lensMode, controlMode: 'hands', cameraOnHmd: false, cameraTiltDeg: 0,
        centerCamX: 0, centerCamY: 0, refDistM: 0.6 };
      const aspect = 9 / 16;
      for (let i = 0; i < 120; i++) {
        const pitch = 80 * Math.sin(i * Math.PI / 60);
        const { img, world } = sample({ pitch, yaw, x, y, distance: 0.6, focal, aspect });
        for (const p of img) for (let j = 0; j < 3; j++) p[j] += noise() * focal / 0.6 / (j === 1 ? aspect : 1);
        for (const p of world) for (let j = 0; j < 3; j++) p[j] += noise();
        const [{ hand, smoothPos }] = trackHands({
          landmarks: [img.map(xyz)], worldLandmarks: [world.map(xyz)],
          handedness: [[{ categoryName: 'Right', score: 0.97 }]],
        }, trackers, cfg, i / 30, aspect, true);
        cfg.spanRight ??= hand.samples[0].palmSpan;
        errors.push(Math.abs(smoothPos[2] + 0.42));
      }
    }
  }
  errors.sort((a, b) => a - b);
  const p95 = errors[Math.ceil(errors.length * 0.95) - 1];
  assert.ok(p95 < 0.030 && errors.at(-1) < 0.060, JSON.stringify({ lensMode, p95, worst: errors.at(-1) }));
  console.log('TEST_NOISY_TILT_OK', { lensMode, p95 });
}

for (const cameraOnHmd of [false, true]) for (const invertDepth of [false, true]) {
  const cfg = { lensMode: 'normal', controlMode: 'hands', gesturesEnabled: false,
    cameraOnHmd, invertDepth, refDistM: 0.6, centerCamX: 0, centerCamY: 0, cameraTiltDeg: 0 };
  const trackers = createTrackers();
  let tick = 0;
  function step(pitch, distance) {
    const { img, world } = sample({ x: -0.15, y: 0.075, pitch, distance, focal: 0.85, aspect: 9/16 });
    const [{ hand, smoothPos }] = trackHands({
      landmarks: [img.map(xyz)], worldLandmarks: [world.map(xyz)],
      handedness: [[{ categoryName: 'Right', score: 0.99 }]],
    }, trackers, cfg, ++tick / 30, 9/16, true);
    cfg.spanRight ??= hand.samples[0].palmSpan;
    return smoothPos[2];
  }
  const initial = step(0, 0.6);
  for (let i = 0; i < 120; i++) {
    const current = step(85 * Math.sin(i * Math.PI / 60), 0.6);
    assert.ok(Math.abs(current - initial) < 0.006, 'Tilt moved a stationary palm in VR');
  }
  // Change pitch while making an actual 15 cm reach, then hold.
  let end;
  for (let i = 1; i <= 90; i++) end = step(-65 * Math.min(1, i / 30), 0.6 - Math.min(0.15, i * 0.005));
  const sign = cameraOnHmd !== invertDepth ? 1 : -1;
  assert.ok(Math.abs(end - initial - sign * 0.15 * LENS_PRESETS.normal.zGain) < 0.01);
}
console.log('TEST_PITCH_AND_REACH_OK');

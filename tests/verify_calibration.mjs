import assert from 'node:assert/strict';
import { CenterCapture } from '../src/shared/calibration.mjs';
import { calibratedCenter, cameraToVr, controllerPosition, stabilizePalm } from '../src/shared/cameraPose.mjs';
import { compute6DofPose } from '../src/shared/handMath.mjs';
import { previewBones, projectPoint } from '../src/renderer/poseView.mjs';

const left = { camX: -0.1, camY: -0.04, distM: 0.58 };
const right = { camX: 0.2, camY: -0.02, distM: 0.62 };
for (const fps of [10, 24, 30, 60, 90]) {
  const capture = new CenterCapture(0);
  assert.equal(capture.update(0, left).key, 'holdBoth');
  assert.equal(capture.update(0, left, left).key, 'holdApart');
  assert.equal(capture.update(0, left, { ...right, distM: NaN }).progress, 0);
  for (let i = 0; i < fps; i++) {
    const pos = i * 0.3 / fps;
    assert.ok(!capture.update(i / fps, { ...left, camX: left.camX - pos },
      { ...right, camX: right.camX + pos }).done, 'Symmetric movement is not a hold');
  }
  assert.equal(capture.update(1, left, null).progress, 0);
  const start = 1.3;
  let state;
  for (let i = 0; i <= fps; i++) {
    const noise = 0.004 * Math.sin(i);
    state = capture.update(start + i / fps, { ...left, camX: left.camX + noise },
      { ...right, distM: i === Math.floor(0.6 * fps) && fps > 10 ? 1.5 : right.distM });
    if (state.done) {
      assert.ok(i / fps >= 0.75);
      break;
    }
  }
  assert.ok(state.done);
  assert.ok(Math.abs(state.center[0] - 0.05) < 0.003);
  assert.ok(Math.abs(state.center[1] + 0.03) < 1e-9);
  assert.equal(state.center[2], 0.6);
}
const interrupted = new CenterCapture(1);
for (let i = 0; i <= 15; i++) interrupted.update(1 + i / 30, left, right);
assert.equal(interrupted.update(2, left, right).progress, 0);
assert.deepEqual(interrupted.update(16, left, right), { key: 'holdTimeout', progress: 0, done: true });

// A changing 3D model size is not a reach. Scale jitter on a stationary
// image must not prevent calibration or deflect the camera ray.
const capture = new CenterCapture(0);
let state;
for (let i = 0; i <= 24; i++) {
  const factor = [1, 0.90, 1.10][i % 3];
  const scaled = (p, span) => ({ camX: p.camX * factor, camY: p.camY * factor,
    distM: p.distM * factor, palmSpan: span * factor });
  state = capture.update(i / 30, scaled(left, 0.15), scaled(right, 0.19));
  if (state.done) break;
}
assert.equal(state.spanLeft, 0.15);
assert.equal(state.spanRight, 0.19);
assert.ok(Math.abs(state.center[2] - 0.60) < 1e-8);
const raw = { ...left, distM: 0.54, palmSpan: 0.135, time: 1 };
const corrected = stabilizePalm(raw, state.spanLeft);
assert.ok(Math.abs(corrected.distM - 0.6) < 0.01);
assert.ok(Math.abs(corrected.camX / corrected.distM - raw.camX / raw.distM) < 1e-12);
assert.equal(stabilizePalm(raw, NaN), raw);
assert.equal(stabilizePalm(left, 0.15), left);
assert.equal(calibratedCenter({ samples: [raw] }, 1.05, state.spanLeft)[2], corrected.distM);
for (const mounted of [false, true]) {
  const cfg = { cameraOnHmd: mounted, centerCamX: 0, centerCamY: 0, refDistM: 0.6 };
  const reach = d => cameraToVr(stabilizePalm({ ...raw, palmSpan: 0.15, distM: d }, 0.15),
    cfg, { xyGain: 1, zGain: 1 }, true)[2];
  assert.ok(Math.abs(reach(mounted ? 0.8 : 0.4) - reach(0.6) + 0.2) < 1e-8);
}
console.log('TEST_CALIBRATED_PALM_SCALE_OK');

for (const label of ['Left', 'Right']) {
  const world = Array.from({ length: 21 }, () => [0, 0, 0]);
  const s = label === 'Right' ? 1 : -1;
  world[5] = [-0.03 * s, -0.08, 0];
  world[9] = [0, -0.08, 0];
  world[13] = world[17] = [0.03 * s, -0.08, 0];
  const origin = [0.15 * s, -0.18, -0.42];
  for (const mode of ['hands', 'wand']) {
    for (const roll of [0, 90, -90, 180]) {
      const pose = compute6DofPose(world, world, label, 0.75, false, mode, 0, 0.85, false, 0.55, roll);
      const hand = { label, lastQuat: pose.quat, lastPos: controllerPosition(origin, pose.quat, label, mode),
        lastCurls: [0, 0, 0, 0, 0] };
      const { center, ray, chains } = previewBones(hand, mode);
      assert.ok(center.every((n, i) => Math.abs(n - origin[i]) < 1e-8));
      if (mode === 'wand') {
        assert.ok(ray[1] > center[1] + 0.2);
        continue;
      }
      const tip = chains[2][3];
      if (roll === 0) assert.ok(tip[1] > center[1] + 0.1);
      if (roll === 180) assert.ok(tip[1] < center[1] - 0.1);
      if (Math.abs(roll) === 90) assert.ok((tip[0] - center[0]) * Math.sign(roll) > 0.1);
      hand.lastCurls[2] = 1;
      const closedTip = previewBones(hand, mode).chains[2][3];
      assert.ok(closedTip[2] < tip[2] - 0.02);
    }
  }
}
const project = (x, y, z) => projectPoint([x, y, z], 0);
assert.ok(project(0.2, 0, -0.4)[0] > project(-0.2, 0, -0.4)[0]);
assert.ok(project(0, 0, -0.7)[1] < project(0, 0, -0.4)[1]);
assert.ok(project(0, 0.2, -0.4)[1] < project(0, 0, -0.4)[1]);
console.log('TEST_GUIDED_CENTER_AND_POSE_VIEW_OK');

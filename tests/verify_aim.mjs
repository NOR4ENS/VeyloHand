import assert from 'node:assert/strict';
import { stabilizeAim } from '../src/shared/aimStability.mjs';
import { createTrackers, trackHands, markMissing } from '../src/shared/trackingFrame.mjs';
import { controllerPosition } from '../src/shared/cameraPose.mjs';

const aspect = 9 / 16;
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const angle = (a, b) => Math.acos(Math.min(1, Math.abs(a.reduce((s, v, i) => s + v*b[i], 0)))) * 360 / Math.PI;

// Keep the projected wrist and knuckles still while a single finger moves.
// Simulate a biased 3D fit: 10% smaller, tilted by 8 degrees on the pull.
function frame(label, mode, pulling) {
  const side = label === 'Left' ? -1 : 1;
  const points = [[0, 0, 0]];
  for (let i = 1; i <= 4; i++) points.push([-side * i * 0.018, -i * 0.015, 0]);
  for (const x of [-0.035, -0.01, 0.012, 0.035]) {
    for (const y of [-0.095, -0.135, -0.16, -0.18]) points.push([side * x, y, 0]);
  }
  if (pulling) {
    if (mode === 'wand') points[4] = points[8];
    else {
      const [x, y] = points[5];
      points.splice(6, 3, [x, y, 0.04], [x, y + 0.025, 0.04], [x, y + 0.025, 0.02]);
    }
  }
  const scale = pulling ? 0.90 : 1;
  const tilt = pulling ? 8 * Math.PI / 180 : 0;
  return {
    landmarks: [points.map(([x, y, z]) => ({ x: 0.5 + x * 1.5, y: 0.7 + y * 1.5 / aspect, z: z * 1.5 }))],
    worldLandmarks: [points.map(([x, y, z]) => ({
      x: scale * (x * Math.cos(tilt) - z * Math.sin(tilt)),
      y: scale * y, z: scale * (x * Math.sin(tilt) + z * Math.cos(tilt)),
    }))],
    handedness: [[{ categoryName: label, score: 1 }]],
  };
}

for (const mode of ['hands', 'wand']) for (const label of ['Left', 'Right']) for (const hz of [15, 30, 60, 120]) {
  const trackers = createTrackers();
  const settings = {
    cameraOnHmd: false, controlMode: mode, gesturesEnabled: true, lensMode: 'normal',
    centerCamX: 0, centerCamY: 0, refDistM: 0.57, cameraTiltDeg: 0,
  };
  const hand = trackers[label];
  hand.applySmoothPreset('low', mode);
  let tick = 0;
  function observe(pulling) {
    const [sample] = trackHands(frame(label, mode, pulling), trackers, settings, tick++ / hz, aspect, true);
    assert.equal(sample.hand, hand);
    assert.deepEqual(hand.lastPos, controllerPosition(sample.smoothPos, hand.lastQuat, label, mode));
    assert.equal(hand.reachCm, Math.round(-100 * sample.smoothPos[2]));
    assert.ok(Math.abs(Math.hypot(...hand.lastQuat) - 1) < 1e-9);
    return sample;
  }
  const original = observe(false).smoothPos;
  const q = hand.lastQuat, pos = hand.lastPos;
  for (let i = 0; i < hz * 0.15 && !hand.triggerClicked; i++) observe(true);
  assert.ok(hand.triggerClicked && !hand.gripClicked);
  assert.ok(distance(pos, hand.lastPos) < 0.001 && angle(q, hand.lastQuat) < 0.2);
  assert.ok(Math.abs(hand.samples.at(-1).distM - hand.samples[0].distM) > 0.04,
    'The aim correction must not overwrite calibration samples');

  // Holding the trigger must not lock the wrist. Confirm that there really
  // was a large pose error, then check release from this new aim direction.
  for (let i = 0; i < hz; i++) observe(true);
  const pressed = hand.lastPos, turned = hand.lastQuat;
  assert.ok(distance(original, hand.lastPalmPos) > 0.04 && angle(q, turned) > 5);
  for (let i = 0; i < hz * 0.2 && hand.triggerClicked; i++) observe(false);
  assert.equal(hand.triggerClicked, false);
  assert.ok(distance(pressed, hand.lastPos) < 0.001 && angle(turned, hand.lastQuat) < 0.2);
  markMissing(hand);
  assert.equal(hand.aimState, null);
}

// Explicitly move the hand, rotate it, or start a new tracking session.
// Each must break a pending hold, even while the trigger signal is changing.
const base = [0, 1, -0.42], identity = [0, 0, 0, 1];
const imgPts = frame('Right', 'hands', false).landmarks[0].map(({ x, y, z }) => [x, y, z]);
const idle = { enabled: true, mode: 'hands', trigger: 0, grip: 0, indexCurl: 0, indexPinch: 0, imgPts, aspect };
const pull = { ...idle, trigger: 0.5, indexCurl: 0.75 };
const biased = [0.01, 1, -0.34];
const moved = imgPts.map(([x, y, z]) => [x + 0.1, y, z]);
const turn = [0, 0.5, 0, Math.sqrt(0.75)];
for (const [target, quat, time, options] of [
  [[0.12, 1, -0.42], identity, 0.06, pull], [biased, turn, 0.06, pull],
  [biased, identity, 0.06, { ...pull, imgPts: moved }],
  [biased, identity, 0.06, { ...pull, enabled: false }],
  [biased, identity, 0.06, { ...pull, mode: 'wand' }],
  [biased, identity, 1, pull], [biased, identity, 0.01, pull],
]) {
  const hand = createTrackers().Right;
  stabilizeAim(hand, base, identity, 0, idle);
  const held = stabilizeAim(hand, biased, [0, 0, 0, -1], 0.03, pull);
  assert.deepEqual(held, { pos: base, quat: identity });
  assert.deepEqual(stabilizeAim(hand, target, quat, time, options), { pos: target, quat });
}
// A new pull during the previous fade must hold the current aim position.
{
  const hand = createTrackers().Right;
  stabilizeAim(hand, base, identity, 0, idle);
  stabilizeAim(hand, biased, identity, 0.03, pull);
  const current = stabilizeAim(hand, biased, identity, 0.19, idle);
  assert.deepEqual(current.pos, base);
  const fading = stabilizeAim(hand, biased, identity, 0.38, idle);
  assert.ok(distance(fading.pos, base) > 0.005);
  const second = stabilizeAim(hand, base, identity, 0.40, pull);
  assert.deepEqual(second.pos, fading.pos);
}
console.log('TEST_TRIGGER_AIM_STABILITY_OK');

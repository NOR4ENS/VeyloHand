import assert from 'node:assert/strict';
import {
  HandTrackerState,
  OneEuroFilterVec,
  assignHandDetections,
  compute3dFingerCurls,
  compute6DofPose,
  LENS_PRESETS,
  recoverOpenPalm,
} from '../src/shared/handMath.mjs';
import { createTrackers, trackHands } from '../src/shared/trackingFrame.mjs';

function stepResponse(hz, level, axis) {
  const hand = new HandTrackerState('Right', 2, 6);
  hand.applySmoothPreset(level, 'hands');
  const start = [0, 1.15, -0.42];
  const target = start.slice();
  target[axis] += 0.20;
  hand.filterPosition(start, 0);
  let t90 = null;
  for (let i = 1; i <= hz; i++) {
    const pos = hand.filterPosition(target, i / hz);
    const fraction = (pos[axis] - start[axis]) / 0.20;
    assert.ok(fraction >= 0 && fraction <= 1.000001);
    if (fraction >= 0.9 && t90 === null) t90 = i / hz;
  }
  assert.ok(t90 !== null);
  return t90;
}

function compareJitter(hz) {
  // Одинаковый сигнал для прежнего каскада MED и нового фильтра координат.
  const oldDepth = new OneEuroFilterVec({ minCutoff: 0.60, beta: 0.018, deadzone: 0.004, maxStep: 0.08 });
  const oldPos = new OneEuroFilterVec({ minCutoff: 0.85, beta: 0.030, deadzone: 0.004, maxStep: 0.18 });
  const hand = new HandTrackerState('Left', 1, 5);
  let seed = 1337;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const noise = () => 0.015 * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const sumSquares = [0, 0, 0, 0];
  for (let i = 0; i < 2200; i++) {
    const pos = [noise(), noise(), noise()];
    const t = i / hz;
    const xyz = hand.filterPosition(pos, t);
    const ref = oldPos.filter([pos[0], pos[1], oldDepth.filter([pos[2]], t)[0]], t);
    if (i < 200) continue;
    sumSquares[0] += (xyz[0] ** 2 + xyz[1] ** 2) / 2;
    sumSquares[1] += xyz[2] ** 2;
    sumSquares[2] += (ref[0] ** 2 + ref[1] ** 2) / 2;
    sumSquares[3] += ref[2] ** 2;
  }
  const [xy, z, refXY, refZ] = sumSquares.map(s => 1000 * Math.sqrt(s / 2000));
  assert.ok(xy <= refXY + 0.5 && z <= refZ + 0.5, 'Jitter increased by over 0.5 mm');
  return { xy, z, refXY, refZ };
}

for (const hz of [30, 60]) {
  const t90 = stepResponse(hz, 'med', 2);
  assert.ok(t90 <= 0.20 && stepResponse(hz, 'med', 0) <= 0.20);
  assert.ok(stepResponse(hz, 'low', 2) <= t90 && stepResponse(hz, 'high', 2) >= t90);
  const hand = new HandTrackerState('Right', 2, 6);
  const origin = [0, 0, -0.42];
  const spike = [0.1, 0.2, -0.95];
  hand.filterPosition(origin, 0);
  assert.deepEqual(hand.filterPosition(spike, 1 / hz), origin);
  const next = hand.filterPosition(origin, 2 / hz);
  assert.ok(next.every((v, i) => Math.abs(v - origin[i]) < 1e-9));
  hand.resetPose();
  assert.deepEqual(hand.filterPosition(spike, 3 / hz), spike);
  console.log('TEST_POSITION_OK', { hz, medT90Ms: Math.round(t90 * 1000), rmsMm: compareJitter(hz) });
}

// Unrelated glitches must not turn the palm. Once a real turn is confirmed,
// catch up on every frame, even when a quaternion changes sign.
const yaw = deg => [0, Math.sin(deg * Math.PI / 360), 0, Math.cos(deg * Math.PI / 360)];
for (const hz of [30, 60, 120]) {
  const hand = new HandTrackerState('Right', 2, 6);
  hand.applySmoothPreset('high', 'hands');
  const filter = hand.quatFilter;
  const start = filter.filter(yaw(0), 0);
  assert.deepEqual(filter.filter(yaw(120), 1 / hz), start);
  assert.deepEqual(filter.filter(yaw(-120), 2 / hz), start);
  assert.deepEqual(filter.filter(yaw(0), 3 / hz), start);
  assert.deepEqual(filter.filter(yaw(175), 4 / hz), start);
  let prev = 0;
  for (let i = 5; i <= 11; i++) {
    const q = filter.filter(yaw(175).map(v => i % 2 ? -v : v), i / hz);
    const angle = 360 * Math.acos(Math.abs(q[3])) / Math.PI;
    assert.ok(angle > prev && angle <= 175);
    prev = angle;
  }
  const last = filter.qPrev.slice();
  assert.deepEqual(filter.filter([0, 0, 0, 0], 12 / hz), last);
  assert.deepEqual(filter.filter([NaN, 0, 0, 1], 13 / hz), last);
  filter.reset();
  assert.deepEqual(filter.filter(yaw(0), 1), start);
  assert.notDeepEqual(filter.filter(yaw(175), 1.2), start, 'Low FPS must not freeze turns');
}
console.log('TEST_WRIST_TURN_RECOVERY_OK');

// Обновляем историю так же, как при обработке реальных кадров в renderer.
for (const score of [0.95, 0.65, undefined]) {
  const trackers = { Left: new HandTrackerState('Left', 1, 5), Right: new HandTrackerState('Right', 2, 6) };
  function observe(rawLabel, i) {
    const uv = [0.5, 0.5];
    const t = i / 60;
    const [match] = assignHandDetections([{ rawLabel, uv, score }], trackers, t);
    trackers[match.label].lastUv = uv;
    trackers[match.label].lastSeenTime = t;
    return match.label;
  }
  assert.equal(observe('Left', 0), 'Left');
  for (let i = 1; i < 90; i++) {
    assert.equal(observe(i % 5 === 0 ? 'Right' : 'Left', i), 'Left');
  }
  assert.equal(observe('Right', 90), 'Left');
  for (let i = 91; i <= 180; i++) {
    const label = observe('Right', i);
    if (i >= (score >= 0.85 ? 97 : 106)) assert.equal(label, 'Right');
  }
}

// A missed right fist used to drag the right controller onto the left palm.
for (const swap of [false, true]) {
  const trackers = { Left: new HandTrackerState('Left', 1, 5), Right: new HandTrackerState('Right', 2, 6) };
  const left = swap ? 'Right' : 'Left', right = swap ? 'Left' : 'Right';
  function observe(xs, time) {
    const detections = xs.map(x => ({ uv: [x, 0.3], rawLabel: right, score: 0.92 }));
    const matches = assignHandDetections(detections, trackers, time, swap);
    for (const { label, uv } of matches) Object.assign(trackers[label], { lastUv: uv, lastSeenTime: time });
    return matches.map(m => m.label);
  }
  assert.deepEqual(observe([0.55, 0.17], 1), [right, left]);
  assert.deepEqual(observe([0.17, 0.19], 1.02), [left]);
  const duplicates = assignHandDetections([
    { uv: [0.17, 0.30], rawLabel: left, score: 0.62 },
    { uv: [0.15, 0.28], rawLabel: right, score: 0.57 },
  ], trackers, 1.03, swap);
  assert.deepEqual(duplicates.map(m => m.label), [left]);
  for (let i = 1; i <= 9; i++) assert.deepEqual(observe([0.18], 1 + i / 30), [left]);
  assert.deepEqual(observe([0.17, 0.51], 1.34), [left, right]);
  // Preserve the known hand in a crossed pose even after the other one goes stale.
  Object.assign(trackers[left], { lastUv: [0.75, 0.3], lastSeenTime: 2 });
  assert.deepEqual(observe([0.73, 0.29], 2.03), [left, right]);
}
console.log('TEST_OCCLUSION_RECOVERY_OK');

// A visible open hand can have a shrunken or reversed world fit. Project
// the same slightly tilted hand into a widescreen image independently.
for (const label of ['Left', 'Right']) {
  const aspect = 9 / 16;
  const settings = {
    cameraOnHmd: false, controlMode: 'hands', gesturesEnabled: true, lensMode: 'normal',
    centerCamX: 0, centerCamY: 0, refDistM: 0.65, cameraTiltDeg: 0,
  };
  const side = label === 'Left' ? -1 : 1;
  const open = [[0, 0, 0]];
  for (let i = 1; i <= 4; i++) open.push([-side * 0.018 * i, -0.015 * i, 0]);
  for (const x of [-0.035, -0.01, 0.012, 0.035]) {
    for (const y of [-0.095, -0.135, -0.16, -0.18]) open.push([side * x, y, x * 0.3]);
  }
  const scale = LENS_PRESETS.normal.focalX / settings.refDistM;
  const project = points => points.map(([x, y, z]) => [0.5 + scale * x, 0.7 + scale * y / aspect, scale * z]);
  function observe(image, fit) {
    const xyz = ([x, y, z]) => ({ x, y, z });
    const result = {
      landmarks: [project(image).map(xyz)], worldLandmarks: [fit.map(xyz)],
      handedness: [[{ categoryName: label, score: 1 }]],
    };
    const trackers = createTrackers();
    // Keep each pose long enough to catch debounced clicks.
    for (let i = 0; i < 6; i++) {
      const [{ hand }] = trackHands(result, trackers, settings, i / 30, aspect, true);
      assert.equal(hand.label, label);
    }
    return trackers[label];
  }
  const good = observe(open, open);
  const span = good.samples[0].palmSpan;
  settings['span' + label] = span;
  const image = project(open);
  assert.equal(recoverOpenPalm(image, open, aspect, span), null);
  const small = open.map(p => p.map(v => v * 0.6));
  assert.equal(recoverOpenPalm(project(small), small, aspect, null), null);

  const fist = open.slice();
  for (const i of [5, 9, 13, 17]) {
    const [x, y, z] = open[i];
    fist[i + 1] = [x, y, z + 0.04];
    fist[i + 2] = [x, y + 0.025, z + 0.04];
    fist[i + 3] = [x, y + 0.025, z + 0.02];
  }
  const indexBent = open.slice();
  indexBent.splice(6, 3, ...fist.slice(6, 9));
  const reversed = indexBent.map(([x, y, z]) => [-x, y, z]);
  const collapsed = fist.map(([x, y, z]) => [x * 0.25, y * 0.5, z]);
  for (const fit of [collapsed, reversed]) {
    const hand = observe(open, fit);
    const dot = hand.lastQuat.reduce((sum, v, i) => sum + v * good.lastQuat[i], 0);
    assert.ok(Math.abs(dot) > 0.9999, label + ' recovered wrist');
    assert.ok(hand.samples.every(p => Math.abs(p.distM - settings.refDistM) < 0.001 &&
      Math.abs(p.palmSpan - span) < 0.001), label + ' calibration drift');
    assert.ok(hand.lastCurls.slice(1).every(v => v < 0.1));
    assert.ok(Math.abs(hand.lastCurls[0] - compute3dFingerCurls(fit)[0]) < 1e-6);
    assert.equal(hand.triggerClicked, false);
    assert.equal(hand.gripClicked, false);
  }
  // A real bend in even one finger, or a nearly edge-on palm, rules out recovery.
  assert.equal(observe(indexBent, reversed).triggerClicked, true);
  assert.equal(observe(fist, collapsed).gripClicked, true);
  const edge = open.map(([x, y]) => [x * 0.1, y, x]);
  assert.equal(recoverOpenPalm(project(edge), reversed, aspect, span), null);
  const cropped = image.map(([x, y, z]) => [x, y - (image[12][1] + 0.01), z]);
  assert.equal(recoverOpenPalm(cropped, reversed, aspect, span), null);

  // A small fluctuation in a suspect fit must not toggle between two
  // entirely different poses. Use the same fingers at two nearby palm sizes.
  const collapsedSpan = compute6DofPose(image, collapsed, label, aspect, false, 'hands').palmSpan;
  const atSize = ratio => {
    const scaled = collapsed.map(p => p.map(v => v * span * ratio / collapsedSpan));
    for (const i of [5, 9, 13, 17]) {
      for (let k = 1; k <= 3; k++) {
        scaled[i + k] = scaled[i].map((v, j) => v + fist[i + k][j] - fist[i][j]);
      }
    }
    return recoverOpenPalm(image, scaled, aspect, span);
  };
  assert.equal(atSize(0.87), null);
  const larger = atSize(0.805), smaller = atSize(0.795);
  assert.ok(larger.weight > 0 && smaller.weight < 1 && larger.weight < smaller.weight);
  assert.ok(Math.abs(larger.points[9][1] - smaller.points[9][1]) < 0.002);
  settings['span' + label] = null;
  const uncalibrated = observe(open, collapsed);
  assert.ok(uncalibrated.samples[0].palmSpan > 0.15);
  assert.equal(uncalibrated.gripClicked, false);
}
console.log('TEST_OPEN_PALM_RECOVERY_OK');

// Точка 13 на изображении нужна лишь при расчёте глубины из пар ладони.
const img = Array.from({ length: 10 }, () => [0.5, 0.5, 0]);
img[17] = [0.5, 0.5, 0];
const world = Array.from({ length: 21 }, () => [0, 0, 0]);
const pose = compute6DofPose(img, world, 'Right', 0.75, false, 'hands', 0, 0.46, false, 0.61);
assert.equal(pose.distM, 0.61);
console.log('ALL_TRACKING_TESTS_PASSED');

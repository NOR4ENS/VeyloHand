import assert from 'node:assert/strict';
import {
  HandTrackerState,
  OneEuroFilterVec,
  assignHandDetections,
  compute6DofPose,
} from '../src/shared/handMath.mjs';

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

// Точка 13 на изображении нужна лишь при расчёте глубины из пар ладони.
const img = Array.from({ length: 10 }, () => [0.5, 0.5, 0]);
img[17] = [0.5, 0.5, 0];
const world = Array.from({ length: 21 }, () => [0, 0, 0]);
const pose = compute6DofPose(img, world, 'Right', 0.75, false, 'hands', 0, 0.46, false, 0.61);
assert.equal(pose.distM, 0.61);
console.log('ALL_TRACKING_TESTS_PASSED');

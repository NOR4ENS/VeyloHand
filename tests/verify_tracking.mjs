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

// Точка 13 на изображении нужна лишь при расчёте глубины из пар ладони.
const img = Array.from({ length: 10 }, () => [0.5, 0.5, 0]);
img[17] = [0.5, 0.5, 0];
const world = Array.from({ length: 21 }, () => [0, 0, 0]);
const pose = compute6DofPose(img, world, 'Right', 0.75, false, 'hands', 0, 0.46, false, 0.61);
assert.equal(pose.distM, 0.61);
console.log('ALL_TRACKING_TESTS_PASSED');
